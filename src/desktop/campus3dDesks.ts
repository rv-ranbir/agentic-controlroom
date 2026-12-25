import type { BoardTask } from "./board.js";

export type DeskMode = "asks" | "needs" | "working" | "done" | "idle";
export interface DeskWork { mode: DeskMode; label: string; title: string }
export interface OfficeAgent { id: string; name: string; roleId?: string; managerId?: string }
export interface DeskTeam { id: string; name: string; agentIds: string[] }

/** Whoever has the task in hand for its current step. */
export const taskDoer = (tasks: BoardTask[], t: BoardTask): string | undefined =>
  t.next === "check" ? t.checkerAgentId : t.next === "ask-lead" ? tasks.find((x) => x.id === t.parentId)?.assigneeAgentId : t.assigneeAgentId;

/** What an agent's screen and posture show. Only recorded facts: nothing here guesses at progress. */
export function deskWork(agentId: string, state: string | undefined, tasks: BoardTask[], asking: ReadonlySet<string>): DeskWork {
  const running = tasks.find((t) => t.running && taskDoer(tasks, t) === agentId);
  if (asking.has(agentId)) return { mode: "asks", label: "Needs permission", title: running?.title ?? "Asks to run a step" };
  if (running) return { mode: "working", label: running.next === "check" ? "Checking" : "Working", title: running.title };
  if (state === "working") return { mode: "working", label: "Working", title: "Answering a message" };
  const waiting = tasks.find((t) => t.waiting === "owner" && t.status !== "done" && t.assigneeAgentId === agentId);
  if (waiting) return { mode: "needs", label: "Needs your answer", title: waiting.title };
  if (state === "needs") return { mode: "needs", label: "Needs your answer", title: "Asked you a question" };
  if (state === "done") return { mode: "done", label: "Finished", title: tasks.filter((t) => t.status === "done" && t.assigneeAgentId === agentId).at(-1)?.title ?? "Replied to you" };
  return { mode: "idle", label: "Free", title: "" };
}

const TEAM_NAMES: Record<string, string> = { lead: "Software", "marketing-lead": "Marketing", "legal-lead": "Legal", "hr-lead": "HR", "media-producer": "Media" };

/** Groups agents under the person at the top of their reporting line. Agents without relations share one area. */
export function deskTeams(agents: OfficeAgent[]): DeskTeam[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const head = (a: OfficeAgent): OfficeAgent => {
    const seen = new Set([a.id]);
    for (let up = byId.get(a.managerId ?? ""); up && !seen.has(up.id); up = byId.get(up.managerId ?? "")) { seen.add(up.id); a = up; }
    return a;
  };
  const groups = new Map<string, OfficeAgent[]>();
  for (const a of agents) groups.set(head(a).id, [...(groups.get(head(a).id) ?? []), a]);
  const teams: DeskTeam[] = [], alone: string[] = [];
  for (const [id, members] of groups) {
    if (members.length === 1) { alone.push(id); continue; }
    const top = byId.get(id)!;
    teams.push({ id, name: TEAM_NAMES[top.roleId ?? top.id] ?? `${top.name}'s team`, agentIds: [id, ...members.filter((m) => m.id !== id).map((m) => m.id)] });
  }
  if (alone.length) teams.push({ id: "open", name: teams.length ? "Everyone else" : "Team", agentIds: alone });
  return teams;
}

/** One floor holds `size` desks; a team that crosses the edge continues on the next floor. */
export function deskPage(teams: DeskTeam[], page: number, size = 12): DeskTeam[] {
  let index = 0;
  return teams
    .map((t) => ({ ...t, agentIds: t.agentIds.filter(() => { const on = Math.floor(index / size) === page; index++; return on; }) }))
    .filter((t) => t.agentIds.length);
}

/** Which clothes suit the job. */
export function jobStyle(agent: OfficeAgent): JobStyle {
  const job = `${agent.roleId ?? agent.id} ${agent.name}`.toLowerCase();
  if (/legal|lawyer|contract|compliance/.test(job)) return "legal";
  if (/\bqa\b|review|check|test|security|accessib/.test(job)) return "checker";
  if (/lead|manager|producer|\bpm\b|\bsm\b|founder|ceo/.test(job)) return "lead";
  if (/writ|draft|recruit|policy|locali|support|editor/.test(job)) return "writer";
  if (/market|social|growth|media|visual|design|content/.test(job)) return "creative";
  if (/\bdev|engineer|backend|frontend|fullstack|mobile|ops|sre|data|\bml\b|perform|playwright|architect/.test(job)) return "tech";
  return "general";
}

export type JobStyle = "lead" | "tech" | "checker" | "writer" | "legal" | "creative" | "general";
