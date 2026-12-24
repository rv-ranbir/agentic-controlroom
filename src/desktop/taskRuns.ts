import type { WorkflowDefinition, WorkflowRun } from "../workflow/runtime.js";

export interface TaskOutcome { status: "todo" | "in_progress" | "done"; note: string }

/** Do the task, have another agent check it, then fix what was found. */
export function checkedTask(title: string, agentId: string, checkerId: string): WorkflowDefinition {
  return {
    id: "checked-task", name: `Task: ${title}`.slice(0, 200),
    steps: [{ id: "do-task", agentId }, { id: "check-work", agentId: checkerId }, { id: "fix-findings", agentId }],
  };
}

export const CHECKED_TASK_RULES = `How this task runs, one step per agent:
- do-task: do the task.
- check-work: do not redo it. Compare the result with its sources and the task. Start your reply with PASS or CHANGES NEEDED, then list each problem with its evidence, and anything you could not check.
- fix-findings: correct only the problems found by check-work, and list what you fixed.`;

export const checkPassed = (reply: unknown): boolean => typeof reply === "string" && /^[\s*#_`]*PASS\b/i.test(reply);

export function checkedOutcome(run: WorkflowRun, checker: string): TaskOutcome {
  if (run.status !== "complete") return { status: "todo", note: `Stopped: ${run.error ?? run.status}`.slice(0, 300) };
  return run.steps.at(-1)?.status === "skipped"
    ? { status: "done", note: `Checked by ${checker}: passed` }
    : { status: "done", note: `${checker} found problems and they were reported fixed. The fixes were not checked again.` };
}
