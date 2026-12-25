import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { blinking, type Pulse } from "./campus3dAtmosphere";
import type { Obstacle, Point } from "../../campus3dNavigation";

export type CampusRoomKind = "meeting" | "planning" | "debate" | "workflows" | "results";
export const CAMPUS_ROOMS: { label: string; kind: CampusRoomKind; x: number; z: number; w: number; d: number }[] = [
  { label: "Meeting room", kind: "meeting", x: -9.3, z: -6.4, w: 9.2, d: 5.8 },
  { label: "Strategy room", kind: "planning", x: 0, z: -6.4, w: 9.2, d: 5.8 },
  { label: "Boardroom", kind: "debate", x: 9.3, z: -6.4, w: 9.2, d: 5.8 },
  { label: "Results gallery", kind: "results", x: -12.4, z: 2.2, w: 3.2, d: 9 },
  { label: "Workflows", kind: "workflows", x: 12.3, z: 0.4, w: 3, d: 4 },
];
export const GALLERY_PANELS = [-0.6, 2.2, 5].map((z) => new THREE.Vector3(-13.82, 1.72, z));
export const TEAM_COLORS = ["#4f8f8b", "#c9764f", "#7a6bb0", "#c19a3d", "#5a83b8", "#a8607a"];

export interface Seat extends Point { rotation: number; room: string }
export interface Desk { seat: Seat; chair: THREE.Group; screen: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; runner: THREE.Mesh; canvas: HTMLCanvasElement }

const paint = (color: string, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

function woodTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 1024;
  const g = c.getContext("2d")!;
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let row = 0; row < 8; row++) {
    let x = -rand() * 300;
    while (x < 1024) {
      const w = 260 + rand() * 260;
      g.fillStyle = `hsl(${28 + rand() * 5} ${31 + rand() * 7}% ${58 + rand() * 8}%)`; g.fillRect(x, row * 128, w, 128);
      g.strokeStyle = "rgba(96,62,32,.10)";
      for (let i = 0; i < 9; i++) { const y = row * 128 + rand() * 128; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + w * 0.3, y + 5, x + w * 0.6, y - 5, x + w, y); g.stroke(); }
      g.fillStyle = "rgba(70,45,25,.35)"; g.fillRect(x, row * 128, 2, 128); g.fillRect(x, row * 128, w, 2);
      x += w;
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

export function createMaterials(pulse: Pulse) {
  const wood = woodTexture(); wood.repeat.set(0.16, 0.16);
  const glass = new THREE.MeshStandardMaterial({ color: "#cfe6e6", transparent: true, opacity: 0.17, roughness: 0.05, metalness: 0.1, depthWrite: false });
  glass.userData.noShadow = true;
  const glow = (color: string) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4, roughness: 0.5 });
  const M = {
    floor: new THREE.MeshPhysicalMaterial({ map: wood, roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.22 }),
    wall: paint("#ece4d6", 0.92), wallCap: paint("#d9cfc0", 0.8), trim: paint("#3a3f42", 0.45, 0.4), glass,
    oak: paint("#c49a6c", 0.6), oakDark: paint("#7b573a", 0.65), white: paint("#f7f5f0", 0.5), dark: paint("#2b2f33", 0.5, 0.2),
    chair: paint("#3f4a52", 0.75), sofa: paint("#d8937a", 0.95), cushion: paint("#f0c9a8", 0.95), leaf: paint("#4e8455", 0.85), leafLight: paint("#79a865", 0.85),
    pot: paint("#e9e2d6", 0.7), soil: paint("#4a3a2e", 1), rugA: paint("#b8c8c2", 1), rugB: paint("#d9c7a6", 1), rugC: paint("#b9aecb", 1),
    red: paint("#cf6a55", 0.7), blue: paint("#5b87ad", 0.7), yellow: paint("#e0b354", 0.7), green: paint("#6f9d72", 0.7),
    lamp: glow("#ffd9a0"), window: glow("#cfe9f7"), led: glow("#7fe0c0"),
  };
  blinking(M.led, pulse);
  return M;
}
export type Materials = ReturnType<typeof createMaterials>;

