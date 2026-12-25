import type { DeskWork } from "../../campus3dDesks";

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
