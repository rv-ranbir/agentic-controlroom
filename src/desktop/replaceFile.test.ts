import { test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceFile } from "./replaceFile.js";

test("a file another program is reading is still replaced", () => {
  const path = join(mkdtempSync(join(tmpdir(), "replace-")), "tasks.json");
  writeFileSync(path, "old and longer");
  const reader = openSync(path, "r");
  try { replaceFile(path, "new"); } finally { closeSync(reader); }
  assert.equal(readFileSync(path, "utf8"), "new");
});
