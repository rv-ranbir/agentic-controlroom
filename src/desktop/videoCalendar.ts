import { randomUUID } from "node:crypto";
import type { BoardTask } from "./board.js";
import { cleanShow, dateKey, slotDates, type Video, type VideoPlan, type VideoPlanning, type VideoShow } from "./videoDates.js";

export interface VideoTeam { lead: string; writer: string; visual: string; checker: string }
export interface CalendarHost {
  load(projectId: string): VideoPlan;
  save(projectId: string, plan: VideoPlan): void;
  tasks(projectId: string): BoardTask[];
  addTasks(projectId: string, tasks: BoardTask[]): void;
  removeTask(projectId: string, id: string): void; // throws while an agent works on it
  start(projectId: string): void; // lets the board pick up queued tasks
  team(projectId: string): VideoTeam; // adds the media team when it is missing
}

const IDEA_TOOL = {
  name: "board_video_ideas",
  description: "Put your video ideas on the video calendar. Send all of them in one call.",
  arguments: { ideas: [{ slot: "slot id from the task", title: "string <=120", hook: "the first words the viewer hears, <=300", idea: "what the video shows, what the viewer learns, and why it is worth making, <=2000", format: "a few words, such as story, myth and fact, comparison, <=60", sources: "optional list of page addresses you opened" }] },
};

