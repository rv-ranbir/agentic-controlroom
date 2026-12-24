import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describeSharedFiles, saveSharedFile } from "./sharedFiles.js";

const setup = () => {
  const base = mkdtempSync(join(tmpdir(), "shared-files-")), root = join(base, "project"), outside = join(base, "notes one.md");
  mkdirSync(root); writeFileSync(outside, "hello"); return { root, outside };
};
const listed = (text: string) => text.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));

test("copies outside files into the agent folder and leaves inside files in place", () => {
  const { root, outside } = setup();
  writeFileSync(join(root, "plan.md"), "plan");
  const [copied, inside] = listed(describeSharedFiles(root, [outside, join(root, "plan.md")]));
  assert.match(copied, /^\.agentic-controlroom\/inbox\/\w{8}-notes-one\.md$/);
  assert.equal(readFileSync(join(root, copied), "utf8"), "hello");
  assert.equal(inside, "plan.md");
  assert.equal(describeSharedFiles(root, []), "");
});
test("saved names cannot leave the inbox and keep Indic letters", () => {
  const { root } = setup();
  const path = saveSharedFile(root, "../../कथा.txt", new Uint8Array([65]));
  assert.equal(dirname(path), join(root, ".agentic-controlroom", "inbox"));
  assert.ok(existsSync(path) && path.endsWith("कथा.txt"));
  assert.throws(() => saveSharedFile(root, "folder", new Uint8Array()), /empty/);
});
test("text-only providers get the contents, and a clear error for pictures", () => {
  const { root, outside } = setup();
  assert.match(describeSharedFiles(root, [outside], false), /hello/);
  const image = saveSharedFile(root, "a.png", new Uint8Array([0x89, 0x50, 0, 1]));
  assert.throws(() => describeSharedFiles(root, [image], false), /only accepts text/);
  assert.throws(() => describeSharedFiles(root, [join(root, "missing.txt")]), /Cannot find/);
  assert.throws(() => describeSharedFiles(root, [root]), /not a file/);
});
