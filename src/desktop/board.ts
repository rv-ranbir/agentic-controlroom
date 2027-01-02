import { randomUUID } from "node:crypto";
import { isQuestionLike } from "../orchestrator/needsInput.js";

export interface BoardComment { by: string; text: string; at: string }
export interface BoardTask {
  id: string;
  title: string;
  description: string;
  status: "todo" | "in_progress" | "done";
  assigneeAgentId?: string;
  createdBy: string; // "pm" | "sm" | "user" | an agent's own name — free text
  attachments?: string[]; // absolute file paths — evidence attached to the task
  createdAt: string;
  sourcePlanningMessageId?: string; // set when this task was promoted from a Planning Board message
  checkerAgentId?: string; // reviews the result before it counts as done; "" means no check
  running?: boolean; // an agent is working on it now
  note?: string; // where it stands, in plain words
  queued?: boolean; // the app may start its next step
  next?: "do" | "check" | "ask-lead"; // the next step; "do" when absent
  waiting?: "owner" | "team";
  planOk?: boolean; // on a goal: the owner approved handing out work
  parentId?: string;
  after?: string[]; // sibling tasks that must be done first
  comments?: BoardComment[];
  result?: string;
  fixes?: number;
  asked?: number;
  approved?: boolean; // the owner said yes to the finished result
  runs?: number; // on a goal: agent runs since the owner last sent it
}
export interface BoardAgent { id: string; name: string; managerId?: string; checkerId?: string; worktreePath?: string }
export interface BoardHost {
  load(projectId: string): BoardTask[];
  save(projectId: string, tasks: BoardTask[]): void;
  agents(projectId: string): BoardAgent[];
  busy(projectId: string): boolean;
  run(projectId: string, agentId: string, prompt: string, task: BoardTask): Promise<{ reply?: string; error?: string }>;
  cancel(projectId: string, agentId: string): void;
  notify(projectId: string, text: string): void;
}

export const LIMITS = { tasks: 20, depth: 3, runs: 40, fixes: 2, asks: 2 };
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n[cut: the rest is not shown]` : text);
const text = (value: unknown, name: string, max: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${name} must be text of 1 to ${max} characters`);
  return value.trim();
};

