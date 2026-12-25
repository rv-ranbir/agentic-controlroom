import "./TaskBoard.css";
import { TopBar } from "./TopBar";
import { GoalModal, RelationsModal } from "./CompanyModals";
import { errorText } from "../lib/errorText";
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { colorFor, initials } from "../lib/agents";
import type { Project, TaskItem } from "../types";

const COLUMNS: { id: TaskItem["status"]; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "in_progress", label: "In progress" },
  { id: "done", label: "Done" },
];

/** Color on the board means status only: what needs the owner, what moves by itself, and what is finished. */
function stateOf(t: TaskItem): { id: "you" | "working" | "stopped" | "line" | "done" | "idle"; label: string } {
  if (t.status === "done") return { id: "done", label: "Done" };
  if (t.running) return { id: "working", label: "Working…" };
  if (t.waiting === "owner") return { id: "you", label: "Needs you" };
  if (/^(Stopped|Paused)/.test(t.note ?? "")) return { id: "stopped", label: t.note!.startsWith("Paused") ? "Paused" : "Stopped" };
  if (t.waiting === "team") return { id: "line", label: "Team at work" };
  if (t.queued) return { id: "line", label: "In line" };
  return { id: "idle", label: t.assigneeAgentId ? "Not started" : "No owner" };
}