/** Bakes parts into one mesh per material, so a whole office is only a few dozen draws. */
export class Builder {
  readonly obstacles: Obstacle[] = [];
  readonly seats: Seat[] = [];
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private frame = new THREE.Matrix4();

  at(x: number, z: number, turn: number, draw: () => void): void {
    const outer = this.frame.clone();
    this.frame.multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z));
    draw();
    this.frame.copy(outer);
  }
  put(m: THREE.Material, geometry: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.clearGroups();
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)).applyMatrix4(this.frame);
    this.parts.set(m, [...(this.parts.get(m) ?? []), g]);
  }
  box(m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, radius = 0.04, turn = 0): void {
    this.put(m, new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)), x, y, z, 0, turn);
  }
  tube(m: THREE.Material, x: number, y: number, z: number, top: number, bottom: number, h: number, sides = 20): void {
    this.put(m, new THREE.CylinderGeometry(top, bottom, h, sides), x, y, z);
  }
  /** Marks floor that nobody may walk over. */
  block(x: number, z: number, w: number, d: number): void {
    const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, 0, z), new THREE.Vector3(w, 1, d)).applyMatrix4(this.frame);
    this.obstacles.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
  }
  seat(x: number, z: number, turn: number, room: string): void {
    const p = new THREE.Vector3(x, 0, z).applyMatrix4(this.frame);
    this.seats.push({ x: p.x, z: p.z, rotation: turn, room });
    this.block(x, z, 0.7, 0.7);
  }
  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      list.forEach((g) => g.dispose());
      mesh.castShadow = !material.userData.noShadow; mesh.receiveShadow = !material.userData.noShadow;
      group.add(mesh);
    }
    return group;
  }
}

function chair(b: Builder, seatMat: THREE.Material, M: Materials): void {
  b.box(seatMat, 0, 0.5, 0, 0.56, 0.12, 0.54, 0.06);
  b.box(seatMat, 0, 0.9, -0.27, 0.52, 0.6, 0.09, 0.05);
  b.tube(M.trim, 0, 0.28, 0, 0.04, 0.04, 0.36, 10);
  for (let i = 0; i < 5; i++) b.at(0, 0, (i * Math.PI * 2) / 5, () => { b.box(M.trim, 0, 0.09, 0.15, 0.05, 0.04, 0.3, 0.015); b.put(M.dark, new THREE.SphereGeometry(0.045, 8, 6), 0, 0.045, 0.29); });
}

function plant(b: Builder, M: Materials, x: number, z: number, size = 1): void {
  b.at(x, z, x * 3 + z, () => {
    b.tube(M.pot, 0, 0.26 * size, 0, 0.3 * size, 0.22 * size, 0.52 * size);
    b.tube(M.soil, 0, 0.52 * size, 0, 0.26 * size, 0.26 * size, 0.02);
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4, lean = 0.25 + (i % 4) * 0.17, h = (1.05 - (i % 4) * 0.12) * size;
      const leaf = new THREE.SphereGeometry(1, 8, 8).scale(0.1 * size, h / 2, 0.035 * size).translate(0, h / 2, 0);
      b.put(i % 3 ? M.leaf : M.leafLight, leaf, 0, 0.5 * size, 0, Math.cos(a) * lean, a, Math.sin(a) * lean);
    }
  });
  b.block(x, z, 0.55 * size, 0.55 * size);
}

function sofa(b: Builder, M: Materials, x: number, z: number, turn: number, width = 2.6): void {
  b.at(x, z, turn, () => {
    b.box(M.sofa, 0, 0.3, 0, width, 0.36, 0.9, 0.12);
    b.box(M.sofa, 0, 0.66, -0.36, width, 0.62, 0.24, 0.11);
    for (const s of [-1, 1]) b.box(M.sofa, s * (width / 2 - 0.1), 0.5, 0, 0.24, 0.5, 0.9, 0.11);
    for (const s of [-1, 1]) b.box(M.cushion, s * width * 0.23, 0.53, 0.06, width * 0.42, 0.16, 0.64, 0.07);
    b.block(0, 0, width, 0.9);
  });
}

