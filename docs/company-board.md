# Company board

Agents share one task board per project, like staff in a company. The owner gives a goal. The lead splits it into tasks, teammates do them, reviewers check them, and the lead reports back.

## Flow

1. **+ goal** picks a company workflow (software, marketing, legal, HR, media) or a lead already in the project. Missing agents are added with their relations.
2. The lead writes the plan as tasks on the board. Nothing starts until the owner approves the plan.
3. The app starts each task when the tasks it depends on are done. Its agent receives the goal, the earlier results and the comments.
4. If the agent has a reviewer, the reviewer checks the work. Problems go back to the agent and are checked again, at most twice. After that the owner decides.
5. An agent that is stuck ends with a question. Its lead answers first, at most twice. What the lead cannot decide goes to the owner.
6. When every task is done, the lead checks the results against the goal, adds missing tasks or finishes with a summary.

## Relations

Each agent can have a lead (`managerId`) and a reviewer (`checkerId`), editable under **team** on the board. An agent may give work to its reports and to teammates with the same lead. Agents with no lead count as heads and may hand work to each other.

## Board tools for agents

They use the existing app tool protocol, so they work with every provider: `board_list`, `board_read`, `board_create`, `board_comment`. Tasks an agent creates in a normal chat stay in To do until the owner sends them. Reviewers cannot create tasks while checking.

## Limits

- At most 20 tasks and three levels under one goal, and 40 agent runs before the owner must press send to allow more.
- One agent runs at a time in a project, because the agents share its files. Parallel work needs a worktree and a merge step for each agent.
- Work in progress pauses when the app closes. It never restarts, or spends usage, by itself. When the owner next starts work, the agents that were cut off are told to check what was already done before repeating it.
- Agents are told never to publish, send, spend or contact anyone. That is an instruction, not a technical barrier: provider permissions still decide what a CLI agent can do.
- Legal and HR output is a draft for a qualified person to review.

## Needs you

The home screen lists everything that waits for the owner, from every project: permission requests (answered there), questions, plans, video ideas, work that stopped by itself and files the app cannot read. Work the owner paused is not listed.

A question in a chat is a guess from the wording of the reply, so it has a **clear** button. It is listed until the agent works again or the app closes.

## Permission for blocked steps

Claude agents edit files and search the web freely. For anything else Claude wants permission for, such as most commands, the agent waits and the owner sees the request on every project screen: allow once, always allow, or don't allow.

- "Always allow" covers that exact command in that project only. It is stored in the app's data folder, not in the project. The list is under **team** on the board.
- It remembers the words of the command, not what the command runs: an agent that may always run `npm test` can still edit the script behind it.
- Requests end as "not allowed" when the agent is paused or the app closes.
- Waiting counts toward a stop deadline if one is set for the project.
- ChatGPT (Codex) and Cursor agents do not ask. They keep their own fixed limits.
