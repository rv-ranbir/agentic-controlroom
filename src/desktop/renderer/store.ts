import { collapseVisualMessages } from "../../visualMessages";
import { create } from "zustand";
import type { AgentRef, Project, Msg, RoomEvent, DiffResult } from "./types";
import { bucketOf, deriveAgentStates } from "./lib/agents";
import { pushTick, clearTicks } from "./lib/rail";
import { APP_THEME_PRESET_KEY, PROJECT_THEME_PRESETS_KEY, applyThemePreset, effectiveThemePreset, isThemePreset, readProjectThemePresets, readThemePreset, type ProjectThemePresets, type ThemePreset } from "./lib/themes";

export type View = "launcher" | "room" | "review" | "terminal" | "env" | "ide" | "planning" | "board" | "chat" | "meeting" | "admin" | "floor" | "debate" | "workflows";

interface State {
  roles: AgentRef[];
  projects: Project[];
  selectedProjectId: string | null;
  selectedAgent: string | null;
  splitAgent: string | null; // M2: second agent shown side-by-side with selectedAgent
  messages: Msg[];
  branch: string;
  view: View;
  theme: "dark" | "light";
  appThemePreset: ThemePreset;
  projectThemePresets: ProjectThemePresets;
  toast: string;
  rawMode: boolean;
  repoCloning: boolean;
  agentStates: Record<string, string>;
  stateSince: Record<string, number>;
  localSeen: Record<string, true>;
  localForceActive: Record<string, true>;
  localPaused: Record<string, true>;
  runningKeys: Record<string, true>;
  /** Which agents are in the current meeting/debate, if any — lets the office floor place them in the right room while busy (M11). */
  activeRoomRoster: { kind: "meeting" | "debate"; agentIds: string[] } | null;
  activityLog: Record<string, { ts: string; agentId: string; kind: "tool"; text: string; raw?: string }[]>;
  diff: DiffResult | null;
  diffLoading: boolean;
  projectStats: Record<string, { blocked: number; lastActivityAt: number }>;
  composerQueue: Record<string, string[]>; // key: `${projectId}:${agentId||""}` — messages waiting for the target to go idle
  needsInputCounts: Record<string, number>; // M8 adaptive model suggestion: consecutive needs-input cycles per agent
  modelSuggestion: Record<string, string>; // agentId -> suggested stronger model, once offered

  init(): Promise<void>;
  fetchDiff(): Promise<void>;
  fetchProjectStats(): Promise<void>;
  showView(v: View): void;
  setActiveRoomRoster(roster: { kind: "meeting" | "debate"; agentIds: string[] } | null): void;
  toggleTheme(): void;
  setAppThemePreset(preset: ThemePreset): void;
  setProjectThemePreset(projectId: string, preset: ThemePreset | undefined): void;
  showToast(text: string): void;
  refreshProjects(): Promise<void>;
  selectProject(p: Project): Promise<void>;
  selectAgent(id: string | null): void;
  toggleSplit(agentId: string): void;
  createProject(): Promise<void>;
  createRepoProject(url: string): Promise<void>;
  removeProject(id: string): Promise<void>;
  updateProjectBackend(id: string, backend: Project["backend"]): void;
  setZone(id: string, zone: Project["zone"]): void;
  addAgent(projectId: string, roleId: string, model?: string, extraArgs?: string[], useWorktree?: boolean): Promise<void>;
  addCustomAgent(projectId: string, name: string, systemPrompt: string, model?: string, extraArgs?: string[], useWorktree?: boolean): Promise<void>;
  removeAgent(agentId: string): Promise<void>;
  archiveAgent(agentId: string): Promise<void>;
  restoreAgent(agentId: string): Promise<void>;
  submitComposer(text: string): void;
  assignTask(agentId: string, text: string): void;
  dequeueComposer(key: string, index: number): void;
  bumpAgentModel(projectId: string, agentId: string, model: string): Promise<void>;
  dismissModelSuggestion(agentId: string): void;
  toggleRawMode(): void;
  togglePaused(agentId: string): void;
  markReviewed(agentId: string): void;
  approve(agentId: string): Promise<{ sha: string; message: string }>;
  reject(agentId: string): void;
}

