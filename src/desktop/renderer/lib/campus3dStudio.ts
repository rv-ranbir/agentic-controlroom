import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { StudioPiece } from "../../campusStudio";
import { drawPost, drawReview, drawWall, type CardArea } from "./campus3dScreens";
import { Builder, chair, floorLamp, paint, plant, sofa, workplace, type Desk, type DeskPlan, type Floor, type Materials, type Place } from "./campus3dWorld";

export interface Studio extends Place { setPieces(pieces: StudioPiece[], nameOf: (id?: string) => string): void }

const SET_X = 4.2, SHELF = { x: 8.2, z: 2.6, turn: -0.64 };

function picture(root: THREE.Object3D, size: [number, number], plane: [number, number], at: [number, number, number], turn = 0, lit = false) {
  const canvas = document.createElement("canvas"); [canvas.width, canvas.height] = size;
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...plane), lit ? new THREE.MeshLambertMaterial({ map }) : new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(...at); mesh.rotation.y = turn; root.add(mesh);
  return { canvas, map, mesh };
}

/** The white paper that curves from wall to floor behind whatever is photographed. */
function sweep(): THREE.BufferGeometry {
  const line = [[3.1, 0], ...Array.from({ length: 11 }, (_, i) => { const a = (i / 20) * Math.PI; return [1.1 - Math.sin(a) * 1.1, 1.1 - Math.cos(a) * 1.1]; }), [0, 4.1]], at: number[] = [];
  for (let i = 0; i < line.length - 1; i++) for (const [side, p] of [[-1, 0], [-1, 1], [1, 0], [1, 0], [-1, 1], [1, 1]]) at.push(SET_X + side * 2.5, line[i + p][0] + 0.012, line[i + p][1] - 5.83);
  const g = mergeVertices(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(at, 3)));
  g.computeVertexNormals();
  return g;
}

function softbox(b: Builder, M: Materials, x: number, z: number, turn: number): void {
  b.at(x, z, turn, () => {
    for (let i = 0; i < 3; i++) b.put(M.trim, new THREE.CylinderGeometry(0.014, 0.014, 0.8, 6).translate(0, -0.36, 0), 0, 0.72, 0, Math.cos(i * 2.09) * 0.6, 0, Math.sin(i * 2.09) * 0.6);
    b.tube(M.trim, 0, 1.45, 0, 0.018, 0.018, 1.6, 8);
    b.put(M.dark, new THREE.CylinderGeometry(0.62, 0.16, 0.4, 4).rotateY(Math.PI / 4), 0, 2.25, 0.18, Math.PI / 2);
    b.box(M.lamp, 0, 2.25, 0.39, 0.84, 0.84, 0.02);
  });
  b.block(x, z, 0.6, 0.6);
}

/** One long table a row; a second row appears from the fifth person. */
function benches(M: Materials, teams: DeskPlan[]): Floor {
  const root = new THREE.Group(), b = new Builder(), desks = new Map<string, Desk>(), ids = teams.flatMap((t) => t.agentIds);
  const first = ids.length > 4 ? Math.ceil(ids.length / 2) : ids.length;
  [ids.slice(0, first), ids.slice(first)].forEach((row, r) => {
    if (!row.length) return;
    const z = ids.length > 4 ? [-1.9, 1.6][r] : -0.3, w = row.length * 2.3;
    b.box(M.oak, -4.2, 0.89, z, w, 0.07, 1.05, 0.03); b.block(-4.2, z, w, 1.05);
    for (let i = 0; i <= row.length; i++) b.box(M.trim, -4.2 - w / 2 + 0.06 + (i * (w - 0.12)) / row.length, 0.43, z, 0.06, 0.86, 0.9, 0.02);
    row.forEach((id, i) => {
      const x = -4.2 - w / 2 + 1.15 + i * 2.3 + 0.12;
      desks.set(id, workplace(b, root, M, id, x, z));
      if (i % 2) b.tube(M.red, x + 0.82, 0.98, z + 0.1, 0.045, 0.04, 0.1); else b.box(M.cushion, x + 0.8, 0.95, z + 0.12, 0.3, 0.05, 0.22, 0.01, 0.3);
    });
  });
  root.add(b.build());
  return { root, obstacles: b.obstacles, desks };
}

