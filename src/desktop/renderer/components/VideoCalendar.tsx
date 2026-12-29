import "./VideoCalendar.css";
import { useEffect, useState } from "react";
import { useStore } from "../store";
import { errorText } from "../lib/errorText";
import { addDays, dateKey, PLATFORMS, slotDates, videoState, type Video, type VideoShow } from "../../videoDates";
import type { Project, TaskItem, VideoCalendarData } from "../types";
import { Dialog } from "./CompanyModals";
import { TopBar } from "./TopBar";

const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekOf = (key: string) => addDays(key, -((new Date(`${key}T12:00`).getDay() + 6) % 7));
const nice = (key: string, options: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00`).toLocaleDateString(undefined, options);

export function VideoCalendar() {
  const projectId = useStore((s) => s.selectedProjectId);
  const project = useStore((s) => s.projects.find((p) => p.id === projectId));
  const { showView, showToast, refreshProjects } = useStore.getState();
  const [data, setData] = useState<VideoCalendarData>();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState<"show" | "plan" | { id: string } | null>(null);
  const [earlier, setEarlier] = useState(false);

  const refresh = async () => {
    if (!projectId) return;
    try { const [d, t] = await Promise.all([api.readVideos(projectId), api.listTasks(projectId)]); setData(d); setTasks(t); setProblem(""); }
    catch (err) { setProblem(errorText(err)); }
  };
  useEffect(() => { void refresh(); const id = setInterval(() => void refresh(), 1500); return () => clearInterval(id); }, [projectId]);

  const act = async (action: () => Promise<unknown>, done?: string): Promise<boolean> => {
    try { await action(); if (done) showToast(done); await refreshProjects(); await refresh(); return true; }
    catch (err) { showToast(errorText(err)); await refresh(); return false; }
  };

  if (!project) return <div className="viewRoot workspaceView"><TopBar /><div className="rvEmpty">No project selected.</div></div>;

  const videos = data?.videos ?? [], today = dateKey(new Date());
  const ideas = videos.filter((v) => v.status === "idea"), empty = videos.filter((v) => v.status === "empty");
  const old = videos.some((v) => v.date < weekOf(today));
  const first = earlier && videos[0] ? weekOf(videos[0].date) : weekOf(today);
  const last = weekOf(videos.at(-1) && videos.at(-1)!.date > today ? videos.at(-1)!.date : today);
  const weeks: string[] = [];
  for (let w = first; w <= last; w = addDays(w, 7)) if (w === weekOf(today) || videos.some((v) => weekOf(v.date) === w)) weeks.push(w);
  const chosen = typeof open === "object" && open ? videos.find((v) => v.id === open.id) : undefined;
  const planning = data?.planning;
  const stopped = videos.filter((v) => videoState(v, tasks).id === "stopped" && tasks.some((t) => t.id === v.goalId));

  return (
    <div className="viewRoot workspaceView viewVideos">
      <TopBar />
      <header className="rvHeader">
        <button className="pillBtn ghostBtn mono" onClick={() => showView("room")}>&larr; back</button>
        <span className="rvName">{project.name}</span>
        <span className="dim mono" style={{ fontSize: 10.5 }}>Video calendar</span>
        <div className="spacer" />
        {data?.show && <button className="pillBtn ghostBtn mono" onClick={() => setOpen("show")}>your videos</button>}
        {ideas.length > 1 && <button className="pillBtn mono" onClick={() => void act(() => api.approveVideos(project.id, ideas.map((v) => v.id)), "Approved. The team starts with the first video.")}>approve all {ideas.length} ideas</button>}
        {data?.show && <button className="pillBtn fillBtn mono" disabled={planning?.state === "working"} onClick={() => setOpen("plan")}>+ plan days</button>}
      </header>
      {problem && <div role="alert" className="videoNotice is-stopped">{problem}</div>}
      {planning && <div role="status" className={`videoNotice is-${planning.state}`}>
        <span>{planning.state === "working" ? `The producer is looking for ideas for ${empty.length} day${empty.length === 1 ? "" : "s"}. You can leave this page.`
          : planning.state === "you" ? "The producer has a question before it can plan." : planning.state === "stopped" ? `Planning stopped. ${planning.note ?? ""}`
          : `${empty.length} planned day${empty.length === 1 ? " has" : "s have"} no idea yet.${planning.note ? ` The producer said: ${planning.note}` : ""}`}</span>
        {planning.state === "you" && <button className="pillBtn" onClick={() => showView("board")}>answer on the board</button>}
        {(planning.state === "stopped" || planning.state === "short") && <button className="pillBtn" onClick={() => void act(() => api.fillVideos(project.id))}>try again</button>}
      </div>}
      {!planning && empty.length > 0 && <div className="videoNotice"><span>{empty.length} planned day{empty.length === 1 ? " has" : "s have"} no idea yet.</span><button className="pillBtn" onClick={() => void act(() => api.fillVideos(project.id))}>find ideas</button></div>}
      {stopped.length > 0 && <div className="videoNotice is-stopped"><span>{stopped.length === 1 ? "Work on 1 video has" : `Work on ${stopped.length} videos has`} stopped. Nothing continues until you say so.</span><button className="pillBtn" onClick={() => void act(async () => { for (const v of stopped) await api.sendTask(project.id, v.goalId!); }, "The team continues")}>continue</button></div>}
      <div className="videoWeeks">
        {data && !videos.length && <div className="videoEmpty">
          <h2>{data.show ? "No videos planned" : "Plan your videos"}</h2>
          <p>{data.show ? "Choose 3, 7 or 14 days. The producer fills your posting days with ideas for you to approve." : "Say once what your videos are about, who they are for and when they come out. Then the media team can plan days ahead."}</p>
          <button className="pillBtn fillBtn" onClick={() => setOpen(data.show ? "plan" : "show")}>{data.show ? "plan days" : "describe your videos"}</button>
        </div>}
        {videos.length > 0 && old && <button className="pillBtn ghostBtn videoEarlier" onClick={() => setEarlier(!earlier)}>{earlier ? "hide earlier weeks" : "show earlier weeks"}</button>}
        {videos.length > 0 && weeks.map((w) => <section key={w} aria-label={`Week of ${nice(w, { day: "numeric", month: "long" })}`} className="videoWeek">
          <h2>{nice(w, { day: "numeric", month: "long" })} to {nice(addDays(w, 6), { day: "numeric", month: "long" })}</h2>
          <div className="videoDays">{WEEK.map((_, i) => {
            const key = addDays(w, i), list = videos.filter((v) => v.date === key);
            return <div key={key} className={`videoDay${key === today ? " is-today" : ""}${key < today ? " is-past" : ""}${list.length ? "" : " is-free"}`}>
              <div className="videoDate">{nice(key, { weekday: "short", day: "numeric" })}{key === today && <span>Today</span>}</div>
              {list.map((v) => {
                const state = planning?.state === "working" && v.status === "empty" ? { id: "line", label: "Finding an idea" } : videoState(v, tasks);
                return <button key={v.id} className={`videoCard is-${state.id}`} onClick={() => setOpen({ id: v.id })}>
                  <span className="videoState">{state.label}</span>
                  <strong>{v.title ?? "Empty day"}</strong>
                  <span className="videoMeta">{v.time}{v.format ? ` · ${v.format}` : ""}</span>
                </button>;
              })}
            </div>;
          })}</div>
        </section>)}
      </div>
      {open === "show" && data && <ShowModal show={data.show} onClose={() => setOpen(null)} onSave={async (show) => { if (await act(() => api.setVideoShow(project.id, show))) setOpen(data.videos.length ? null : "plan"); }} />}
      {open === "plan" && data?.show && <PlanModal show={data.show} taken={videos.map((v) => v.date)} project={project} onClose={() => setOpen(null)} onPlan={async (from, days) => { if (await act(() => api.planVideos(project.id, from, days), "The producer is looking for ideas")) setOpen(null); }} />}
      {chosen && <VideoModal key={chosen.id + chosen.status} video={chosen} tasks={tasks} waiting={planning?.state === "working"} act={act} project={project} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ShowModal({ show, onClose, onSave }: { show?: VideoShow; onClose: () => void; onSave: (show: VideoShow) => Promise<void> }) {
  const [s, setS] = useState<VideoShow>(show ?? { topic: "", audience: "", language: "English", look: "", seconds: 30, platforms: [...PLATFORMS], days: [...WEEK].sort(), time: "18:00" });
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<VideoShow>) => setS((x) => ({ ...x, ...part }));
  const flip = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  return (
    <Dialog title="Your videos" onClose={onClose}>
      <label className="fField"><span className="fLabel">What are they about?</span>
        <textarea className="fInput" rows={3} autoFocus maxLength={1000} value={s.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="e.g. How everyday technology works, explained with simple pictures" /></label>
      <label className="fField"><span className="fLabel">Who are they for?</span>
        <input className="fInput" maxLength={300} value={s.audience} onChange={(e) => set({ audience: e.target.value })} placeholder="e.g. Curious people aged 16 to 30" /></label>
      <label className="fField"><span className="fLabel">Look and tone, if you have one in mind</span>
        <input className="fInput" maxLength={1000} value={s.look} onChange={(e) => set({ look: e.target.value })} placeholder="e.g. Paper collage, calm and a little funny" /></label>
      <label className="fField"><span className="fLabel">Accounts that already do this well, if you know some</span>
        <input className="fInput" maxLength={1000} value={s.learnFrom ?? ""} onChange={(e) => set({ learnFrom: e.target.value })} placeholder="Links or names. The producer studies what works there" /></label>
      <div className="videoRow">
        <label className="fField"><span className="fLabel">Language</span><input className="fInput" maxLength={60} value={s.language} onChange={(e) => set({ language: e.target.value })} /></label>
        <label className="fField"><span className="fLabel">Length</span><select className="fInput" value={s.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })}>{[30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} seconds</option>)}</select></label>
        <label className="fField"><span className="fLabel">Posting time</span><input type="time" className="fInput" value={s.time} onChange={(e) => set({ time: e.target.value })} /></label>
      </div>
      <fieldset className="videoChoices"><legend className="fLabel">Posting days</legend>{WEEK.map((d) => <label key={d}><input type="checkbox" checked={s.days.includes(d)} onChange={() => set({ days: flip(s.days, d) })} />{NAMES[d]}</label>)}</fieldset>
      <fieldset className="videoChoices"><legend className="fLabel">Shown on</legend>{PLATFORMS.map((p) => <label key={p}><input type="checkbox" checked={s.platforms.includes(p)} onChange={() => set({ platforms: flip(s.platforms, p as string) })} />{p}</label>)}</fieldset>
      <p className="dim videoHint">The app does not post yet. This helps the team choose the right style.</p>
      <div className="videoActions"><button className="pillBtn ghostBtn" onClick={onClose}>cancel</button>
        <button className="pillBtn fillBtn" disabled={busy || !s.topic.trim() || !s.audience.trim() || !s.language.trim() || !s.days.length || !s.platforms.length || !s.time} onClick={() => { setBusy(true); void onSave(s).finally(() => setBusy(false)); }}>save</button></div>
    </Dialog>
  );
}

function PlanModal({ show, taken, project, onClose, onPlan }: { show: VideoShow; taken: string[]; project: Project; onClose: () => void; onPlan: (from: string, days: number) => Promise<void> }) {
  const today = dateKey(new Date());
  const [from, setFrom] = useState(today);
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  let free: string[] = [];
  try { free = slotDates(show, from, days).filter((d) => !taken.includes(d)); } catch { /* the date field is empty while it is being typed */ }
  const team = ["media-producer", "script-writer", "visual-planner", "fact-checker"].every((r) => project.agents.some((a) => (a.roleId ?? a.id) === r));
  return (
    <Dialog title="Plan days" onClose={onClose}>
      <fieldset className="videoChoices"><legend className="fLabel">How many days?</legend>{[3, 7, 14].map((n) => <label key={n}><input type="radio" name="days" checked={days === n} onChange={() => setDays(n)} />{n} days</label>)}</fieldset>
      <label className="fField"><span className="fLabel">Starting</span><input type="date" className="fInput" min={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <p role="status">{free.length ? `${free.length} new video${free.length === 1 ? "" : "s"}: ${free.map((d) => nice(d, { weekday: "short", day: "numeric", month: "short" })).join(", ")}.` : "No free posting days in this period."}</p>
      <p className="dim videoHint">{team ? "" : "Adds the media team to this project. "}The producer suggests one idea for each day. No script is written until you approve an idea.</p>
      <div className="videoActions"><button className="pillBtn ghostBtn" onClick={onClose}>cancel</button>
        <button className="pillBtn fillBtn" disabled={busy || !free.length} onClick={() => { setBusy(true); void onPlan(from, days).finally(() => setBusy(false)); }}>find ideas</button></div>
    </Dialog>
  );
}

function VideoModal({ video, tasks, waiting, act, project, onClose }: { video: Video; tasks: TaskItem[]; waiting: boolean; act: (action: () => Promise<unknown>, done?: string) => Promise<boolean>; project: Project; onClose: () => void }) {
  const [v, setV] = useState({ title: video.title ?? "", hook: video.hook ?? "", idea: video.idea ?? "", date: video.date, time: video.time });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<typeof v>) => setV((x) => ({ ...x, ...part }));
  const changed = (["title", "hook", "idea", "date", "time"] as const).some((k) => v[k] !== (video[k] ?? ""));
  const complete = !!(v.title.trim() && v.hook.trim() && v.idea.trim() && v.date && v.time);
  const state = videoState(video, tasks), started = video.status === "approved", gone = started && !tasks.some((t) => t.id === video.goalId);
  const parts = tasks.filter((t) => t.parentId && t.parentId === video.goalId);
  const run = async (action: () => Promise<unknown>, done?: string) => { setBusy(true); if (await act(action, done)) onClose(); else setBusy(false); };
  const save = () => api.editVideo(project.id, video.id, v);
  return (
    <Dialog title={nice(video.date, { weekday: "long", day: "numeric", month: "long" })} onClose={onClose}>
      <p className={`videoStateLine is-${state.id}`}>{state.label}</p>
      {started ? <>
        <h4 className="videoTitle">{video.title}</h4>
        <p><strong>Opening line:</strong> {video.hook}</p><p className="videoIdea">{video.idea}</p>
        {parts.map((t) => <details key={t.id} className="videoPart"><summary>{t.title.split(":")[0]}: {t.status === "done" ? "done" : t.running ? "in progress" : "waiting"}</summary>{t.note && <p>{t.note}</p>}{t.result && <div className="taskText">{t.result}</div>}</details>)}
      </> : <>
        <label className="fField"><span className="fLabel">Title</span><input className="fInput" maxLength={120} value={v.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className="fField"><span className="fLabel">Opening line</span><input className="fInput" maxLength={300} value={v.hook} onChange={(e) => set({ hook: e.target.value })} /></label>
        <label className="fField"><span className="fLabel">Idea</span><textarea className="fInput" rows={5} maxLength={2000} value={v.idea} onChange={(e) => set({ idea: e.target.value })} /></label>
      </>}
      {!!video.sources?.length && <details className="videoPart"><summary>{video.sources.length} source{video.sources.length === 1 ? "" : "s"}</summary><ul>{video.sources.map((s) => <li key={s}>{s}</li>)}</ul></details>}
      <div className="videoRow">
        <label className="fField"><span className="fLabel">Date</span><input type="date" className="fInput" min={dateKey(new Date())} value={v.date} onChange={(e) => set({ date: e.target.value })} /></label>
        <label className="fField"><span className="fLabel">Time</span><input type="time" className="fInput" value={v.time} onChange={(e) => set({ time: e.target.value })} /></label>
      </div>
      {video.status === "idea" && <div className="videoAnother"><input className="fInput" aria-label="What should be different?" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Not right? Say what should be different" />
        <button className="pillBtn" disabled={busy || waiting} onClick={() => void run(() => api.anotherVideo(project.id, video.id, note), "The producer is looking for another idea")}>another idea</button></div>}
      {!started && <p className="dim videoHint">When you approve, the team writes the script and the storyboard, and checks both.</p>}
      <div className="videoActions">
        <button className="pillBtn ghostBtn videoRemove" disabled={busy} onClick={() => { if (!started || window.confirm(`Remove "${video.title}" and its tasks? Files already written stay in the project.`)) void run(() => api.removeVideo(project.id, video.id)); }}>remove</button>
        {started && !gone && <button className="pillBtn" onClick={() => useStore.getState().showView("board")}>open the board</button>}
        <button className={`pillBtn${started && !gone ? " fillBtn" : ""}`} disabled={busy || !changed || (!started && !complete)} onClick={() => void run(save, "Saved")}>save</button>
        {(!started || gone) && <button className="pillBtn fillBtn" disabled={busy || (!started && !complete)} onClick={() => void run(async () => { if (changed) await save(); await api.approveVideos(project.id, [video.id]); }, "Approved. The team is on it.")}>{gone ? "make it again" : "approve"}</button>}
      </div>
    </Dialog>
  );
}
