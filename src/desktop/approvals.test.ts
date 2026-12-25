import { test } from "node:test";
import assert from "node:assert/strict";
import { createApprovals, type AllowedStep } from "./approvals.js";

function setup() {
  let saved: AllowedStep[] = [];
  const approvals = createApprovals({ load: () => saved, save: (l) => { saved = l; }, notify: () => {} });
  const live = new AbortController().signal;
  const run = (command: string, project = "p", extra = {}) => approvals.ask(project, "ann", { tool: "Bash", input: { command, ...extra } }, live);
  return { approvals, run, live };
}

test("allow once asks again, always allows only the exact command in that project", async () => {
  const { approvals, run } = setup();
  const answer = (a: "once" | "always" | "no", p = "p") => approvals.answer(p, approvals.list(p)[0].id, a);
  let step = run("npm test"); answer("once"); assert.equal(await step, true);
  step = run("npm test"); assert.equal(approvals.list("p").length, 1); answer("always"); assert.equal(await step, true);
  assert.equal(await run("npm test"), true);
  step = run("npm test", "p", { dangerouslyDisableSandbox: true }); assert.equal(approvals.list("p").length, 1); answer("no"); assert.equal(await step, false);
  step = run("npm test && del x"); assert.equal(approvals.list("p").length, 1); answer("no"); assert.equal(await step, false);
  step = run("npm test", "other"); assert.equal(approvals.list("other").length, 1); answer("no", "other"); await step;
  approvals.forget("p", "Bash", "npm test");
  step = run("npm test"); assert.equal(approvals.list("p").length, 1); answer("no"); await step;
});

test("a stopped agent's request ends as not allowed, and other steps cannot be remembered", async () => {
  const { approvals, run, live } = setup();
  const stop = new AbortController();
  const step = approvals.ask("p", "ann", { tool: "Bash", input: { command: "x" } }, stop.signal);
  stop.abort();
  assert.equal(await step, false);
  assert.equal(approvals.list("p").length, 0);
  void approvals.ask("p", "ann", { tool: "Write", input: { file_path: "/x" } }, live);
  assert.throws(() => approvals.answer("p", approvals.list("p")[0].id, "always"), /only be allowed once/);
  void run("y", "q", { dangerouslyDisableSandbox: true });
  assert.throws(() => approvals.answer("q", approvals.list("q")[0].id, "always"), /only be allowed once/);
});
