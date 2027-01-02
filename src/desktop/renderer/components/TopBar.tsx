import "./Navigation.css";
import { LoginNotice } from "./Logins";
import { StepRequests } from "./StepRequests";
import { MoreMenu } from "./MoreMenu";
import { CapabilityPanel } from "./CapabilityPanel";
import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { BACKENDS, effectiveBackends } from "../lib/backends";
import type { AdminConfig, Project } from "../types";

const MORE = [{ id: "meeting", label: "meeting" }, { id: "debate", label: "debate" }, { id: "chat", label: "chat" }, { id: "ide", label: "files" }, { id: "env", label: "env" }] as const;

function isRunning(runningKeys: Record<string, true>, p: Project): boolean {
  return Object.keys(runningKeys).some((k) => k === p.id || k.startsWith(p.id + ":"));
}

export function TopBar() {
  const projects = useStore((s) => s.projects);
  const selectedProjectId = useStore((s) => s.selectedProjectId);
  const branch = useStore((s) => s.branch);
  const toast = useStore((s) => s.toast);
  const runningKeys = useStore((s) => s.runningKeys);
  const theme = useStore((s) => s.theme);
  const view = useStore(s => s.view);
  const { selectProject, createProject, removeProject, updateProjectBackend, toggleTheme, showView } = useStore.getState();
  const selected = projects.find((p) => p.id === selectedProjectId);
  const inMore = MORE.find((item) => item.id === view);
  const [open, setOpen] = useState(false);
  const [capabilitiesOpen,setCapabilitiesOpen]=useState(false);
  const [dashboard,setDashboard]=useState<{label:string;url:string}|null>(null);
  useEffect(()=>{let active=true;setDashboard(null);if(selectedProjectId)void api.getProjectDashboard(selectedProjectId).then(value=>{if(active)setDashboard(value);}).catch(()=>{});return ()=>{active=false;};},[selectedProjectId]);
  const [adminConfig, setAdminConfig] = useState<AdminConfig | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { void api.getAdminConfig().then(setAdminConfig); }, []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [open]);

  return (
    <header id="topbar" className="projectTopbar">
      {capabilitiesOpen&&selected&&<CapabilityPanel key={selected.id} project={selected} onClose={()=>setCapabilitiesOpen(false)}/>}
      <div className="projectBar">
        <button className="pillBtn ghostBtn" title="All projects, and what needs you" onClick={() => showView("launcher")}>&larr; projects</button>
        <button ref={btnRef} className="pillBtn switcher" title={branch ? `Branch: ${branch}` : undefined} onClick={() => setOpen((v) => !v)}>
          {selected ? selected.name : "No project"} <span className="chev">▾</span>
        </button>
        {selected && <nav className="projectNavigation" aria-label="Project navigation">
          {([{id:'room',label:'room'},{id:'floor',label:'floor'},{id:'planning',label:'planning'},{id:'board',label:'board'},{id:'videos',label:'videos'},{id:'workflows',label:'workflows'}] as const).map(item => <button key={item.id} type="button" aria-current={view === item.id ? 'page' : undefined} onClick={() => showView(item.id)}>{item.label}</button>)}
          <MoreMenu label={inMore?.label ?? "more"} current={!!inMore}>
            {MORE.map(item => <button key={item.id} type="button" onClick={() => showView(item.id)}>{item.label}</button>)}
            <button type="button" onClick={() => setCapabilitiesOpen(true)}>capabilities</button>
          </MoreMenu>
        </nav>}
        <div className="spacer" />
        {toast && <span className="dim toast" role="status">{toast}</span>}
        {selectedProjectId&&dashboard&&<button className="pillBtn ghostBtn" onClick={()=>void api.openProjectDashboard(selectedProjectId).catch(error=>useStore.getState().showToast(String(error)))}>{dashboard.label}</button>}
        <button className="pillBtn ghostBtn" onClick={() => showView("admin")}>settings</button>
        <button className="pillBtn ghostBtn iconBtn" title="Toggle theme" onClick={toggleTheme}>
          {theme === "light" ? "☀" : "☽"}
        </button>
      </div>
      {selected && <LoginNotice project={selected} />}
      {selected && <StepRequests key={selected.id} project={selected} />}
      {open && (
        <div id="projectMenu" ref={menuRef}>
          {projects.length === 0 && <div className="menuEmpty">No projects yet.</div>}
          {projects.map((p) => (
            <div
              key={p.id}
              className="menuItem"
              onClick={() => { void selectProject(p); setOpen(false); }}
            >
              <span className="statusDot" style={{ background: isRunning(runningKeys, p) ? "var(--live)" : "var(--rule)" }} />
              <span className="mName" title={p.path}>{p.name}</span>
              <select
                className="mono"
                value={p.backend}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateProjectBackend(p.id, e.target.value as Project["backend"])}
              >
                {(adminConfig ? effectiveBackends(adminConfig, p) : BACKENDS.map((b) => b.id)).map((id) => (
                  <option key={id} value={id}>{id}</option>
                ))}
              </select>
              <button type="button" className="chipRemove" title="Remove project" aria-label={`Remove ${p.name}`} onClick={(e) => { e.stopPropagation(); setOpen(false); void removeProject(p.id); }}>&times;</button>
            </div>
          ))}
          <div className="menuDivider" />
          <div className="menuItem" onClick={() => { setOpen(false); void createProject(); }}>
            <span className="mName">+ New project&hellip;</span>
          </div>
          <div className="menuItem" onClick={() => { setOpen(false); showView("launcher"); }}>
            <span className="mName">Back to launcher</span>
          </div>
        </div>
      )}
    </header>
  );
}