export const checkPassed = (reply: string): boolean => /^[\s*#_`]*PASS\b/i.test(reply) || /STATUS:\s*APPROVED[\s*_`]*$/i.test(reply);

/** Reports, and teammates with the same lead. Agents without a lead are heads, or a team with no relations yet. */
export const mayAssign = (from: BoardAgent, to: BoardAgent): boolean => from.id !== to.id && (to.managerId === from.id || to.managerId === from.managerId);

export const BOARD_TOOLS = [
  { name: "board_list", description: "See the project's task board, and which teammates you may give work to.", arguments: {} },
  { name: "board_read", description: "Read one task in full, with its comments and result.", arguments: { taskId: "task id" } },
  { name: "board_create", description: "Create tasks for teammates. Put all of them in one call.", arguments: { tasks: [{ title: "string <=200", description: "what to do, the files to use, and what done looks like, <=6000", assignee: "teammate id or name", after: "optional list: titles of earlier tasks in this call, or ids of tasks you handed out before, that must be done first" }] } },
  { name: "board_comment", description: "Leave a note on a task for whoever works on it next.", arguments: { taskId: "task id", text: "string <=4000" } },
];

export function createBoard(host: BoardHost) {
  const current = new Map<string, { taskId: string; step: string }>(); // project:agent -> the task it is running
  const root = (tasks: BoardTask[], t: BoardTask): BoardTask => {
    for (let p; (p = tasks.find((x) => x.id === t.parentId)); ) t = p;
    return t;
  };
  const depth = (tasks: BoardTask[], t: BoardTask): number => {
    const parent = tasks.find((x) => x.id === t.parentId);
    return parent ? depth(tasks, parent) + 1 : 0;
  };
  const children = (tasks: BoardTask[], id: string) => tasks.filter((t) => t.parentId === id);
  const subtree = (tasks: BoardTask[], t: BoardTask): BoardTask[] => [t, ...children(tasks, t.id).flatMap((c) => subtree(tasks, c))];
  const comment = (t: BoardTask, by: string, body: string) => { t.comments = [...(t.comments ?? []), { by, text: clip(body, 4000), at: new Date().toISOString() }].slice(-50); };
  const edit = <T>(projectId: string, id: string, change: (t: BoardTask, tasks: BoardTask[]) => T): T => {
    const tasks = host.load(projectId);
    const t = tasks.find((x) => x.id === id);
    if (!t) throw new Error("Task not found");
    const result = change(t, tasks);
    host.save(projectId, tasks);
    return result;
  };

  function ready(tasks: BoardTask[], t: BoardTask): boolean {
    if (!t.queued || t.running || t.status === "done" || t.waiting === "owner") return false;
    if (t.waiting === "team") return children(tasks, t.id).every((c) => c.status === "done");
    const top = root(tasks, t);
    return (top === t || !!top.planOk) && (t.after ?? []).every((id) => (tasks.find((x) => x.id === id)?.status ?? "done") === "done");
  }

  function workPrompt(projectId: string, tasks: BoardTask[], t: BoardTask): string {
    const agents = host.agents(projectId);
    const me = agents.find((a) => a.id === t.assigneeAgentId)!;
    const name = (id?: string) => agents.find((a) => a.id === id)?.name ?? "someone";
    const goal = root(tasks, t);
    const mine = children(tasks, t.id);
    const canHandOut = depth(tasks, t) < LIMITS.depth - 1 && agents.some((a) => mayAssign(me, a));
    const before = (t.after ?? []).map((id) => tasks.find((x) => x.id === id)).filter((x): x is BoardTask => !!x);
    const results = (list: BoardTask[]) => list.map((x) => `- "${x.title}" by ${name(x.assigneeAgentId)} (${x.status}): ${clip(x.result ?? "no result yet", Math.floor(20000 / list.length))}`).join("\n");
    return [
      `[Task] ${t.title}`, t.description,
      goal !== t && `This is part of the goal "${goal.title}":\n${clip(goal.description, 3000)}`,
      before.length > 0 && `Results you build on:\n${results(before)}`,
      t.result && mine.length === 0 && `Your earlier result:\n${clip(t.result, 8000)}`,
      mine.length > 0 && `Tasks you already handed out:\n${results(mine)}`,
      t.comments?.length && `Comments, newest last:\n${clip(t.comments.slice(-10).map((c) => `- ${c.by}: ${c.text}`).join("\n"), 12000)}`,
      "How to work:",
      mine.length > 0
        ? "- The owner approved the plan and the app ran these tasks. Check these results against the task. If something is missing, create more tasks with board_create. Otherwise finish with a short summary of what was made, where it is, and what is still uncertain."
        : canHandOut && goal === t && !t.planOk
          ? "- You lead this. Plan first: split it into the fewest useful tasks for your teammates with board_create, in one call, using `after` for the order. The owner approves the plan before anyone starts, so then stop and summarise the plan. If it is small enough for you alone, just do it."
          : canHandOut && "- Do it yourself. Only hand out a part with board_create when a teammate is clearly better placed.",
      "- Teammates see only your final reply and the project's files, so give the full result or name the files.",
      "- If you cannot continue without a decision, end with that one question. Otherwise do not end with a question.",
      "- Never publish, send, spend money or contact anyone. Leave those as drafts for the owner.",
    ].filter(Boolean).join("\n\n");
  }

  function problem(projectId: string, t: BoardTask): string | undefined {
    const agents = host.agents(projectId);
    const agent = agents.find((a) => a.id === t.assigneeAgentId);
    if (!agent) return "Pick an assignee first";
    if (!t.checkerAgentId || t.checkerAgentId === agent.id) return undefined;
    const checker = agents.find((a) => a.id === t.checkerAgentId);
    if (!checker) return "The agent chosen to check this task was removed. Choose another.";
    if (checker.worktreePath !== agent.worktreePath) return `${checker.name} works in a different copy of the project, so it cannot see ${agent.name}'s files. Choose another checker, or "No one".`;
    return undefined;
  }

  async function step(projectId: string, id: string): Promise<void> {
    const tasks = host.load(projectId);
    const t = tasks.find((x) => x.id === id)!;
    const agents = host.agents(projectId);
    const lead = agents.find((a) => a.id === tasks.find((x) => x.id === t.parentId)?.assigneeAgentId);
    const kind = t.next ?? "do";
    const actor = kind === "check" ? agents.find((a) => a.id === t.checkerAgentId) : kind === "ask-lead" ? lead : agents.find((a) => a.id === t.assigneeAgentId);
    const goal = root(tasks, t);
    const wrong = problem(projectId, t) ?? (actor ? undefined : "The agent for this step is no longer in the team.");
    if (wrong || (goal.runs ?? 0) >= LIMITS.runs) {
      const note = wrong ? `Stopped: ${wrong}` : `Paused after ${LIMITS.runs} agent runs. Press send to allow ${LIMITS.runs} more.`;
      edit(projectId, id, (x, all) => { (wrong ? x : root(all, x)).note = note; for (const s of wrong ? [x] : subtree(all, root(all, x))) s.queued = false; });
      host.notify(projectId, `${t.title}: ${note}`);
      return;
    }
    const prompt = kind === "do" ? workPrompt(projectId, tasks, t)
      : kind === "check" ? `Check this work. Do not redo it or change files.\n\n[Task] ${t.title}\n\n${t.description}\n\nResult to check:\n${clip(t.result ?? "", 12000)}\n\nCompare it with its sources, the project's files and the task. Start your reply with PASS or CHANGES NEEDED, then list each problem with its evidence, and anything you could not check. Say CHANGES NEEDED only for a problem that matters: something false or misleading, unsafe, broken, or a clear part of the task that is missing. With only small remarks, say PASS and list them as notes.${t.fixes ? " This was already sent back once: check whether the earlier problems are fixed, and add a new one only if it is serious." : ""} If you have a different closing format, still start with one of those.`
      : `${agents.find((a) => a.id === t.assigneeAgentId)?.name} is working on "${t.title}" for you and is stuck:\n\n${clip(t.result ?? "", 8000)}\n\nThe goal is "${goal.title}":\n${clip(goal.description, 3000)}\n\nAnswer so they can continue. If only the owner can decide, end your reply with the question for the owner.`;
    edit(projectId, id, (x, all) => { Object.assign(x, { running: true, status: "in_progress", waiting: undefined, note: undefined }); const g = root(all, x); g.runs = (g.runs ?? 0) + 1; });
    const key = `${projectId}:${actor!.id}`;
    current.set(key, { taskId: id, step: kind });
    let out: { reply?: string; error?: string };
    try { out = await host.run(projectId, actor!.id, prompt, t); }
    catch (err) { out = { error: err instanceof Error ? err.message : String(err) }; }
    finally { current.delete(key); }

    let tell = "";
    try {
      edit(projectId, id, (x, all) => {
        x.running = false;
        const owner = (note: string) => { x.waiting = "owner"; x.note = note; tell = `${x.title}: ${note}`; };
        const finish = (note: string) => { x.status = "done"; x.next = undefined; x.queued = false; x.note = note; if (!x.parentId) tell = `Finished: ${x.title}`; };
        if (out.reply === undefined) {
          const paused = !x.queued;
          x.queued = false;
          x.status = "todo";
          x.note = paused ? "Paused" : clip(`Stopped: ${out.error}`, 300);
          if (!paused) tell = `${x.title}: ${x.note}`;
          return;
        }
        const reply = out.reply, asks = isQuestionLike(reply);
        if (kind === "do") {
          x.result = clip(reply, 12000);
          const open = children(all, x.id).filter((c) => c.status !== "done");
          if (open.length) {
            if (root(all, x) === x && !x.planOk) owner(`Plan ready: ${open.length} task${open.length === 1 ? "" : "s"}. Approve it to start.`);
            else x.waiting = "team";
          } else if (asks) {
            if (lead && lead.id !== x.assigneeAgentId && (x.asked ?? 0) < LIMITS.asks) { x.next = "ask-lead"; x.note = `Asking ${lead.name}`; }
            else owner(`${actor!.name} is waiting for your answer`);
          } else if (x.checkerAgentId && x.checkerAgentId !== x.assigneeAgentId) { x.next = "check"; x.note = "Waiting for the check"; }
          else finish(children(all, x.id).length ? "Finished by the team" : "Finished without a check");
        } else if (kind === "check") {
          comment(x, actor!.name, reply);
          if (checkPassed(reply)) finish(`Checked by ${actor!.name}: passed`);
          else {
            x.next = "do";
            if ((x.fixes ?? 0) >= LIMITS.fixes) owner(`${actor!.name} still finds problems after ${LIMITS.fixes} fixes. Tell the agent what to do, or move it to Done.`);
            else { x.fixes = (x.fixes ?? 0) + 1; x.note = `${actor!.name} found problems. Fixing.`; }
          }
        } else {
          comment(x, actor!.name, reply);
          x.asked = (x.asked ?? 0) + 1;
          x.next = "do";
          if (asks) owner(`${actor!.name} needs your decision`);
        }
      });
    } catch (err) {
      if (!host.load(projectId).some((x) => x.id === id)) return; // the owner removed the task while it ran
      throw err;
    }
    if (tell) host.notify(projectId, tell);
  }

  const stepping = new Set<string>();
  /** Run ready steps one at a time until nothing is ready. */
  // ponytail: one agent at a time per project, since they share its files; worktree per agent plus a merge step if this gets slow
  async function tick(projectId: string): Promise<void> {
    if (stepping.has(projectId)) return;
    stepping.add(projectId);
    try {
      while (!host.busy(projectId)) {
        const tasks = host.load(projectId);
        const list = tasks.filter((t) => ready(tasks, t));
        const t = list.find((x) => x.next && x.next !== "do") ?? list[0];
        if (!t) return;
        await step(projectId, t.id);
      }
    } finally { stepping.delete(projectId); }
  }

  function create(projectId: string, agent: BoardAgent, input: unknown): unknown {
    if (!Array.isArray(input) || !input.length || input.length > LIMITS.tasks) throw new Error(`tasks must be a list of 1 to ${LIMITS.tasks}`);
    const running = current.get(`${projectId}:${agent.id}`);
    if (running && running.step !== "do") throw new Error("You are checking or answering. Put it in your reply instead of creating tasks.");
    const tasks = host.load(projectId), agents = host.agents(projectId);
    const parent = running && tasks.find((t) => t.id === running.taskId);
    if (parent && depth(tasks, parent) >= LIMITS.depth - 1) throw new Error("This work is already split three levels deep. Do it yourself.");
    if (parent && subtree(tasks, root(tasks, parent)).length - 1 + input.length > LIMITS.tasks) throw new Error(`One goal can have at most ${LIMITS.tasks} tasks.`);
    const siblings = parent ? children(tasks, parent.id) : [];
    const made: BoardTask[] = [];
    for (const raw of input as Record<string, unknown>[]) {
      const title = text(raw?.title, "title", 200), want = text(raw.assignee, "assignee", 200);
      const to = agents.find((a) => a.id === want) ?? agents.find((a) => a.name.toLowerCase() === want.toLowerCase());
      if (!to || !mayAssign(agent, to)) throw new Error(`You cannot give work to "${want}". You can give it to: ${agents.filter((a) => mayAssign(agent, a)).map((a) => a.name).join(", ") || "no one"}.`);
      const after = (Array.isArray(raw.after) ? raw.after : raw.after ? [raw.after] : []).map((ref) => {
        const found = [...made, ...siblings].find((t) => t.id === ref || t.title === ref);
        if (!found) throw new Error(`"after" names an unknown task: ${String(ref).slice(0, 200)}. List earlier tasks first.`);
        return found.id;
      });
      made.push({
        id: randomUUID(), title, description: text(raw.description, "description", 6000), status: "todo", createdBy: agent.name, createdAt: new Date().toISOString(),
        assigneeAgentId: to.id, checkerAgentId: to.checkerId ?? "", after, parentId: parent?.id, queued: !!parent?.queued,
      });
    }
    host.save(projectId, [...tasks, ...made]);
    return { created: made.map((t) => ({ id: t.id, title: t.title })), note: parent ? (root(tasks, parent).planOk ? "The app starts them in order. Finish your reply; you will get the results." : "They start after the owner approves the plan. Finish your reply with a summary of the plan.") : "They wait in To do until the owner sends them." };
  }

  return {
    tick,
    /** Run a board tool for an agent. Mistakes come back as text it can correct. */
    tool(projectId: string, agentId: string, name: string, args: Record<string, unknown>): unknown {
      try {
        const agents = host.agents(projectId), agent = agents.find((a) => a.id === agentId);
        if (!agent) throw new Error("You are not in this project's team.");
        if (name === "board_create") return create(projectId, agent, args.tasks);
        if (name === "board_comment") return edit(projectId, text(args.taskId, "taskId", 100), (t) => { comment(t, agent.name, text(args.text, "text", 4000)); return { ok: true }; });
        const tasks = host.load(projectId);
        const who = (id?: string) => agents.find((a) => a.id === id)?.name;
        const brief = (t: BoardTask) => ({ id: t.id, title: t.title, status: t.status, assignee: who(t.assigneeAgentId), parentId: t.parentId, after: t.after, note: t.note });
        if (name === "board_read") {
          const t = tasks.find((x) => x.id === args.taskId);
          if (!t) throw new Error("Task not found");
          return { ...brief(t), description: t.description, comments: t.comments ?? [], result: t.result };
        }
        if (name === "board_list") return { you: agent.name, yourLead: who(agent.managerId), canGiveWorkTo: agents.filter((a) => mayAssign(agent, a)).map((a) => ({ id: a.id, name: a.name })), tasks: tasks.slice(-60).map(brief) };
        throw new Error("Unknown board tool");
      } catch (err) { return { error: err instanceof Error ? err.message : String(err) }; }
    },
    /** The owner starts, resumes or repeats a task and everything under it. `change` says what should be different this time. */
    send(projectId: string, id: string, change = ""): void {
      edit(projectId, id, (t, tasks) => {
        if (t.running) throw new Error("This task is already running.");
        if (t.waiting === "owner") throw new Error("This task is waiting for your answer.");
        const wrong = problem(projectId, t);
        if (wrong) throw new Error(wrong);
        const goal = root(tasks, t);
        if (goal !== t && !goal.planOk) throw new Error("Approve the plan first.");
        if (t.status === "done") Object.assign(t, { status: "todo", next: undefined, fixes: 0, asked: 0, approved: undefined });
        if (change.trim()) comment(t, "Owner", change.trim());
        goal.runs = 0;
        for (const x of subtree(tasks, t)) if (x.status !== "done" && !x.running) { x.queued = true; if (!x.waiting) x.note = "In line"; }
      });
      void tick(projectId).catch(() => {});
    },
    /** The owner's answer, or approval of a plan when no text is needed. */
    answer(projectId: string, id: string, body: string, approve: boolean): void {
      edit(projectId, id, (t, tasks) => {
        if (t.waiting !== "owner") throw new Error("This task is not waiting for you.");
        if (approve && (t.parentId || !children(tasks, t.id).length)) throw new Error("There is no plan to approve.");
        if (body.trim()) comment(t, "Owner", body.trim());
        else if (!approve) throw new Error("Write an answer first.");
        t.note = undefined;
        t.waiting = undefined;
        t.queued = true;
        root(tasks, t).runs = 0;
        if (approve) { t.planOk = true; t.waiting = "team"; for (const x of subtree(tasks, t)) if (x.status !== "done") x.queued = true; }
        else if (!t.planOk && !t.parentId && children(tasks, t.id).length) {
          // the plan is being redone: drop the unapproved tasks so the lead starts clean
          const drop = new Set(subtree(tasks, t).slice(1));
          for (let i = tasks.length - 1; i >= 0; i--) if (drop.has(tasks[i])) tasks.splice(i, 1);
        } else { t.fixes = 0; t.asked = 0; }
      });
      void tick(projectId).catch(() => {});
    },
    pause(projectId: string, id: string): void {
      const stop = edit(projectId, id, (t, tasks) => {
        const all = subtree(tasks, t).filter((x) => x.status !== "done");
        for (const x of all) { x.queued = false; if (!x.running && !x.waiting) x.note = "Paused"; }
        return all.filter((x) => x.running).map((x) => x.id);
      });
      for (const [key, run] of current) if (key.startsWith(`${projectId}:`) && stop.includes(run.taskId)) host.cancel(projectId, key.slice(projectId.length + 1));
    },
    remove(projectId: string, id: string): void {
      const tasks = host.load(projectId), t = tasks.find((x) => x.id === id);
      if (!t) return;
      const drop = new Set(subtree(tasks, t));
      if ([...drop].some((x) => x.running)) throw new Error("An agent is working on this. Pause it first.");
      host.save(projectId, tasks.filter((x) => !drop.has(x)));
    },
    /** After a restart nothing continues, or spends usage, until the owner sends it. */
    recover(projectId: string): void {
      const tasks = host.load(projectId);
      if (!tasks.some((t) => t.running || t.queued)) return;
      for (const t of tasks) {
        if (t.running) Object.assign(t, { running: false, status: "todo", note: "Stopped: the app closed before it finished" });
        else if (t.queued && !t.waiting) t.note = "Paused: the app was closed";
        t.queued = false;
      }
      host.save(projectId, tasks);
    },
  };
}