/** The marketing studio: the work goes from the campaign wall over the bench and the set to the ready shelf. */
export function buildStudio(M: Materials): Studio {
  const b = new Builder(), clay = paint("#a9654c"), concrete = paint("#b9b5ad"), paper = paint("#efece6");
  b.box(concrete, 0, -0.06, 0, 20, 0.12, 12); b.box(M.trim, 0, -0.17, 0, 20.1, 0.1, 12.1);
  b.box(M.wall, 0, 1.7, -6, 20, 3.4, 0.2); b.box(M.wall, -10, 1.7, 0, 0.2, 3.4, 12); b.box(M.wallCap, 0, 3.415, -6, 20.1, 0.03, 0.22); b.box(M.wallCap, -10, 3.415, 0, 0.22, 0.03, 12.1);
  b.box(clay, -9.88, 1.7, 3.4, 0.03, 3.4, 5.1);
  // campaign wall
  b.box(M.trim, -4.9, 1.85, -5.86, 8.7, 2.6, 0.06);
  // photo and film set: something to photograph, a camera and two lights
  b.tube(paper, SET_X, 0.35, -3.7, 0.42, 0.42, 0.7, 28); b.block(SET_X, -3.7, 0.8, 0.8); b.box(clay, SET_X - 0.1, 0.86, -3.7, 0.22, 0.32, 0.16, 0.02); b.tube(M.oakDark, SET_X + 0.18, 0.8, -3.6, 0.09, 0.09, 0.2);
  softbox(b, M, SET_X - 2.2, -3, 1.2); softbox(b, M, SET_X + 2.3, -2.9, -1.2);
  b.at(SET_X, -1.2, Math.PI, () => {
    for (let i = 0; i < 3; i++) b.put(M.trim, new THREE.CylinderGeometry(0.018, 0.018, 1.4, 6).translate(0, -0.66, 0), 0, 1.36, 0, Math.cos(i * 2.09 + 0.5) * 0.32, 0, Math.sin(i * 2.09 + 0.5) * 0.32);
    b.box(M.dark, 0, 1.5, 0, 0.2, 0.2, 0.32, 0.02); b.put(M.dark, new THREE.CylinderGeometry(0.075, 0.085, 0.22, 16).rotateX(Math.PI / 2), 0, 1.5, 0.26); b.box(M.dark, 0.2, 1.62, -0.05, 0.03, 0.18, 0.26);
  });
  b.block(SET_X, -1.2, 0.7, 0.7);
  // review corner: a sofa, two chairs, and a screen with the piece being checked
  b.put(M.rugB, new THREE.CylinderGeometry(2.1, 2.1, 0.024, 40), 3.6, 0.012, 4); sofa(b, M, 1.8, 4, Math.PI / 2, 2.6);
  for (const z of [3.45, 4.55]) { b.seat(1.95, z, Math.PI / 2, "review"); b.at(5.3, z, -Math.PI / 2, () => chair(b, M.sofa, M)); b.seat(5.3, z, -Math.PI / 2, "review"); }
  b.tube(M.oakDark, 3.6, 0.36, 4, 0.55, 0.55, 0.05, 28); b.tube(M.trim, 3.6, 0.18, 4, 0.05, 0.2, 0.34); b.block(3.6, 4, 1, 1); b.box(paper, 3.5, 0.39, 4.05, 0.2, 0.01, 0.28, 0.004, 0.3); b.box(paper, 3.78, 0.39, 3.9, 0.2, 0.01, 0.28, 0.004, -0.4);
  b.box(M.dark, 3.6, 1.18, 2, 2, 1.18, 0.07); for (const s of [-1, 1]) b.box(M.trim, 3.6 + s * 0.7, 0.3, 2, 0.05, 0.6, 0.4); b.block(3.6, 2, 2, 0.4);
  // ready shelf: turned towards the room, so the finished pieces can be read
  b.at(SHELF.x, SHELF.z, SHELF.turn, () => { b.box(M.trim, 0, 1.45, 0, 3.9, 2.3, 0.1); b.box(M.trim, 0, 0.12, 0, 3.9, 0.24, 0.5); for (let i = 0; i < 6; i++) b.block(-1.62 + i * 0.65, 0, 0.6, 0.1); });
  // samples and paper on a low cabinet
  b.box(M.oak, -9.5, 0.36, 3.6, 0.6, 0.72, 2.8, 0.03); b.block(-9.5, 3.6, 0.6, 2.8); [M.red, M.blue, paper, M.yellow, M.green].forEach((m, i) => b.box(m, -9.5, 0.82, 2.6 + i * 0.5, 0.36, 0.12 + (i % 3) * 0.05, 0.3, 0.01, i * 0.1));
  for (const [x, z, s] of [[-9.3, -5.2, 1.05], [0.5, -5.3, 1.1], [9.2, -5.2, 1.1], [9.2, 5.3, 1], [-9.3, 5.5, 0.8]]) plant(b, M, x, z, s);
  floorLamp(b, M, 1.3, 5.75);
  const root = b.build(), paperRoll = new THREE.Mesh(sweep(), new THREE.MeshLambertMaterial({ color: "#f3f1ec", side: THREE.DoubleSide }));
  paperRoll.receiveShadow = true; root.add(paperRoll);
  const talk = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3), new THREE.MeshBasicMaterial({ visible: false })); talk.rotation.x = -Math.PI / 2; talk.position.set(3.6, 0.03, 4); talk.userData.room = "meeting"; root.add(talk);

  const wall = picture(root, [2048, 588], [8.6, 2.47], [-4.9, 1.85, -5.82], 0, true), review = picture(root, [900, 510], [1.9, 1.08], [3.6, 1.18, 2.04]);
  const across = new THREE.Vector2(Math.cos(SHELF.turn), -Math.sin(SHELF.turn)), out = new THREE.Vector2(Math.sin(SHELF.turn), Math.cos(SHELF.turn));
  const posts = [-1.27, 0, 1.27].map((s) => picture(root, [540, 960], [1.14, 2.02], [SHELF.x + across.x * s + out.x * 0.06, 1.47, SHELF.z + across.y * s + out.y * 0.06], SHELF.turn));

  return {
    root, seats: b.seats, idle: { x: 0.2, z: 4.6 },
    obstacles: [...b.obstacles, { minX: 9.9, maxX: 15, minZ: -11, maxZ: 11 }, { minX: -15, maxX: 15, minZ: 6.1, maxZ: 11 }, { minX: -15, maxX: -9.9, minZ: -11, maxZ: 11 }, { minX: -15, maxX: 15, minZ: -11, maxZ: -5.9 }], // nobody walks off the floor
    tags: [{ label: "Campaign wall", at: [-4.9, 3.6, -5.9], from: [-4.9, 3.3, 1.2], to: [-4.9, 1.85, -5.9] }, { label: "Photo and film set", at: [SET_X, 3.6, -5.9], from: [SET_X - 1.8, 2.9, 3.4], to: [SET_X, 1.2, -3.4] }, { label: "Review corner", at: [3.6, 2.05, 2], from: [4, 2.9, 8.6], to: [3.6, 0.9, 2.6] }, { label: "Ready shelf", at: [SHELF.x, 2.85, SHELF.z], from: [SHELF.x + out.x * 4.9, 1.9, SHELF.z + out.y * 4.9], to: [SHELF.x, 1.4, SHELF.z] }],
    spots: { wall: { x: -4.9, z: -4.6, face: Math.PI }, set: { x: SET_X, z: -0.3, face: Math.PI }, review: { x: 3.6, z: 5.5, face: Math.PI }, shelf: { x: 6, z: 1.1, face: 0.5 } },
    corners: [[-10.2, 3.6, -6.1], [10.2, 3.6, -6.1], [-10.2, 0, 6.2], [10.2, 0, 6.2], [-10.2, 3.5, 6]],
    lamps: [[-6, -3], [4.2, -2], [-4, 3], [5.5, 4]], lampPower: 0.4,
    desks: (teams) => benches(M, teams),
    setPieces(pieces, nameOf) {
      const cards: CardArea[] = drawWall(wall.canvas, pieces, nameOf); wall.mesh.userData = { cards }; wall.map.needsUpdate = true;
      const checked = pieces.find((p) => p.stage === 3); drawReview(review.canvas, checked); review.mesh.userData = checked ? { pieceId: checked.id } : {}; review.map.needsUpdate = true;
      const ready = pieces.filter((p) => p.stage === 4);
      posts.forEach((p, i) => { drawPost(p.canvas, ready[i], nameOf(ready[i]?.agentId), i); p.mesh.userData = ready[i] ? { pieceId: ready[i].id } : {}; p.map.needsUpdate = true; });
    },
  };
}
