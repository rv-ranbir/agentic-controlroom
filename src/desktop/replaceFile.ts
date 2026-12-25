import { renameSync, writeFileSync } from "node:fs";

/**
 * Replace a file in one move, so a crash never leaves half of it. On Windows the move fails
 * while another program (a virus scanner, a backup) has the file open, so wait briefly, then write in place.
 */
export function replaceFile(path: string, content: string): void {
  const pending = `${path}.pending`;
  writeFileSync(pending, content);
  for (let i = 0; i < 10; i++) {
    try { renameSync(pending, path); return; }
    catch (err) {
      if (!["EPERM", "EBUSY", "EACCES"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  writeFileSync(path, content);
}
