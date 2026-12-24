import { useState, type CSSProperties } from "react";
import { useStore } from "../store";
import type { Bucket } from "../types";
import { bucketOf, colorFor, elapsedLabel, initials } from "../lib/agents";
import { useNow } from "../lib/useNow";
import { TeamsModal } from "./TeamsModal";

const BUCKETS: [Bucket, string][] = [
  ["needs", "Needs input"],
  ["review", "To review"],
  ["active", "Active"],
  ["seen", "Seen"],
  ["idle", "Inactive"],
];

function rowMeta(agentId: string, bucket: Bucket, stateSince: Record<string, number>): { text: string; color?: string } {
  switch (bucket) {
    case "needs": return { text: "reply ⏎" };
    case "review": return { text: "review" };
    case "active": return { text: elapsedLabel(stateSince[agentId]), color: "var(--live)" };
    case "seen": return { text: "✓" };
    default: return { text: "" };
  }
}

export function Roster({ onAddAgent }: { onAddAgent: () => void }) {
  useNow();
  const selectedProjectId = useStore((s) => s.selectedProjectId);
  const project = useStore((s) => s.projects.find((p) => p.id === selectedProjectId));
  const selectedAgent = useStore((s) => s.selectedAgent);
  const splitAgent = useStore((s) => s.splitAgent);
  const agentStates = useStore((s) => s.agentStates);
  const stateSince = useStore((s) => s.stateSince);
  const localSeen = useStore((s) => s.localSeen);
  const localForceActive = useStore((s) => s.localForceActive);
  const { selectAgent, toggleSplit, showView, restoreAgent, removeAgent } = useStore.getState();
  const [teamsOpen, setTeamsOpen] = useState(false);

  return (
    <aside id="roster">
      <div id="rosterTop">
        <button className="pillBtn ghostBtn mono" title="Back to launcher" onClick={() => showView("launcher")}>&larr;</button>
        <span className="mono dim" style={{ fontSize: 10, letterSpacing: ".1em", textTransform: "uppercase" }}>Agents</span>
        <button className="pillBtn ghostBtn mono" onClick={() => setTeamsOpen(true)}>+ team</button>
        <button className="pillBtn ghostBtn mono" onClick={onAddAgent}>+ agent</button>
      </div>
      {teamsOpen && <TeamsModal onClose={() => setTeamsOpen(false)} />}
      <div id="rosterList">
        {!project && <div className="rosterEmpty">Select a project.</div>}
        {project && project.agents.length === 0 && <div className="rosterEmpty">No agents yet. Click + agent.</div>}
        {project && BUCKETS.map(([bucket, label]) => {
          const inGroup = project.agents.filter((a) => bucketOf(a.id, { agentStates, localSeen, localForceActive }) === bucket);
          if (inGroup.length === 0) return null;
          return (
            <div key={bucket}>
              <div className="bucketHead"><span>{label}</span><span className="n">{inGroup.length}</span></div>
              {inGroup.map((a) => {
                const meta = rowMeta(a.id, bucket, stateSince);
                return (
                  <div
                    key={a.id}
                    className={`agentRow st-${bucket}${bucket === "idle" ? " idle" : ""}${selectedAgent === a.id ? " sel" : ""}${splitAgent === a.id ? " splitSel" : ""}`}
                    style={{ "--dotcolor": colorFor(a.id) } as CSSProperties}
                    title="Click to open · Ctrl/Cmd+click to open side-by-side (split view)"
                    onClick={(e) => { if (e.ctrlKey || e.metaKey) toggleSplit(a.id); else selectAgent(a.id); }}
                  >
                    <div className="mono2">{initials(a.name)}</div>
                    <div className="rInfo">
                      <div className="rTitle">{a.name}</div>
                      {bucket !== "idle" && <div className="rSub">{project.name}</div>}
                    </div>
                    <div className="rMeta" style={meta.color ? { color: meta.color } : undefined}>{meta.text}</div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {!!project?.archivedAgents?.length && (
          <details className="archivedAgents">
            <summary>Archived ({project.archivedAgents.length})</summary>
            {project.archivedAgents.map((a) => (
              <div key={a.id}>
                <span title={a.name}>{a.name}</span>
                <button type="button" className="pillBtn ghostBtn mono" aria-label={`Restore ${a.name}`} onClick={() => void restoreAgent(a.id)}>restore</button>
                <button type="button" className="pillBtn ghostBtn mono" aria-label={`Delete ${a.name}`} onClick={() => void removeAgent(a.id)}>delete</button>
              </div>
            ))}
          </details>
        )}
      </div>
      <div id="rosterFooter" className="mono dim">
        <span>j / k &middot; walk</span>
        <span>{project?.agents.length ?? 0}</span>
      </div>
    </aside>
  );
}
