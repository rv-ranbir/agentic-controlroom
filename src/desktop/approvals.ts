import { randomUUID } from "node:crypto";
import type { StepRequest } from "../backend/claudeCliBackend.js";

export interface PendingStep extends StepRequest { id: string; agentId: string; canRepeat: boolean }
export type StepAnswer = "once" | "always" | "no";
export interface AllowedStep { projectId: string; tool: string; command: string }

const COMMAND_TOOLS = new Set(["Bash", "PowerShell"]);
// running outside the sandbox is a different step from the same command inside it, so it is never remembered or matched
const commandOf = (r: StepRequest) => (COMMAND_TOOLS.has(r.tool) && !r.input.dangerouslyDisableSandbox && typeof r.input.command === "string" ? r.input.command : undefined);

/** Steps agents may not take without the owner. The agent waits, still running, until the owner answers. */
export function createApprovals(host: { load(): AllowedStep[]; save(list: AllowedStep[]): void; notify(projectId: string, agentId: string, step: StepRequest): void }) {
  const pending = new Map<string, { projectId: string; step: PendingStep; settle(allow: boolean): void }>();
  // an exact match: "npm test" never also allows "npm test && something else"
  const same = (a: AllowedStep, projectId: string, tool: string, command: string) => a.projectId === projectId && a.tool === tool && a.command === command;
  return {
    ask(projectId: string, agentId: string, request: StepRequest, signal: AbortSignal): Promise<boolean> {
      const command = commandOf(request);
      if (signal.aborted) return Promise.resolve(false);
      if (command !== undefined && host.load().some((a) => same(a, projectId, request.tool, command))) return Promise.resolve(true);
      return new Promise((resolve) => {
        const id = randomUUID();
        const settle = (allow: boolean) => { signal.removeEventListener("abort", stopped); pending.delete(id); resolve(allow); };
        const stopped = () => settle(false);
        signal.addEventListener("abort", stopped);
        pending.set(id, { projectId, step: { ...request, id, agentId, canRepeat: command !== undefined }, settle });
        host.notify(projectId, agentId, request);
      });
    },
    list: (projectId: string): PendingStep[] => [...pending.values()].filter((p) => p.projectId === projectId).map((p) => p.step),
    answer(projectId: string, id: string, answer: StepAnswer): void {
      const found = pending.get(id);
      if (!found || found.projectId !== projectId) throw new Error("This request has already ended.");
      if (!["once", "always", "no"].includes(answer)) throw new Error("Unknown answer");
      if (answer === "always") {
        if (!found.step.canRepeat) throw new Error("This step can only be allowed once.");
        const { tool } = found.step, command = commandOf(found.step)!;
        const list = host.load();
        if (!list.some((a) => same(a, projectId, tool, command))) host.save([...list, { projectId, tool, command }]);
      }
      found.settle(answer !== "no");
    },
    allowed: (projectId: string) => host.load().filter((a) => a.projectId === projectId),
    forget(projectId: string, tool: string, command: string): void { host.save(host.load().filter((a) => !same(a, projectId, tool, command))); },
  };
}