function floorLamp(b: Builder, M: Materials, x: number, z: number): void {
  b.tube(M.trim, x, 0.02, z, 0.2, 0.22, 0.04); b.tube(M.trim, x, 0.85, z, 0.02, 0.02, 1.7, 8);
  b.put(M.lamp, new THREE.SphereGeometry(0.2, 18, 12), x, 1.78, z);
  b.block(x, z, 0.3, 0.3);
}

const TABLES = { meeting: { w: 5, seats: 4, ends: true }, planning: { w: 3.6, seats: 3, ends: false }, debate: { w: 5, seats: 4, ends: true } } as const;

function sessionRoom(b: Builder, M: Materials, room: (typeof CAMPUS_ROOMS)[number]): void {
  const kind = room.kind as keyof typeof TABLES, t = TABLES[kind], accent = { meeting: M.blue, planning: M.yellow, debate: M.red }[kind];
  b.at(room.x, room.z, 0, () => {
    b.box({ meeting: M.rugA, planning: M.rugB, debate: M.rugC }[kind], 0, 0.012, 0.1, t.w + 2.6, 0.024, 4.2, 0.01);
    if (kind === "debate") b.box(M.oakDark, 0, 0.86, 0.1, t.w, 0.1, 1.5, 0.05);
    else b.put(M.oak, new THREE.CylinderGeometry(1, 1, 0.09, 48).scale(t.w / 2, 1, 0.8), 0, 0.86, 0.1);
    for (const s of [-1, 1]) b.box(M.trim, s * t.w * 0.28, 0.42, 0.1, 0.12, 0.82, 0.7, 0.03);
    b.block(0, 0.1, t.w, 1.5);
    for (const side of [-1, 1]) for (let i = 0; i < t.seats; i++) {
      const x = (i - (t.seats - 1) / 2) * 1.2, turn = side < 0 ? 0 : Math.PI;
      b.at(x, 0.1 + side * 1.25, turn, () => chair(b, accent, M)); b.seat(x, 0.1 + side * 1.25, turn, kind);
    }
    if (t.ends) for (const side of [-1, 1]) { b.at(side * (t.w / 2 + 0.5), 0.1, -side * Math.PI / 2, () => chair(b, accent, M)); b.seat(side * (t.w / 2 + 0.5), 0.1, -side * Math.PI / 2, kind); }
    // a wall piece that says what the room is for
    if (kind === "planning") {
      b.box(M.trim, 0, 1.75, -2.72, 4.4, 1.5, 0.06); b.box(M.white, 0, 1.75, -2.68, 4.25, 1.36, 0.05);
      [M.yellow, M.red, M.blue, M.green, M.yellow, M.blue, M.green, M.red].forEach((m, i) => b.box(m, -1.7 + (i % 4) * 0.62 + (i > 3 ? 0.2 : 0), i > 3 ? 1.45 : 2.02, -2.64, 0.36, 0.36, 0.02, 0.01));
    } else if (kind === "meeting") {
      for (let row = 0; row < 3; row++) { b.box(M.oak, 0, 1.1 + row * 0.62, -2.6, 5.4, 0.06, 0.34, 0.02);
        for (let i = 0; i < 26; i++) if ((i * 7 + row * 5) % 9 > 1) b.box([M.red, M.blue, M.yellow, M.green, M.white][(i * 3 + row) % 5], -2.5 + i * 0.2, 1.32 + row * 0.62 + ((i * 5) % 4) * 0.015, -2.6, 0.13, 0.36 + ((i * 5) % 4) * 0.03, 0.24, 0.01); }
    } else {
      b.box(M.dark, 0, 1.8, -2.7, 3.4, 1.6, 0.1); b.box(M.window, 0, 1.8, -2.64, 3.2, 1.4, 0.02, 0.01);
    }
    plant(b, M, 3.9, -2.2, 0.85);
  });
}

