import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "../store";
import { errorText } from "../lib/errorText";
import type { AllowedStep } from "../../approvals";
import type { Project, Team } from "../types";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="dialogBackdrop open" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div id="modalBox" className="dialogBox" role="dialog" aria-modal="true" aria-label={title}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3>{title}</h3>
          <button aria-label="Close" className="pillBtn iconBtn ghostBtn" onClick={onClose}>&times;</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Give a goal to a team. The lead plans it, and the owner approves the plan on the board. */
export function GoalModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const { refreshProjects, showToast, roles } = useStore.getState();
  const [teams, setTeams] = useState<Team[]>([]);
  const [who, setWho] = useState("");
  const [goal, setGoal] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api.listTeams().then((all) => setTeams(all.filter((t) => t.builtin))); }, []);
  const team = teams.find((t) => t.id === who);
  const missing = team?.members.filter((m) => !project.agents.some((a) => (a.roleId ?? a.id) === m.refId)) ?? [];
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name ?? id;

  const start = async () => {
    setBusy(true);
    try {
      await api.startGoal(project.id, goal, team ? { workflowId: team.id } : { leadId: who.slice("lead:".length) });
      await refreshProjects();
      showToast("The lead is writing the plan");
      onClose();
    } catch (err) { showToast(errorText(err)); setBusy(false); }
  };

  return (
    <Dialog title="New goal" onClose={onClose}>
      <label className="fField"><span className="fLabel">What do you want done?</span>
        <textarea className="fInput" rows={4} autoFocus value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Launch our app on Instagram: one landing text and five post drafts" />
      </label>
      <label className="fField"><span className="fLabel">Who does it?</span>
        <select className="fInput" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="" disabled>Choose a team</option>
          <optgroup label="Company workflows">{teams.map((t) => <option key={t.id} value={t.id}>{t.name}: {t.summary}</option>)}</optgroup>
          {project.agents.length > 0 && <optgroup label="Already in this project">{project.agents.map((a) => <option key={a.id} value={`lead:${a.id}`}>{a.name} leads</option>)}</optgroup>}
        </select>
      </label>
      {team && <p className="dim" style={{ fontSize: 12.5 }}>{roleName(team.members[0].refId)} leads. {missing.length ? `Adds: ${missing.map((m) => roleName(m.refId)).join(", ")}.` : "Everyone is already in the project."}</p>}
      <p className="dim" style={{ fontSize: 12.5 }}>The lead writes a plan first. No one else starts until you approve it.</p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button className="pillBtn ghostBtn" onClick={onClose}>cancel</button>
        <button className="pillBtn fillBtn" disabled={busy || !goal.trim() || !who} onClick={() => void start()}>make a plan</button>
      </div>
    </Dialog>
  );
}

/** Who reports to whom, and who checks whose work. */
export function RelationsModal({ project, onClose }: { project: Project; onClose: () => void }) {
  const { refreshProjects, showToast } = useStore.getState();
  const [allowed, setAllowed] = useState<AllowedStep[]>([]);
  const loadAllowed = () => api.allowedSteps(project.id).then(setAllowed);
  useEffect(() => { void loadAllowed(); }, [project.id]);
  const save = async (id: string, managerId: string | undefined, checkerId: string) => {
    try { await api.setRelations(project.id, id, managerId, checkerId); await refreshProjects(); }
    catch (err) { showToast(errorText(err)); }
  };
  return (
    <Dialog title="Who works with whom" onClose={onClose}>
      <p className="dim" style={{ fontSize: 12.5 }}>A lead can give work to its reports and answers their questions first. Teammates with the same lead can give each other work.</p>
      {project.agents.length === 0 && <p>No agents yet. Start a goal to add a ready-made team.</p>}
      {project.agents.length > 0 && <table className="relationsTable">
        <thead><tr><th>Agent</th><th>Reports to</th><th>Work checked by</th></tr></thead>
        <tbody>{project.agents.map((a) => (
          <tr key={a.id}>
            <th scope="row">{a.name}</th>
            <td><select className="fInput" aria-label={`${a.name} reports to`} value={a.managerId ?? ""} onChange={(e) => void save(a.id, e.target.value || undefined, a.checkerId ?? "")}>
              <option value="">You</option>
              {project.agents.filter((x) => x.id !== a.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select></td>
            <td><select className="fInput" aria-label={`${a.name} is checked by`} value={a.checkerId ?? ""} onChange={(e) => void save(a.id, a.managerId, e.target.value)}>
              <option value="">No one</option>
              {project.agents.filter((x) => x.id !== a.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select></td>
          </tr>
        ))}</tbody>
      </table>}
      {allowed.length > 0 && <section className="allowedSteps">
        <h4>Commands you always allow here</h4>
        <ul>{allowed.map((a) => <li key={a.tool + a.command}><code>{a.command}</code>
          <button className="pillBtn" aria-label={`Stop allowing ${a.command}`} onClick={() => void api.forgetStep(project.id, a.tool, a.command).then(loadAllowed)}>ask again</button></li>)}</ul>
      </section>}
    </Dialog>
  );
}
