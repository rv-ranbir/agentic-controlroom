export type Point = {x: number; z: number};
export type Obstacle = {minX: number; maxX: number; minZ: number; maxZ: number};

const MIN_X = -15;
const MAX_X = 15;
const MIN_Z = -11;
const MAX_Z = 11;
const STEP = 0.25;
const CLEARANCE = 0.25;
const COLUMNS = Math.round((MAX_X - MIN_X) / STEP) + 1;
const ROWS = Math.round((MAX_Z - MIN_Z) / STEP) + 1;
const DIRECTIONS = [[0, -1], [-1, 0], [1, 0], [0, 1]] as const;

function validPoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.z) &&
    point.x >= MIN_X && point.x <= MAX_X && point.z >= MIN_Z && point.z <= MAX_Z;
}

function validObstacle(o: Obstacle): boolean {
  return Number.isFinite(o.minX) && Number.isFinite(o.maxX) &&
    Number.isFinite(o.minZ) && Number.isFinite(o.maxZ) &&
    o.minX <= o.maxX && o.minZ <= o.maxZ;
}

/** True when the closed segment stays outside every footprint expanded by clearance. */
export function campusSegmentClear(a: Point, b: Point, obstacles: Obstacle[]): boolean {
  if (!validPoint(a) || !validPoint(b)) return false;
  for (const obstacle of obstacles) {
    if (!validObstacle(obstacle)) return false;
    const minX = obstacle.minX - CLEARANCE;
    const maxX = obstacle.maxX + CLEARANCE;
    const minZ = obstacle.minZ - CLEARANCE;
    const maxZ = obstacle.maxZ + CLEARANCE;
    // Most furniture is nowhere near the segment; skip it before the exact test.
    if (Math.max(a.x, b.x) < minX || Math.min(a.x, b.x) > maxX || Math.max(a.z, b.z) < minZ || Math.min(a.z, b.z) > maxZ) continue;
    let enter = 0;
    let leave = 1;
    for (const [origin, delta, min, max] of [
      [a.x, b.x - a.x, minX, maxX],
      [a.z, b.z - a.z, minZ, maxZ],
    ]) {
      if (delta === 0) {
        if (origin < min || origin > max) { enter = 1; leave = 0; break; }
        continue;
      }
      let near = (min - origin) / delta;
      let far = (max - origin) / delta;
      if (near > far) [near, far] = [far, near];
      enter = Math.max(enter, near);
      leave = Math.min(leave, far);
      if (enter > leave) break;
    }
    if (enter <= leave && leave >= 0 && enter <= 1) return false;
  }
  return true;
}

function gridPoint(id: number): Point {
  return {x: MIN_X + (id % COLUMNS) * STEP, z: MIN_Z + Math.floor(id / COLUMNS) * STEP};
}

function nearbyVisiblePoints(point: Point, obstacles: Obstacle[]): number[] {
  const centerX = Math.round((point.x - MIN_X) / STEP);
  const centerZ = Math.round((point.z - MIN_Z) / STEP);
  const visible: number[] = [];
  for (let z = Math.max(0, centerZ - 1); z <= Math.min(ROWS - 1, centerZ + 1); z++) {
    for (let x = Math.max(0, centerX - 1); x <= Math.min(COLUMNS - 1, centerX + 1); x++) {
      const id = z * COLUMNS + x;
      if (campusSegmentClear(point, gridPoint(id), obstacles)) visible.push(id);
    }
  }
  return visible;
}

/** Open grid edges per node (bit 0 = +x, bit 1 = +z). Furniture never moves, so scan it once per array. */
const gridCache = new WeakMap<Obstacle[], {count: number; edges: Uint8Array}>();
function openEdges(obstacles: Obstacle[]): Uint8Array {
  const cached = gridCache.get(obstacles);
  if (cached?.count === obstacles.length) return cached.edges;
  const edges = new Uint8Array(COLUMNS * ROWS);
  for (let id = 0; id < edges.length; id++) {
    const point = gridPoint(id);
    if (id % COLUMNS < COLUMNS - 1 && campusSegmentClear(point, gridPoint(id + 1), obstacles)) edges[id] |= 1;
    if (id + COLUMNS < edges.length && campusSegmentClear(point, gridPoint(id + COLUMNS), obstacles)) edges[id] |= 2;
  }
  gridCache.set(obstacles, {count: obstacles.length, edges});
  return edges;
}

