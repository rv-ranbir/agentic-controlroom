import { test } from "node:test";
import assert from "node:assert/strict";
import { webToolArgs } from "./claudeCliBackend.js";

test("web tools are allowed unless the agent sets its own tool rules", () => {
  assert.deepEqual(webToolArgs(["--strict-mcp-config"]), ["--allowedTools", "WebSearch,WebFetch"]);
  for (const own of [["--tools", ""], ["--allowedTools=Read"], ["--disallowed-tools", "WebFetch"]]) assert.deepEqual(webToolArgs(own), []);
});
