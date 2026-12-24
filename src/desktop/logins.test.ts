import { test } from "node:test";
import assert from "node:assert/strict";
import { isCliLogin, readLoginExpiry, readLoginState } from "./logins.js";

test("reads each provider's sign-in answer", () => {
  assert.equal(readLoginState("claude", '{\n "loggedIn": true }'), "signed-in");
  assert.equal(readLoginState("claude", '{ "loggedIn": false }'), "signed-out");
  assert.equal(readLoginState("codex", "Logged in using ChatGPT"), "signed-in");
  assert.equal(readLoginState("codex", "Logged in using an API key"), "signed-out");
  assert.equal(readLoginState("cursor", "Logged in as someone"), "signed-in");
  assert.equal(readLoginState("cursor", "Not logged in"), "signed-out");
  assert.equal(readLoginState("cursor", "'cursor-agent' is not recognized as an internal or external command"), "not-installed");
  assert.equal(isCliLogin("toString"), false);
  assert.equal(readLoginExpiry('{"loginExpiresAt": "2026-12-26T02:13:05.272Z"}'), "2026-12-26T02:13:05.272Z");
  assert.equal(readLoginExpiry('{"loginExpiresAt": "soon"}'), undefined);
});
