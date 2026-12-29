import type { BoardTask } from "./board.js";

export const PLATFORMS = ["YouTube Shorts", "Instagram Reels"] as const;
export interface VideoShow { topic: string; audience: string; language: string; look: string; learnFrom?: string; seconds: number; platforms: string[]; days: number[]; time: string } // days: 0 = Sunday
export interface Video {
  id: string;
  date: string; // YYYY-MM-DD and HH:MM, in the owner's local time
  time: string;
  status: "empty" | "idea" | "approved";
  title?: string;
  hook?: string;
  idea?: string;
  format?: string;
  sources?: string[];
  note?: string; // what the owner wants instead of a dropped idea
  goalId?: string; // the board goal that makes it
}
export interface VideoPlan { show?: VideoShow; videos: Video[]; planTaskId?: string }

/** How the search for ideas is going. short: it ended with days left empty. */
export interface VideoPlanning { state: "working" | "you" | "stopped" | "short"; note?: string }

export const dateKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (key: string, n: number): string => { const d = new Date(`${key}T12:00`); d.setDate(d.getDate() + n); return dateKey(d); };

export function cleanShow(input: unknown): VideoShow {
  const s = (input ?? {}) as Record<string, unknown>;
  const words = (key: string, name: string, max: number, need = true) => {
    const v = typeof s[key] === "string" ? (s[key] as string).trim() : "";
    if ((need && !v) || v.length > max) throw new Error(`${name}: write 1 to ${max} characters.`);
    return v;
  };
  const days = [...new Set(Array.isArray(s.days) ? s.days : [])].filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6).sort();
  const platforms = PLATFORMS.filter((p) => Array.isArray(s.platforms) && s.platforms.includes(p));
  if (!days.length) throw new Error("Choose at least one posting day.");
  if (!platforms.length) throw new Error("Choose where the videos will be shown.");
  if (typeof s.time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw new Error("Choose a posting time.");
  if (![30, 45, 60, 90].includes(s.seconds as number)) throw new Error("Choose a length.");
  return { topic: words("topic", "Topic", 1000), audience: words("audience", "Audience", 300), language: words("language", "Language", 60), look: words("look", "Look and tone", 1000, false), learnFrom: words("learnFrom", "Accounts to learn from", 1000, false), seconds: s.seconds as number, platforms, days, time: s.time };
}

/** The posting days in a period, without times that have passed. */
export function slotDates(show: Pick<VideoShow, "days" | "time">, from: string, days: number, now = new Date()): string[] {
  if (![3, 7, 14].includes(days)) throw new Error("Choose 3, 7 or 14 days.");
  if (!/^\d{4}-\d\d-\d\d$/.test(from) || Number.isNaN(+new Date(`${from}T12:00`))) throw new Error("Choose a start date.");
  return Array.from({ length: days }, (_, i) => addDays(from, i)).filter((d) => show.days.includes(new Date(`${d}T12:00`).getDay()) && new Date(`${d}T${show.time}`) > now);
}

export type VideoState = { id: "empty" | "idea" | "working" | "line" | "you" | "stopped" | "done"; label: string };
/** Where a video stands, from its goal on the board. */
export function videoState(v: Video, tasks: BoardTask[]): VideoState {
  if (v.status === "empty") return { id: "empty", label: "No idea yet" };
  if (v.status === "idea") return { id: "idea", label: "Needs your yes" };
  const goal = tasks.find((t) => t.id === v.goalId);
  if (!goal) return { id: "stopped", label: "Removed from the board" };
  if (goal.status === "done") return { id: "done", label: "Script and storyboard ready" };
  const all = [goal]; // a goal's tasks can have tasks of their own
  for (const t of all) all.push(...tasks.filter((x) => x.parentId === t.id));
  if (all.some((t) => t.status !== "done" && t.waiting === "owner")) return { id: "you", label: "Has a question" };
  const now = all.find((t) => t.running);
  if (now) return { id: "working", label: now.next === "check" ? "Being checked" : now === goal ? "Finishing" : now.title.startsWith("Storyboard") ? "Drawing the storyboard" : "Writing the script" };
  if (all.some((t) => t.status !== "done" && !t.queued)) return { id: "stopped", label: "Stopped" };
  return { id: "line", label: "In line" };
}
