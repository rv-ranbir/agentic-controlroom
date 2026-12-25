import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { JobStyle } from "../../campus3dDesks";

const SKIN = ["#f2c9a5", "#dba27a", "#b97a55", "#855339", "#e8b48c", "#63402e"];
const HAIR = ["#241d1b", "#4a3022", "#7d5231", "#c4924f", "#9a9692", "#6e2f22"];
const TOP: Record<JobStyle, string[]> = {
  lead: ["#2f4a6d", "#5b3f63", "#2f6057"], tech: ["#2f7f8c", "#5a5fa8", "#4c8a5a"], checker: ["#e0a93a", "#5f9bb5", "#c2674f"],
  writer: ["#b7604a", "#7d9350", "#7c619f"], legal: ["#2b3140", "#3b3548", "#3d3330"], creative: ["#e2703d", "#d0508c", "#2fa294"], general: ["#6d8fb0", "#b08f5c", "#6d9c78"],
};
const PANTS = ["#333d4d", "#5a4d42", "#2a3434", "#6e6353"];
const ACCENT = ["#d9503b", "#e3b23c", "#3d8fb3"];
const hash = (text: string) => { let h = 7; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

/** Metres a second; the stride in `setPose` is made to match, so feet do not slide. */
export const WALK_SPEED = 2.8;
export type Pose = "stand" | "walk" | "sit" | "type" | "raise";
interface Joints { body: THREE.Object3D; head: THREE.Object3D; legs: THREE.Object3D[]; knees: THREE.Object3D[]; arms: THREE.Object3D[]; elbows: THREE.Object3D[] }
export interface Person extends Joints { root: THREE.Group; face: THREE.MeshStandardMaterial; open: THREE.Texture; blink: THREE.Texture; at: number[] | null; last: number }

function drawing(size: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d")!; g.lineCap = g.lineJoin = "round"; paint(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const shade = (color: string, by: number) => `#${new THREE.Color(color).multiplyScalar(by).getHexString()}`;
const shape = (g: CanvasRenderingContext2D, color: string, points: number[][]) => { g.fillStyle = color; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
const line = (g: CanvasRenderingContext2D, color: string, width: number, ...p: number[]) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };

function drawFace(g: CanvasRenderingContext2D, skin: string, hair: string, kind: number, open: boolean, glasses: boolean, beard: boolean): void {
  g.fillStyle = skin; g.fillRect(0, 0, 256, 256);
  g.fillStyle = "rgba(225,90,70,.16)"; for (const x of [62, 194]) { g.beginPath(); g.ellipse(x, 160, 20, 13, 0, 0, 7); g.fill(); }
  if (beard) { g.fillStyle = hair; g.beginPath(); g.moveTo(0, 150); g.quadraticCurveTo(48, 176, 78, 160); g.quadraticCurveTo(128, 144, 178, 160); g.quadraticCurveTo(208, 176, 256, 150); g.lineTo(256, 256); g.lineTo(0, 256); g.fill(); }
  for (const s of [-1, 1]) {
    const x = 128 + s * 45;
    if (open) { g.fillStyle = "#1e1a1a"; g.beginPath(); g.ellipse(x, 122, 13, 20, 0, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 4, 114, 5, 0, 7); g.fill(); }
    else line(g, "#1e1a1a", 6, x - 13, 125, x, 130, x + 13, 125);
    line(g, shade(hair, 0.8), 8, x - s * 15, 86, x, 82, x + s * 17, 86);
    if (glasses) { g.strokeStyle = "#23272b"; g.lineWidth = 7; g.beginPath(); g.roundRect(x - 31, 94, 62, 54, 18); g.stroke(); line(g, "#23272b", 6, x + s * 31, 114, x + s * 80, 108); }
  }
  if (glasses) line(g, "#23272b", 7, 114, 112, 142, 112);
  g.strokeStyle = beard ? "#f3e3d6" : shade(skin, 0.38); g.lineWidth = 6; g.beginPath(); g.arc(128, kind === 1 ? 160 : 150, 30, 0.45, Math.PI - 0.45); g.stroke();
}

/** What the job adds is printed on the front of the shirt: suit and tie, hoodie, lanyard, scarf. */
function drawFront(g: CanvasRenderingContext2D, job: JobStyle, top: string, accent: string, skin: string): void {
  const dark = shade(top, 0.62), light = "#f4f1ea"; g.fillStyle = top; g.fillRect(0, 0, 256, 256);
  if (job === "lead" || job === "legal") {
    shape(g, light, [[82, 0], [174, 0], [128, 172]]); shape(g, skin, [[104, 0], [152, 0], [128, 26]]);
    const tie = job === "legal" ? "#8c2f36" : accent; shape(g, tie, [[116, 22], [140, 22], [135, 42], [146, 128], [128, 150], [110, 128], [121, 42]]);
    shape(g, dark, [[82, 0], [58, 44], [78, 58], [70, 72], [128, 180], [96, 84]]); shape(g, dark, [[174, 0], [198, 44], [178, 58], [186, 72], [128, 180], [160, 84]]);
    line(g, dark, 4, 128, 180, 128, 256); g.fillStyle = dark; for (const y of [198, 226]) { g.beginPath(); g.arc(140, y, 5, 0, 7); g.fill(); }
    line(g, light, 7, 186, 104, 214, 100);
  } else if (job === "tech") {
    shape(g, dark, [[64, 0], [192, 0], [158, 44], [98, 44]]); shape(g, light, [[98, 0], [158, 0], [128, 28]]); line(g, dark, 5, 128, 40, 128, 256);
    line(g, light, 6, 106, 40, 104, 96); line(g, light, 6, 150, 40, 152, 88); shape(g, dark, [[66, 172], [190, 172], [214, 238], [42, 238]]); line(g, top, 5, 128, 172, 128, 238);
  } else if (job === "checker") {
    shape(g, light, [[84, 0], [172, 0], [150, 34], [128, 14], [106, 34]]); line(g, dark, 4, 128, 26, 128, 256); g.fillStyle = dark; for (const y of [60, 104, 148, 192]) { g.beginPath(); g.arc(136, y, 4, 0, 7); g.fill(); }
    line(g, accent, 9, 92, 6, 128, 138, 164, 6); g.fillStyle = light; g.beginPath(); g.roundRect(100, 136, 56, 70, 8); g.fill(); g.fillStyle = accent; g.fillRect(100, 146, 56, 12); g.fillStyle = "#9aa3aa"; g.fillRect(110, 170, 36, 7); g.fillRect(110, 184, 24, 7);
  } else if (job === "writer") {
    for (let y = 60; y < 256; y += 34) line(g, dark, 5, 0, y, 256, y);
    shape(g, accent, [[60, 0], [196, 0], [172, 38], [84, 38]]); shape(g, accent, [[146, 30], [182, 30], [190, 132], [152, 132]]); line(g, shade(accent, 0.7), 5, 152, 118, 190, 118);
  } else if (job === "creative") {
    shape(g, skin, [[94, 0], [162, 0], [128, 24]]); g.lineWidth = 16; [accent, light, dark].forEach((c, i) => { g.strokeStyle = c; g.beginPath(); g.arc(128, 172, 62 - i * 19, Math.PI, 0); g.stroke(); });
  } else { shape(g, light, [[88, 0], [168, 0], [146, 34], [128, 12], [110, 34]]); line(g, dark, 5, 128, 20, 128, 84); g.strokeStyle = dark; g.lineWidth = 5; g.strokeRect(158, 72, 44, 48); }
}

/** Looks come from the agent's id and job, so a person always looks the same and a job is easy to spot. */
export function createPerson(id: string, job: JobStyle): Person {
  const h = hash(id), pick = <T,>(list: T[], salt: number): T => list[(h >>> salt) % list.length];
  const skinTone = pick(SKIN, 3), hairTone = pick(HAIR, 6), topTone = pick(TOP[job], 9), accentTone = pick(ACCENT, 15);
  const paint = (color: string, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
  const skin = paint(skinTone, 0.5), hair = paint(hairTone, 0.75), top = paint(topTone), pants = paint(pick(PANTS, 12)), dark = paint("#23272b", 0.4), shoe = paint(h % 2 ? "#f1ede5" : "#3a2c25"), accent = paint(accentTone), cuff = paint("#f4f1ea");
  const block = (parent: THREE.Object3D, m: THREE.Material | THREE.Material[], w: number, height: number, d: number, x: number, y: number, z: number, r = 0.05) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, height, d, 3, r), m); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };
  const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };

  const root = new THREE.Group(), body = joint(root, 0, 0, 0), legs: THREE.Object3D[] = [], knees: THREE.Object3D[] = [], arms: THREE.Object3D[] = [], elbows: THREE.Object3D[] = [];
  const short = job === "creative" || job === "general", sleeve = short ? skin : top;
  for (const s of [-1, 1]) {
    const leg = joint(body, s * 0.145, 0.98, 0); block(leg, pants, 0.27, 0.52, 0.25, 0, -0.18, 0, 0.06);
    const knee = joint(leg, 0, -0.42, 0); block(knee, pants, 0.255, 0.5, 0.24, 0, -0.19, 0, 0.06); block(knee, shoe, 0.27, 0.14, 0.37, 0, -0.49, 0.055, 0.055);
    const arm = joint(body, s * 0.385, 1.45, 0); block(arm, top, 0.18, 0.38, 0.2, 0, -0.1, 0, 0.06);
    const elbow = joint(arm, 0, -0.27, 0); block(elbow, sleeve, short ? 0.155 : 0.17, 0.32, short ? 0.165 : 0.185, 0, -0.1, 0, 0.055); block(elbow, skin, 0.15, 0.17, 0.17, 0, -0.3, 0, 0.06);
    if (job === "lead" || job === "legal") block(elbow, cuff, 0.176, 0.035, 0.191, 0, -0.232, 0, 0.012);
    legs.push(leg); knees.push(knee); arms.push(arm); elbows.push(elbow);
  }
  const front = new THREE.MeshStandardMaterial({ roughness: 0.6, map: drawing(256, (g) => drawFront(g, job, topTone, accentTone, skinTone)) });
  block(body, [top, top, top, top, front, top], 0.58, 0.62, 0.31, 0, 1.25, 0, 0.055); block(body, skin, 0.18, 0.12, 0.18, 0, 1.58, 0, 0.04); block(body, dark, 0.575, 0.06, 0.3, 0, 0.965, 0, 0.025);

  const style = (h >>> 18) % 7, glasses = job === "legal" || job === "checker", beard = (style === 0 || style === 6) && (h >>> 21) % 2 === 0;
  const look = (open: boolean) => drawing(256, (g) => drawFace(g, skinTone, hairTone, (h >>> 23) % 3, open, glasses, beard)), open = look(true), blink = look(false);
  const face = new THREE.MeshStandardMaterial({ roughness: 0.5, map: open }), head = joint(body, 0, 1.6, 0);
  block(head, [skin, skin, skin, skin, face, skin], 0.43, 0.42, 0.41, 0, 0.22, 0, 0.085);
  const cap = () => { block(head, hair, 0.47, 0.15, 0.45, 0, 0.405, -0.01, 0.065); block(head, hair, 0.47, 0.32, 0.13, 0, 0.27, -0.165, 0.055); };
  const side = (len: number) => { for (const s of [-1, 1]) block(head, hair, 0.06, len, 0.25, s * 0.215, 0.4 - len / 2, -0.06, 0.028); };
  if (style === 0) { cap(); side(0.17); block(head, hair, 0.34, 0.11, 0.17, 0.05, 0.465, 0.12, 0.05).rotation.z = -0.12; } // side parting
  if (style === 1) { cap(); side(0.16); block(head, hair, 0.18, 0.16, 0.18, 0, 0.53, -0.1, 0.07); } // bun
  if (style === 2) { cap(); side(0.44); block(head, hair, 0.46, 0.5, 0.13, 0, 0.17, -0.19, 0.06); block(head, hair, 0.4, 0.07, 0.08, 0, 0.385, 0.195, 0.03); } // long, with a fringe
  if (style === 3) for (let i = 0; i < 22; i++) { const a = i * 2.4, r = Math.sqrt(i / 22) * 0.23; block(head, hair, 0.15, 0.15, 0.15, Math.cos(a) * r, 0.47 - r * 0.62, Math.sin(a) * r * 0.95 - 0.045, 0.05).rotation.set(i, i * 2, 0); } // curls
  if (style === 4) { cap(); side(0.16); block(head, hair, 0.13, 0.34, 0.12, 0, 0.21, -0.29, 0.055).rotation.x = 0.22; block(head, accent, 0.15, 0.05, 0.12, 0, 0.36, -0.255, 0.02); } // ponytail
  if (style === 5) { block(head, hair, 0.455, 0.1, 0.435, 0, 0.405, -0.005, 0.045); side(0.12); for (let i = 0; i < 5; i++) block(head, hair, 0.11, 0.17, 0.2, -0.17 + i * 0.085, 0.48, 0.02 + (i % 2) * 0.05, 0.045).rotation.set(-0.35, 0, (2 - i) * 0.16); } // spiky
  if (style === 6) { block(head, hair, 0.445, 0.09, 0.425, 0, 0.4, -0.005, 0.04); side(0.1); } // cropped
  if (job === "tech") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.022, 10, 32, Math.PI), dark); band.position.set(0, 0.24, 0); band.castShadow = true; head.add(band);
    for (const s of [-1, 1]) block(head, accent, 0.08, 0.17, 0.16, s * 0.262, 0.2, 0, 0.035);
  }
  return { root, body, head, legs, knees, arms, elbows, face, open, blink, at: null, last: 0 };
}

