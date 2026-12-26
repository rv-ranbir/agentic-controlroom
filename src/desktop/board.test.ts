import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPassed, createBoard, LIMITS, mayAssign, type BoardAgent, type BoardTask } from "./board.js";

const agents: BoardAgent[] = [{ id: "lead", name: "Lead" }, { id: "ann", name: "Ann", managerId: "lead", checkerId: "eve" }, { id: "bob", name: "Bob", managerId: "lead" }, { id: "eve", name: "Eve", managerId: "lead" }];
type Board = ReturnType<typeof createBoard>;
function setup(reply: (agent: string, prompt: string, board: Board) => string | Error, first: Partial<BoardTask> = {}) {
  let saved = JSON.stringify([{ id: "g", title: "Goal", description: "Do it", status: "todo", assigneeAgentId: "lead", checkerAgentId: "", createdBy: "Owner", createdAt: "", ...first }]);
  const calls: string[] = [], prompts: string[] = [], told: string[] = [];
  const board: Board = createBoard({
    load: () => JSON.parse(saved), save: (_p, t) => { saved = JSON.stringify(t); }, agents: () => agents, busy: () => false, cancel: () => {}, notify: (_p, t) => told.push(t),
    run: async (_p, id, prompt) => {
      calls.push(id); prompts.push(prompt);
      const r = reply(id, prompt, board);
      return r instanceof Error ? { error: r.message } : { reply: r };
    },
  });
  const settle = async () => { for (let i = 0; i < 400; i++) await Promise.resolve(); };
  const tasks = (): BoardTask[] => JSON.parse(saved);
  return { board, calls, prompts, told, settle, tasks, named: (title: string) => tasks().find((t) => t.title === title)! };
}
const hand = (board: Board, tasks: unknown[]) => board.tool("p", "lead", "board_create", { tasks }) as { created?: unknown[]; error?: string };

test("a goal is planned, approved, done in order, checked and wrapped up", async () => {
  const s = setup((id, prompt, board) => {
    if (id === "lead" && !prompt.includes("already handed out")) {
      assert.ok(!hand(board, [{ title: "Research", description: "r", assignee: "Bob" }, { title: "Write", description: "w", assignee: "ann", after: ["Research"] }]).error);
      return "Here is the plan.";
    }
    return id === "eve" ? "PASS" : `${id} result`;
  });
  s.board.send("p", "g"); await s.settle();
  assert.deepEqual(s.calls, ["lead"]);
  assert.equal(s.named("Goal").waiting, "owner");
  assert.throws(() => s.board.send("p", s.named("Research").id), /Approve the plan/);
  s.board.answer("p", "g", "", true); await s.settle();
  assert.deepEqual(s.calls, ["lead", "bob", "ann", "eve", "lead"]);
  assert.match(s.prompts[2], /bob result/);
  assert.match(s.prompts[4], /ann result/);
  assert.ok(s.tasks().every((t) => t.status === "done"));
  assert.equal(s.named("Write").note, "Checked by Eve: passed");
  assert.equal(s.told.at(-1), "Finished: Goal");
});

test("changes to a plan replace the unapproved tasks", async () => {
  let round = 0;
  const s = setup((_id, _p, board) => { hand(board, [{ title: `Plan ${++round}`, description: "x", assignee: "bob" }]); return "Plan."; });
  s.board.send("p", "g"); await s.settle();
  s.board.answer("p", "g", "Smaller please", false); await s.settle();
  assert.deepEqual(s.tasks().map((t) => t.title), ["Goal", "Plan 2"]);
  assert.match(s.prompts[1], /Owner: Smaller please/);
});

test("fixes are checked again, and repeated failures reach the owner", async () => {
  const s = setup((id) => (id === "eve" ? "CHANGES NEEDED: wrong price" : "draft"), { assigneeAgentId: "ann", checkerAgentId: "eve" });
  s.board.send("p", "g"); await s.settle();
  assert.deepEqual(s.calls, ["ann", "eve", "ann", "eve", "ann", "eve"]);
  assert.match(s.prompts[2], /wrong price/);
  assert.equal(s.named("Goal").waiting, "owner");
});

