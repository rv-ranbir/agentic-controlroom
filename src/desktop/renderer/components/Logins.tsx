import { useCallback, useEffect, useState } from "react";
import { useStore } from "../store";
import { errorText } from "../lib/errorText";
import type { LoginInfo, Project } from "../types";
import "./Logins.css";

const CLIS = [
  { id: "claude", name: "Claude", detail: "Uses your Claude plan" },
  { id: "codex", name: "ChatGPT", detail: "Uses your ChatGPT plan through Codex" },
  { id: "cursor", name: "Cursor", detail: "Uses your Cursor plan" },
] as const;
const KEYS = [
  { id: "openrouter", name: "OpenRouter" }, { id: "openai", name: "OpenAI API" },
  { id: "anthropic", name: "Anthropic API" }, { id: "gemini", name: "Gemini API" },
] as const;
const LABEL = { "signed-in": "Signed in", "signed-out": "Not signed in", "not-installed": "Not installed" };

/** A warning from three days before a sign-in ends. */
function expiryNote(info: LoginInfo | null, id: string): string {
  const at = id === "claude" && info?.cli.claude === "signed-in" ? info.expiresAt.claude : undefined;
  if (!at || Date.parse(at) - Date.now() > 3 * 86_400_000) return "";
  if (Date.parse(at) <= Date.now()) return "the sign-in has ended";
  return `sign in again before ${new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;
}

const CHECK_AGAIN_MS = 10 * 60_000;
let last: { info: LoginInfo; at: number } | null = null; // every screen has its own top bar; checking starts three programs, so share the answer

function useLogins(always = true) {
  const [info, setShown] = useState<LoginInfo | null>(last?.info ?? null);
  const setInfo = useCallback((next: LoginInfo) => { last = { info: next, at: Date.now() }; setShown(next); }, []);
  const refresh = useCallback(() => api.listLogins().then(setInfo).catch((err) => useStore.getState().showToast(errorText(err))), [setInfo]);
  useEffect(() => {
    const stale = () => always || !last || Date.now() - last.at > CHECK_AGAIN_MS;
    const check = () => { if (stale()) void refresh(); };
    // coming back from the browser sign-in: a login that needed attention may be fine now
    const onFocus = () => { if (stale() || CLIS.some((c) => problemWith(last?.info ?? null, c.id))) void refresh(); };
    check();
    const timer = setInterval(check, CHECK_AGAIN_MS);
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [refresh, always]);
  return { info, setInfo, refresh };
}

type CliId = (typeof CLIS)[number]["id"];

/** Why a login needs the owner, or "" when it is fine. */
function problemWith(info: LoginInfo | null, id: CliId): string {
  return info?.cli[id] === "signed-out" ? "not signed in" : expiryNote(info, id);
}

async function signIn(id: CliId) {
  const { showToast } = useStore.getState();
  try { await api.startLogin(id); showToast(`Finish signing in to ${CLIS.find((c) => c.id === id)!.name} in the window that opened`); }
  catch (err) { showToast(errorText(err)); }
}

/** Shown on every project screen while a login its agents use has ended or ends soon. */
export function LoginNotice({ project }: { project: Project }) {
  const { info } = useLogins(false);
  const used = new Set<string>(project.agents.length ? project.agents.map((a) => a.provider ?? project.backend) : [project.backend]);
  const list = CLIS.filter((c) => used.has(c.id) && problemWith(info, c.id));
  if (!list.length) return null;
  return (
    <div className="loginNotice" role="status">
      {list.map((c) => (
        <div key={c.id}><span><strong>{c.name}:</strong> {problemWith(info, c.id)}. {info?.cli[c.id] === "signed-out" ? "Its agents cannot work until you sign in." : "Its agents stop when the sign-in ends."}</span>
          <button type="button" className="pillBtn fillBtn" onClick={() => void signIn(c.id)}>sign in to {c.name}</button></div>
      ))}
    </div>
  );
}

/** One-line summary for the Projects page. */
export function LoginStrip() {
  const { info } = useLogins();
  return (
    <div className="loginStrip" aria-label="Logins">
      {CLIS.map((c) => (
        <span key={c.id}><span className={`loginDot ${info?.cli[c.id] ?? ""}`} />{c.name}: {info ? LABEL[info.cli[c.id]].toLowerCase() : "checking…"}{expiryNote(info, c.id) && <strong className="loginWarn"> · {expiryNote(info, c.id)}</strong>}
          {problemWith(info, c.id) && <button type="button" className={`pillBtn ${expiryNote(info, c.id) ? "fillBtn" : ""}`} aria-label={`Sign in to ${c.name}`} onClick={() => void signIn(c.id)}>{expiryNote(info, c.id) ? "sign in again" : "sign in"}</button>}</span>
      ))}
      <button type="button" className="pillBtn ghostBtn mono" onClick={() => useStore.getState().showView("admin")}>manage logins</button>
    </div>
  );
}

export function LoginsCard({ allowed }: { allowed: string[] }) {
  const { info, setInfo, refresh } = useLogins();
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState(false);
  const { showToast } = useStore.getState();
  const attempt = async (work: () => Promise<unknown>, done?: string) => {
    try { await work(); if (done) showToast(done); return true; }
    catch (err) { showToast(errorText(err)); return false; }
  };
  const off = (id: string) => !allowed.includes(id) && <span className="loginNote">Turned off under “Providers &amp; agents” below</span>;

  return (
    <section aria-label="Logins" className="settingsCard loginsCard">
      <div className="settingsCardHeading">
        <div><span className="settingsEyebrow">Accounts</span><h2>Logins</h2></div>
        <button type="button" className="pillBtn ghostBtn mono" disabled={checking} onClick={async () => { setChecking(true); await refresh(); setChecking(false); }}>{checking ? "checking…" : "check again"}</button>
      </div>
      <p className="settingsDescription">Sign in once. Every project and agent on this computer can then use it.</p>
      <ul className="loginRows">
        {CLIS.map((c) => {
          const state = info?.cli[c.id];
          return (
            <li key={c.id}>
              <span className={`loginDot ${state ?? ""}`} />
              <span className="loginName"><strong>{c.name}</strong><span>{c.detail}</span>{expiryNote(info, c.id) && <span className="loginWarn">{expiryNote(info, c.id).replace(/^./, (x) => x.toUpperCase())}</span>}{off(c.id)}</span>
              <span className="loginState">{state ? LABEL[state] : "Checking…"}</span>
              {state === "not-installed"
                ? <button type="button" className="pillBtn ghostBtn mono" onClick={() => void attempt(() => api.openLoginInstall(c.id))}>how to install</button>
                : <button type="button" className={`pillBtn mono ${state === "signed-out" || expiryNote(info, c.id) ? "fillBtn" : "ghostBtn"}`} disabled={!state} aria-label={`${state === "signed-in" ? "Switch account" : "Sign in"} for ${c.name}`}
                    onClick={() => void signIn(c.id)}>{state === "signed-in" ? (expiryNote(info, c.id) ? "sign in again" : "switch account") : "sign in"}</button>}
            </li>
          );
        })}
      </ul>
      <details className="loginKeys">
        <summary>Pay-as-you-go API keys (optional)</summary>
        <p className="settingsDescription">Billed separately by each provider. Keys are encrypted on this computer and used by every project, unless a project has its own.</p>
        <ul className="loginRows">
          {KEYS.map((k) => {
            const saved = info?.keys.includes(k.id);
            return (
              <li key={k.id}>
                <span className={`loginDot ${saved ? "signed-in" : "signed-out"}`} />
                <span className="loginName"><strong>{k.name}</strong>{off(k.id)}</span>
                <input className="fInput mono" type="password" autoComplete="off" aria-label={`${k.name} key`} placeholder={saved ? "Key saved" : "Paste key"} value={keys[k.id] ?? ""} onChange={(e) => setKeys({ ...keys, [k.id]: e.target.value })} />
                <button type="button" className="pillBtn ghostBtn mono" disabled={!keys[k.id]?.trim()} aria-label={`Save ${k.name} key`}
                  onClick={async () => { if (await attempt(async () => setInfo(await api.setLoginKey(k.id, keys[k.id].trim())), `${k.name} key saved`)) setKeys({ ...keys, [k.id]: "" }); }}>save</button>
                {saved && <button type="button" className="pillBtn ghostBtn mono" aria-label={`Remove ${k.name} key`} onClick={() => void attempt(async () => setInfo(await api.setLoginKey(k.id, "")), `${k.name} key removed`)}>remove</button>}
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