const line = (value: unknown, name: string, max: number): string => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new Error(`${name} must be text of 1 to ${max} characters`);
  return value.trim();
};
const brief = (show: VideoShow) => [
  `Topic: ${show.topic}`, `Audience: ${show.audience}`, `Language: ${show.language}`, `Length: about ${show.seconds} seconds, vertical`,
  show.look && `Look and tone: ${show.look}`, `Shown on: ${show.platforms.join(", ")}`,
].filter(Boolean).join("\n");
const day = (v: Video) => `${new Date(`${v.date}T12:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}, ${v.time}`;

export function createCalendar(host: CalendarHost) {
  const planTask = (projectId: string, plan: VideoPlan) => host.tasks(projectId).find((t) => t.id === plan.planTaskId && t.status !== "done");
  const active = (t?: BoardTask) => !!t && (!!t.running || (!!t.queued && t.waiting !== "owner"));
  const task = (part: Partial<BoardTask> & Pick<BoardTask, "title" | "description" | "assigneeAgentId">): BoardTask =>
    ({ id: randomUUID(), status: "todo", createdBy: "Video calendar", createdAt: new Date().toISOString(), checkerAgentId: "", queued: true, planOk: true, ...part });
  const pick = (plan: VideoPlan, id: string) => {
    const video = plan.videos.find((v) => v.id === id);
    if (!video) throw new Error("This video is no longer on the calendar.");
    return video;
  };

  /** Ask the producer for ideas for every empty day. */
  function fill(projectId: string, plan: VideoPlan): void {
    const empty = plan.videos.filter((v) => v.status === "empty"), old = planTask(projectId, plan);
    if (!empty.length) throw new Error("Every planned day already has an idea.");
    if (!plan.show) throw new Error("Describe your videos first.");
    if (active(old)) throw new Error("The producer is already working on ideas.");
    const { lead } = host.team(projectId);
    if (old) host.removeTask(projectId, old.id);
    const used = plan.videos.filter((v) => v.title).slice(-60).map((v) => `- ${v.title}`);
    const ask = task({
      title: `Video ideas for ${empty.length} day${empty.length === 1 ? "" : "s"}`, assigneeAgentId: lead,
      description: [
        `Find one idea for each empty day on the video calendar.\n\n${brief(plan.show)}`,
        `Empty days:\n${empty.map((v) => `- slot ${v.id}: ${day(v)}${v.note ? `. The owner said: ${v.note}` : ""}`).join("\n")}`,
        used.length > 0 && `Already used or planned, do not repeat:\n${used.join("\n")}`,
        plan.show.learnFrom && `Accounts to learn from: ${plan.show.learnFrom}\nFind which of their recent videos did far better than their usual, and what the opening and subject had in common. Use the reason, not the video. If you cannot open an account or see its numbers, say so in your reply. Never guess numbers.`,
        "Look at what this audience asks and watches now. Each video needs its own point, and neighbouring days should differ in subject and format: videos that look made from one template lose viewers and payment on YouTube.\nMake no claim you could not show a source for. Do not copy another creator's idea.\nPut all ideas on the calendar with one board_video_ideas call. Do not write scripts and do not create tasks. Then reply in one or two sentences, without repeating the ideas.",
      ].filter(Boolean).join("\n\n"),
    });
    plan.planTaskId = ask.id;
    host.addTasks(projectId, [ask]);
    host.save(projectId, plan);
    host.start(projectId);
  }

  return {
    read(projectId: string): VideoPlan & { planning?: VideoPlanning } {
      const plan = host.load(projectId), t = host.tasks(projectId).find((x) => x.id === plan.planTaskId);
      if (!t || !plan.videos.some((v) => v.status === "empty")) return plan;
      if (t.status === "done") return { ...plan, planning: { state: "short", note: t.result?.slice(0, 400) } };
      return { ...plan, planning: { state: active(t) ? "working" : t.waiting === "owner" ? "you" : "stopped", note: t.note?.replace(/^Stopped: /, "") } };
    },
    setShow(projectId: string, input: unknown): void {
      host.save(projectId, { ...host.load(projectId), show: cleanShow(input) });
    },
    /** Add the posting days in this period and ask the producer for ideas. */
    plan(projectId: string, from: string, days: number, now = new Date()): void {
      const plan = host.load(projectId);
      if (!plan.show) throw new Error("Describe your videos first.");
      if (active(planTask(projectId, plan))) throw new Error("The producer is already working on ideas.");
      const show = plan.show, dates = slotDates(show, from, days, now).filter((d) => !plan.videos.some((v) => v.date === d));
      if (!dates.length && !plan.videos.some((v) => v.status === "empty")) throw new Error("There are no free posting days in this period.");
      plan.videos.push(...dates.map((date): Video => ({ id: randomUUID().slice(0, 8), date, time: show.time, status: "empty" })));
      plan.videos.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      host.save(projectId, plan);
      fill(projectId, plan);
    },
    fill: (projectId: string) => fill(projectId, host.load(projectId)),
    /** The owner's own idea, wording or date. Once the team has started, only the date can move. */
    edit(projectId: string, id: string, input: Partial<Video>, now = new Date()): void {
      const plan = host.load(projectId), v = pick(plan, id);
      if (!/^\d{4}-\d\d-\d\d$/.test(input.date ?? "") || dateKey(new Date(`${input.date}T12:00`)) !== input.date) throw new Error("Choose a date.");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time ?? "")) throw new Error("Choose a time.");
      if ((input.date !== v.date || input.time !== v.time) && new Date(`${input.date}T${input.time}`) <= now) throw new Error("That time has passed.");
      if (v.status !== "approved") {
        const words = { title: line(input.title, "The title", 120), hook: line(input.hook, "The opening line", 300), idea: line(input.idea, "The idea", 2000) };
        Object.assign(v, words, { status: "idea", note: undefined });
      }
      Object.assign(v, { date: input.date, time: input.time });
      plan.videos.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      host.save(projectId, plan);
    },
    /** Drop an idea and ask for another one for the same day. */
    another(projectId: string, id: string, note: string): void {
      const plan = host.load(projectId), v = pick(plan, id);
      if (v.status !== "idea") throw new Error("Only an idea that is not approved can be replaced.");
      if (active(planTask(projectId, plan))) throw new Error("The producer is already working on ideas.");
      const why = note.trim().slice(0, 500);
      Object.assign(v, { status: "empty", note: `not "${v.title}"${why ? `. ${why}` : ""}`, title: undefined, hook: undefined, idea: undefined, format: undefined, sources: undefined });
      fill(projectId, plan);
    },
    /** The owner's yes: each video becomes a goal with a script and a storyboard, made one after another. */
    approve(projectId: string, ids: string[]): void {
      const plan = host.load(projectId), show = plan.show, tasks = host.tasks(projectId);
      if (!show) throw new Error("Describe your videos first.");
      const chosen = plan.videos.filter((v) => ids.includes(v.id) && (v.status === "idea" || (v.status === "approved" && !tasks.some((t) => t.id === v.goalId))));
      if (!chosen.length) throw new Error("There is no idea to approve.");
      const team = host.team(projectId), made: BoardTask[] = [];
      for (const v of chosen) {
        const slug = v.title!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");
        const folder = `videos/${v.date}-${slug || "video"}-${v.id}`;
        const about = `${brief(show)}\n\nTitle: ${v.title}\nOpening line: ${v.hook}\nIdea: ${v.idea}${v.format ? `\nFormat: ${v.format}` : ""}${v.sources?.length ? `\nSources found so far:\n${v.sources.map((s) => `- ${s}`).join("\n")}` : ""}`;
        const goal = task({ title: `Video: ${v.title}`, description: `Script and storyboard for the video planned for ${day(v)}. Files go in ${folder}.\n\n${about}`, assigneeAgentId: team.lead, status: "in_progress", waiting: "team" });
        const script = task({
          title: `Script: ${v.title}`, assigneeAgentId: team.writer, checkerAgentId: team.checker, parentId: goal.id,
          description: `Write the spoken script in ${folder}/script.md.\n\n${about}\n\n- About ${Math.round(show.seconds * 2.5)} words (10 more or fewer is fine), spoken in ${show.language}, in short sentences people say aloud.\n- Open with the strongest moment or question. No greeting and no title card.\n- Each part turns or follows from the one before, not just "and then". The words "but" and "therefore" need not be spoken. Answer the opening question at the end.\n- List a source under the script for every fact. A reliable page anyone can open is enough when a standard or paper is behind a paywall.\n- If the title, opening line or idea above turns out to be wrong, correct it with the smallest change that makes it true, and say in your reply what you changed and why.\n- Add the post text: title, description and up to 5 hashtags.\n- Reply with a short summary and the file name, not the script.`,
        });
        const board = task({
          title: `Storyboard: ${v.title}`, assigneeAgentId: team.visual, checkerAgentId: team.checker, parentId: goal.id, after: [script.id],
          description: `Turn ${folder}/script.md into ${folder}/storyboard.md: a table with one row for each shot.\n\n${about}\n\n- Columns: seconds, spoken words, what is seen, shot size, what moves, how the shot starts and ends, words on screen (at most 3).\n- One main action for each shot. Move the camera only when the move shows something new, and say why.\n- Keep one place or one character through the whole video, with the same light and direction, and change something in every shot.\n- The first 2 seconds hold the strongest picture. Someone with the sound off must be able to follow it.\n- Only pictures that can be drawn, or that the owner has the rights to.\n- Reply with a short summary and the file name.`,
        });
        made.push(goal, script, board);
        Object.assign(v, { status: "approved", goalId: goal.id });
      }
      host.addTasks(projectId, made);
      host.save(projectId, plan);
      host.start(projectId);
    },
    /** Take a video off the calendar, with its unfinished or finished tasks. Files stay. */
    remove(projectId: string, id: string): void {
      const plan = host.load(projectId), v = pick(plan, id);
      if (v.status === "empty" && active(planTask(projectId, plan))) throw new Error("The producer is working on this day. Wait until the ideas are in.");
      if (v.goalId) host.removeTask(projectId, v.goalId);
      host.save(projectId, { ...plan, videos: plan.videos.filter((x) => x !== v) });
    },
    /** Only the agent asked for ideas gets the tool, and only while it is asked. */
    tools: (projectId: string, agentId: string): unknown[] => (planTask(projectId, host.load(projectId))?.assigneeAgentId === agentId ? [IDEA_TOOL] : []),
    /** Ideas from the producer. They can fill empty days only, never change what the owner saw. */
    tool(projectId: string, agentId: string, args: Record<string, unknown>): unknown {
      try {
        const plan = host.load(projectId);
        if (planTask(projectId, plan)?.assigneeAgentId !== agentId) throw new Error("You were not asked for video ideas.");
        if (!Array.isArray(args.ideas) || !args.ideas.length) throw new Error("ideas must be a list");
        const seen = new Set(plan.videos.map((v) => v.title?.toLowerCase()));
        for (const raw of args.ideas as Record<string, unknown>[]) {
          const v = plan.videos.find((x) => x.id === raw?.slot && x.status === "empty");
          if (!v) throw new Error(`"${String(raw?.slot).slice(0, 40)}" is not an empty slot. Empty slots: ${plan.videos.filter((x) => x.status === "empty").map((x) => x.id).join(", ") || "none"}.`);
          const title = line(raw.title, "title", 120);
          if (seen.has(title.toLowerCase())) throw new Error(`"${title}" is already on the calendar. Find another idea.`);
          seen.add(title.toLowerCase());
          const sources = (Array.isArray(raw.sources) ? raw.sources : []).filter((s): s is string => typeof s === "string" && /^https?:\/\/\S{1,500}$/.test(s)).slice(0, 8);
          Object.assign(v, { title, hook: line(raw.hook, "hook", 300), idea: line(raw.idea, "idea", 2000), format: raw.format ? line(raw.format, "format", 60) : undefined, sources, status: "idea", note: undefined });
        }
        host.save(projectId, plan); // nothing is saved when one idea is wrong
        const left = plan.videos.filter((v) => v.status === "empty").map((v) => v.id);
        return { saved: args.ideas.length, stillEmpty: left };
      } catch (err) { return { error: err instanceof Error ? err.message : String(err) }; }
    },
  };
}
