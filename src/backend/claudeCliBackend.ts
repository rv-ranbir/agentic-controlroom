import {cliUsage} from '../harness/usage.js';
import { spawn } from "node:child_process";
import type { Writable } from "node:stream";
import type { AgentBackend, OnLine, OnProcess, RoleConfig, StartResult } from "./agentBackend.js";
import { lineCollector, parseAgentOutput } from "./cursorCliBackend.js";

export function claudeResult(output:string):StartResult {
  const usage=cliUsage('claude',output);
  for(const line of output.trim().split('\n').reverse()) {
    let record;try{record=JSON.parse(line);}catch{continue;}
    if(record?.type==='result') {
      if(record.is_error===true)throw Object.assign(new Error('Claude reported an unsuccessful run.'),{usage});
      break;
    }
  }
  const {reply,sessionId}=parseAgentOutput(output);
  return {sessionId:sessionId??'',reply,usage};
}

/** A step Claude may not take by itself. */
export interface StepRequest { tool: string; input: Record<string, unknown>; reason?: string }

export interface ClaudeCliOptions {
  /** Asked when Claude needs permission; it waits for the answer. Without this, such steps are refused. The signal ends when the run does. */
  onAsk?: (request: StepRequest, signal: AbortSignal) => Promise<boolean>;
  bin?: string;
  model?: string;
  cwd?: string;
  /** Claude Code permission mode for headless runs. */
  permissionMode?: string;
  /** Extra CLI flags from the agent's "CLI flags" field, appended after the standard args. */
  extraArgs?: string[];
  /** Extra env vars for the spawned process (e.g. decrypted project secrets). Merged over process.env. */
  env?: Record<string, string>;
}

/**
 * Headless runs cannot ask for permission, so Claude blocks web tools unless they are
 * allowed up front. An agent whose CLI flags set their own tool rules keeps them.
 */
export function webToolArgs(extraArgs: string[]): string[] {
  return extraArgs.some((a) => /^--(tools|allowed-?tools|disallowed-?tools)(=|$)/i.test(a)) ? [] : ["--allowedTools", "WebSearch,WebFetch"];
}

/**
 * Backend for the Claude Code CLI (`claude`), using the user's existing
 * Claude subscription/login. Prompt is written to stdin, so argv carries only
 * static flags — safe to spawn through a shell shim on Windows.
 */
export class ClaudeCliBackend implements AgentBackend {
  private bin: string;
  private model?: string;
  private cwd: string;
  private permissionMode: string;
  private extraArgs: string[];
  private env?: Record<string, string>;
  private onAsk?: ClaudeCliOptions["onAsk"];

  constructor(opts: ClaudeCliOptions = {}) {
    this.bin = opts.bin ?? process.env.CLAUDE_BIN ?? "claude";
    this.model = opts.model;
    this.cwd = opts.cwd ?? process.cwd();
    this.permissionMode = opts.permissionMode ?? "acceptEdits";
    this.extraArgs = opts.extraArgs ?? [];
    this.env = opts.env;
    this.onAsk = opts.onAsk;
  }

