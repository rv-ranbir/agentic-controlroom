import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { JobStyle } from "../../campus3dDesks";

const SKIN = ["#e6bf9f", "#cf9a75", "#ad7352", "#7c5038", "#d9ab86", "#5b3b2b"];
const HAIR = ["#1f1a18", "#3b2a20", "#5f412b", "#94713f", "#85817d", "#4f2a20"];
const TOP: Record<JobStyle, string[]> = {
  lead: ["#34465c", "#4d4252", "#38524c"], tech: ["#41636b", "#50546f", "#4d6653"], checker: ["#a98b56", "#66808c", "#8d6353"],
  writer: ["#8a6150", "#6c7657", "#695d78"], legal: ["#2a2f3a", "#37333f", "#38312d"], creative: ["#a5694a", "#86566b", "#4c7c76"], general: ["#697f93", "#8d7a5d", "#677f6d"],
};
const PANTS = ["#2f3640", "#4b433b", "#292f30", "#5d5547"];
const ACCENT = ["#a4503f", "#b8944a", "#4b7f97"];
const hash = (text: string) => { let h = 7; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

/** Metres a second; the stride in `setPose` is made to match, so feet do not slide. */
export const WALK_SPEED = 2.8;
export type Pose = "stand" | "walk" | "sit" | "type" | "raise" | "wave"; // wave is the raised hand of someone who stands
interface Joints { body: THREE.Object3D; head: THREE.Object3D; legs: THREE.Object3D[]; knees: THREE.Object3D[]; arms: THREE.Object3D[]; elbows: THREE.Object3D[] }
export interface Person extends Joints { root: THREE.Group; face: THREE.MeshLambertMaterial; open: THREE.Texture; blink: THREE.Texture; at: number[] | null; last: number }

function drawing(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = width; c.height = height; const g = c.getContext("2d")!; g.lineCap = g.lineJoin = "round"; paint(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const shade = (color: string, by: number) => `#${new THREE.Color(color).multiplyScalar(by).getHexString()}`;
const shape = (g: CanvasRenderingContext2D, color: string, points: number[][]) => { g.fillStyle = color; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
const line = (g: CanvasRenderingContext2D, color: string, width: number, ...p: number[]) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };

/** A calm adult face: small eyes, brows, the shadow of a nose and a quiet mouth. */
function drawFace(g: CanvasRenderingContext2D, skin: string, hair: string, kind: number, open: boolean, glasses: boolean, beard: boolean): void {
  g.fillStyle = skin; g.fillRect(0, 0, 256, 256);
  if (beard) { g.fillStyle = hair; g.beginPath(); g.moveTo(0, 128); g.quadraticCurveTo(26, 172, 76, 172); g.quadraticCurveTo(128, 158, 180, 172); g.quadraticCurveTo(230, 172, 256, 128); g.lineTo(256, 256); g.lineTo(0, 256); g.fill(); }
  shape(g, shade(skin, 0.86), [[122, 112], [134, 112], [146, 156], [110, 156]]); line(g, shade(skin, 0.66), 5, 114, 158, 142, 158);
  for (const s of [-1, 1]) {
    const x = 128 + s * 46;
    if (open) { g.fillStyle = "#eee9e2"; g.beginPath(); g.ellipse(x, 116, 19, 9, 0, 0, 7); g.fill(); g.fillStyle = "#2a211d"; g.beginPath(); g.arc(x, 115, 9, 0, 7); g.fill(); line(g, shade(skin, 0.5), 5, x - 20, 111, x, 105, x + 20, 111); }
    else line(g, shade(skin, 0.5), 5, x - 20, 116, x, 121, x + 20, 116);
    line(g, shade(hair, 0.85), 9, x - s * 20, 88, x + s * 4, 83 + kind, x + s * 24, 90);
    if (glasses) { g.strokeStyle = "#23272b"; g.lineWidth = 6; g.beginPath(); g.roundRect(x - 34, 94, 68, 46, 12); g.stroke(); line(g, "#23272b", 6, x + s * 34, 108, x + s * 82, 104); }
  }
  if (glasses) line(g, "#23272b", 6, 116, 108, 140, 108);
  line(g, beard ? "#c9a192" : shade(skin, 0.52), 7, 100, 194 - kind, 128, 197, 156, 194 - kind);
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

/** Looks come from the agent's id and job, so a person always looks the same and a job is easy to spot. Each person is one skinned mesh: one draw. */
export function createPerson(id: string, job: JobStyle): Person {
  const h = hash(id), pick = <T,>(list: T[], salt: number): T => list[(h >>> salt) % list.length];
  const skin = pick(SKIN, 3), hair = pick(HAIR, 6), top = pick(TOP[job], 9), pants = pick(PANTS, 12), accent = pick(ACCENT, 15), dark = "#23272b", shoe = h % 2 ? "#cfcac0" : "#33271f";
  const root = new THREE.Group(), bones: THREE.Bone[] = [], parts: THREE.BufferGeometry[] = [];
  const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Bone(); o.position.set(x, y, z); parent.add(o); o.updateMatrixWorld(true); bones.push(o); return o; };
  const HEAD = new THREE.Vector3(0.62, 0.72, 0.68);
  /** `taper` narrows the bottom end; `print` 0 or 1 puts the shirt or the face on the front. */
  const block = (bone: THREE.Bone, color: string, w: number, height: number, d: number, x: number, y: number, z: number, o: { r?: number; taper?: number; print?: 0 | 1; turn?: [number, number, number] } = {}) => {
    const s = bone === head ? HEAD : new THREE.Vector3(1, 1, 1), g = new RoundedBoxGeometry(w * s.x, height * s.y, d * s.z, 1, Math.min(o.r ?? 0.03, (w * s.x) / 2.01, (height * s.y) / 2.01, (d * s.z) / 2.01));
    const at = g.attributes.position, uv = g.attributes.uv, count = at.count, tone = new THREE.Color(color), colors = new Float32Array(count * 3), index = new Uint8Array(count * 4), weight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const low = 0.5 - at.getY(i) / (height * s.y), k = 1 - (1 - (o.taper ?? 1)) * low, front = o.print !== undefined && i >= (count / 6) * 4 && i < (count / 6) * 5;
      at.setX(i, at.getX(i) * k); at.setZ(i, at.getZ(i) * (1 + k) * 0.5);
      if (front) uv.setXY(i, (o.print! + 0.02 + uv.getX(i) * 0.96) / 2, (32 + (0.02 + uv.getY(i) * 0.96) * 256) / 288); else uv.setXY(i, 0.5, 0.04);
      colors.set(front ? [1, 1, 1] : [tone.r, tone.g, tone.b], i * 3); index[i * 4] = bones.indexOf(bone); weight[i * 4] = 1;
    }
    g.computeVertexNormals(); g.clearGroups();
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3)); g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4)); g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(o.turn ?? [0, 0, 0]))).setPosition(x * s.x, y * s.y, z * s.z)).applyMatrix4(bone.matrixWorld);
    parts.push(g);
  };

  const body = joint(root, 0, 0, 0), head = joint(body, 0, 1.6, 0), legs: THREE.Object3D[] = [], knees: THREE.Object3D[] = [], arms: THREE.Object3D[] = [], elbows: THREE.Object3D[] = [];
  const short = job === "creative" || job === "general", sleeve = short ? skin : top;
  for (const s of [-1, 1]) {
    const leg = joint(body, s * 0.1, 0.98, 0); block(leg, pants, 0.185, 0.54, 0.2, 0, -0.19, 0, { r: 0.05, taper: 0.8 });
    const knee = joint(leg, 0, -0.42, 0); block(knee, pants, 0.15, 0.5, 0.165, 0, -0.21, 0, { r: 0.045, taper: 0.76 }); block(knee, shoe, 0.105, 0.09, 0.28, 0, -0.515, 0.055, { r: 0.035 });
    const arm = joint(body, s * 0.265, 1.46, 0); block(arm, top, 0.125, 0.35, 0.14, 0, -0.12, 0, { r: 0.045, taper: 0.8 });
    const elbow = joint(arm, 0, -0.27, 0); block(elbow, sleeve, short ? 0.085 : 0.1, 0.29, short ? 0.09 : 0.11, 0, -0.12, 0, { r: 0.035, taper: 0.78 }); block(elbow, skin, 0.08, 0.13, 0.1, 0, -0.305, 0, { r: 0.028, taper: 0.8 });
    if (job === "lead" || job === "legal") block(elbow, "#ddd9d0", 0.088, 0.025, 0.1, 0, -0.255, 0, { r: 0.01 });
    legs.push(leg); knees.push(knee); arms.push(arm); elbows.push(elbow);
  }
  block(body, top, 0.45, 0.58, 0.24, 0, 1.26, 0, { r: 0.055, taper: 0.8, print: 0 }); block(body, skin, 0.115, 0.14, 0.12, 0, 1.59, -0.01); block(body, pants, 0.37, 0.14, 0.215, 0, 0.955, 0, { r: 0.045 }); block(body, dark, 0.365, 0.035, 0.216, 0, 1.0, 0, { r: 0.01 });

  const style = (h >>> 18) % 7, glasses = job === "legal" || job === "checker", beard = (style === 0 || style === 6) && (h >>> 21) % 2 === 0;
  block(head, skin, 0.4, 0.46, 0.4, 0, 0.24, 0, { r: 0.07, taper: 0.82, print: 1 });
  const cap = () => { block(head, hair, 0.44, 0.13, 0.45, 0, 0.45, -0.015, { r: 0.05 }); block(head, hair, 0.43, 0.32, 0.12, 0, 0.3, -0.17, { r: 0.04, taper: 0.85 }); };
  const side = (len: number) => { for (const s of [-1, 1]) block(head, hair, 0.045, len, 0.24, s * 0.2, 0.45 - len / 2, -0.07, { r: 0.015 }); };
  if (style === 0) { cap(); side(0.17); block(head, hair, 0.36, 0.08, 0.2, 0.03, 0.505, 0.1, { turn: [0, 0, -0.1] }); } // side parting
  if (style === 1) { cap(); side(0.16); block(head, hair, 0.17, 0.13, 0.17, 0, 0.5, -0.24, { r: 0.05 }); } // bun
  if (style === 2) { cap(); side(0.42); block(head, hair, 0.43, 0.52, 0.12, 0, 0.2, -0.19, { r: 0.04 }); } // long
  if (style === 3) { cap(); side(0.2); for (let i = 0; i < 12; i++) { const a = i * 2.4, r = Math.sqrt(i / 12) * 0.2; block(head, hair, 0.15, 0.12, 0.15, Math.cos(a) * r, 0.52 - r * 0.3, Math.sin(a) * r - 0.03, { r: 0.04, turn: [i, i * 2, 0] }); } } // curls
  if (style === 4) { cap(); side(0.16); block(head, hair, 0.11, 0.36, 0.1, 0, 0.2, -0.27, { taper: 0.6, turn: [0.18, 0, 0] }); } // ponytail
  if (style === 5) { cap(); side(0.12); block(head, hair, 0.38, 0.09, 0.34, 0, 0.52, 0.02, { taper: 1.1, turn: [-0.14, 0, 0] }); } // brushed up
  if (style === 6) { block(head, hair, 0.415, 0.07, 0.415, 0, 0.45, -0.005); side(0.1); } // cropped
  if (job === "tech") { block(head, dark, 0.47, 0.03, 0.06, 0, 0.525, -0.02, { r: 0.01 }); for (const s of [-1, 1]) { block(head, dark, 0.02, 0.26, 0.05, s * 0.232, 0.4, -0.02, { r: 0.008 }); block(head, accent, 0.06, 0.15, 0.14, s * 0.235, 0.24, -0.01, { r: 0.02 }); } }

  // one picture holds the shirt, the face and a white strip for everything that is a plain colour
  const print = (open: boolean) => { const map = drawing(512, 288, (g) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, 512, 288);
    for (const [x, paint] of [[0, () => drawFront(g, job, top, accent, skin)], [256, () => drawFace(g, skin, hair, (h >>> 23) % 3, open, glasses, beard)]] as const) { g.save(); g.beginPath(); g.rect(x, 0, 256, 256); g.clip(); g.translate(x, 0); paint(); g.restore(); }
  }); return map; };
  const open = print(true), blink = print(false), face = new THREE.MeshLambertMaterial({ map: open, vertexColors: true }), shapeOf = mergeGeometries(parts); parts.forEach((g) => g.dispose());
  const mesh = new THREE.SkinnedMesh(shapeOf, face); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.raycast = () => {}; root.add(mesh); mesh.bind(new THREE.Skeleton(bones));
  const target = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.7), new THREE.MeshBasicMaterial({ visible: false })); target.position.y = 0.95; root.add(target); // what a click lands on
  return { root, body, head, legs, knees, arms, elbows, face, open, blink, at: null, last: 0 };
}

