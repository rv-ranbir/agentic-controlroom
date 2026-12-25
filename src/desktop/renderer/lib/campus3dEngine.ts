import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { campusRoute, campusSegmentClear, type Obstacle, type Point } from "../../campus3dNavigation";
import { campusTrafficClear, campusTrafficMayStep } from "../../campus3dTraffic";
import type { DeskWork, JobStyle } from "../../campus3dDesks";
import { buildDesks, buildOffice, CAMPUS_ROOMS, createMaterials, GALLERY_PANELS, type CampusRoomKind, type Desk, type DeskPlan, type Seat } from "./campus3dWorld";
import { createPerson, setPose, WALK_SPEED, type Person, type Pose } from "./campus3dPeople";
import { createAtmosphere, type Pulse } from "./campus3dAtmosphere";
import { drawScreen } from "./campus3dScreens";

export interface PersonView {
  key: string;
  agentId: string;
  job: JobStyle;
  subagentId?: string;
  parentKey?: string;
  name: string;
  room?: string; // the session room they belong in now; otherwise their desk
  work: DeskWork;
  latest: string;
  selected: boolean;
}
export interface EngineEvents {
  onAgent(id: string): void;
  onSubagent(id: string): void;
  onRoom(kind: CampusRoomKind): void;
  onArtifact(id: string): void;
  onTraffic(moving: number, waiting: number, unreachable: string[]): void;
  onLost(): void;
  onSlow(): void;
}
/** full: every layer, always alive. calm: same light, drawn only while something happens. simple: for weak graphics. */
export type Graphics = "full" | "calm" | "simple";
interface Actor { view: PersonView; person: Person; place: string; seat?: Seat; stand: Point; label: CSS2DObject; size?: [number, number]; ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; screenKey?: string; settling?: { from: Point; t: number }; sitting: boolean }
interface Walk { leaving?: Point; path: Point[]; step: number; wait: number; stuck: number }

const RING = { asks: "#ff8f5a", needs: "#f0bd4e", working: "#58c4b4", done: "#78c98d", idle: "#ffffff" };
const VIEW = new THREE.Vector3(0.36, 0.6, 0.86).normalize();
const FRAME = { full: 1000 / 31, calm: 1000 / 14, simple: 1000 / 10 }; // typing and swaying need far fewer pictures than walking
const DAY = { backdrop: "#d3d0c8", hemi: "#ffffff", ground: "#b5a68e", hemiPower: 0.75, sun: "#fff0d8", sunPower: 2.7, room: 0.3, exposure: 0.95, lamp: 0, lampGlow: 0.5, led: 0.8, window: "#cfe9f7", bloom: 0.06 };
const NIGHT: typeof DAY = { backdrop: "#2f2b26", hemi: "#7389c4", ground: "#33251c", hemiPower: 0.45, sun: "#90a9ea", sunPower: 0.5, room: 0.14, exposure: 1, lamp: 26, lampGlow: 3.2, led: 2.2, window: "#20304f", bloom: 0.35 };
let introduced = false; // the opening camera move plays once, not on every visit

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof CSS2DObject) o.element.remove();
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const material of [m.material ?? []].flat()) { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); }
  });
  root.removeFromParent();
}

