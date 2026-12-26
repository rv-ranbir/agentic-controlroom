import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { agentIdOf } from "../lib/agents";
import type { PendingStep } from "../../approvals";
import { CAMPUS_ROOMS, TEAM_COLORS } from "../lib/campus3dWorld";
import { createOfficeEngine, type Graphics, type OfficeEngine, type PersonView } from "../lib/campus3dEngine";
import { drawResult } from "../lib/campus3dScreens";
import { campusDelegates } from "../../campus3dDelegation";
import { STUDIO_STAGES, studioCrew, studioPieces, studioSpot } from "../../campusStudio";
import { errorText } from "../lib/errorText";
import { deskPage, deskTeams, deskWork, jobStyle } from "../../campus3dDesks";
import type { SubagentRecord } from "../../subagentPresence";
import type { Msg, OfficeSession, Project, TaskItem } from "../types";
import "./Campus3D.css";

type GalleryArtifact = { id: string; title: string; kind: string; createdAt: string };
const results = api as unknown as { listArtifacts(projectId: string): Promise<GalleryArtifact[]>; openArtifact(projectId: string, id: string, mode: "app"): Promise<void> };
interface Props {
  project: Project;
  sessions: OfficeSession[];
  agentStates: Record<string, string>;
  messages: Msg[];
  steps: PendingStep[];
  selectedAgent: string | null;
  onSelectAgent: (id: string) => void;
  onRoom: (kind: "meeting" | "planning" | "debate" | "workflows" | "results") => void;
  onFallback: () => void;
  subagents: SubagentRecord[];
  selectedSubagent: string | null;
  onSelectSubagent: (record: SubagentRecord) => void;
}
const LOOK_KEY = "office-3d-look";
function savedLook(dark: boolean): { night: boolean; graphics: Graphics; studio: boolean } {
  let saved: { night?: unknown; graphics?: unknown; studio?: unknown } = {};
  try { saved = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") ?? {}; } catch { /* use the defaults */ }
  return { night: typeof saved.night === "boolean" ? saved.night : dark, graphics: saved.graphics === "calm" || saved.graphics === "simple" ? saved.graphics : "full", studio: saved.studio === true };
}

export function Campus3D(props: Props) {
  const { project, sessions, agentStates, messages, steps, selectedAgent, onRoom, onFallback, subagents, selectedSubagent } = props;
  const host = useRef<HTMLDivElement>(null), engine = useRef<OfficeEngine | null>(null), latest = useRef(props);
  latest.current = props;
  const dark = useStore((s) => s.theme === "dark");
  const [look, setLookState] = useState(() => savedLook(dark));
  const [failure, setFailure] = useState(""), [ready, setReady] = useState(0); // counts the scenes made, so a new one gets everything drawn again
  const [traffic, setTraffic] = useState({ moving: 0, waiting: 0, unreachable: [] as string[] });
  const [panel, setPanel] = useState<"people" | "work" | "gallery" | "pieces" | null>(null);
  const [pieceId, setPieceId] = useState<string | null>(null), [change, setChange] = useState("");
  const [page, setPage] = useState(0), [workPage, setWorkPage] = useState(0);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [artifacts, setArtifacts] = useState<GalleryArtifact[]>([]), [galleryMessage, setGalleryMessage] = useState("Loading results…"), [refresh, setRefresh] = useState(0), [images, setImages] = useState(0);

  const setLook = (next: Partial<typeof look>) => { const value = { ...look, ...next }; setLookState(value); localStorage.setItem(LOOK_KEY, JSON.stringify(value)); };

  // the board changes on its own while agents work
  useEffect(() => {
    let active = true;
    const load = () => { if (!document.hidden) void api.listTasks(project.id).then((next) => { if (active) setTasks((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next)); }).catch(() => {}); };
    load();
    const id = setInterval(load, 1500);
    return () => { active = false; clearInterval(id); };
  }, [project.id]);

  useEffect(() => {
    let active = true;
    const load = () => {
      if (document.hidden) return;
      void results.listArtifacts(project.id).then((items) => {
        if (!active) return;
        const next = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setArtifacts((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
        setGalleryMessage(next.length ? "" : "No published results yet.");
      }).catch(() => { if (active) { setArtifacts([]); setGalleryMessage("Could not load results. Refresh to try again."); } });
    };
    load();
    const id = setInterval(load, 10000);
    document.addEventListener("visibilitychange", load);
    return () => { active = false; clearInterval(id); document.removeEventListener("visibilitychange", load); };
  }, [project.id, refresh]);
  const openResult = (id: string) => void results.openArtifact(latest.current.project.id, id, "app").catch(() => setGalleryMessage("Could not open that result."));

  const crew = useMemo(() => studioCrew(project.agents), [project.agents]), studio = look.studio && crew.length > 0;
  const pieces = useMemo(() => studioPieces(tasks, new Set(crew)), [tasks, crew]), piece = pieces.find((p) => p.id === pieceId), forYou = pieces.filter((p) => p.needsYou).length;
  const size = studio ? 8 : 12;
  const teams = useMemo(() => (studio ? [{ id: "studio", name: "Marketing", agentIds: crew }] : deskTeams(project.agents)), [project.agents, crew, studio]);
  const order = teams.flatMap((t) => t.agentIds), pages = Math.max(1, Math.ceil(order.length / size)), floor = Math.min(page, pages - 1);
  const plan = useMemo(() => deskPage(teams, floor, size).map((t) => ({ name: t.name, agentIds: t.agentIds, color: TEAM_COLORS[teams.findIndex((x) => x.id === t.id) % TEAM_COLORS.length] })), [teams, floor, size]);
  const here = new Set(plan.flatMap((t) => t.agentIds));
  const work = campusDelegates(subagents, project.id, here, workPage + 1);
  const asking = new Set(steps.map((s) => s.agentId));
  const stateOf = (id: string) => deskWork(id, sessions.some((s) => s.agentIds.includes(id)) ? "working" : agentStates[id], tasks, asking);
  const needYou = project.agents.filter((a) => ["asks", "needs"].includes(stateOf(a.id).mode));

  const nameOf = (id?: string) => project.agents.find((a) => a.id === id)?.name ?? "Someone";
  const openPiece = (id: string | null) => { setPieceId(id); setChange(""); setPanel("pieces"); };
  const answerPiece = async (action: () => Promise<unknown>, done: string) => {
    try { await action(); setChange(""); useStore.getState().showToast(done); setTasks(await api.listTasks(project.id)); } catch (err) { useStore.getState().showToast(errorText(err)); }
  };

  const select = (id: string) => {
    if (studio && !crew.includes(id)) setLook({ studio: false }); // they sit in the office
    latest.current.onSelectAgent(id);
    if (!asking.has(id)) return;
    const show = () => { const request = document.querySelector<HTMLElement>(`.stepRequest[data-agent="${CSS.escape(id)}"]`); request?.focus(); return !!request; };
    if (!show()) setTimeout(show, 1100); // the request box checks once a second, so it can appear just after the raised hand
  };
  const setLookRef = useRef(setLook);
  setLookRef.current = setLook;
  const selectRef = useRef(select);
  selectRef.current = select;

  useEffect(() => {
    if (!host.current) return;
    let made: OfficeEngine;
    try {
      made = createOfficeEngine(host.current, {
        onAgent: (id) => selectRef.current(id),
        onSubagent: (id) => { const r = latest.current.subagents.find((x) => x.id === id); if (r) latest.current.onSelectSubagent(r); },
        onRoom: (kind) => latest.current.onRoom(kind),
        onArtifact: openResult,
        onPiece: (id) => openPiece(id),
        onTraffic: (moving, waiting, unreachable) => setTraffic((t) => (t.moving === moving && t.waiting === waiting && t.unreachable.join() === unreachable.join() ? t : { moving, waiting, unreachable: [...unreachable] })),
        onSlow: () => { setLookRef.current({ graphics: "calm" }); useStore.getState().showToast("Graphics set to Calm so the app stays quick. You can change it back at the top of the office."); },
        onLost: () => setFailure("The 3D graphics connection was interrupted. Return to the original office, then reopen 3D."),
      }, studio ? "studio" : "office");
    } catch { setFailure("3D rendering is unavailable on this device. You can continue in the original office."); return; }
    engine.current = made;
    setReady((n) => n + 1);
    return () => { engine.current = null; made.dispose(); };
  }, [studio]);
  useEffect(() => { engine.current?.setLook(look); }, [ready, look]);

  useEffect(() => { // show the floor the chosen agent sits on
    const i = selectedAgent ? order.indexOf(selectedAgent) : -1;
    if (i >= 0) setPage(Math.floor(i / size));
  }, [selectedAgent, teams]);
  useEffect(() => {
    if (!selectedSubagent) return;
    const i = subagents.filter((r) => r.projectId === project.id && here.has(r.parentAgentId) && (r.status === "running" || r.status === "unobserved")).findIndex((r) => r.id === selectedSubagent);
    if (i >= 0) setWorkPage(Math.floor(i / 12));
  }, [selectedSubagent]);

  useEffect(() => {
    if (!ready) return;
    const last = new Map<string, string>();
    for (const m of messages) last.set(agentIdOf(m), m.message);
    const room = new Map(sessions.flatMap((s) => s.agentIds.map((id) => [id, s.kind] as const)));
    const people: PersonView[] = project.agents.filter((a) => here.has(a.id)).map((a) => {
      const kind = room.get(a.id), own = stateOf(a.id);
      return { key: a.id, agentId: a.id, name: a.name, job: jobStyle(a), room: studio ? studioSpot(a.id, own, !!kind, tasks, project.agents) : kind, selected: selectedAgent === a.id && !selectedSubagent, latest: last.get(a.id) ?? "",
        work: kind && own.mode === "working" ? { ...own, label: { meeting: "In a meeting", planning: "Planning", debate: "In the boardroom" }[kind], title: own.title === "Answering a message" ? "In a session" : own.title } : own };
    });
    for (const r of work.items) people.push({ key: `child:${r.id}`, agentId: r.parentAgentId, subagentId: r.id, parentKey: r.parentAgentId, name: r.description, job: "general", selected: selectedSubagent === r.id, latest: "",
      work: r.status === "running" ? { mode: "working", label: "Helping", title: r.description } : { mode: "idle", label: "", title: "" } });
    engine.current?.setPeople(people, plan);
  }, [ready, project.agents, plan, sessions, agentStates, tasks, steps, messages, subagents, selectedAgent, selectedSubagent, workPage]);
  useEffect(() => { if (ready) engine.current?.focus(selectedSubagent ? `child:${selectedSubagent}` : selectedAgent); }, [ready, selectedAgent, selectedSubagent, plan]);

  useEffect(() => { if (ready) engine.current?.setPieces(pieces, nameOf); }, [ready, pieces, project.agents]);

  useEffect(() => {
    if (!ready || studio) return;
    let active = true;
    setImages(0);
    const recent = artifacts.slice(0, 3);
    engine.current?.setGallery([0, 1, 2].map((i) => ({ id: recent[i]?.id, draw: (c) => drawResult(c, recent[i]?.title ?? (i ? "Space for your next result" : galleryMessage), recent[i]?.kind ?? "") })));
    recent.forEach((a, i) => {
      if (a.kind !== "image") return;
      void api.getArtifactThumbnail(project.id, a.id).then(async (thumb) => {
        const image = new Image(); image.src = thumb.dataUrl; await image.decode();
        if (!active) return;
        engine.current?.redrawGallery(i, (c) => drawResult(c, a.title, a.kind, image));
        setImages((n) => n + 1);
      }).catch(() => { /* the title card stays when an image cannot be read */ });
    });
    return () => { active = false; };
  }, [ready, artifacts, galleryMessage, project.id]);

  const toggle = (which: NonNullable<typeof panel>) => setPanel((now) => (now === which ? null : which));
  const motion = traffic.waiting ? `${traffic.waiting} waiting for a clear path · ${traffic.moving} travelling`
    : traffic.moving ? `${traffic.moving} walking`
    : traffic.unreachable.length ? `Placed directly, no clear route: ${traffic.unreachable.join(", ")}` : "Everyone is in place";
  return (
    <section className="campus3d" aria-label="3D office" data-night={look.night} data-place={studio ? "studio" : "office"} data-ready={ready > 0 && !failure} data-subagents={work.items.length} data-gallery-results={Math.min(3, artifacts.length)} data-gallery-images={images}>
      <header className="campus3dToolbar">
        {crew.length > 0 && <span className="campus3dPlaces" role="group" aria-label="Place"><button aria-pressed={!studio} onClick={() => setLook({ studio: false })}>Office</button><button aria-pressed={studio} onClick={() => setLook({ studio: true })}>Marketing studio</button></span>}
        {studio && <button aria-expanded={panel === "pieces"} className={forYou ? "needsYou" : undefined} onClick={() => (panel === "pieces" ? setPanel(null) : openPiece(null))}>{forYou ? `${forYou} piece${forYou === 1 ? "" : "s"} waiting for you` : `Work (${pieces.length})`}</button>}
        <button aria-expanded={panel === "people"} onClick={() => toggle("people")}>People</button>
        <button aria-expanded={panel === "work"} onClick={() => toggle("work")}>Delegated work ({work.total})</button>
        <button aria-expanded={panel === "gallery"} onClick={() => toggle("gallery")}>Gallery ({artifacts.length})</button>
        {needYou.length > 0 && <button className="needsYou" onClick={() => select(needYou[(needYou.findIndex((a) => a.id === selectedAgent) + 1) % needYou.length].id)}>{needYou.length} need{needYou.length === 1 ? "s" : ""} you</button>}
        <span className="campus3dGap" />
        <button aria-pressed={look.night} onClick={() => setLook({ night: !look.night })}>Night</button>
        <label className="campus3dGraphics">Graphics <select value={look.graphics} onChange={(e) => setLook({ graphics: e.target.value as Graphics })}><option value="full">Full</option><option value="calm">Calm</option><option value="simple">Simple</option></select></label>
        <button onClick={() => engine.current?.reset()}>Reset camera</button>
        <button aria-label="Zoom out 3D" onClick={() => engine.current?.zoom(1.18)}>−</button>
        <button aria-label="Zoom in 3D" onClick={() => engine.current?.zoom(0.85)}>+</button>
      </header>
      <div className="campus3dStage" ref={host}>
        {!failure && <div className="campus3dMotion" role="status">{motion}</div>}
        {pages > 1 && (
          <nav className="campus3dWings" aria-label="3D wings">
            <button disabled={floor === 0} onClick={() => setPage(floor - 1)}>Previous wing</button><span>Wing {floor + 1} / {pages}</span><button disabled={floor + 1 === pages} onClick={() => setPage(floor + 1)}>Next wing</button>
          </nav>
        )}
        {failure && <div className="campus3dFallback" role="alert"><p>{failure}</p><button onClick={onFallback}>Open original office</button></div>}
        {panel === "people" && (
          <aside className="campus3dPeople" aria-label="Campus people">
            <header><strong>Project team</strong><button onClick={() => setPanel(null)}>Close people</button></header>
            {order.map((id) => { const a = project.agents.find((x) => x.id === id)!, w = stateOf(id); return <button key={id} aria-pressed={selectedAgent === id} onClick={() => select(id)}><strong>{a.name}</strong><span className={`is-${w.mode}`}>{w.label}{w.title ? ` · ${w.title}` : ""}</span></button>; })}
          </aside>
        )}
        {panel === "work" && (
          <aside className="campus3dPeople" aria-label="3D delegated work">
            <header><strong>This wing · {work.total} tasks</strong><button onClick={() => setPanel(null)}>Close delegated work</button></header>
            {!work.total && <p>No active delegated work reported in this wing.</p>}
            {work.items.map((r) => <button key={r.id} data-subagent-id={r.id} data-status={r.status} aria-label={`Subagent ${r.description}`} aria-pressed={selectedSubagent === r.id} onClick={() => props.onSelectSubagent(r)}><strong>{r.description}</strong><span>{r.status === "running" ? "Working" : "Status unavailable"}</span></button>)}
            {work.pages > 1 && <nav aria-label="3D delegated pages"><button disabled={work.page === 1} onClick={() => setWorkPage(work.page - 2)}>Previous tasks</button><span>{work.page} / {work.pages}</span><button disabled={work.page === work.pages} onClick={() => setWorkPage(work.page)}>Next tasks</button></nav>}
          </aside>
        )}
        {panel === "pieces" && studio && (
          <aside className="campus3dPeople" aria-label="Studio work">
            <header>{piece ? <button onClick={() => setPieceId(null)}>All work</button> : <strong>Studio work</strong>}<button onClick={() => setPanel(null)}>Close work</button></header>
            {!piece && !pieces.length && <p>No tasks for this team yet. Add one on the task board.</p>}
            {!piece && STUDIO_STAGES.map((stage, i) => { const list = pieces.filter((p) => p.stage === i); return list.length > 0 && <section key={stage}><h3>{stage}</h3>{list.map((p) => <button key={p.id} onClick={() => openPiece(p.id)}><strong>{p.title}</strong><span className={p.needsYou ? "is-needs" : undefined}>{nameOf(p.agentId)} · {p.state}</span></button>)}</section>; })}
            {piece && (
              <article className="campus3dPiece" data-stage={STUDIO_STAGES[piece.stage]}>
                <h3>{piece.title}</h3>
                <p className={piece.needsYou ? "is-needs" : undefined}>{nameOf(piece.agentId)} · {piece.state}</p>
                {piece.text && <div className="campus3dText" tabIndex={0} aria-label="Text of this piece">{piece.text}</div>}
                {piece.stage === 4 ? <>
                  {!piece.approved && <button className="needsYou" onClick={() => void answerPiece(() => api.updateTask(project.id, piece.id, { approved: true }), `Approved "${piece.title}"`)}>Approve</button>}
                  <label>What should change?<textarea rows={3} maxLength={4000} value={change} onChange={(e) => setChange(e.target.value)} /></label>
                  <button disabled={!change.trim()} onClick={() => void answerPiece(() => api.sendTask(project.id, piece.id, change), `Sent back "${piece.title}"`)}>Send back</button>
                </> : <button onClick={() => useStore.getState().showView("board")}>{piece.needsYou ? "Answer on the task board" : "Open the task board"}</button>}
              </article>
            )}
          </aside>
        )}
        {panel === "gallery" && (
          <aside className="campus3dPeople" aria-label="3D gallery results">
            <header><strong>Published results</strong><button onClick={() => setPanel(null)}>Close gallery</button></header>
            {galleryMessage && <p role="status">{galleryMessage}</p>}
            {artifacts.slice(0, 20).map((a) => <button key={a.id} onClick={() => openResult(a.id)}><strong>{a.title}</strong> <span>{a.kind} · Open preview</span></button>)}
            <nav><button onClick={() => setRefresh((n) => n + 1)}>Refresh gallery</button><button onClick={() => onRoom("results")}>View all project results</button></nav>
          </aside>
        )}
      </div>
      <nav className="campus3dRooms" aria-label="Campus rooms">{CAMPUS_ROOMS.map((r) => <button key={r.kind} onClick={() => onRoom(r.kind)}>{r.label}</button>)}</nav>
    </section>
  );
}
