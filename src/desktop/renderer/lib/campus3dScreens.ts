import type { DeskWork } from "../../campus3dDesks";
import { STUDIO_STAGES, type StudioPiece } from "../../campusStudio";

const LOOK = {
  working: { bg: "#10212b", bar: "#58c4b4", text: "#e9f6f4" },
  asks: { bg: "#3a1a10", bar: "#ff8f5a", text: "#fff0e6" },
  needs: { bg: "#33270d", bar: "#f0bd4e", text: "#fff6de" },
  done: { bg: "#13281c", bar: "#78c98d", text: "#e8f8ec" },
  idle: { bg: "#171c20", bar: "#4a555d", text: "#7f8b93" },
} as const;

/** Breaks text into at most `rows` lines and marks what was cut. */
function lines(g: CanvasRenderingContext2D, text: string, width: number, rows: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.replace(/\s+/g, " ").trim().split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= width) { line = next; continue; }
    if (line) out.push(line);
    line = word;
    if (out.length === rows) break;
  }
  if (out.length < rows) { if (line) out.push(line); } else out[rows - 1] += "…";
  return out.map((l) => { while (g.measureText(l).width > width && l.length > 2) l = `${l.slice(0, -2)}…`; return l; });
}

/** The agent's monitor: what they are on, and the last thing they really wrote. */
export function drawScreen(canvas: HTMLCanvasElement, name: string, work: DeskWork, latest: string): void {
  const g = canvas.getContext("2d")!, { width: w, height: h } = canvas, c = LOOK[work.mode];
  g.fillStyle = c.bg; g.fillRect(0, 0, w, h);
  if (work.mode === "idle") {
    g.textAlign = "center"; g.fillStyle = c.text; g.font = "600 46px Figtree, system-ui"; g.fillText(lines(g, name, w - 80, 1)[0] ?? "", w / 2, h / 2 - 4);
    g.font = "400 30px Figtree, system-ui"; g.fillText("Free", w / 2, h / 2 + 46); g.textAlign = "left"; return;
  }
  g.fillStyle = c.bar; g.fillRect(0, 0, w, 74);
  g.fillStyle = c.bg; g.font = "700 38px Figtree, system-ui"; g.fillText(work.label, 30, 51);
  g.fillStyle = c.text; g.font = "700 48px Figtree, system-ui";
  let y = 140;
  for (const l of lines(g, work.title, w - 60, 2)) { g.fillText(l, 30, y); y += 56; }
  g.globalAlpha = 0.72; g.font = "400 28px Figtree, system-ui"; y += 8;
  for (const l of latest ? lines(g, latest.slice(0, 900), w - 60, Math.floor((h - y) / 38)) : []) { g.fillText(l, 30, y); y += 38; }
  g.globalAlpha = 1;
}