test("a stuck agent asks its lead first, then the owner", async () => {
  let asked = 0;
  const s = setup((id, prompt, board) => {
    if (id === "bob") return ++asked === 1 ? "Which price?" : asked === 2 ? "Which currency?" : "Done.";
    if (prompt.includes("is stuck")) return asked === 1 ? "Use 10." : "Should we use euros?";
    if (!prompt.includes("already handed out")) hand(board, [{ title: "Price", description: "x", assignee: "bob" }]);
    return "ok";
  });
  s.board.send("p", "g"); await s.settle(); s.board.answer("p", "g", "", true); await s.settle();
  assert.equal(s.named("Price").note, "Lead needs your decision");
  s.board.answer("p", s.named("Price").id, "Euros", false); await s.settle();
  assert.match(s.prompts.at(-2)!, /Owner: Euros/);
  assert.equal(s.named("Goal").status, "done");
});

test("errors stop only that task, and closing the app pauses everything", async () => {
  const s = setup(() => new Error("limit reached"));
  s.board.send("p", "g"); await s.settle();
  assert.deepEqual([s.named("Goal").status, s.named("Goal").note, s.calls.length], ["todo", "Stopped: limit reached", 1]);
  const r = setup(() => "x", { running: true, queued: true, status: "in_progress" });
  r.board.recover("p"); await r.board.tick("p");
  assert.deepEqual([r.calls.length, r.named("Goal").status], [0, "todo"]);
});

test("agents only hand work to people they may, within the limits", async () => {
  assert.ok(mayAssign(agents[0], agents[1]) && mayAssign(agents[1], agents[2]) && !mayAssign(agents[1], agents[0]) && !mayAssign(agents[1], agents[1]));
  const s = setup((_id, _p, board) => {
    assert.match(hand(board, [{ title: "a", description: "x", assignee: "Zed" }]).error!, /cannot give work to "Zed"/);
    assert.match(hand(board, [{ title: "a", description: "x", assignee: "bob", after: ["later"] }]).error!, /unknown task/);
    assert.ok(hand(board, Array.from({ length: LIMITS.tasks }, (_, i) => ({ title: `t${i}`, description: "x", assignee: "bob" }))).created);
    assert.match(hand(board, [{ title: "one more", description: "x", assignee: "bob" }]).error!, /at most/);
    return "plan";
  });
  s.board.send("p", "g"); await s.settle();
  assert.equal(s.tasks().length, LIMITS.tasks + 1);
  const chat = setup(() => "x");
  hand(chat.board, [{ title: "From chat", description: "x", assignee: "bob" }]); await chat.board.tick("p");
  assert.deepEqual([chat.calls.length, chat.named("From chat").queued], [0, false]);
});

test("agent runs are limited until the owner sends again", async () => {
  const s = setup(() => "x", { runs: LIMITS.runs, queued: true });
  await s.board.tick("p");
  assert.equal(s.calls.length, 0);
  assert.match(s.named("Goal").note!, /Paused after/);
  s.board.send("p", "g"); await s.settle();
  assert.equal(s.named("Goal").status, "done");
});

test("only a clear approval counts as passed", () => {
  assert.ok(checkPassed("**PASS** ok") && checkPassed("Fine.\nSTATUS: APPROVED"));
  assert.ok(!checkPassed("CHANGES NEEDED: does not PASS") && !checkPassed("STATUS: CHANGES_REQUESTED"));
});

test("the owner can send finished work back, and the note reaches the agent", async () => {
  const s = setup(() => "draft", { assigneeAgentId: "bob" });
  s.board.send("p", "g"); await s.settle();
  assert.equal(s.named("Goal").status, "done");
  s.board.send("p", "g", "Shorter, please"); await s.settle();
  assert.match(s.prompts[1], /Owner: Shorter, please/);
  assert.match(s.prompts[1], /Your earlier result:\ndraft/);
});

test("work that runs again needs a new yes", async () => {
  const s = setup(() => "draft", { assigneeAgentId: "bob", status: "done", approved: true });
  s.board.send("p", "g"); await s.settle();
  assert.equal(s.named("Goal").approved, undefined);
});
