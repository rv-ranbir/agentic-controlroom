import "./StepRequests.css";
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { errorText } from "../lib/errorText";
import type { PendingStep, StepAnswer } from "../../approvals";
import type { Project } from "../types";

const wording = (s: PendingStep) => (typeof s.input.command === "string" ? s.input.command : JSON.stringify(s.input, null, 2));

/** An agent is waiting for the owner's permission. Shown on every project screen until it is answered. */
export function StepRequests({ project }: { project: Project }) {
  const [steps, setSteps] = useState<PendingStep[]>([]);
  const load = () => api.listSteps(project.id).then(setSteps);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 1000);
    return () => clearInterval(id);
  }, [project.id]);
  const answer = async (id: string, value: StepAnswer) => {
    try { await api.answerStep(project.id, id, value); } catch (err) { useStore.getState().showToast(errorText(err)); }
    await load();
  };
  return (
    <>
      {steps.map((s) => (
        <section key={s.id} className="stepRequest" role="alert" aria-label="Permission request">
          <div className="stepText">
            <strong>{project.agents.find((a) => a.id === s.agentId)?.name ?? "An agent"} asks to {typeof s.input.command === "string" ? "run this command" : `use ${s.tool}`}</strong>
            {s.input.dangerouslyDisableSandbox === true && <em>It asks to run outside the safety sandbox.</em>}
            <pre tabIndex={0}>{wording(s)}</pre>
            {typeof s.input.description === "string" && <small>The agent says: {s.input.description}</small>}
          </div>
          <div className="stepButtons">
            <button className="pillBtn fillBtn" onClick={() => void answer(s.id, "once")}>allow once</button>
            {s.canRepeat && <button className="pillBtn" title="Only this exact command, only in this project" onClick={() => void answer(s.id, "always")}>always allow</button>}
            <button className="pillBtn" onClick={() => void answer(s.id, "no")}>don't allow</button>
          </div>
        </section>
      ))}
    </>
  );
}
