import "./NeedsYou.css";
import { useEffect, useState } from "react";
import { useStore, type View } from "../store";
import { errorText } from "../lib/errorText";
import { StepCard } from "./StepRequests";
import type { Need, NeedKind } from "../../needsYou";

const KINDS: Record<Exclude<NeedKind, "step">, { label: string; open: string; view: View }> = {
  question: { label: "Question", open: "answer", view: "board" },
  chat: { label: "Question", open: "open chat", view: "room" },
  plan: { label: "Plan to approve", open: "see plan", view: "board" },
  ideas: { label: "Ideas to approve", open: "see ideas", view: "videos" },
  stopped: { label: "Stopped", open: "open board", view: "board" },
  problem: { label: "Problem", open: "open project", view: "room" },
};

/** Everything that waits for the owner, from every project. */
export function NeedsYou() {
  const [needs, setNeeds] = useState<Need[]>();
  const [problem, setProblem] = useState("");
  const load = async () => {
    try { setNeeds(await api.listNeeds()); setProblem(""); } catch (err) { setProblem(errorText(err)); }
  };
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 2000);
    return () => clearInterval(id);
  }, []);

  const act = async (action: () => Promise<unknown>) => {
    try { await action(); } catch (err) { useStore.getState().showToast(errorText(err)); }
    await load();
  };
  const open = async (n: Need, view: View) => {
    const { projects, selectProject, selectAgent, showView } = useStore.getState();
    const project = projects.find((p) => p.id === n.projectId);
    if (!project) return;
    await selectProject(project);
    if (n.kind === "chat") selectAgent(n.agentId!);
    showView(view);
  };

  if (!needs && !problem) return null;
  return (
    <section className="needs" aria-label="Needs you">
      <h2>Needs you{!!needs?.length && <span>{needs.length}</span>}</h2>
      {problem && <p role="alert">This list could not be updated. {problem}</p>}
      {needs?.length === 0 && !problem && <p>Nothing is waiting for you.</p>}
      {needs?.filter((n) => n.step).map((n) => (
        <StepCard key={n.key} step={n.step!} agentName={n.agentName} projectName={n.projectName} onAnswer={(value) => void act(() => api.answerStep(n.projectId, n.step!.id, value))} />
      ))}
      <ul>
        {needs?.map((n) => {
          if (n.kind === "step") return null;
          const kind = KINDS[n.kind];
          return (
            <li key={n.key} className={`is-${n.kind}`}>
              <div className="needText">
                <small><b>{kind.label}</b> · {n.projectName}{n.agentName && ` · ${n.agentName}`}</small>
                <strong>{n.title}</strong>
                {n.note && <span>{n.note}</span>}
              </div>
              {n.kind === "chat" && <button className="pillBtn" aria-label={`Clear: ${n.agentName} in ${n.projectName}`} onClick={() => void act(() => api.clearNeed(n.projectId, n.agentId!))}>clear</button>}
              <button className="pillBtn" aria-label={`${kind.open}: ${n.title} in ${n.projectName}`} onClick={() => void open(n, kind.view)}>{kind.open}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
