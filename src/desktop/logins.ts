import { execFile, spawn } from "node:child_process";
import { resolveCodexBinary } from "../backend/codexCliBackend.js";

export type CliLogin = "claude" | "codex" | "cursor";
export type LoginState = "signed-in" | "signed-out" | "not-installed";

const CLI: Record<CliLogin, { bin: () => string; status: string[]; login: string[]; install: string }> = {
  claude: { bin: () => process.env.CLAUDE_BIN ?? "claude", status: ["auth", "status"], login: ["auth", "login"], install: "https://claude.com/product/claude-code" },
  codex: { bin: resolveCodexBinary, status: ["login", "status"], login: ["login"], install: "https://developers.openai.com/codex/cli" },
  cursor: { bin: () => process.env.CURSOR_AGENT_BIN ?? "cursor-agent", status: ["status"], login: ["login"], install: "https://cursor.com/cli" },
};

export const isCliLogin = (id: unknown): id is CliLogin => typeof id === "string" && Object.hasOwn(CLI, id);
export const installUrl = (id: CliLogin) => CLI[id].install;

export function readLoginState(id: CliLogin, output: string): LoginState {
  if (/not recognized|command not found|: not found|ENOENT|cannot find the path/i.test(output)) return "not-installed";
  const ok = id === "claude" ? /"loggedIn":\s*true/.test(output)
    : id === "codex" ? /logged in using chatgpt/i.test(output)
    : /logged in/i.test(output) && !/not logged in/i.test(output);
  return ok ? "signed-in" : "signed-out";
}

/** When the sign-in ends, if the provider says so. Only Claude does. */
export function readLoginExpiry(output: string): string | undefined {
  const at = /"loginExpiresAt":\s*"([^"]+)"/.exec(output)?.[1];
  return at && Number.isFinite(Date.parse(at)) ? at : undefined;
}

/** Ask the provider's own command-line app whether it is signed in. */
export function loginState(id: CliLogin): Promise<{ state: LoginState; expiresAt?: string }> {
  return new Promise((resolve) => {
    let bin: string;
    try { bin = CLI[id].bin(); } catch { resolve({ state: "not-installed" }); return; }
    const shell = process.platform === "win32"; // npm installs these as .cmd files; the arguments are fixed
    execFile(shell ? `"${bin}"` : bin, CLI[id].status, { shell, timeout: 20_000, windowsHide: true }, (error, stdout, stderr) =>
      resolve({ state: readLoginState(id, `${stdout}\n${stderr}\n${error?.message ?? ""}`), expiresAt: readLoginExpiry(stdout) }));
  });
}

/** Open the provider's own sign-in in a terminal window. The app never sees the password. */
export function startLogin(id: CliLogin, guard: (bin: string) => void): void {
  const bin = CLI[id].bin();
  guard(bin);
  const args = CLI[id].login.join(" ");
  // ponytail: opens a window on Windows only; elsewhere show the command. Add per-terminal launchers if needed.
  if (process.platform !== "win32") throw new Error(`Run this in a terminal, then check again: ${bin} ${args}`);
  spawn("cmd.exe", [`/d /s /c "start "Sign in" cmd /d /s /c ""${bin}" ${args} || pause""`], { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: "ignore" }).unref();
}