async function changeAgent(agentId: string, action: "archive" | "restore" | "delete"): Promise<void> {
  const { projects, selectedProjectId, showToast } = useStore.getState();
  const project = projects.find((p) => p.id === selectedProjectId);
  const agent = [...(project?.agents ?? []), ...(project?.archivedAgents ?? [])].find((a) => a.id === agentId);
  if (!project || !agent) return;
  try {
    if (action !== "restore") {
      const { inWorkflow, unsavedWork } = await api.checkAgentRemoval(project.id, agentId);
      const workflow = inWorkflow ? "\n\nThis project's workflow uses this agent. Team runs will stop working until you choose another agent in “workflows & artifacts”." : "";
      if (action === "archive") {
        if (workflow && !confirm(`Archive "${agent.name}"?${workflow}`)) return;
      } else {
        const work = unsavedWork ? "\n\nWARNING: its separate copy of the code has unsaved changes. They will be erased." : "";
        if (!confirm(`Delete "${agent.name}" and its instructions? This cannot be undone. Its past messages stay in the chat.${workflow}${work}`)) return;
      }
    }
    const p = action === "delete" ? await api.removeAgent(project.id, agentId) : await api.setAgentArchived(project.id, agentId, action === "archive");
    if (p) useStore.setState((st) => ({
      projects: st.projects.map((x) => (x.id === p.id ? p : x)),
      selectedAgent: st.selectedAgent === agentId ? null : st.selectedAgent,
      splitAgent: st.splitAgent === agentId ? null : st.splitAgent,
    }));
    showToast(`${{ archive: "Archived", restore: "Restored", delete: "Deleted" }[action]} · ${agent.name}`);
  } catch (err) {
    showToast((err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
  }
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function composerKey(projectId: string, agentId: string | null): string {
  return `${projectId}:${agentId ?? ""}`;
}

function applyPresetForView(view: View, appPreset: ThemePreset, selectedProjectId: string | null, projectThemePresets: ProjectThemePresets): void {
  applyThemePreset(view === "launcher" || view === "admin" ? appPreset : effectiveThemePreset(appPreset, selectedProjectId, projectThemePresets));
}

// Pop and send the next queued message for a target once it's gone idle —
// each send re-busies the target, so the following agentState/running event
// drives the next pop (one at a time, never a burst).
function trySendQueued(projectId: string, agentId: string | null): void {
  const key = composerKey(projectId, agentId);
  const s = useStore.getState();
  const list = s.composerQueue[key];
  if (!list?.length) return;
  const [next, ...rest] = list;
  const composerQueue = { ...s.composerQueue };
  if (rest.length) composerQueue[key] = rest; else delete composerQueue[key];
  useStore.setState({ composerQueue });
  const target = useStore.getState();
  if (agentId) void api.sendToAgent(projectId, agentId, next).catch((err) => target.showToast(err instanceof Error ? err.message : String(err)));
  else void api.runTask(projectId, next).catch((err) => target.showToast(err instanceof Error ? err.message : String(err)));
}

export const useStore = create<State>((set, get) => ({
  roles: [],
  projects: [],
  selectedProjectId: null,
  selectedAgent: null,
  splitAgent: null,
  messages: [],
  branch: "",
  view: "launcher",
  theme: localStorage.getItem("agentic-controlroom-theme") === "light" ? "light" : "dark",
  appThemePreset: readThemePreset(localStorage.getItem(APP_THEME_PRESET_KEY)),
  projectThemePresets: readProjectThemePresets(localStorage.getItem(PROJECT_THEME_PRESETS_KEY)),
  toast: "",
  rawMode: false,
  repoCloning: false,
  agentStates: {},
  stateSince: {},
  localSeen: {},
  localForceActive: {},
  localPaused: {},
  runningKeys: {},
  activeRoomRoster: null,
  activityLog: {},
  diff: null,
  diffLoading: false,
  projectStats: {},
  composerQueue: {},
  needsInputCounts: {},
  modelSuggestion: {},

  async fetchProjectStats() {
    const projectStats = await api.getProjectStats();
    set({ projectStats });
  },

  async fetchDiff() {
    const s = get();
    const project = s.projects.find((p) => p.id === s.selectedProjectId);
    if (!project) return;
    // A worktree'd agent gets its own real diff; without one, this still
    // falls back to the whole project's working tree (the only option
    // before per-agent worktrees existed).
    const agent = project.agents.find((a) => a.id === s.selectedAgent);
    const target = agent?.worktreePath ?? project.path;
    set({ diffLoading: true });
    try {
      const diff = await api.getDiff(target);
      set({ diff });
    } finally {
      set({ diffLoading: false });
    }
  },

  async init() {
    applyPresetForView("launcher", get().appThemePreset, null, get().projectThemePresets);
    if (get().theme === "light") document.documentElement.setAttribute("data-theme", "light");
    const [roles, projects, running] = await Promise.all([api.listRoles(), api.listProjects(), api.getRunning()]);
    const runningKeys: Record<string, true> = {};
    for (const k of running) runningKeys[k] = true;
    set({ roles, projects, runningKeys, view: "launcher" });
  },

  showView(v) {
    set({ view: v });
    const state = get();
    applyPresetForView(v, state.appThemePreset, state.selectedProjectId, state.projectThemePresets);
  },

  setActiveRoomRoster(roster) { set({ activeRoomRoster: roster }); },

  toggleTheme() {
    const next = get().theme === "dark" ? "light" : "dark";
    if (next === "light") document.documentElement.setAttribute("data-theme", "light");
    else document.documentElement.removeAttribute("data-theme");
    localStorage.setItem("agentic-controlroom-theme", next);
    set({ theme: next });
  },

  setAppThemePreset(preset) {
    if (!isThemePreset(preset)) return;
    localStorage.setItem(APP_THEME_PRESET_KEY, preset);
    set({ appThemePreset: preset });
    const state = get();
    applyPresetForView(state.view, preset, state.selectedProjectId, state.projectThemePresets);
  },

  setProjectThemePreset(projectId, preset) {
    if (preset !== undefined && !isThemePreset(preset)) return;
    const projectThemePresets = { ...get().projectThemePresets };
    if (preset) projectThemePresets[projectId] = preset; else delete projectThemePresets[projectId];
    localStorage.setItem(PROJECT_THEME_PRESETS_KEY, JSON.stringify(projectThemePresets));
    set({ projectThemePresets });
    const state = get();
    applyPresetForView(state.view, state.appThemePreset, state.selectedProjectId, projectThemePresets);
  },

  showToast(text) {
    set({ toast: text });
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => set({ toast: "" }), 2600);
  },

  async refreshProjects() {
    const projects = await api.listProjects();
    set({ projects });
  },

  async selectProject(p) {
    clearTicks();
    const messages = collapseVisualMessages(await api.getLog(p.id));
    const agentStates = deriveAgentStates(messages, p.agents.map((a) => a.id));
    set({
      selectedProjectId: p.id, selectedAgent: null, splitAgent: null, messages, branch: "",
      agentStates, stateSince: {}, localSeen: {}, localForceActive: {}, localPaused: {}, activityLog: {},
      needsInputCounts: {}, modelSuggestion: {},
      diff: null,
    });
    applyPresetForView(get().view, get().appThemePreset, get().selectedProjectId, get().projectThemePresets);
    void api.gitBranch(p.path).then((b) => set({ branch: b }));
    const lastOpenedAt = Date.now();
    void api.updateProject({ id: p.id, lastOpenedAt });
    set((s) => ({ projects: s.projects.map((x) => (x.id === p.id ? { ...x, lastOpenedAt } : x)) }));
  },

  selectAgent(id) { set({ selectedAgent: id, splitAgent: null }); },

  toggleSplit(agentId) {
    set((s) => {
      if (s.splitAgent === agentId) return { splitAgent: null };
      if (agentId === s.selectedAgent) return {}; // can't split an agent against itself
      return { splitAgent: agentId };
    });
  },

  async createProject() {
    const p = await api.addProject();
    if (p) {
      await get().refreshProjects();
      await get().selectProject(get().projects.find((x) => x.id === p.id) ?? p);
      set({ view: "room" });
    }
  },

  async createRepoProject(url) {
    set({ repoCloning: true });
    try {
      const p = await api.cloneRepo(url);
      if (p) {
        await get().refreshProjects();
        await get().selectProject(get().projects.find((x) => x.id === p.id) ?? p);
        set({ view: "room" });
      }
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err));
    } finally {
      set({ repoCloning: false });
    }
  },

  async removeProject(id) {
    const p = get().projects.find((x) => x.id === id);
    if (!p) return;
    if (!confirm(`Remove "${p.name}" from Agentic Control Room?\n\nThe project folder and its files stay on your computer. Add the folder again to bring back the project and its team.`)) return;
    try {
      await api.removeProject(id);
    } catch (err) {
      get().showToast((err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
      return;
    }
    if (get().selectedProjectId === id) set({ selectedProjectId: null, selectedAgent: null, splitAgent: null, view: "launcher" });
    await get().refreshProjects();
  },

  updateProjectBackend(id, backend) {
    set((s) => ({ projects: s.projects.map((p) => (p.id === id ? { ...p, backend } : p)) }));
    void api.updateProject({ id, backend });
  },

  setZone(id, zone) {
    set((s) => ({ projects: s.projects.map((p) => (p.id === id ? { ...p, zone } : p)) }));
    void api.updateProject({ id, zone });
  },

  async addAgent(projectId, roleId, model, extraArgs, useWorktree) {
    try {
      const p = await api.addAgent(projectId, roleId, model, extraArgs, useWorktree);
      if (p) set((st) => ({ projects: st.projects.map((x) => (x.id === p.id ? p : x)) }));
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err));
    }
  },

  async addCustomAgent(projectId, name, systemPrompt, model, extraArgs, useWorktree) {
    try {
      const p = await api.addCustomAgent(projectId, name, systemPrompt, model, extraArgs, useWorktree);
      if (p) set((st) => ({ projects: st.projects.map((x) => (x.id === p.id ? p : x)) }));
    } catch (err) {
      get().showToast(err instanceof Error ? err.message : String(err));
    }
  },

  async removeAgent(agentId) {
    await changeAgent(agentId, "delete");
  },

  async archiveAgent(agentId) {
    await changeAgent(agentId, "archive");
  },

  async restoreAgent(agentId) {
    await changeAgent(agentId, "restore");
  },

  submitComposer(text) {
    const s = get();
    if (!s.selectedProjectId) return;
    const { selectedProjectId: projectId, selectedAgent: agentId } = s;
    const busy = agentId
      ? !!s.runningKeys[`${projectId}:${agentId}`] || !!s.runningKeys[projectId] || !!s.localPaused[agentId]
      : !!s.runningKeys[projectId];
    if (busy) {
      const key = composerKey(projectId, agentId);
      set((st) => ({ composerQueue: { ...st.composerQueue, [key]: [...(st.composerQueue[key] ?? []), text] } }));
      return;
    }
    if (agentId) void api.sendToAgent(projectId, agentId, text).catch((err) => get().showToast(err instanceof Error ? err.message : String(err)));
    else void api.runTask(projectId, text).catch((err) => get().showToast(err instanceof Error ? err.message : String(err)));
  },

  // like submitComposer, but for an arbitrary agentId (the Task Board assigns
  // without requiring that agent to be the one currently selected/open).
  assignTask(agentId, text) {
    const s = get();
    if (!s.selectedProjectId) return;
    const projectId = s.selectedProjectId;
    const busy = !!s.runningKeys[`${projectId}:${agentId}`] || !!s.runningKeys[projectId] || !!s.localPaused[agentId];
    if (busy) {
      const key = composerKey(projectId, agentId);
      set((st) => ({ composerQueue: { ...st.composerQueue, [key]: [...(st.composerQueue[key] ?? []), text] } }));
      return;
    }
    void api.sendToAgent(projectId, agentId, text);
  },

  async bumpAgentModel(projectId, agentId, model) {
    await api.setAgentModel(projectId, agentId, model);
    get().dismissModelSuggestion(agentId);
    await get().refreshProjects();
  },

  dismissModelSuggestion(agentId) {
    set((st) => {
      const modelSuggestion = { ...st.modelSuggestion };
      delete modelSuggestion[agentId];
      return { modelSuggestion };
    });
  },

  dequeueComposer(key, index) {
    set((st) => {
      const list = st.composerQueue[key];
      if (!list) return {};
      const next = list.filter((_, i) => i !== index);
      const composerQueue = { ...st.composerQueue };
      if (next.length) composerQueue[key] = next; else delete composerQueue[key];
      return { composerQueue };
    });
  },

  toggleRawMode() { set((s) => ({ rawMode: !s.rawMode })); },

  togglePaused(agentId) {
    const s = get();
    const bucket = bucketOf(agentId, { agentStates: s.agentStates, localSeen: s.localSeen, localForceActive: s.localForceActive });
    if (bucket === "active" && !s.localPaused[agentId]) {
      // Real pause: kill the in-flight process. Its exit flows back through the
      // normal agentState event (idle, via sendToAgent's catch block) — don't
      // fake the state here, let the real one arrive.
      if (s.selectedProjectId) void api.pauseAgent(s.selectedProjectId, agentId);
      return;
    }
    set((st) => {
      const next = { ...st.localPaused };
      if (next[agentId]) delete next[agentId]; else next[agentId] = true;
      return { localPaused: next };
    });
  },

  markReviewed(agentId) {
    set((s) => ({ localSeen: { ...s.localSeen, [agentId]: true } }));
  },

  async approve(agentId) {
    const s = get();
    if (!s.selectedProjectId) throw new Error("No project selected.");
    // real commit — can fail (nothing to commit, git not configured, etc.);
    // only flip to "seen" once it actually succeeds, not optimistically.
    const result = await api.approveDiff(s.selectedProjectId, agentId);
    set((st) => {
      const forceActive = { ...st.localForceActive }; delete forceActive[agentId];
      return { localSeen: { ...st.localSeen, [agentId]: true }, localForceActive: forceActive };
    });
    return result;
  },

  reject(agentId) {
    set((s) => {
      const seen = { ...s.localSeen }; delete seen[agentId];
      return { localForceActive: { ...s.localForceActive, [agentId]: true }, localSeen: seen };
    });
  },
}));