/** One frame in the results gallery. */
export function drawResult(canvas: HTMLCanvasElement, title: string, kind: string, image?: HTMLImageElement): void {
  const g = canvas.getContext("2d")!, { width: w, height: h } = canvas;
  g.fillStyle = kind ? "#f7f1e6" : "#e4ddd0"; g.fillRect(0, 0, w, h);
  if (image) {
    const room = h - 96, scale = Math.min((w - 40) / image.naturalWidth, (room - 20) / image.naturalHeight);
    g.drawImage(image, (w - image.naturalWidth * scale) / 2, 20 + (room - 20 - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
    g.fillStyle = "#2b2f33"; g.font = "700 34px Figtree, system-ui"; g.fillText(lines(g, title, w - 48, 1)[0] ?? "", 24, h - 36);
    return;
  }
  g.fillStyle = kind ? "#c9764f" : "#b9b0a1"; g.fillRect(40, 46, 70, 9);
  if (kind) { g.font = "700 26px Figtree, system-ui"; g.fillText(kind.toUpperCase(), 40, 102); }
  g.fillStyle = kind ? "#2b2f33" : "#857c6e"; g.font = "700 52px Figtree, system-ui";
  lines(g, title, w - 80, 4).forEach((l, i) => g.fillText(l, 40, 176 + i * 62));
}

// ── marketing studio ───────────────────────────────────────────
const INK = "#2a2c2e", SOFT = "#77736c", STAGE = ["#8d8a84", "#7f8f99", "#a9654c", "#b08f4f", "#64816b"], CALL = "#b4532f";
const font = (weight: number, size: number) => `${weight} ${size}px Figtree, system-ui`;
/** Agents answer in Markdown; a poster shows only the words. */
const plain = (text: string) => text.slice(0, 1500).replace(/```[\s\S]*?(```|$)/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(#+|[-*>]|\d+\.)\s+/gm, "").replace(/[*_`]{1,3}/g, "");

/** Where a card lies on the wall, as parts of its width and height from the top left. */
export interface CardArea { id: string; x: number; y: number; w: number; h: number }

export function drawWall(canvas: HTMLCanvasElement, pieces: StudioPiece[], nameOf: (id?: string) => string): CardArea[] {
  const g = canvas.getContext("2d")!, { width: w, height: h } = canvas, areas: CardArea[] = [];
  g.fillStyle = "#efece6"; g.fillRect(0, 0, w, h);
  STUDIO_STAGES.forEach((stage, i) => {
    const x = 24 + i * 404, list = pieces.filter((p) => p.stage === i), room = list.length > 4 ? 3 : 4;
    g.fillStyle = STAGE[i]; g.fillRect(x, 20, 384, 8);
    g.fillStyle = INK; g.font = font(700, 40); g.fillText(stage, x, 78);
    g.fillStyle = SOFT; g.font = font(500, 34); g.textAlign = "right"; g.fillText(String(list.length), x + 384, 78); g.textAlign = "left";
    list.slice(0, room).forEach((p, k) => {
      const y = 100 + k * 120;
      g.fillStyle = p.needsYou ? "#ffe3b0" : "#fff"; g.fillRect(x, y, 384, 108); g.fillStyle = p.needsYou ? CALL : STAGE[i]; g.fillRect(x, y, 9, 108);
      g.fillStyle = INK; g.font = font(700, 34); g.fillText(lines(g, p.title, 346, 1)[0] ?? "", x + 26, y + 46);
      g.fillStyle = p.needsYou ? CALL : SOFT; g.font = font(p.needsYou ? 700 : 500, 27); g.fillText(lines(g, p.needsYou ? p.state : `${nameOf(p.agentId)} · ${p.state}`, 346, 1)[0] ?? "", x + 26, y + 86);
      areas.push({ id: p.id, x: x / w, y: y / h, w: 384 / w, h: 108 / h });
    });
    if (list.length > room) { g.fillStyle = SOFT; g.font = font(600, 32); g.fillText(`and ${list.length - room} more`, x + 4, 505); }
  });
  return areas;
}

/** A finished piece at phone size. */
export function drawPost(canvas: HTMLCanvasElement, piece: StudioPiece | undefined, author: string, index: number): void {
  const g = canvas.getContext("2d")!, { width: w, height: h } = canvas, [deep, pale] = [["#a9654c", "#edd8ca"], ["#4f6673", "#d6dfe2"], ["#5d7052", "#e1e5d4"]][index % 3];
  g.fillStyle = piece ? "#fbfaf7" : "#dedad2"; g.fillRect(0, 0, w, h);
  if (!piece) { g.fillStyle = SOFT; g.font = font(600, 40); lines(g, "Finished work lands here", w - 100, 3).forEach((l, i) => g.fillText(l, 50, h / 2 - 30 + i * 52)); return; }
  g.fillStyle = deep; g.beginPath(); g.arc(58, 60, 26, 0, 7); g.fill(); g.fillStyle = INK; g.font = font(700, 32); g.fillText(lines(g, author, w - 150, 1)[0] ?? "", 100, 71);
  g.fillStyle = pale; g.fillRect(0, 116, w, 330); g.fillStyle = deep; g.fillRect(40, 156, 64, 9);
  g.font = font(800, 54); lines(g, piece.title, w - 80, 4).forEach((l, i) => g.fillText(l, 40, 226 + i * 60));
  g.fillStyle = INK; g.font = font(500, 32); lines(g, plain(piece.text), w - 80, 8).forEach((l, i) => g.fillText(l, 40, 504 + i * 41));
  g.fillStyle = piece.approved ? "#4f7058" : CALL; g.beginPath(); g.roundRect(40, 846, w - 80, 84, 42); g.fill();
  g.fillStyle = "#fff"; g.font = font(700, 38); g.textAlign = "center"; g.fillText(piece.state, w / 2, 901); g.textAlign = "left";
}

/** The screen in the review corner. */
export function drawReview(canvas: HTMLCanvasElement, piece?: StudioPiece): void {
  const g = canvas.getContext("2d")!, { width: w, height: h } = canvas;
  g.fillStyle = piece ? "#f7f4ee" : "#24282b"; g.fillRect(0, 0, w, h);
  if (!piece) { g.fillStyle = "#a9adaf"; g.font = font(600, 44); g.textAlign = "center"; g.fillText("Nothing to check now", w / 2, h / 2 + 14); g.textAlign = "left"; return; }
  g.fillStyle = STAGE[3]; g.fillRect(0, 0, w, 74); g.fillStyle = "#231c0c"; g.font = font(700, 38); g.fillText(piece.state, 34, 50);
  g.fillStyle = INK; g.font = font(800, 52); g.fillText(lines(g, piece.title, w - 68, 1)[0] ?? "", 34, 150);
  g.font = font(500, 32); lines(g, plain(piece.text), w - 68, 7).forEach((l, i) => g.fillText(l, 34, 212 + i * 42));
}
