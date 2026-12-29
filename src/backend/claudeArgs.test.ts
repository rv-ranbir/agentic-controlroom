import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeCliBackend, webToolArgs } from "./claudeCliBackend.js";

test("web tools are allowed unless the agent sets its own tool rules", () => {
  assert.deepEqual(webToolArgs(["--strict-mcp-config"]), ["--allowedTools", "WebSearch,WebFetch"]);
  for (const own of [["--tools", ""], ["--allowedTools=Read"], ["--disallowed-tools", "WebFetch"]]) assert.deepEqual(webToolArgs(own), []);
});

test("a step that needs permission waits for the answer, then the run continues", async () => {
  const dir = mkdtempSync(join(tmpdir(), "claude-ask-"));
  writeFileSync(join(dir, "fake.mjs"), `
import { createInterface } from "node:readline";
const say = (o) => console.log(JSON.stringify(o));
for await (const line of createInterface({ input: process.stdin })) {
  const e = JSON.parse(line);
  if (e.type === "user") say({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: e.message.content.includes("app tool") ? '{"agent_room":{"tool":"board_list","arguments":{}}}' : "npm test" } } });
  if (e.type === "control_response") say({ type: "result", subtype: "success", result: e.response.request_id + " " + e.response.response.behavior + (/app tool/.test(e.response.response.message) ? " app tool" : ""), session_id: "s" });
}`);
  const windows = process.platform === "win32", bin = join(dir, windows ? "claude.cmd" : "claude");
  writeFileSync(bin, windows ? `@node "%~dp0fake.mjs" %*\r\n` : `#!/bin/sh\nexec node "${dir}/fake.mjs" "$@"\n`);
  chmodSync(bin, 0o755);
  for (const [allow, expected] of [[true, "r1 allow"], [false, "r1 deny"]] as const) {
    const asked: string[] = [], lines: string[] = [];
    const backend = new ClaudeCliBackend({ bin, cwd: dir, env: process.env as Record<string, string>, onAsk: async (r) => { asked.push(String(r.input.command)); return allow; } });
    const out = await backend.start({ id: "a", name: "A", systemPrompt: "x" }, "go", (l) => lines.push(l));
    assert.deepEqual([asked, out.reply], [["npm test"], expected]);
    assert.ok(!lines.some((l) => l.includes("control_request")));
  }
  const never = new ClaudeCliBackend({ bin, cwd: dir, env: process.env as Record<string, string>, onAsk: async () => { throw new Error("the owner is not asked"); } });
  assert.equal((await never.start({ id: "a", name: "A", systemPrompt: "x" }, "use the app tool", () => {})).reply, "r1 deny app tool");
});