/** The building itself. Desks are separate because they follow the team. */
export function buildOffice(M: Materials): { root: THREE.Group; obstacles: Obstacle[]; seats: Seat[] } {
  const b = new Builder();
  b.box(M.wallCap, 0, -0.23, 0, 28.75, 0.24, 19.75, 0.03);
  const floor = new THREE.BoxGeometry(28.4, 0.12, 19.4);
  const pos = floor.attributes.position, uv = floor.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i));
  b.put(M.floor, floor, 0, -0.06, 0);
  // solid walls at the back and left; front and right stay open so the camera can see in
  b.box(M.wall, 0, 1.55, -9.55, 28.6, 3.1, 0.24); b.box(M.wall, -14.2, 1.55, 0, 0.24, 3.1, 19.3);
  b.box(M.wallCap, 0, 3.13, -9.55, 28.75, 0.08, 0.34, 0.02); b.box(M.wallCap, -14.2, 3.13, 0, 0.34, 0.08, 19.4, 0.02);
  b.box(M.oak, 0, 0.09, -9.41, 28.2, 0.18, 0.05, 0.01); b.box(M.oak, -14.06, 0.09, 0, 0.05, 0.18, 19.1, 0.01);
  b.block(0, -9.55, 28.6, 0.24); b.block(-14.2, 0, 0.24, 19.3);
  // tall windows on the left wall, either side of the gallery
  for (const z of [-6.4, 7.7]) { b.box(M.trim, -14.06, 1.75, z, 0.08, 2, 2.4, 0.02); for (const s of [-1, 1]) b.box(M.window, -14.02, 1.75, z + s * 0.57, 0.05, 1.8, 1.06, 0.01); }
  // glass rooms along the back
  for (const x of [-4.65, 4.65]) { b.box(M.glass, x, 1.2, -6.45, 0.06, 2.4, 5.9, 0.01); b.box(M.trim, x, 2.42, -6.45, 0.09, 0.07, 5.95, 0.01); b.block(x, -6.45, 0.06, 5.9); }
  for (const room of CAMPUS_ROOMS.slice(0, 3)) {
    for (const s of [-1, 1]) {
      const w = room.w / 2 - 1.35, x = room.x + s * (1.35 + w / 2);
      b.box(M.glass, x, 1.2, -3.5, w, 2.4, 0.06, 0.01); b.block(x, -3.5, w, 0.06);
      b.box(M.trim, room.x + s * 1.35, 1.2, -3.5, 0.08, 2.4, 0.1, 0.01);
    }
    b.box(M.trim, room.x, 2.42, -3.5, room.w, 0.08, 0.1, 0.01);
    sessionRoom(b, M, room);
  }
  // results gallery: frames on the left wall
  for (const p of GALLERY_PANELS) b.box(M.dark, -13.98, p.y, p.z, 0.14, 1.95, 2.35, 0.03);
  b.box(M.rugB, -12.3, 0.012, 2.2, 2.3, 0.024, 8, 0.01);
  b.box(M.oak, -12.1, 0.42, 2.2, 0.55, 0.1, 2.6); for (const s of [-1, 1]) b.box(M.trim, -12.1, 0.2, 2.2 + s * 1, 0.4, 0.38, 0.06, 0.02);
  b.block(-12.1, 2.2, 0.55, 2.6);
  // workflows corner: machines that run the automated work
  for (let i = 0; i < 3; i++) {
    const x = 11.3 + i * 0.95;
    b.box(M.dark, x, 0.95, -0.9, 0.86, 1.9, 0.8, 0.05);
    for (let row = 0; row < 7; row++) { b.box(M.trim, x, 0.3 + row * 0.24, -0.49, 0.72, 0.17, 0.03, 0.01); b.box(row % 3 === i % 3 ? M.lamp : M.led, x + 0.24, 0.3 + row * 0.24, -0.47, 0.12, 0.05, 0.02, 0.005); }
  }
  b.block(12.25, -0.9, 2.8, 0.8);
  // front: lounge and coffee bar
  b.put(M.rugA, new THREE.CylinderGeometry(2.5, 2.5, 0.024, 64), -4.4, 0.012, 7.5);
  sofa(b, M, -4.4, 6.35, 0); sofa(b, M, -6.5, 7.6, Math.PI / 2, 1.5);
  b.tube(M.oak, -4.3, 0.4, 7.7, 0.62, 0.62, 0.07, 40); b.tube(M.trim, -4.3, 0.2, 7.7, 0.06, 0.2, 0.38); b.block(-4.3, 7.7, 1.2, 1.2);
  b.box(M.red, -4.45, 0.46, 7.6, 0.34, 0.05, 0.24, 0.01, 0.4); b.tube(M.white, -4.05, 0.49, 7.85, 0.06, 0.05, 0.1);
  b.box(M.white, 5.2, 0.52, 7.4, 4.2, 1.04, 0.8, 0.06); b.box(M.oak, 5.2, 1.08, 7.4, 4.4, 0.08, 0.95, 0.03); b.block(5.2, 7.4, 4.4, 0.95);
  b.box(M.dark, 3.8, 1.37, 7.3, 0.55, 0.5, 0.45, 0.05); b.box(M.lamp, 3.8, 1.45, 7.54, 0.3, 0.04, 0.02, 0.005);
  for (let i = 0; i < 4; i++) b.tube([M.red, M.white, M.blue, M.yellow][i], 4.6 + i * 0.22, 1.18, 7.3, 0.07, 0.06, 0.13);
  b.put(M.green, new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 6.5, 1.4, 7.35);
  [M.red, M.yellow, M.red, M.green].forEach((m, i) => b.put(m, new THREE.SphereGeometry(0.1, 12, 8), 6.4 + (i % 2) * 0.17, 1.42 + (i > 2 ? 0.1 : 0), 7.28 + (i > 1 ? 0.15 : 0)));
  for (let i = 0; i < 3; i++) { const x = 4 + i * 1.2; b.tube(M.oakDark, x, 0.76, 8.35, 0.24, 0.24, 0.07); b.tube(M.trim, x, 0.38, 8.35, 0.03, 0.16, 0.74, 12); b.block(x, 8.35, 0.45, 0.45); }
  for (const [x, z, s] of [[-13.2, -2.7, 1.1], [-13.2, 8.9, 1.25], [13.3, -2.5, 1], [12.6, 4.6, 1.3], [13.4, 8.6, 1.35], [9.4, 8.9, 1], [-9.4, 8.9, 1.05], [0.4, 8.7, 1.1]]) plant(b, M, x, z, s);
  for (const [x, z] of [[-2.4, 6.1], [-10.6, -2.6], [10.4, 6.3]]) floorLamp(b, M, x, z);
  const root = b.build();
  for (const room of CAMPUS_ROOMS) { // easy targets for a click anywhere in a room
    const hit = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), new THREE.MeshBasicMaterial({ visible: false }));
    hit.rotation.x = -Math.PI / 2; hit.position.set(room.x, 0.03, room.z); hit.userData.room = room.kind; root.add(hit);
  }
  return { root, obstacles: b.obstacles, seats: b.seats };
}