export function TaskBoard() {
  const selectedProjectId = useStore((s) => s.selectedProjectId);
  const project = useStore((s) => s.projects.find((p) => p.id === selectedProjectId));
  const { showView, showToast } = useStore.getState();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [open, setOpen] = useState<"task" | "goal" | "team" | null>(null);
  const [asking, setAsking] = useState<string[]>([]); // agents waiting for permission
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const refresh = () => {
    if (!selectedProjectId) return;
    void api.listTasks(selectedProjectId).then(setTasks);
    void api.listSteps(selectedProjectId).then((list) => setAsking(list.map((s) => s.agentId)));
  };
  useEffect(refresh, [selectedProjectId]);
  // agents add and move tasks themselves, so keep the open board current
  useEffect(() => {
    const id = setInterval(refresh, 1500);
    return () => clearInterval(id);
  }, [selectedProjectId]);

  if (!project) {
    return (
      <div className="viewRoot workspaceView viewTaskBoard">
      <TopBar />
        <header className="rvHeader">
          <button className="pillBtn ghostBtn mono" onClick={() => showView("room")}>&larr; back</button>
        </header>
        <div className="rvEmpty">No project selected.</div>
      </div>
    );
  }

  const setStatus = async (t: TaskItem, status: TaskItem["status"]) => {
    await api.updateTask(project.id, t.id, { status, note: undefined, queued: false, waiting: undefined, next: undefined });
    refresh();
  };

  const setAssignee = async (t: TaskItem, assigneeAgentId: string) => {
    await api.updateTask(project.id, t.id, { assigneeAgentId: assigneeAgentId || undefined });
    refresh();
  };

  const remove = async (t: TaskItem) => {
    const under = tasks.filter((x) => x.parentId === t.id).length;
    if (under && !window.confirm(`Remove "${t.title}" and the tasks under it?`)) return;
    await act(() => api.removeTask(project.id, t.id));
  };

  const factChecker = project.agents.find((a) => (a.roleId ?? a.id) === "fact-checker")?.id ?? "";
  const checkerOf = (t: TaskItem) => {
    const id = t.checkerAgentId ?? project.agents.find((a) => a.id === t.assigneeAgentId)?.checkerId ?? factChecker;
    return id === t.assigneeAgentId ? "" : id;
  };

  const act = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) showToast(done);
    } catch (err) { showToast(errorText(err)); }
    refresh();
  };

  const send = (t: TaskItem) => act(async () => {
    await api.updateTask(project.id, t.id, { checkerAgentId: checkerOf(t) });
    await api.sendTask(project.id, t.id);
  }, `Sent "${t.title}"`);

  const answer = (t: TaskItem, approve: boolean) => act(async () => {
    await api.answerTask(project.id, t.id, answers[t.id] ?? "", approve);
    setAnswers((a) => ({ ...a, [t.id]: "" }));
  });

  const name = (id?: string) => project.agents.find((a) => a.id === id)?.name;

  const goalOf = (t: TaskItem): TaskItem => {
    const parent = tasks.find((x) => x.id === t.parentId);
    return parent ? goalOf(parent) : t;
  };

  const card = (t: TaskItem) => {
    const top = goalOf(t);
    const doer = t.next === "check" ? t.checkerAgentId : t.next === "ask-lead" ? tasks.find((x) => x.id === t.parentId)?.assigneeAgentId : t.assigneeAgentId;
    const wantsStep = !!t.running && !!doer && asking.includes(doer);
    const state = top !== t && !top.planOk && t.queued && !t.running ? { id: "idle", label: "Waits for your approval" } as const
      : wantsStep ? { id: "you", label: "Needs you" } as const : stateOf(t);
    const agent = project.agents.find((a) => a.id === t.assigneeAgentId);
    const goal = tasks.find((x) => x.id === t.parentId);
    const under = tasks.filter((x) => x.parentId === t.id);
    const finished = under.filter((x) => x.status === "done").length;
    const stuck = under.filter((x) => ["you", "stopped"].includes(stateOf(x).id)).length;
    const waitsFor = t.status === "done" ? [] : (t.after ?? []).map((id) => tasks.find((x) => x.id === id)).filter((x) => x && x.status !== "done").map((x) => x!.title);
    const plan = t.waiting === "owner" && !t.parentId && !t.planOk && under.length > 0;
    const checker = checkerOf(t);
    return (
      <article key={t.id} aria-label={t.title} className={`taskCard is-${state.id}`}>
        <div className="taskTop">
          <span className="taskState">{state.label}</span>
          {under.length > 0 && <span className="taskKind">Goal</span>}
          <button aria-label={`Remove ${t.title}`} title="Remove" className="taskRemove" onClick={() => void remove(t)}>&times;</button>
        </div>
        <h3 className="taskTitle">{t.title}</h3>
        {goal && <div className="taskGoal">Part of: {goal.title}</div>}
        {t.description && !under.length && t.description !== t.title && <p className="taskBrief">{t.description}</p>}
        {under.length > 0 && !plan && (
          <div className="taskProgress">
            <progress max={under.length} value={finished} aria-label={`${t.title} progress`} />
            <span>{finished} of {under.length} tasks done{stuck > 0 && <strong> · {stuck} need{stuck === 1 ? "s" : ""} you</strong>}</span>
          </div>
        )}
        {wantsStep && <div role="status" className="taskNote">{name(doer)} asks to run a step. Answer at the top of this page.</div>}
        {t.note && !t.running && t.note !== state.label && <div role="status" className="taskNote">{t.note}</div>}
        {waitsFor.length > 0 && <div className="taskNote">Starts after: {waitsFor.join(", ")}</div>}
        {!!t.attachments?.length && (
          <div className="taskFiles">
            {t.attachments.map((path) => <button key={path} title={path} className="pillBtn" onClick={() => void api.openAttachment(path)}>&#128206; {path.split(/[\\/]/).pop()}</button>)}
          </div>
        )}
        {t.waiting === "owner" && (
          <div className="taskAnswer">
            {plan && <ol>{under.map((x) => <li key={x.id}>{x.title} <em>{name(x.assigneeAgentId)}</em></li>)}</ol>}
            <textarea aria-label={`Answer for ${t.title}`} rows={2} value={answers[t.id] ?? ""} placeholder={plan ? "What should change in the plan?" : "Your answer"} onChange={(e) => setAnswers((a) => ({ ...a, [t.id]: e.target.value }))} />
            <div className="taskActions">
              {plan && <button className="pillBtn fillBtn" onClick={() => void answer(t, true)}>approve plan</button>}
              <button className={`pillBtn${plan ? "" : " fillBtn"}`} disabled={!(answers[t.id] ?? "").trim()} onClick={() => void answer(t, false)}>{plan ? "ask for changes" : "answer"}</button>
            </div>
          </div>
        )}
        {(t.result || !!t.comments?.length) && (
          <details className="taskMore" open={t.waiting === "owner" || undefined}>
            <summary>Result{t.comments?.length ? ` and ${t.comments.length} comment${t.comments.length === 1 ? "" : "s"}` : ""}</summary>
            {t.result && <div className="taskText">{t.result}</div>}
            {t.comments?.map((c, i) => <div key={i} className="taskText"><strong>{c.by}:</strong> {c.text}</div>)}
          </details>
        )}
        <details className="taskMore" open={!t.assigneeAgentId || undefined}>
          <summary>Details</summary>
          {t.description && <div className="taskText">{t.description}</div>}
          <label>Owner
            <select value={t.assigneeAgentId ?? ""} disabled={t.running} onChange={(e) => void setAssignee(t, e.target.value)}>
              <option value="">Unassigned</option>
              {project.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          {t.assigneeAgentId && project.agents.length > 1 && (
            <label>Checked by
              <select disabled={t.running} value={checker} onChange={(e) => void api.updateTask(project.id, t.id, { checkerAgentId: e.target.value }).then(refresh)}>
                <option value="">No one</option>
                {project.agents.filter((a) => a.id !== t.assigneeAgentId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          )}
          {!t.running && (
            <label>Column
              <select value={t.status} onChange={(e) => void setStatus(t, e.target.value as TaskItem["status"])}>
                {COLUMNS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
          )}
          <div className="taskGoal">Created by {t.createdBy}</div>
        </details>
        <footer className="taskFoot">
          {agent ? <span className="monogram mono" aria-hidden="true" style={{ width: 24, height: 24, fontSize: 9.5, background: colorFor(agent.id) }}>{initials(agent.name)}</span> : null}
          <span className="taskWho">{agent?.name ?? "Unassigned"}{agent && checker && <small>Checker: {name(checker)}</small>}</span>
          {(t.running || (t.queued && t.waiting !== "owner" && state.id !== "idle")) && <button className="pillBtn" onClick={() => void act(() => api.pauseTask(project.id, t.id))}>pause</button>}
          {t.assigneeAgentId && !t.running && !t.queued && t.waiting !== "owner" && (
            <button className={`pillBtn${t.status === "done" ? "" : " fillBtn"}`} onClick={() => void send(t)}>{t.status === "done" ? "run again" : "send"}</button>
          )}
        </footer>
      </article>
    );
  };

  return (
    <div className="viewRoot workspaceView viewTaskBoard">
      <TopBar />
      <header className="rvHeader">
        <button className="pillBtn ghostBtn mono" onClick={() => showView("room")}>&larr; back</button>
        <span className="rvName">{project.name}</span>
        <span className="dim mono" style={{ fontSize: 10.5 }}>Task board</span>
        <div className="spacer" />
        <button className="pillBtn ghostBtn mono" onClick={() => setOpen("team")}>team</button>
        <button className="pillBtn ghostBtn mono" onClick={() => setOpen("task")}>+ task</button>
        <button className="pillBtn fillBtn mono" onClick={() => setOpen("goal")}>+ goal</button>
      </header>
      <div className="taskColumns">
        {COLUMNS.map((col) => {
          const list = tasks.filter((t) => t.status === col.id);
          return (
            <section className="taskColumn" key={col.id} aria-label={col.label}>
              <h2>{col.label} <span>{list.length}</span></h2>
              <div className="taskList">
                {list.map(card)}
                {list.length === 0 && <div className="boardEmpty"><strong>{col.id === "todo" ? "Plan your next task" : col.id === "in_progress" ? "Nothing in progress" : "Completed work lives here"}</strong><p>{col.id === "todo" ? "Capture a clear outcome and choose an owner." : col.id === "in_progress" ? "Tasks move here when an agent starts them." : "Finished tasks stay here as a record."}</p>{col.id === "todo" && <button className="pillBtn" onClick={() => setOpen("task")}>Create a task</button>}</div>}
              </div>
            </section>
          );
        })}
      </div>
      {open === "task" && <NewTaskModal project={project} onClose={() => setOpen(null)} onCreated={refresh} />}
      {open === "goal" && <GoalModal project={project} onClose={() => { setOpen(null); refresh(); }} />}
      {open === "team" && <RelationsModal project={project} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function NewTaskModal({ project, onClose, onCreated, defaultReportedBy, defaultAssignee, defaultTitle, defaultDescription, defaultAttachments, sourcePlanningMessageId }: {
  project: Project; onClose: () => void; onCreated: () => void; defaultReportedBy?: string; defaultAssignee?: string;
  defaultTitle?: string; defaultDescription?: string; defaultAttachments?: string[]; sourcePlanningMessageId?: string;
}) {
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [description, setDescription] = useState(defaultDescription ?? "");
  const [assignee, setAssignee] = useState(defaultAssignee ?? "");
  const [createdBy, setCreatedBy] = useState<string>(defaultReportedBy ?? "pm");
  const [attachments, setAttachments] = useState<string[]>(defaultAttachments ?? []);
  const [pathInput, setPathInput] = useState("");
  const [capturing, setCapturing] = useState(false);

  const addScreenshot = async () => {
    setCapturing(true);
    try {
      const path = await api.captureScreenshot(project.id, assignee || undefined);
      setAttachments((a) => [...a, path]);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
    } finally {
      setCapturing(false);
    }
  };

  const addFile = async () => {
    const path = await api.pickAttachment();
    if (path) setAttachments((a) => [...a, path]);
  };

  const create = async () => {
    if (!title.trim()) return;
    await api.createTask(project.id, title.trim(), description.trim(), assignee || undefined, createdBy, attachments.length ? attachments : undefined, sourcePlanningMessageId);
    onCreated();
    onClose();
  };

  return (
    <div className="dialogBackdrop open" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div id="modalBox" className="dialogBox">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3>New task &mdash; <span className="dim" style={{ fontFamily: "var(--font-body)", fontSize: 13 }}>{project.name}</span></h3>
          <button className="pillBtn iconBtn ghostBtn" onClick={onClose}>&times;</button>
        </div>
        <div className="fField"><span className="fLabel">Title</span>
          <input className="fInput" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Add enemy AI" />
        </div>
        <div className="fField"><span className="fLabel">Description</span>
          <textarea className="fInput" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What needs doing" />
        </div>
        <div className="fField"><span className="fLabel">Assignee</span>
          <select className="fInput mono" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Unassigned</option>
            {project.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="fField"><span className="fLabel">Created by</span>
          {defaultReportedBy ? (
            <div className="dim mono" style={{ fontSize: 12 }}>{defaultReportedBy}</div>
          ) : (
            <div className="segGroup">
              {(["pm", "sm", "user"] as const).map((r) => (
                <div key={r} className={`segOpt${createdBy === r ? " on" : ""}`} onClick={() => setCreatedBy(r)}>{r.toUpperCase()}</div>
              ))}
            </div>
          )}
        </div>
        <div className="fField">
          <span className="fLabel">Attachments &mdash; <span style={{ textTransform: "none", letterSpacing: 0 }}>evidence, design files</span></span>
          {attachments.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 }}>
              {attachments.map((p, i) => (
                <div key={i} className="mono dim" style={{ display: "flex", justifyContent: "space-between", fontSize: 11, gap: 8 }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p}</span>
                  <span style={{ cursor: "pointer", flexShrink: 0 }} onClick={() => setAttachments((a) => a.filter((_, j) => j !== i))}>&times;</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="fInput mono"
              style={{ flex: 1 }}
              placeholder="paste a file path, or…"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && pathInput.trim()) { setAttachments((a) => [...a, pathInput.trim()]); setPathInput(""); } }}
            />
            <button className="pillBtn ghostBtn mono" disabled={capturing} onClick={() => void addScreenshot()}>{capturing ? "…" : "+ screenshot"}</button>
            <button className="pillBtn ghostBtn mono" onClick={() => void addFile()}>+ file</button>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button className="pillBtn ghostBtn" onClick={onClose}>cancel</button>
          <button className="pillBtn fillBtn" onClick={() => void create()}>create task</button>
        </div>
      </div>
    </div>
  );
}
