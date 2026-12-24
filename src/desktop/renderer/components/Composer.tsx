import { useRef, useState } from "react";
import { useStore } from "../store";
import { bucketOf } from "../lib/agents";
import { loadPrompts } from "../lib/promptLibrary";
import { fileInputHandlers, saveFiles, withFiles } from "../lib/shareFiles";
import { PromptLibraryModal } from "./PromptLibraryModal";

export function Composer() {
  const selectedProjectId = useStore((s) => s.selectedProjectId);
  const project = useStore((s) => s.projects.find((p) => p.id === selectedProjectId));
  const selectedAgent = useStore((s) => s.selectedAgent);
  const agentStates = useStore((s) => s.agentStates);
  const localSeen = useStore((s) => s.localSeen);
  const localForceActive = useStore((s) => s.localForceActive);
  const localPaused = useStore((s) => s.localPaused);
  const runningKeys = useStore((s) => s.runningKeys);
  const queueKey = `${project?.id ?? ""}:${selectedAgent ?? ""}`;
  const queued = useStore((s) => s.composerQueue[queueKey]) ?? [];
  const { submitComposer, dequeueComposer, showToast } = useStore.getState();
  const [text, setText] = useState("");
  const [prompts, setPrompts] = useState(loadPrompts);
  const [libOpen, setLibOpen] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const slashMatch = /^\/(\S*)$/.exec(text);
  const suggestions = slashMatch
    ? prompts.filter((p) => p.shortcut && p.shortcut.toLowerCase().startsWith(slashMatch[1].toLowerCase()))
    : [];
  const applySuggestion = (body: string) => setText(body);

  const captureShot = async () => {
    if (!project) return;
    setCapturing(true);
    try {
      const path = await api.captureScreenshot(project.id, selectedAgent ?? undefined);
      setFiles((f) => [...f, path]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const toggleDictate = async () => {
    if (recording) { recorderRef.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => chunksRef.current.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        setTranscribing(true);
        try {
          const blob = new Blob(chunksRef.current, { type: "audio/webm" });
          const transcript = await api.transcribeAudio(new Uint8Array(await blob.arrayBuffer()));
          if (transcript) setText((t) => (t ? `${t} ${transcript}` : transcript));
          else showToast("No speech detected.");
        } catch (err) {
          showToast(err instanceof Error ? err.message : String(err));
        } finally {
          setTranscribing(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const busy = !project
    ? true
    : selectedAgent
      ? !!runningKeys[`${project.id}:${selectedAgent}`] || !!runningKeys[project.id] || !!localPaused[selectedAgent]
      : !!runningKeys[project.id];

  const agent = project?.agents.find((a) => a.id === selectedAgent);
  const bucket = selectedAgent ? bucketOf(selectedAgent, { agentStates, localSeen, localForceActive }) : "idle";
  const placeholder = !selectedAgent ? "Describe a task…" : bucket === "needs" ? `Answer ${agent?.name}…` : `Message ${agent?.name}…`;
  const sendLabel = busy ? "queue" : selectedAgent ? "send" : "run";

  const fail = (err: unknown) => showToast(err instanceof Error ? err.message : String(err));
  const addFiles = (list: File[]) => {
    if (project) void saveFiles(project.id, list).then((paths) => setFiles((f) => [...f, ...paths])).catch(fail);
  };
  const pickFile = () => void api.pickAttachment().then((path) => { if (path) setFiles((f) => [...f, path]); }).catch(fail);

  const canSend = !!project?.agents.length && !submitting && !!(text.trim() || files.length);
  const submit = async () => {
    if (!project || !canSend) return;
    setSubmitting(true);
    try {
      const message = await withFiles(project.id, selectedAgent, text.trim() || "Please look at the attached files.", files);
      const now = useStore.getState();
      if (now.selectedProjectId !== project.id || now.selectedAgent !== selectedAgent) throw new Error("You switched agents before the files were ready. Send again.");
      submitComposer(message);
      setText("");
      setFiles([]);
    } catch (err) {
      fail(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div id="composerWrap">
      {queued.length > 0 && (
        <div className="queueRow mono dim">
          {queued.map((q, i) => (
            <span className="chip" key={i}>
              <span>{q.length > 40 ? `${q.slice(0, 40)}…` : q}</span>
              <span className="x" onClick={() => dequeueComposer(queueKey, i)}>&times;</span>
            </span>
          ))}
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="suggestRow mono">
          {suggestions.map((p) => (
            <div key={p.id} className="suggestOpt" onMouseDown={(e) => { e.preventDefault(); applySuggestion(p.body); }}>
              /{p.shortcut}
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="queueRow mono" aria-label="Attached files">
          {files.map((path, i) => (
            <span className="chip" key={path + i} title={path}>
              <span>{path.split(/[\\/]/).pop()}</span>
              <button type="button" className="chipRemove" aria-label={`Remove ${path.split(/[\\/]/).pop()}`} onClick={() => setFiles((f) => f.filter((_, j) => j !== i))}>&times;</button>
            </span>
          ))}
        </div>
      )}
      <div className="composerRow">
        <button
          className="pillBtn iconBtn ghostBtn"
          title="Prompt library"
          onClick={() => setLibOpen(true)}
        >
          /
        </button>
        <button className="pillBtn ghostBtn mono" title="Attach a file" disabled={!project} onClick={pickFile}>file</button>
        <button
          className="pillBtn ghostBtn mono"
          title="Capture screenshot"
          disabled={!project || capturing}
          onClick={() => void captureShot()}
        >
          {capturing ? "…" : "shot"}
        </button>
        <button
          className="pillBtn ghostBtn mono"
          title="Dictate (local Whisper)"
          disabled={!project || transcribing}
          onClick={() => void toggleDictate()}
        >
          {transcribing ? "…" : recording ? "stop" : "mic"}
        </button>
        <textarea
          className="composerInput mono"
          rows={Math.min(8, Math.max(1, text.split("\n").length, Math.ceil(text.length / 110)))}
          {...fileInputHandlers(addFiles)}
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (suggestions.length > 0) applySuggestion(suggestions[0].body);
              else void submit();
            }
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
        <button className="pillBtn sendBtn mono" disabled={!canSend} onClick={() => void submit()}>{sendLabel}</button>
      </div>
      <div className="hintRow dim mono">&crarr; {busy ? "queue" : "send"} &middot; shift+&crarr; new line &middot; drop or paste files &middot; esc roster</div>
      {libOpen && <PromptLibraryModal onClose={() => { setLibOpen(false); setPrompts(loadPrompts()); }} />}
    </div>
  );
}
