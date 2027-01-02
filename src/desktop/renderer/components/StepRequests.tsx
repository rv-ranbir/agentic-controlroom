import "./StepRequests.css";
import { useStore } from "../store";
import { usePendingSteps } from "../lib/usePendingSteps";
import { errorText } from "../lib/errorText";
import type { PendingStep, StepAnswer } from "../../approvals";
import type { Project } from "../types";

const wording = (s: PendingStep) => (typeof s.input.command === "string" ? s.input.command : JSON.stringify(s.input, null, 2));

/** One permission request, with everything the owner needs to decide. */
export function StepCard({ step: s, agentName, projectName, onAnswer }: { step: PendingStep; agentName?: string; projectName?: string; onAnswer: (value: StepAnswer) => void }) {
  return (
    <section data-agent={s.agentId} tabIndex={-1} className="stepRequest" role="alert" aria-label="Permission request">
      <div className="stepText">
        {projectName && <small>{projectName}</small>}
        <strong>{agentName ?? "An agent"} asks to {typeof s.input.command === "string" ? "run this command" : `use ${s.tool}`}</strong>
        {s.input.dangerouslyDisableSandbox === true && <em>It asks to run outside the safety sandbox.</em>}
        <pre tabIndex={0}>{wording(s)}</pre>
        {typeof s.input.description === "string" && <small>The agent says: {s.input.description}</small>}
      </div>
      <div className="stepButtons">
        <button className="pillBtn fillBtn" onClick={() => onAnswer("once")}>allow once</button>
        {s.canRepeat && <button className="pillBtn" title="Only this exact command, only in this project" onClick={() => onAnswer("always")}>always allow</button>}
        <button className="pillBtn" onClick={() => onAnswer("no")}>don't allow</button>
      </div>
    </section>
  );
}

/** An agent is waiting for the owner's permission. Shown on every project screen until it is answered. */
export function StepRequests({ project }: { project: Project }) {
  const [steps, load] = usePendingSteps(project.id);
  const answer = async (id: string, value: StepAnswer) => {
    try { await api.answerStep(project.id, id, value); } catch (err) { useStore.getState().showToast(errorText(err)); }
    await load();
  };
  return <>{steps.map((s) => <StepCard key={s.id} step={s} agentName={project.agents.find((a) => a.id === s.agentId)?.name} onAnswer={(value) => void answer(s.id, value)} />)}</>;
}