/** Eases every joint towards a pose; `t` is in seconds. Without a clock (0) the pose is taken at once and held. */
export function setPose(p: Person, pose: Pose, t: number): void {
  const down = pose === "sit" || pose === "type" || pose === "raise", walk = pose === "walk", step = t * ((WALK_SPEED * Math.PI * 2) / (4 * 0.98 * Math.sin(0.55)));
  const breath = Math.sin(t * 1.6), glance = walk ? 0 : Math.sin(t * 0.37) * Math.max(0, Math.sin(t * 0.61)) * 0.5;
  // body height, lean, twist; head nod, turn, tilt; then for each side: leg, knee, arm (x, z), elbow (x, z)
  const goal = [down ? -0.28 : walk ? Math.abs(Math.cos(step)) * 0.05 - 0.05 : 0, pose === "type" ? 0.1 : walk ? 0.05 : breath * 0.008, walk ? Math.sin(step) * 0.07 : 0, breath * 0.02, glance, Math.sin(t * 0.47) * 0.03];
  if (pose === "type") { goal[3] = -0.02 + Math.sin(t * 1.3) * 0.025; goal[4] = Math.sin(t * 0.7) * 0.09; }
  if (pose === "raise") { goal[3] = -0.12; goal[5] = 0.06; }
  for (const i of [0, 1]) {
    const s = i ? 1 : -1, swing = Math.sin(step + (i ? Math.PI : 0)), lift = Math.max(0, Math.cos(step + (i ? Math.PI : 0)));
    let arm = 0.03, out = s * 0.04 + s * breath * 0.008, bend = -0.12, inward = 0;
    if (walk) { arm = swing * 0.5; bend = -0.45; }
    if (pose === "sit" || (pose === "raise" && !i)) { arm = -0.5; bend = -0.72; inward = -s * 0.22; }
    if (pose === "type") { arm = -0.98; bend = -0.62 + Math.sin(t * 9 + i * 2) * 0.05; inward = -s * 0.3; }
    if (pose === "raise" && i) { arm = -2.95; out = 0.1 + Math.sin(t * 4) * 0.1; bend = -0.15; }
    goal.push(down ? -Math.PI / 2 : walk ? -swing * 0.55 : 0, down ? Math.PI / 2 : walk ? 0.08 + lift * 0.85 : 0, arm, out, bend, inward);
  }
  const ease = !p.at || !t || t < p.last ? 1 : 1 - Math.exp(-(t - p.last) * (walk ? 22 : 9)); p.last = t;
  const from = p.at, at = (p.at = goal.map((v, i) => (from ? from[i] + (v - from[i]) * ease : v)));
  p.body.position.y = at[0]; p.body.rotation.set(at[1], at[2], 0); p.head.rotation.set(at[3], at[4], at[5]);
  for (const i of [0, 1]) { const o = 6 + i * 6; p.legs[i].rotation.x = at[o] - at[1]; p.knees[i].rotation.x = at[o + 1]; p.arms[i].rotation.set(at[o + 2], 0, at[o + 3]); p.elbows[i].rotation.set(at[o + 4], 0, at[o + 5]); }
  const map = t > 0 && t % 4.3 < 0.13 ? p.blink : p.open; if (p.face.map !== map) p.face.map = map;
}