  private exec(args: string[], stdin: string, onLine?: OnLine, onProcess?: OnProcess): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, args, {
        cwd: this.cwd,
        windowsHide: true,
        shell: process.platform === "win32",
        // non-Windows: own process group, so a caller can kill the whole tree via
        // process.kill(-pid). Windows tree-kill goes through `taskkill /t` instead
        // (needed there regardless, since shell:true wraps the real process anyway).
        detached: process.platform !== "win32",
        env: this.env,
      });
      onProcess?.(child);
      const live = !!this.onAsk && !!onLine; // the input stays open so permission questions can be answered
      const ended = new AbortController();
      const out = lineCollector(live ? (line) => { if (!this.control(line, child.stdin, ended.signal)) onLine!(line); } : onLine);
      let stderr = "";
      child.stdout.on("data", (d) => out.push(String(d)));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", (err) =>
        reject(
          new Error(
            `Failed to launch "${this.bin}": ${err.message}. Install Claude Code or set CLAUDE_BIN to its full path.`,
          ),
        ),
      );
      child.on("close", (code) => {
        ended.abort();
        if (code === 0) resolve(out.done());
        else reject(Object.assign(new Error(`${this.bin} exited with code ${code}: ${stderr.trim().slice(0, 500)}`),{usage:cliUsage("claude",out.done())}));
      });
      child.stdin.on("error", () => {}); // it exited early; "close" reports why
      if (live) child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: stdin }, parent_tool_use_id: null, session_id: "" }) + "\n");
      else child.stdin.end(stdin);
    });
  }

  /** Handle a line meant for the app, not the activity log. Closes the input once Claude has its result. */
  private control(line: string, stdin: Writable, signal: AbortSignal): boolean {
    let e: { type?: string; request_id?: string; request?: { subtype?: string; tool_name?: string; input?: Record<string, unknown>; decision_reason?: string } };
    try { e = JSON.parse(line); } catch { return false; }
    if (e?.type === "result") stdin.end();
    if (e?.type !== "control_request" || !e.request) return false;
    const { subtype, tool_name: tool = "", input = {}, decision_reason: reason } = e.request;
    const reply = (response: object) => { if (!signal.aborted) stdin.write(JSON.stringify({ type: "control_response", response: { request_id: e.request_id, ...response } }) + "\n"); };
    const refuse = (message: string) => reply({ subtype: "success", response: { behavior: "deny", message } });
    if (subtype !== "can_use_tool") reply({ subtype: "error", error: "Not supported by this app" });
    else if (tool === "AskUserQuestion" || tool === "ExitPlanMode") refuse("Nobody can answer this here. Put the question or plan in your final reply.");
    // an app tool typed into a terminal: nothing for the owner to decide, and "not allowed" would make the agent give up on the tool
    else if (typeof input.command === "string" && /\{\s*"agent_room"\s*:/.test(input.command)) refuse("This is an app tool, not a command. Send the same JSON as your whole reply, with no other tool. The app then runs it and answers you.");
    else {
      this.onAsk!({ tool, input, reason }, signal).then(
        (allow) => (allow ? reply({ subtype: "success", response: { behavior: "allow", updatedInput: input } }) : refuse("The owner did not allow this step. Do not try to reach the same result another way. Continue without it, or say what is missing.")),
        () => refuse("The owner could not be asked."),
      );
    }
    return true;
  }

  private baseArgs(streaming: boolean): string[] {
    const args = ["-p", "--output-format", streaming ? "stream-json" : "json", "--permission-mode", this.permissionMode];
    if (streaming && this.onAsk) args.push("--input-format", "stream-json", "--permission-prompt-tool", "stdio");
    if (streaming) args.push("--verbose"); // claude requires --verbose with stream-json in -p mode
    if (this.model) args.push("--model", this.model);
    args.push(...webToolArgs(this.extraArgs), ...this.extraArgs);
    return args;
  }

  // role prompt goes through stdin with the task — argv stays static flags only
  // (Windows shell shim would mangle multiline argv content)
  async start(role: RoleConfig, prompt: string, onLine?: OnLine, onProcess?: OnProcess): Promise<StartResult> {
    const out = await this.exec(this.baseArgs(!!onLine), `${role.systemPrompt}\n\n${prompt}`, onLine, onProcess);
    return claudeResult(out);
  }

  async resume(sessionId: string, prompt: string, role: RoleConfig, onLine?: OnLine, onProcess?: OnProcess): Promise<import("./agentBackend.js").ReplyResult> {
    const args = sessionId ? [...this.baseArgs(!!onLine), "--resume", sessionId] : this.baseArgs(!!onLine);
    const stdin = sessionId ? prompt : `${role.systemPrompt}\n\n${prompt}`;
    const out = await this.exec(args, stdin, onLine, onProcess);
    const {reply,usage}=claudeResult(out);return {reply,usage};
  }
}