function floorText(text: string, color: string): THREE.Mesh {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 128;
  const g = c.getContext("2d")!; g.font = "700 84px Figtree, system-ui"; g.fillStyle = color; g.textBaseline = "middle"; g.letterSpacing = "6px"; g.fillText(text.toUpperCase(), 8, 68, 1000);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.45), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 1, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2; mesh.receiveShadow = true;
  return mesh;
}

export interface DeskPlan { color: string; name: string; agentIds: string[] }
/** Two rows of desks filled column by column, so a team sits together on its own carpet. */
export function buildDesks(M: Materials, teams: DeskPlan[]): { root: THREE.Group; obstacles: Obstacle[]; desks: Map<string, Desk> } {
  const root = new THREE.Group(), b = new Builder(), desks = new Map<string, Desk>();
  const people = teams.flatMap((t) => t.agentIds.map((id) => ({ id, team: t })));
  const signs = new Map(teams.map((t) => [t, people.find((p, i) => p.team === t && i % 2) ?? people.find((p) => p.team === t)])); // the front row is the one you can read
  const cols = Math.ceil(people.length / 2), pitch = THREE.MathUtils.clamp(19.8 / Math.max(cols, 1), 3.3, 4.4);
  const carpet = new Map(teams.map((t) => [t, new THREE.MeshStandardMaterial({ color: new THREE.Color(t.color).lerp(new THREE.Color("#ffffff"), 0.12), roughness: 1 })]));
  people.forEach((person, i) => {
    const { id, team } = person;
    const x = (Math.floor(i / 2) - (cols - 1) / 2) * pitch, z = i % 2 ? 3 : -0.75;
    b.box(carpet.get(team)!, x, 0.014, z + 0.62, pitch - 0.1, 0.028, 3.45, 0.012);
    if (signs.get(team) === person) { const sign = floorText(team.name, `#${new THREE.Color(team.color).multiplyScalar(0.28).getHexString()}`); sign.position.set(x - pitch / 2 + 1.98, 0.034, z + 2.02); root.add(sign); }
    b.at(x, z, 0, () => {
      b.box(M.oak, 0, 0.88, 0, 2.3, 0.08, 1, 0.03);
      for (const s of [-1, 1]) { b.box(M.white, s * 1.02, 0.43, 0, 0.07, 0.84, 0.86, 0.02); }
      b.box(M.white, 0.72, 0.6, 0.02, 0.5, 0.46, 0.8, 0.03);
      b.box(M.dark, -0.12, 1.5, -0.24, 1.5, 0.9, 0.07, 0.04); b.tube(M.trim, -0.12, 1, -0.28, 0.04, 0.04, 0.24, 10); b.box(M.trim, -0.12, 0.935, -0.24, 0.46, 0.03, 0.26, 0.01);
      b.box(M.white, -0.12, 0.94, 0.2, 0.72, 0.03, 0.24, 0.01); b.box(M.dark, 0.42, 0.945, 0.22, 0.1, 0.04, 0.16, 0.02);
      b.tube(M.trim, 0.98, 1.15, -0.3, 0.015, 0.015, 0.45, 8); b.put(M.lamp, new THREE.ConeGeometry(0.13, 0.17, 18, 1), 0.98, 1.42, -0.3);
      const extra = [...id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % 4;
      if (extra === 0) { b.tube(M.pot, -1, 1, -0.28, 0.09, 0.07, 0.16); b.put(M.leaf, new THREE.IcosahedronGeometry(0.16, 1), -1, 1.18, -0.28); }
      if (extra === 1) [M.red, M.blue, M.yellow].forEach((m, k) => b.box(m, -0.98, 0.95 + k * 0.06, 0.12, 0.34, 0.05, 0.25, 0.01, k * 0.2));
      if (extra === 2) b.tube(M.red, -0.92, 0.99, 0.2, 0.06, 0.05, 0.13);
      if (extra === 3) { b.box(M.oakDark, -0.98, 1.06, -0.25, 0.28, 0.26, 0.04, 0.01); b.box(M.cushion, -0.98, 1.06, -0.226, 0.2, 0.18, 0.01, 0.004); }
      b.block(0, 0, 2.3, 1);
    });
    const seat: Seat = { x: x - 0.12, z: z + 0.98, rotation: Math.PI, room: "desk" };
    b.block(seat.x, seat.z, 0.7, 0.7);
    const c = new Builder(); chair(c, M.chair, M); const seatMesh = c.build(); seatMesh.position.set(seat.x, 0, seat.z); root.add(seatMesh);
    const canvas = document.createElement("canvas"); canvas.width = 768; canvas.height = 448;
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.82), new THREE.MeshBasicMaterial({ map }));
    screen.position.set(x - 0.12, 1.5, z - 0.202); screen.userData.agentId = id; root.add(screen);
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.018), new THREE.MeshBasicMaterial({ color: "#7ff0dd" })); // slides along the screen while its agent works
    runner.position.set(0, -0.385, 0.004); runner.visible = false; screen.add(runner);
    desks.set(id, { seat, chair: seatMesh, screen, runner, canvas });
  });
  const edge = (cols * pitch) / 2 + 1.2;
  if (edge < 8.6) for (const s of [-1, 1]) for (const z of [-0.4, 3.6]) plant(b, M, s * edge, z, 1.15); // a small team should not sit in an empty hall
  root.add(b.build());
  return { root, obstacles: b.obstacles, desks };
}
