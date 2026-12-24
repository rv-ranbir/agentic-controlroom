import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkflowRun } from "../workflow/runtime.js";
import { checkedOutcome, checkPassed } from "./taskRuns.js";

const run = (status: string, last: string, error?: string) => ({ status, error, steps: [{ id: "a", status: "complete" }, { id: "b", status: last }] }) as unknown as WorkflowRun;

test("only a clear PASS skips the fixing step", () => {
  assert.ok(checkPassed("**PASS** all good") && checkPassed("PASS"));
  assert.ok(!checkPassed("CHANGES NEEDED: does not PASS") && !checkPassed("PASSABLE") && !checkPassed({}));
});
test("a task is only done when its run completed", () => {
  assert.deepEqual(checkedOutcome(run("complete", "skipped"), "Eve"), { status: "done", note: "Checked by Eve: passed" });
  assert.match(checkedOutcome(run("complete", "complete"), "Eve").note, /not checked again/);
  assert.deepEqual(checkedOutcome(run("failed", "failed", "limit"), "Eve"), { status: "todo", note: "Stopped: limit" });
});
