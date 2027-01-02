import type { PendingStep } from "./approvals.js";
import type { BoardTask } from "./board.js";
import type { Video } from "./videoDates.js";

/** Something in one project that waits for the owner. */
export type NeedKind = "step" | "plan" | "question" | "chat" | "ideas" | "stopped" | "problem";
export interface Need {
  key: string;
  projectId: string;
  projectName: string;
  kind: NeedKind;
  title: string;
  note?: string;
  agentId?: string;
  agentName?: string;
  step?: PendingStep;
}
export interface NeedSources {
  project: { id: string; name: string; agents?: { id: string; name: string }[] };
  steps: PendingStep[];
  states: ReadonlyMap<string, string>; // live agent states
  tasks(): BoardTask[]; // may throw when the file cannot be read
  videos(): Video[];
  today: string; // YYYY-MM-DD
}

// an agent is held up by the first kinds; the last ones have already come to rest
const ORDER: NeedKind[] = ["step", "question", "chat", "plan", "ideas", "problem", "stopped"];
export const byUrgency = (a: Need, b: Need): number => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind);

/** Work that ended without the owner asking. A pause the owner pressed says only "Paused". */
const halted = (t: BoardTask): boolean => t.status !== "done" && !t.running && !t.queued && t.waiting !== "owner" && /^(Stopped|Paused(:| after))/.test(t.note ?? "");

export function needsOf({ project, steps, states, tasks, videos, today }: NeedSources): Need[] {
  const needs: Need[] = [];
  const nameOf = (id?: string) => project.agents?.find((a) => a.id === id)?.name;
  const add = (kind: NeedKind, id: string, rest: Omit<Need, "key" | "projectId" | "projectName" | "kind">) =>
    needs.push({ key: `${project.id}:${kind}:${id}`, projectId: project.id, projectName: project.name, kind, ...rest });
  // one unreadable file must not hide everything else that waits
  const part = (id: string, work: () => void) => {
    try { work(); } catch (err) { add("problem", id, { title: err instanceof Error ? err.message : String(err) }); }
  };

  for (const s of steps) add("step", s.id, { title: "Asks for permission", agentId: s.agentId, agentName: nameOf(s.agentId), step: s });
  for (const [id, state] of states) if (state === "needs" && nameOf(id)) add("chat", id, { title: "Asked you a question in the chat", agentId: id, agentName: nameOf(id) });

  part("board", () => {
    const all = tasks();
    const goalOf = (t: BoardTask): BoardTask => { const up = all.find((x) => x.id === t.parentId); return up ? goalOf(up) : t; };
    const goals = new Map<BoardTask, BoardTask[]>();
    for (const t of all) {
      const goal = goalOf(t);
      if (t.status !== "done" && t.waiting === "owner") {
        const plan = goal === t && !t.planOk && all.some((x) => x.parentId === t.id);
        add(plan ? "plan" : "question", t.id, { title: t.title, note: t.note, agentId: t.assigneeAgentId, agentName: nameOf(t.assigneeAgentId) });
      } else if (halted(t) && goal.status !== "done") goals.set(goal, [...(goals.get(goal) ?? []), t]);
    }
    // closing the app stops every task of a goal at once: that is one thing to look at
    for (const [goal, list] of goals) {
      const t = list.find((x) => x.note!.startsWith("Stopped")) ?? list[0];
      const why = t.note!.replace(/^(Stopped|Paused): /, "");
      add("stopped", goal.id, { title: goal.title, note: t === goal ? why : `${t.title}: ${why}` });
    }
  });
  part("videos", () => {
    const ideas = videos().filter((v) => v.status === "idea" && v.date >= today);
    if (ideas.length) add("ideas", "all", { title: ideas.length === 1 ? `Video idea: ${ideas[0].title}` : `${ideas.length} video ideas`, note: "No script is written until you approve." });
  });
  return needs.sort(byUrgency);
}
