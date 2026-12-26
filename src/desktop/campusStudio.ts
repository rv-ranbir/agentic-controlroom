import type { BoardTask } from "./board.js";
import { taskDoer, type DeskWork, type OfficeAgent } from "./campus3dDesks.js";

export const STUDIO_STAGES = ["Ideas", "Planned", "Making", "Checking", "Ready"] as const;
export interface StudioPiece { id: string; title: string; stage: number; agentId?: string; state: string; needsYou: boolean; approved: boolean; text: string }
export type StudioSpot = "review" | "wall" | "set" | "shelf";

const ROLES = /^(marketing-lead|market-researcher|content-writer|social-media)$/;
/** Everyone who reports up to a marketing lead, plus marketing people without relations. */
export function studioCrew(agents: OfficeAgent[]): string[] {
  const role = (a: OfficeAgent) => a.roleId ?? a.id, crew = new Set(agents.filter((a) => ROLES.test(role(a))).map((a) => a.id));
  const leads = new Set(agents.filter((a) => role(a) === "marketing-lead").map((a) => a.id));
  for (let grew = leads.size > 0; grew; ) { grew = false; for (const a of agents) if (!leads.has(a.id) && leads.has(a.managerId ?? "")) { leads.add(a.id); crew.add(a.id); grew = true; } }
  return agents.filter((a) => crew.has(a.id)).map((a) => a.id).sort((a, b) => Number(role(agents.find((x) => x.id === b)!) === "marketing-lead") - Number(role(agents.find((x) => x.id === a)!) === "marketing-lead"));
}

/** The crew's tasks as pieces of work, the ones that wait for the owner first, then the newest. */
export function studioPieces(tasks: BoardTask[], crew: ReadonlySet<string>): StudioPiece[] {
  const goalOf = (t: BoardTask): BoardTask => { const up = tasks.find((x) => x.id === t.parentId); return up ? goalOf(up) : t; };
  return tasks.flatMap((t): StudioPiece[] => {
    if (!crew.has(t.assigneeAgentId ?? "")) return [];
    const parts = tasks.some((x) => x.parentId === t.id), asks = t.status !== "done" && t.waiting === "owner";
    if (parts && !asks) return []; // a goal is its parts; it only gets a card when it has a question or a plan to approve
    const planned = goalOf(t) !== t && !goalOf(t).planOk;
    const [stage, state] = t.status === "done" ? [4, t.approved ? "Approved" : "Waiting for you"] as const
      : asks ? [parts ? 1 : 2, parts ? "Plan needs your yes" : "Needs your answer"] as const
      : t.next === "check" ? [3, t.running ? "Being checked" : "Waits for its check"] as const
      : t.running ? [2, "Being made"] as const
      : t.result || t.status === "in_progress" ? [2, t.queued ? "Next in line" : "Stopped"] as const
      : t.queued ? [1, planned ? "In the plan" : "Next in line"] as const : [0, "Not started"] as const;
    return [{ id: t.id, title: t.title, stage, state, agentId: t.assigneeAgentId, needsYou: asks || (t.status === "done" && !t.approved), approved: t.status === "done" && !!t.approved, text: t.result ?? t.description }];
  }).reverse().sort((a, b) => Number(b.needsYou) - Number(a.needsYou));
}

const PICTURES = /\b(photo\w*|pictures?|images?|films?|filming|videos?|reels?|shoot\w*|thumbnails?|storyboards?)\b/i;
/** Where in the studio the recorded work puts someone. Undefined means their place at the bench. */
export function studioSpot(agentId: string, work: DeskWork, inSession: boolean, tasks: BoardTask[], agents: OfficeAgent[]): StudioSpot | undefined {
  if (inSession) return "review";
  if (work.mode === "needs") return "shelf";
  const task = tasks.find((t) => t.running && taskDoer(tasks, t) === agentId);
  if (!task) return undefined;
  if (task.next === "check") return "review";
  if (task.assigneeAgentId === agentId && !task.parentId && agents.some((a) => a.managerId === agentId)) return "wall"; // a lead planning or closing a goal
  return PICTURES.test(task.title) ? "set" : undefined;
}
