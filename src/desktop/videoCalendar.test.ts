import { test } from "node:test";
import assert from "node:assert/strict";
import type { BoardTask } from "./board.js";
import { createCalendar } from "./videoCalendar.js";
import { slotDates, videoState, type VideoPlan } from "./videoDates.js";

const now = new Date("2026-12-28T10:00"); // a Monday
const show = { topic: "Space", audience: "Students", language: "English", look: "", learnFrom: "@spacefacts", seconds: 30, platforms: ["YouTube Shorts"], days: [1, 3, 5], time: "18:00" };
const idea = (slot: string, title: string) => ({ slot, title, hook: "Why?", idea: "Because.", sources: ["https://example.com/a", "javascript:x"] });
function setup() {
  let plan: VideoPlan = { videos: [] }, tasks: BoardTask[] = [], starts = 0;
  const calendar = createCalendar({
    load: () => structuredClone(plan), save: (_p, x) => { plan = structuredClone(x); }, tasks: () => tasks, addTasks: (_p, t) => { tasks = [...tasks, ...t]; },
    removeTask: (_p, id) => { if (tasks.find((t) => t.id === id)?.running) throw new Error("busy"); tasks = tasks.filter((t) => t.id !== id && t.parentId !== id); },
    start: () => { starts++; }, team: () => ({ lead: "lead", writer: "w", visual: "v", checker: "c" }),
  });
  calendar.setShow("p", show);
  return { calendar, plan: () => plan, tasks: () => tasks, starts: () => starts, finishIdeas: () => { tasks.find((t) => t.id === plan.planTaskId)!.status = "done"; } };
}

test("posting days follow the show, and passed times are left out", () => {
  assert.deepEqual(slotDates(show, "2026-12-28", 7, now), ["2026-12-28", "2026-12-30", "2027-01-01"]);
  assert.deepEqual(slotDates(show, "2026-12-28", 7, new Date("2026-12-28T18:00")), ["2026-12-30", "2027-01-01"]);
  assert.throws(() => slotDates(show, "2026-12-28", 400, now), /3, 7 or 14/);
});

test("ideas fill empty days only, and a bad call saves nothing", () => {
  const s = setup();
  s.calendar.plan("p", "2026-12-28", 7, now);
  const [a, b, c] = s.plan().videos.map((v) => v.id), call = (who: string, ideas: unknown[]) => s.calendar.tool("p", who, { ideas }) as { error?: string; stillEmpty?: string[] };
  assert.equal(s.starts(), 1);
  assert.match(s.tasks()[0].description, /learn from: @spacefacts/);
  assert.equal(s.calendar.tools("p", "lead").length, 1);
  assert.equal(s.calendar.tools("p", "w").length, 0);
  assert.match(call("w", [idea(a, "One")]).error!, /not asked/);
  assert.match(call("lead", [idea(a, "One"), idea("nope", "Two")]).error!, /not an empty slot/);
  assert.match(call("lead", [idea(a, "One"), idea(b, "one")]).error!, /already on the calendar/);
  assert.ok(s.plan().videos.every((v) => v.status === "empty"));
  assert.deepEqual(call("lead", [idea(a, "One"), idea(b, "Two")]).stillEmpty, [c]);
  assert.deepEqual(s.plan().videos[0].sources, ["https://example.com/a"]);
  assert.match(call("lead", [idea(a, "Changed")]).error!, /not an empty slot/);
  assert.throws(() => s.calendar.another("p", a, "funnier"), /already working/);
  s.finishIdeas();
  assert.equal(s.calendar.read("p").planning?.state, "short");
  assert.match(call("lead", [idea(c, "Late")]).error!, /not asked/);
  s.calendar.another("p", a, "funnier");
  assert.match(s.tasks().at(-1)!.description, /not "One"\. funnier/);
  assert.match(s.tasks().at(-1)!.description, /do not repeat:\n- Two/);
  assert.throws(() => s.calendar.plan("p", "2026-12-28", 7, now), /already working/);
});

test("nothing is written before the owner's yes, and each video gets its own goal", () => {
  const s = setup();
  s.calendar.plan("p", "2026-12-28", 7, now);
  const [a, b, c] = s.plan().videos.map((v) => v.id);
  s.calendar.tool("p", "lead", { ideas: [idea(a, "One"), idea(b, "Two")] });
  s.finishIdeas();
  assert.equal(s.tasks().length, 1);
  assert.throws(() => s.calendar.approve("p", [c]), /no idea to approve/);
  s.calendar.approve("p", [a, b, c]);
  assert.deepEqual(s.tasks().slice(1).map((t) => t.title), ["Video: One", "Script: One", "Storyboard: One", "Video: Two", "Script: Two", "Storyboard: Two"]);
  const [goal, script, board] = s.tasks().slice(1);
  assert.deepEqual([script.parentId, board.after, script.checkerAgentId, goal.waiting], [goal.id, [script.id], "c", "team"]);
  assert.throws(() => s.calendar.approve("p", [a]), /no idea to approve/, "approving twice makes nothing new");
  const at = { ...s.plan().videos[0], date: "2027-01-05", title: "Other" };
  s.calendar.edit("p", a, at, now);
  assert.deepEqual([s.plan().videos.at(-1)!.title, s.plan().videos.at(-1)!.date], ["One", "2027-01-05"], "only the date moves after approval");
  assert.throws(() => s.calendar.edit("p", b, { date: "2026-12-27", time: "18:00" }, now), /passed/);
  assert.throws(() => s.calendar.edit("p", b, { date: "2026-02-31", time: "18:00" }, now), /Choose a date/);

  const state = () => videoState(s.plan().videos.find((v) => v.id === a)!, s.tasks()).id;
  assert.equal(state(), "line");
  script.running = true; assert.equal(state(), "working");
  assert.throws(() => s.calendar.remove("p", "gone"), /no longer/);
  s.calendar.remove("p", b);
  assert.deepEqual([s.plan().videos.length, s.tasks().some((t) => /Two/.test(t.title))], [2, false], "a removed video takes its tasks along");
  script.running = false; script.queued = false; assert.equal(state(), "stopped");
  script.waiting = "owner"; assert.equal(state(), "you");
  goal.status = "done"; assert.equal(state(), "done");
});