export function createOfficeEngine(host: HTMLElement, events: EngineEvents) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); // throws without WebGL; the caller shows the fallback
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-label", "3D office. Drag to turn, right-drag to move, wheel to zoom, 0 to reset. The People list has the same actions.");
  host.appendChild(canvas);
  const labels = new CSS2DRenderer();
  labels.domElement.className = "campus3dLabels";
  labels.domElement.setAttribute("aria-hidden", "true"); // the People list and room buttons are the accessible way in
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment(), environment = pmrem.fromScene(room, 0.04);
  scene.environment = environment.texture; room.dispose(); pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.8, 420);
  const controls = new OrbitControls(camera, canvas);
  controls.minDistance = 3; controls.maxDistance = 95; controls.maxPolarAngle = 1.42; controls.minPolarAngle = 0.15; controls.enableDamping = false;

  const sky = new THREE.HemisphereLight("#ffffff", "#a89c88", 1), sun = new THREE.DirectionalLight("#fff1dc", 3);
  sun.position.set(20, 37, 20); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.025; sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 19, bottom: -19, near: 1, far: 80 });
  scene.add(sky, sun);
  const lamps = [[-9.3, -6.2], [0, -6.2], [9.3, -6.2], [-5, 1.6], [5, 1.6], [-4.4, 6.9], [-11.8, 2.2]].map(([x, z]) => { const l = new THREE.PointLight("#ffcf94", 0, 13, 1.7); l.position.set(x, 3, z); scene.add(l); return l; });

  const pulse: Pulse = { time: { value: 0 }, busy: { value: 0 } }, atmosphere = createAtmosphere(scene);
  const backdrop = scene.background = new THREE.Color(), under = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32 }));
  under.position.y = -0.35; under.receiveShadow = true; scene.add(under); // the floor stands on plain paper: only its shadow shows
  const M = createMaterials(pulse), office = buildOffice(M);
  scene.add(office.root);
  for (const r of CAMPUS_ROOMS) {
    const el = document.createElement("div"); el.className = "campus3dRoomTag"; el.textContent = r.label;
    const tag = new CSS2DObject(el), back = r.kind === "meeting" || r.kind === "planning" || r.kind === "debate";
    tag.position.set(r.x, back ? 3.35 : r.kind === "results" ? 3.35 : 2.3, back ? r.z - 2.9 : r.kind === "results" ? r.z : -0.9); if (r.kind === "results") tag.position.x = -14;
    scene.add(tag);
  }
  const people = new THREE.Group(), gallery = new THREE.Group();
  scene.add(people, gallery);
  const panels = GALLERY_PANELS.map((p) => {
    const c = document.createElement("canvas"); c.width = 768; c.height = 620;
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.7), new THREE.MeshStandardMaterial({ map, roughness: 0.8 }));
    mesh.position.copy(p).setX(p.x - 0.07); mesh.rotation.y = Math.PI / 2; gallery.add(mesh);
    return { canvas: c, map, mesh };
  });

  let composer: EffectComposer | null = null, bloom: UnrealBloomPass | null = null, graphics: Graphics = "calm", mood = -1, moodGoal = 0;
  let desks: ReturnType<typeof buildDesks> = { root: new THREE.Group(), obstacles: [], desks: new Map<string, Desk>() }, deskKey = "";
  let obstacles: Obstacle[] = office.obstacles, unreachable: string[] = [];
  const actors = new Map<string, Actor>(), walks = new Map<string, Walk>();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0, last = 0, lastAmbient = 0, clock = 0, disposed = false, atOverview = true;
  let flight: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; t: number; slow?: boolean } | null = null;

  const render = () => {
    if (disposed || document.hidden || !canvas.width) return;
    canvas.dataset.seated = String([...actors.values()].filter((a) => a.sitting && a.seat?.room !== "desk").length);
    if (composer) composer.render(); else renderer.render(scene, camera);
    labels.render(scene, camera);
    declutter();
  };
  /** Where names would cover each other, the less urgent one shrinks to a dot (hover shows it again). */
  function declutter(): void {
    const rank = (a: Actor) => (a.view.selected ? 0 : 1 + ["asks", "needs", "working", "done", "idle"].indexOf(a.view.work.mode)), v = new THREE.Vector3(), w = host.clientWidth / 2, h = host.clientHeight / 2;
    const placed: number[][] = [];
    for (const { a, x, y } of [...actors.values()].map((a) => { a.label.getWorldPosition(v).project(camera); return { a, x: (v.x + 1) * w, y: (1 - v.y) * h, z: v.z }; }).sort((p, q) => rank(p.a) - rank(q.a) || p.z - q.z)) {
      const el = a.label.element;
      if (!a.size) { el.classList.remove("dot"); a.size = [el.offsetWidth, el.offsetHeight]; }
      const box = [x - a.size[0] / 2, y - a.size[1], x + a.size[0] / 2, y], hidden = placed.some((b) => box[0] < b[2] + 2 && box[2] > b[0] - 2 && box[1] < b[3] + 2 && box[3] > b[1] - 2);
      el.classList.toggle("dot", hidden);
      if (!hidden) placed.push(box);
    }
  }
  const report = (waiting = 0) => events.onTraffic(walks.size, waiting, unreachable);
  const spot = (a: Actor): Point => ({ x: a.person.root.position.x, z: a.person.root.position.z });

  // ── posture ──────────────────────────────────────────────────
  function enliven(): void { // small motions that are not anyone's posture
    const t = reduced.matches ? 0 : clock;
    for (const a of actors.values()) {
      const mode = a.view.work.mode, urgent = mode === "asks" || mode === "needs", runner = desks.desks.get(a.view.key)?.runner;
      a.ring.scale.setScalar(urgent && t ? 1 + Math.abs(Math.sin(t * 2.4)) * 0.22 : 1);
      if (runner) { runner.visible = mode === "working" && t > 0; runner.position.x = Math.sin(t * 1.9 + a.view.key.length) * 0.55; }
    }
  }
  function pose(a: Actor): void {
    const mode = a.view.work.mode, atDesk = a.seat?.room === "desk", still = reduced.matches;
    let p: Pose = "stand";
    if (walks.has(a.view.key)) p = walks.get(a.view.key)!.wait ? "stand" : "walk";
    else if (a.sitting) p = mode === "asks" ? "raise" : mode === "working" && atDesk ? "type" : "sit";
    setPose(a.person, p, still ? 0 : clock + a.view.key.length);
    a.person.root.userData.seated = a.sitting;
    if (!a.sitting || !a.seat) return;
    // at work they face the screen; otherwise the chair is turned to the room, so free people are easy to spot
    const busy = !atDesk || mode === "working", turn = busy ? a.seat.rotation : 0.55 - ((a.view.key.charCodeAt(a.view.key.length - 1) % 5) - 2) * 0.12;
    a.person.root.rotation.y = turn;
    if (atDesk) { const chair = desks.desks.get(a.view.key)?.chair; if (chair) chair.rotation.y = turn; }
  }
  function sit(a: Actor): void {
    a.settling = undefined;
    if (a.seat) { a.person.root.position.set(a.seat.x, 0, a.seat.z); a.sitting = true; } else a.person.root.rotation.y = 0.4;
    pose(a);
  }
  function arrive(a: Actor, animate: boolean): void {
    if (a.seat && animate) a.settling = { from: spot(a), t: 0 }; else sit(a);
  }
  function finishWalks(): void {
    for (const key of walks.keys()) { const a = actors.get(key)!; a.person.root.position.set(a.stand.x, 0, a.stand.z); }
    const arrived = [...walks.keys()]; walks.clear();
    arrived.forEach((k) => sit(actors.get(k)!));
    for (const a of actors.values()) if (a.settling) sit(a);
    report();
  }

  // ── the loop: runs only while something moves ────────────────
  function step(dt: number): number {
    let waiting = 0;
    for (const [key, w] of walks) {
      const a = actors.get(key)!, at = a.person.root.position;
      const others = [...actors.values()].filter((o) => o !== a && !o.sitting).map(spot);
      let left = dt * WALK_SPEED, blocked = false;
      while (left > 0 && w.step < w.path.length) {
        const to = w.path[w.step], dx = to.x - at.x, dz = to.z - at.z, len = Math.hypot(dx, dz), go = Math.min(len, left);
        const next = len ? { x: at.x + (dx / len) * go, z: at.z + (dz / len) * go } : { x: to.x, z: to.z };
        if (!campusTrafficMayStep(w, campusTrafficClear({ x: at.x, z: at.z }, next, others))) { blocked = true; break; }
        if (len) { const turn = Math.atan2(dx, dz) - a.person.root.rotation.y; a.person.root.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12); }
        at.set(next.x, 0, next.z); left -= go;
        if (go >= len) w.step++; else break;
      }
      if (blocked) {
        waiting++; w.wait += dt; w.stuck += dt;
        if (w.wait >= 1) {
          w.wait = 0;
          const crowd = others.map((p) => ({ minX: p.x - 0.4, maxX: p.x + 0.4, minZ: p.z - 0.4, maxZ: p.z + 0.4 }));
          const path = campusRoute({ x: at.x, z: at.z }, w.path.at(-1)!, [...obstacles, ...crowd]);
          if (path) { w.path = path; w.step = 1; }
        }
        continue;
      }
      w.wait = 0;
      if (w.step >= w.path.length) { walks.delete(key); arrive(a, true); }
    }
    for (const a of actors.values()) if (a.settling && a.seat) {
      a.settling.t = Math.min(1, a.settling.t + dt / 0.45);
      const k = a.settling.t * a.settling.t * (3 - 2 * a.settling.t), from = a.settling.from;
      a.person.root.position.set(from.x + (a.seat.x - from.x) * k, 0, from.z + (a.seat.z - from.z) * k);
      if (a.settling.t === 1) sit(a);
    }
    return waiting;
  }
  const lively = () => !reduced.matches && (graphics === "full" && document.hasFocus() || atmosphere.celebrating || [...actors.values()].some((a) => a.sitting && (a.view.work.mode === "asks" || (a.view.work.mode === "working" && a.seat?.room === "desk"))));
  let ticks = 0, slowFrom = 0;
  function tick(now: number): void {
    frame = 0;
    if (disposed || document.hidden) return;
    // if this computer cannot keep up for a few seconds, ask for calmer graphics
    if (graphics === "full" && document.hasFocus()) {
      if (!slowFrom || now - slowFrom > 60000) { slowFrom = now; ticks = 0; }
      ticks++;
      if (now - slowFrom > 6000) { if (ticks < 6 * 14) events.onSlow(); slowFrom = 0; }
    } else slowFrom = 0;
    const moving = walks.size > 0 || !!flight || mood !== moodGoal || atmosphere.celebrating || [...actors.values()].some((a) => a.settling);
    if (!moving && now - lastAmbient < FRAME[graphics]) { wake(); return; }
    const dt = last ? Math.min((now - last) / 1000, moving ? 0.06 : 0.2) : 0;
    last = now; lastAmbient = now; clock += dt;
    const before = walks.size, waiting = step(dt);
    if (before) report(waiting);
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / (flight.slow ? 2.2 : 0.9));
      const k = 1 - Math.pow(1 - flight.t, 3);
      camera.position.lerpVectors(flight.from, flight.to, k); controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
      if (flight.t === 1) flight = null;
      controls.update();
    }
    if (mood !== moodGoal) { mood = moodGoal > mood ? Math.min(moodGoal, mood + dt / 1.4) : Math.max(moodGoal, mood - dt / 1.4); light(); }
    pulse.time.value = clock; atmosphere.step(clock, dt);
    actors.forEach(pose); enliven();
    render();
    wake();
  }
  function wake(): void {
    if (frame || disposed || document.hidden) return;
    if (walks.size || flight || mood !== moodGoal || [...actors.values()].some((a) => a.settling) || lively()) frame = requestAnimationFrame(tick);
    else last = 0;
  }

  // ── camera ───────────────────────────────────────────────────
  function overview(): { position: THREE.Vector3; target: THREE.Vector3 } {
    const target = new THREE.Vector3(0, 0, 0.2), probe = camera.clone();
    let near = 20, far = 95;
    for (let i = 0; i < 18; i++) { // closest distance that still shows the whole building
      const d = (near + far) / 2;
      probe.position.copy(target).addScaledVector(VIEW, d); probe.lookAt(target); probe.updateMatrixWorld();
      const fits = [[-14.4, 3.6, -9.7], [14.4, 3.6, -9.7], [-14.4, 0, 9.9], [14.4, 0, 9.9], [-14.4, 3.6, 9]].every(([x, y, z]) => { const v = new THREE.Vector3(x, y, z).project(probe); return Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.97; });
      if (fits) far = d; else near = d;
    }
    return { position: target.clone().addScaledVector(VIEW, far), target };
  }
  function fly(position: THREE.Vector3, target: THREE.Vector3): void {
    if (reduced.matches || document.hidden) { flight = null; camera.position.copy(position); controls.target.copy(target); controls.update(); render(); return; }
    flight = { from: camera.position.clone(), to: position, fromTarget: controls.target.clone(), toTarget: target, t: 0 };
    last = 0; wake();
  }
  function reset(instant = false): void {
    const o = overview(); atOverview = true;
    if (instant) { flight = null; camera.position.copy(o.position); controls.target.copy(o.target); controls.update(); atOverview = true; render(); } else fly(o.position, o.target);
  }
  function focus(key: string | null): void {
    const a = key ? actors.get(key) : undefined;
    if (!a) { if (!atOverview) reset(); return; }
    atOverview = false;
    const at = a.seat ?? a.stand, desk = a.seat?.room === "desk";
    // at a desk, stay in front of the next row of screens and look past the shoulder
    if (desk) fly(new THREE.Vector3(at.x + 3.0, 3.55, at.z + 3.2), new THREE.Vector3(at.x + 0.2, 1.25, at.z - 0.7));
    else fly(new THREE.Vector3(at.x + 3.4, 4.6, at.z + 6.6), new THREE.Vector3(at.x + 0.25, 1.15, at.z));
  }

  // ── people ───────────────────────────────────────────────────
  function freeSpot(x: number, z: number, taken: Point[]): Point {
    const ok = (p: Point) => campusSegmentClear(p, p, obstacles) && taken.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 0.8);
    if (ok({ x, z })) return { x, z };
    for (let r = 0.4; r <= 6; r += 0.4) for (let i = 0; i < 16; i++) { const p = { x: x + Math.cos((i * Math.PI) / 8) * r, z: z + Math.sin((i * Math.PI) / 8) * r }; if (ok(p)) return p; }
    return { x, z };
  }
  function label(a: Actor): void {
    const { view: v } = a, el = a.label.element;
    const key = `${v.name}|${v.work.mode}|${v.work.label}|${v.selected}`;
    if (el.dataset.key === key) return;
    el.dataset.key = key; a.size = undefined;
    el.className = `campus3dTag is-${v.work.mode}${v.selected ? " sel" : ""}${v.subagentId ? " small" : ""}`;
    const name = document.createElement("b"), note = document.createElement("span");
    name.textContent = v.name; note.textContent = v.work.label;
    el.title = `${v.name} · ${v.work.label}`;
    el.replaceChildren(name, ...(v.work.mode === "idle" ? [] : [note]));
    a.ring.material.color.set(v.selected ? "#ffd27a" : RING[v.work.mode]); a.ring.material.opacity = v.selected || v.work.mode !== "idle" ? 0.95 : 0.25;
  }
  function setPeople(views: PersonView[], teams: DeskPlan[]): void {
    const nextKey = JSON.stringify(teams);
    if (nextKey !== deskKey) { // the team or the floor changed: lay the desks out again and seat people directly
      deskKey = nextKey; disposeTree(desks.root); desks = buildDesks(M, teams); scene.add(desks.root); obstacles = [...office.obstacles, ...desks.obstacles];
      walks.clear();
      for (const a of actors.values()) { a.place = ""; a.settling = undefined; a.sitting = false; a.screenKey = undefined; }
    }
    const fresh = new Set<Actor>(), present = new Set(views.map((v) => v.key));
    for (const [key, a] of actors) if (!present.has(key)) { disposeTree(a.person.root); actors.delete(key); walks.delete(key); }
    const movers: Actor[] = [];
    for (const view of views) {
      let a = actors.get(view.key);
      if (!a) {
        const person = createPerson(view.subagentId ?? view.agentId, view.job), el = document.createElement("div"), tag = new CSS2DObject(el);
        if (view.subagentId) person.root.scale.setScalar(0.78);
        tag.position.set(0, 2.2, 0); tag.center.set(0.5, 1); person.root.add(tag);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.47, 48), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.045; person.root.add(ring);
        Object.assign(person.root.userData, { agentId: view.agentId, subagentId: view.subagentId, key: view.key });
        el.addEventListener("click", () => (view.subagentId ? events.onSubagent(view.subagentId) : events.onAgent(view.agentId)));
        a = { view, person, place: "", stand: { x: 0, z: 0 }, label: tag, ring, sitting: false };
        people.add(person.root); actors.set(view.key, a); fresh.add(a);
      }
      if (a.place && a.sitting && a.view.work.mode === "working" && view.work.mode === "done" && !reduced.matches && graphics !== "simple") { const at = spot(a); atmosphere.celebrate(at.x, at.z); }
      a.view = view;
      const parent = view.parentKey ? actors.get(view.parentKey) : undefined;
      const place = parent ? `with:${view.parentKey}:${parent.place}` : view.room ?? `desk:${view.key}`;
      if (place !== a.place) { if (!a.place) fresh.add(a); a.place = place; movers.push(a); }
      label(a);
    }
    // everyone who stays keeps their seat; people on the move choose from what is left
    const moving = new Set(movers), taken = [...actors.values()].filter((a) => !moving.has(a)).map((a) => a.stand);
    const used = new Set([...actors.values()].filter((a) => !moving.has(a)).map((a) => a.seat));
    unreachable = unreachable.filter((name) => ![...movers].some((a) => a.view.name === name));
    for (const a of movers) {
      const { view } = a, was = walks.get(view.key), here = spot(a);
      const leaving = a.sitting || a.settling ? a.stand : was?.step === 1 ? was.leaving : undefined, from = leaving ?? here; // out of a chair, the route starts beside it
      const seats = view.parentKey ? [] : view.room ? office.seats.filter((s) => s.room === view.room && !used.has(s)) : [desks.desks.get(view.key)?.seat].filter((s) => !!s);
      a.seat = undefined; a.sitting = false; a.settling = undefined; walks.delete(view.key);
      search: for (const seat of seats) for (let i = 0; i < 16; i++) {
        const angle = seat.rotation + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8), p = { x: seat.x + Math.sin(angle) * 0.95, z: seat.z + Math.cos(angle) * 0.95 };
        if (campusSegmentClear(p, p, obstacles) && taken.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 0.6)) { a.seat = seat; a.stand = p; break search; }
      }
      if (!a.seat) {
        const parent = view.parentKey ? actors.get(view.parentKey) : undefined, r = CAMPUS_ROOMS.find((x) => x.kind === view.room);
        a.stand = parent ? freeSpot(parent.stand.x + 0.9, parent.stand.z + 0.5, taken) : freeSpot(r?.x ?? 0, r ? r.z + 2.3 : 5.4, taken);
      }
      used.add(a.seat); taken.push(a.stand);
      const route = fresh.has(a) || reduced.matches || document.hidden ? null : campusRoute(from, a.stand, obstacles), path = route && leaving ? [here, ...route] : route;
      if (path && path.length > 1) { walks.set(view.key, { leaving, path, step: 1, wait: 0, stuck: 0 }); continue; }
      if (!path && !fresh.has(a) && !reduced.matches && !document.hidden) unreachable.push(view.name);
      a.person.root.position.set(a.stand.x, 0, a.stand.z); sit(a);
    }
    for (const a of actors.values()) {
      const desk = desks.desks.get(a.view.key);
      if (desk) {
        const work = a.view.work, key = JSON.stringify([a.view.name, work, a.view.latest]);
        if (a.screenKey !== key) { a.screenKey = key; drawScreen(desk.canvas, a.view.name, work, a.view.latest); desk.screen.material.map!.needsUpdate = true; }
      }
      pose(a);
    }
    pulse.busy.value = views.some((v) => v.work.mode === "working") && !reduced.matches ? 1 : 0;
    enliven(); report(); render(); wake();
  }

  // ── light and quality ────────────────────────────────────────
  const color = (a: string, b: string) => new THREE.Color(a).lerp(new THREE.Color(b), mood), number = (a: number, b: number) => a + (b - a) * mood;
  function light(): void {
    renderer.toneMappingExposure = number(DAY.exposure, NIGHT.exposure);
    sky.color.copy(color(DAY.hemi, NIGHT.hemi)); sky.groundColor.copy(color(DAY.ground, NIGHT.ground)); sky.intensity = number(DAY.hemiPower, NIGHT.hemiPower);
    sun.color.copy(color(DAY.sun, NIGHT.sun)); sun.intensity = number(DAY.sunPower, NIGHT.sunPower); scene.environmentIntensity = number(DAY.room, NIGHT.room);
    lamps.forEach((l) => { l.intensity = number(DAY.lamp, NIGHT.lamp); });
    M.lamp.emissiveIntensity = number(DAY.lampGlow, NIGHT.lampGlow); M.led.emissiveIntensity = number(DAY.led, NIGHT.led);
    M.window.color.copy(color(DAY.window, NIGHT.window)); M.window.emissive.copy(M.window.color); M.window.emissiveIntensity = 0.58;
    if (bloom) bloom.strength = number(DAY.bloom, NIGHT.bloom);
    backdrop.copy(color(DAY.backdrop, NIGHT.backdrop));
  }
  function setLook(look: { night: boolean; graphics: Graphics }): void {
    const first = mood < 0, rebuild = first || look.graphics !== graphics, simple = look.graphics === "simple";
    moodGoal = look.night ? 1 : 0; graphics = look.graphics; slowFrom = 0;
    if (first || simple || reduced.matches) mood = moodGoal;
    if (!rebuild) { light(); render(); wake(); return; }
    atmosphere.setDetail(!simple);
    renderer.setPixelRatio(simple ? 1 : Math.min(window.devicePixelRatio, look.graphics === "full" ? 2 : 1.5));
    sun.castShadow = !simple;
    composer?.passes.forEach((p) => p.dispose()); composer?.dispose(); composer = null; bloom = null;
    if (!simple) {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, target);
      const ao = new GTAOPass(scene, camera, 1, 1);
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1, scale: 1.1 }); ao.blendIntensity = 0.85;
      bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.06, 0.5, 1);
      composer.addPass(new RenderPass(scene, camera)); composer.addPass(ao); composer.addPass(bloom); composer.addPass(new OutputPass());
    }
    light(); atmosphere.step(clock, 0); resize();
    if (first && look.graphics === "full" && !introduced && !reduced.matches) { // arrive from above
      introduced = true;
      const o = overview(); camera.position.copy(o.target).add(new THREE.Vector3(-0.5, 0.95, 0.62).normalize().multiplyScalar(88)); controls.target.copy(o.target); controls.update();
      reset(); flight!.slow = true;
    }
    wake();
  }
  function resize(): void {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); labels.setSize(w, h);
    composer?.setPixelRatio(renderer.getPixelRatio()); composer?.setSize(w, h);
    if (atOverview && !flight) reset(true); else render();
  }

  // ── input ────────────────────────────────────────────────────
  const ray = new THREE.Raycaster();
  let down = { x: 0, y: 0 };
  const hit = (e: PointerEvent): Record<string, string> | null => {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
    for (const found of ray.intersectObjects([people, gallery, desks.root, office.root], true))
      for (let o: THREE.Object3D | null = found.object; o; o = o.parent) if (o.userData.artifactId || o.userData.subagentId || o.userData.agentId || o.userData.room) return o.userData;
    return null;
  };
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    if (e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const data = hit(e);
    if (data?.artifactId) events.onArtifact(data.artifactId);
    else if (data?.subagentId) events.onSubagent(data.subagentId);
    else if (data?.agentId) events.onAgent(data.agentId);
    else if (data?.room) events.onRoom(data.room as CampusRoomKind);
  };
  const zoom = (factor: number) => { flight = null; atOverview = false; const o = camera.position.clone().sub(controls.target); camera.position.copy(controls.target).add(o.setLength(THREE.MathUtils.clamp(o.length() * factor, controls.minDistance, controls.maxDistance))); controls.update(); render(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "0") reset(); else if (e.key === "+" || e.key === "=") zoom(0.85); else if (e.key === "-") zoom(1.18); else return; e.preventDefault(); };
  const onLost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(frame); frame = 0; walks.clear(); report(); events.onLost(); };
  const onStart = () => { flight = null; atOverview = false; };
  const onVisible = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; last = 0; finishWalks(); } else { render(); wake(); } };
  const onReduced = () => { if (reduced.matches) finishWalks(); actors.forEach(pose); render(); wake(); };
  canvas.addEventListener("pointerdown", onDown); canvas.addEventListener("pointerup", onUp); canvas.addEventListener("keydown", onKey); canvas.addEventListener("webglcontextlost", onLost);
  controls.addEventListener("start", onStart);
  const onChange = () => { if (!flight) render(); };
  controls.addEventListener("change", onChange);
  window.addEventListener("focus", wake); document.addEventListener("visibilitychange", onVisible); reduced.addEventListener("change", onReduced);
  const observer = new ResizeObserver(resize); observer.observe(host);

  return {
    renderer, camera, people, get obstacles() { return obstacles; },
    setPeople, setLook, focus, reset, zoom,
    setGallery(items: { id?: string; draw: (c: HTMLCanvasElement) => void }[]) {
      panels.forEach((p, i) => { p.mesh.userData = items[i]?.id ? { artifactId: items[i].id } : { room: "results" }; items[i]?.draw(p.canvas); p.map.needsUpdate = true; });
      render();
    },
    redrawGallery(index: number, draw: (c: HTMLCanvasElement) => void) { draw(panels[index].canvas); panels[index].map.needsUpdate = true; render(); },
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect();
      window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", onVisible); reduced.removeEventListener("change", onReduced);
      controls.dispose(); disposeTree(scene); Object.values(M).forEach((m) => { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); });
      composer?.passes.forEach((p) => p.dispose()); composer?.dispose(); environment.dispose(); sun.shadow.map?.dispose();
      renderer.dispose(); canvas.remove(); labels.domElement.remove();
    },
  };
}
export type OfficeEngine = ReturnType<typeof createOfficeEngine>;
