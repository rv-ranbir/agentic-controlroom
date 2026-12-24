import { copyFileSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative } from "node:path";
import { randomUUID } from "node:crypto";

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_INLINE_CHARS = 12_000;
const INBOX = join(".agentic-controlroom", "inbox");

function inboxPath(root: string, name: string): string {
  const dir = join(root, INBOX);
  mkdirSync(dir, { recursive: true });
  const ext = extname(name).replace(/[^.\w]/g, "").slice(0, 12);
  const stem = basename(name, extname(name)).replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-").slice(0, 60) || "file";
  return join(dir, `${randomUUID().slice(0, 8)}-${stem}${ext}`);
}

/** Store a pasted or dropped file in the project and return its absolute path. */
export function saveSharedFile(root: string, name: string, bytes: Uint8Array): string {
  if (!bytes.length) throw new Error(`"${name}" is empty or is a folder.`);
  if (bytes.length > MAX_BYTES) throw new Error(`"${name}" is larger than 25 MB.`);
  const path = inboxPath(root, name);
  writeFileSync(path, bytes, { flag: "wx" });
  return path;
}

/**
 * Text that tells an agent which files came with a message. Agents may only be able to
 * read inside their own working folder, so files from elsewhere are copied there first.
 * Providers without file tools get the text itself, or a clear error.
 */
export function describeSharedFiles(root: string, paths: string[], canOpenFiles = true): string {
  if (!paths.length) return "";
  const parts = paths.map((path) => {
    let stat;
    try { stat = statSync(path); } catch { throw new Error(`Cannot find the attached file "${path}".`); }
    if (!stat.isFile()) throw new Error(`"${basename(path)}" is not a file.`);
    if (stat.size > MAX_BYTES) throw new Error(`"${basename(path)}" is larger than 25 MB.`);
    if (!canOpenFiles) {
      const text = readFileSync(path, "utf8");
      if (text.includes("\0") || text.includes("\uFFFD")) throw new Error(`This agent's provider only accepts text, so it cannot open "${basename(path)}".`);
      if (text.length > MAX_INLINE_CHARS) throw new Error(`"${basename(path)}" is too long for this agent's provider (limit 12,000 characters).`);
      return `--- ${basename(path)} ---\n${text}\n--- end of ${basename(path)} ---`;
    }
    let rel = relative(realpathSync(root), realpathSync(path));
    if (isAbsolute(rel) || /^\.\.([\\/]|$)/.test(rel)) {
      const copy = inboxPath(root, basename(path));
      copyFileSync(path, copy);
      rel = relative(root, copy);
    }
    return `- ${rel.replace(/\\/g, "/")}`;
  });
  return canOpenFiles
    ? `Attached files (paths are relative to your working folder; open them before answering):\n${parts.join("\n")}`
    : `Attached files:\n${parts.join("\n")}`;
}
