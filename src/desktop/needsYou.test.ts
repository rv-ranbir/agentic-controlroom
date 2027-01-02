import { test } from "node:test";
import assert from "node:assert/strict";
import type { BoardTask } from "./board.js";
import { needsOf, type NeedSources } from "./needsYou.js";

const task = (id: string, part: Partial<BoardTask> = {}): BoardTask => ({ id, title: id, description: "", status: "todo", createdBy: "Owner", createdAt: "", ...part });
const list = (part: Partial<NeedSources> = {}, tasks: BoardTask[] = []) =>
  needsOf({ project: { id: "p", name: "Shop", agents: [{ id: "ann", name: "Ann" }] }, steps: [], states: new Map(), tasks: () => tasks, videos: () => [], today: "2027-01-02", ...part });
const short = (needs: ReturnType<typeof list>) => needs.map((n) => `${n.kind} ${n.title}`);

test("lists plans, questions, permissions, chat questions and ideas, the most urgent first", () => {
  const needs = list({
    steps: [{ id: "s", agentId: "ann", tool: "Bash", input: { command: "npm test" }, canRepeat: true }],
    states: new Map([["ann", "needs"], ["removed", "needs"]]),
    videos: () => [
      { id: "1", date: "2027-01-02", time: "18:00", status: "idea", title: "A" }, { id: "2", date: "2027-01-03", time: "18:00", status: "idea", title: "B" },
      { id: "3", date: "2027-01-01", time: "18:00", status: "idea", title: "Past" }, { id: "4", date: "2027-01-04", time: "18:00", status: "empty" },
    ],
  }, [
    task("Goal", { waiting: "owner" }), task("Part", { parentId: "Goal", queued: true }),
    task("Price", { waiting: "owner", note: "Ann is waiting for your answer", assigneeAgentId: "ann" }),
  ]);
  assert.deepEqual(short(needs), ["step Asks for permission", "question Price", "chat Asked you a question in the chat", "plan Goal", "ideas 2 video ideas"]);
  assert.equal(needs[1].agentName, "Ann");
});

test("work that moves by itself, is finished, or was paused by the owner is not listed", () => {
  assert.deepEqual(list({}, [
    task("Running", { running: true }), task("Line", { queued: true, note: "In line" }), task("New"), task("Mine", { note: "Paused" }),
    task("Done", { status: "done", waiting: "owner" }), task("Old goal", { status: "done" }), task("Left", { parentId: "Old goal", note: "Stopped: x" }),
  ]), []);
});

test("a goal that stopped is listed once, with the reason", () => {
  const needs = list({}, [
    task("Goal", { waiting: "team", planOk: true }), task("Later", { parentId: "Goal", note: "Paused: the app was closed" }),
    task("Write", { parentId: "Goal", note: "Stopped: the app closed before it finished" }), task("Limit", { note: "Paused after 40 agent runs. Press send to allow 40 more." }),
  ]);
  assert.deepEqual(short(needs), ["stopped Goal", "stopped Limit"]);
  assert.equal(needs[0].note, "Write: the app closed before it finished");
});

test("an unreadable file is reported and does not hide the rest", () => {
  const needs = list({ tasks: () => { throw new Error("The board cannot be read"); }, states: new Map([["ann", "needs"]]) });
  assert.deepEqual(short(needs), ["chat Asked you a question in the chat", "problem The board cannot be read"]);
});
