import assert from "node:assert/strict";
import { test } from "node:test";
import type { BoardTask } from "./board.js";
import { deskPage, deskTeams, deskWork, jobStyle } from "./campus3dDesks.js";

const task = (over: Partial<BoardTask>): BoardTask => ({ id: "t", title: "Write the post", description: "", status: "in_progress", createdBy: "user", createdAt: "", ...over });
const none = new Set<string>();

test("a desk shows the task its agent is really on", () => {
  const running = task({ running: true, assigneeAgentId: "w", checkerAgentId: "c" });
  assert.deepEqual(deskWork("w", "working", [running], none), { mode: "working", label: "Working", title: "Write the post" });
  assert.equal(deskWork("c", "idle", [running], none).mode, "idle");
  // during a check the checker holds it, not the author
  assert.equal(deskWork("c", "working", [{ ...running, next: "check" }], none).label, "Checking");
  assert.equal(deskWork("w", "idle", [{ ...running, next: "check" }], none).mode, "idle");
});

test("a permission request comes before everything else, then the owner's answer", () => {
  const running = task({ running: true, assigneeAgentId: "w" });
  assert.equal(deskWork("w", "working", [running], new Set(["w"])).mode, "asks");
  assert.equal(deskWork("w", "done", [task({ waiting: "owner", assigneeAgentId: "w" })], none).mode, "needs");
  assert.equal(deskWork("w", undefined, [], none).mode, "idle");
});

test("teams follow reporting lines, and loops or missing managers do not hang or lose anyone", () => {
  const agents = [
    { id: "x", name: "Helper" },
    { id: "ml", name: "Boss", roleId: "marketing-lead" },
    { id: "w", name: "Writer", managerId: "ml" },
    { id: "s", name: "Social", managerId: "w" },
    { id: "gone", name: "Orphan", managerId: "archived" },
  ];
  assert.deepEqual(deskTeams(agents).map((t) => [t.name, t.agentIds]), [["Marketing", ["ml", "w", "s"]], ["Everyone else", ["x", "gone"]]]);
  const loop = deskTeams([{ id: "a", name: "A", managerId: "b" }, { id: "b", name: "B", managerId: "a" }]);
  assert.deepEqual(loop.flatMap((t) => t.agentIds).sort(), ["a", "b"]);
});

test("floors hold twelve desks and nobody is on two", () => {
  const teams = [{ id: "a", name: "A", agentIds: Array.from({ length: 10 }, (_, i) => `a${i}`) }, { id: "b", name: "B", agentIds: ["b0", "b1", "b2", "b3"] }];
  assert.deepEqual(deskPage(teams, 0).map((t) => t.agentIds.length), [10, 2]);
  assert.deepEqual(deskPage(teams, 1).map((t) => t.agentIds), [["b2", "b3"]]);
});

test("job styles", () => {
  for (const [id, style] of [["legal-lead", "legal"], ["qa", "checker"], ["dev", "tech"], ["marketing-lead", "lead"], ["content-writer", "writer"], ["social-media", "creative"], ["x", "general"]] as const)
    assert.equal(jobStyle({ id, name: "" }), style, id);
});