/** Close the edges near each moving obstacle, leaving the cached grid untouched. */
function withoutBlocked(edges: Uint8Array, moving: Obstacle[]): Uint8Array {
  if (!moving.length) return edges;
  const open = edges.slice();
  const column = (x: number) => Math.min(COLUMNS - 1, Math.max(0, Math.floor((x - MIN_X) / STEP)));
  const row = (z: number) => Math.min(ROWS - 1, Math.max(0, Math.floor((z - MIN_Z) / STEP)));
  for (const o of moving) {
    for (let z = row(o.minZ - CLEARANCE - STEP); z <= row(o.maxZ + CLEARANCE); z++) {
      for (let x = column(o.minX - CLEARANCE - STEP); x <= column(o.maxX + CLEARANCE); x++) {
        const id = z * COLUMNS + x;
        if (open[id] & 1 && !campusSegmentClear(gridPoint(id), gridPoint(id + 1), [o])) open[id] &= ~1;
        if (open[id] & 2 && !campusSegmentClear(gridPoint(id), gridPoint(id + COLUMNS), [o])) open[id] &= ~2;
      }
    }
  }
  return open;
}

/** Breadth-first search from the start nodes; stops early once a node in `ends` is reached. */
function search(starts: number[], obstacles: Obstacle[], moving: Obstacle[], isEnd?: (id: number) => boolean): {parent: Int32Array; found: number} {
  const edges = withoutBlocked(openEdges(obstacles), moving);
  const parent = new Int32Array(COLUMNS * ROWS).fill(-2);
  const queue = new Int32Array(COLUMNS * ROWS);
  let head = 0;
  let tail = 0;
  for (const id of starts) {
    if (parent[id] !== -2) continue;
    parent[id] = -1;
    queue[tail++] = id;
  }
  while (head < tail) {
    const id = queue[head++];
    if (isEnd?.(id)) return {parent, found: id};
    const x = id % COLUMNS;
    const z = Math.floor(id / COLUMNS);
    for (const [dx, dz] of DIRECTIONS) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nx >= COLUMNS || nz < 0 || nz >= ROWS) continue;
      const next = nz * COLUMNS + nx;
      if (parent[next] !== -2 || !(edges[Math.min(id, next)] & (dx ? 1 : 2))) continue;
      parent[next] = id;
      queue[tail++] = next;
    }
  }
  return {parent, found: -1};
}

/** Which targets can be walked to from `from`, ignoring for each target the moving obstacles that cover it. */
export function campusReachable(from: Point, targets: Point[], obstacles: Obstacle[], moving: Obstacle[] = []): boolean[] {
  const {parent} = search(nearbyVisiblePoints(from, [...obstacles, ...moving]), obstacles, moving);
  return targets.map(target => {
    const others = moving.filter(o => campusSegmentClear(target, target, [o]));
    const starts = nearbyVisiblePoints(target, [...obstacles, ...others]);
    return starts.some(id => parent[id] !== -2) || search(starts, obstacles, others, id => parent[id] !== -2).found >= 0;
  });
}

/** Closest walkable grid point, by walking distance, that satisfies `accept`. */
export function campusNearest(from: Point, obstacles: Obstacle[], moving: Obstacle[], accept: (point: Point) => boolean): Point | null {
  const {found} = search(nearbyVisiblePoints(from, [...obstacles, ...moving]), obstacles, moving, id => accept(gridPoint(id)));
  return found < 0 ? null : gridPoint(found);
}

/**
 * Deterministic four-neighbor grid route with exact, unquantized endpoints. Pass the same `fixed` array
 * each time so its grid is reused, and put short-lived obstacles such as other agents in `moving`.
 */
export function campusRoute(from: Point, to: Point, fixed: Obstacle[], moving: Obstacle[] = []): Point[] | null {
  const obstacles = moving.length ? [...fixed, ...moving] : fixed;
  if (!campusSegmentClear(from, from, obstacles) || !campusSegmentClear(to, to, obstacles)) return null;
  if (from.x === to.x && from.z === to.z) return [{x: from.x, z: from.z}];

  const starts = nearbyVisiblePoints(from, obstacles);
  const ends = new Uint8Array(COLUMNS * ROWS);
  for (const id of nearbyVisiblePoints(to, obstacles)) ends[id] = 1;
  if (!starts.length || !ends.some(Boolean)) return null;

  const {parent, found} = search(starts, fixed, moving, id => ends[id] === 1);
  if (found < 0) return null;

  const path: Point[] = [{x: to.x, z: to.z}];
  for (let id = found; id >= 0; id = parent[id]) path.push(gridPoint(id));
  path.push({x: from.x, z: from.z});
  path.reverse();

  const smooth: Point[] = [path[0]];
  let current = 0;
  while (current < path.length - 1) {
    let next = path.length - 1;
    while (next > current + 1 && !campusSegmentClear(path[current], path[next], obstacles)) next--;
    smooth.push(path[next]);
    current = next;
  }
  return smooth;
}