// ── wire the main-process event stream into the store ────────────
api.onEvent((e: RoomEvent) => {
  const s = useStore.getState();
  if (e.kind === "message") window.dispatchEvent(new CustomEvent("artifactRevision", {detail:e}));
  if (e.kind === "running") {
    const runningKeys = { ...s.runningKeys };
    if (e.running) runningKeys[e.projectId] = true; else delete runningKeys[e.projectId];
    useStore.setState({ runningKeys });
    if (!e.running) {
      trySendQueued(e.projectId, null);
      // a meeting/debate roster only means anything while its run is in flight
      useStore.setState({ activeRoomRoster: null });
    }
    void s.refreshProjects();
    return;
  }
  if (e.projectId !== s.selectedProjectId) {
    void s.refreshProjects();
    return;
  }
  switch (e.kind) {
    case "message": {
      const m = e as unknown as Msg;
      useStore.setState({ messages: collapseVisualMessages([...useStore.getState().messages, m]) });
      break;
    }
    case "status":
      if (e.text) s.showToast(String(e.text));
      break;
    case "agentState": {
      const agentId = String(e.agentId);
      const state = String(e.state);
      const prevBucket = bucketOf(agentId, s);
      const agentStates = { ...s.agentStates, [agentId]: state };
      const stateSince = { ...s.stateSince, [agentId]: Date.now() };
      const localForceActive = { ...s.localForceActive }; delete localForceActive[agentId];
      const localSeen = { ...s.localSeen }; if (state !== "done") delete localSeen[agentId];
      const localPaused = { ...s.localPaused };
      const runningKeys = { ...s.runningKeys };
      const key = `${s.selectedProjectId}:${agentId}`;
      if (state === "working") { runningKeys[key] = true; delete localPaused[agentId]; }
      else delete runningKeys[key];
      useStore.setState({ agentStates, stateSince, localForceActive, localSeen, localPaused, runningKeys });
      const nextBucket = bucketOf(agentId, useStore.getState());
      if (nextBucket !== prevBucket) pushTick(agentId, nextBucket === "needs");
      if (nextBucket === "needs" && prevBucket !== "needs") {
        const st = useStore.getState();
        const project = st.projects.find((p) => p.id === st.selectedProjectId);
        const agent = project?.agents.find((a) => a.id === agentId);
        const count = (st.needsInputCounts[agentId] ?? 0) + 1;
        useStore.setState({ needsInputCounts: { ...st.needsInputCounts, [agentId]: count } });
        // heuristic covers claude's known model tiers only — cursor's catalog isn't ours to guess at
        const upgrade: Record<string, string> = { "": "opus", sonnet: "opus", haiku: "sonnet" };
        const suggestion = upgrade[agent?.model ?? ""];
        if (agent && project?.backend === "claude" && count >= 3 && suggestion && !st.modelSuggestion[agentId]) {
          useStore.setState({ modelSuggestion: { ...st.modelSuggestion, [agentId]: suggestion } });
          s.showToast(`${agent.name} keeps needing input — try ${suggestion}?`);
        }
      }
      if (state !== "working") trySendQueued(s.selectedProjectId!, agentId);
      break;
    }
    case "activity": {
      const agentId = String(e.agentId);
      const line = String(e.line);
      const arr = [...(s.activityLog[agentId] ?? [])];
      arr.push({ ts: new Date().toISOString(), agentId, kind: "tool", text: line, raw: line });
      if (arr.length > 500) arr.shift();
      useStore.setState({ activityLog: { ...s.activityLog, [agentId]: arr } });
      pushTick(agentId);
      break;
    }
    case "done":
      break;
  }
});

// M8 multi-account quota switching: a rate-limit/quota phrase seen in an
// agent's output prompts the user toward the account switcher, rather than
// guessing at auto-switching (providers don't expose a reliable "which
// account failed" signal we can act on ourselves).
api.onQuotaEvent(({ projectId, agentId }) => {
  const s = useStore.getState();
  if (projectId !== s.selectedProjectId) return;
  const agent = s.projects.find((p) => p.id === projectId)?.agents.find((a) => a.id === agentId);
  s.showToast(`${agent?.name ?? "Agent"} may have hit a rate limit — switch accounts in Environment → Secrets`);
});
