import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardTask } from "./board.js";
import { deskWork } from "./campus3dDesks.js";
import { studioCrew, studioPieces, studioSpot, STUDIO_STAGES } from "./campusStudio.js";

const agents = [{ id: "dev", name: "Dev" }, { id: "w", name: "Writer", managerId: "ml" }, { id: "ml", name: "Boss", roleId: "marketing-lead" }, { id: "s", name: "Helper", managerId: "w" }, { id: "social-media", name: "Social" }];
const task = (id: string, over: Partial<BoardTask>): BoardTask => ({ id, title: id, description: "", status: "todo", createdBy: "user", createdAt: "", assigneeAgentId: "w", ...over });

test("the crew is the marketing lead's whole line, lead first, and nobody else", () => {
  assert.deepEqual(studioCrew(agents), ["ml", "w", "s", "social-media"]);
  assert.deepEqual(studioCrew([{ id: "dev", name: "Dev" }]), []);
  assert.deepEqual(studioCrew([{ id: "marketing-lead", name: "A", managerId: "b" }, { id: "b", name: "B", managerId: "marketing-lead" }]), ["marketing-lead", "b"]);
});

test("each piece stands in the stage its task is really in", () => {
  const goal = task("goal", { assigneeAgentId: "ml", status: "in_progress", planOk: true, waiting: "team" });
  const tasks = [goal, task("idea", {}), task("planned", { parentId: "goal", queued: true }), task("making", { running: true, status: "in_progress" }), task("asks", { waiting: "owner", status: "in_progress", result: "Which?" }),
    task("checking", { next: "check", status: "in_progress", result: "x" }), task("ready", { status: "done", result: "Post" }), task("yes", { status: "done", approved: true }), task("other", { assigneeAgentId: "dev" })];
  const pieces = studioPieces(tasks, new Set(["ml", "w"]));
  const stage = (id: string) => STUDIO_STAGES[pieces.find((p) => p.id === id)!.stage];
  for (const [id, want] of [["idea", "Ideas"], ["planned", "Planned"], ["making", "Making"], ["asks", "Making"], ["checking", "Checking"], ["ready", "Ready"], ["yes", "Ready"]]) assert.equal(stage(id), want, id);
  assert.deepEqual(pieces.filter((p) => p.needsYou).map((p) => p.id), ["ready", "asks"]);
  assert.deepEqual(pieces.slice(0, 2).map((p) => p.id), ["ready", "asks"]);
  assert.ok(!pieces.some((p) => p.id === "goal" || p.id === "other"));
  assert.equal(studioPieces([{ ...goal, planOk: false, waiting: "owner" }, tasks[2]], new Set(["ml", "w"]))[0].state, "Plan needs your yes");
});

test("people stand where their work is", () => {
  const at = (id: string, t: BoardTask[], room = false) => studioSpot(id, deskWork(id, undefined, t, new Set()), room, t, agents);
  assert.equal(at("social-media", [task("Three tips", { assigneeAgentId: "social-media", running: true })]), undefined);
  assert.equal(at("social-media", [task("Film the launch video", { assigneeAgentId: "social-media", running: true })]), "set");
  assert.equal(at("social-media", [task("Imagine a slogan", { assigneeAgentId: "social-media", running: true })]), undefined);
  assert.equal(at("s", [task("Film", { running: true, next: "check", checkerAgentId: "s" })]), "review");
  assert.equal(at("ml", [task("Autumn", { running: true, assigneeAgentId: "ml" })]), "wall");
  assert.equal(at("w", [task("x", { waiting: "owner" })]), "shelf");
  assert.equal(at("w", [], true), "review");
});