/** Eases every joint towards a pose; `t` is in seconds. Without a clock (0) the pose is taken at once and held. */
export function setPose(p: Person, pose: Pose, t: number): void {
  const hand = pose === "raise" || pose === "wave", down = pose === "sit" || pose === "type" || pose === "raise", walk = pose === "walk", step = t * ((WALK_SPEED * Math.PI * 2) / (4 * 0.98 * Math.sin(0.55)));
  const breath = Math.sin(t * 1.6), glance = walk ? 0 : Math.sin(t * 0.37) * Math.max(0, Math.sin(t * 0.61)) * 0.5;
  // body height, lean, twist; head nod, turn, tilt; then for each side: leg, knee, arm (x, z), elbow (x, z)
  const goal = [down ? -0.28 : walk ? Math.abs(Math.cos(step)) * 0.05 - 0.05 : 0, pose === "type" ? 0.1 : walk ? 0.05 : breath * 0.008, walk ? Math.sin(step) * 0.07 : 0, breath * 0.02, glance, Math.sin(t * 0.47) * 0.03];
  if (pose === "type") { goal[3] = -0.02 + Math.sin(t * 1.3) * 0.025; goal[4] = Math.sin(t * 0.7) * 0.09; }
  if (hand) { goal[3] = -0.12; goal[5] = 0.06; }
  for (const i of [0, 1]) {
    const s = i ? 1 : -1, swing = Math.sin(step + (i ? Math.PI : 0)), lift = Math.max(0, Math.cos(step + (i ? Math.PI : 0)));
    let arm = 0.03, out = s * 0.04 + s * breath * 0.008, bend = -0.12, inward = 0;
    if (walk) { arm = swing * 0.5; bend = -0.45; }
    if (pose === "sit" || (pose === "raise" && !i)) { arm = -0.5; bend = -0.72; inward = -s * 0.12; }
    if (pose === "type") { arm = -0.98; bend = -0.62 + Math.sin(t * 9 + i * 2) * 0.05; inward = -s * 0.12; }
    if (hand && i) { arm = -2.95; out = 0.1 + Math.sin(t * 4) * 0.1; bend = -0.15; }
    goal.push(down ? -Math.PI / 2 : walk ? -swing * 0.55 : 0, down ? Math.PI / 2 : walk ? 0.08 + lift * 0.85 : 0, arm, out, bend, inward);
  }
  const ease = !p.at || !t || t < p.last ? 1 : 1 - Math.exp(-(t - p.last) * (walk ? 22 : 9)); p.last = t;
  const from = p.at, at = (p.at = goal.map((v, i) => (from ? from[i] + (v - from[i]) * ease : v)));
  p.body.position.y = at[0]; p.body.rotation.set(at[1], at[2], 0); p.head.rotation.set(at[3], at[4], at[5]);
  for (const i of [0, 1]) { const o = 6 + i * 6; p.legs[i].rotation.x = at[o] - at[1]; p.knees[i].rotation.x = at[o + 1]; p.arms[i].rotation.set(at[o + 2], 0, at[o + 3]); p.elbows[i].rotation.set(at[o + 4], 0, at[o + 5]); }
  const map = t > 0 && t % 4.3 < 0.13 ? p.blink : p.open; if (p.face.map !== map) p.face.map = map;
}
