import {campusNearest, campusRoute, campusSegmentClear, type Obstacle, type Point} from './campus3dNavigation.js';

/** Closest two agents may get, measured per axis so it matches the planner's square footprints. */
export const CAMPUS_SPACING = 0.65;
/** Total seconds a walker may spend blocked before it stops trying. */
export const CAMPUS_PATIENCE = 10;
const SPEED = 3.4;
const EPSILON = 1e-6;

const distance = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));

/** The floor an agent occupies, as an obstacle for planning around it. */
export function campusFootprint(p: Point): Obstacle {
  const half = CAMPUS_SPACING - 0.25;
  return {minX: p.x - half, maxX: p.x + half, minZ: p.z - half, maxZ: p.z + half};
}

/** Match the planner's square clearance, including the entire movement segment. */
export function campusTrafficClear(from: Point, to: Point, others: Point[]): boolean {
  return others.every(p => {
    const before = distance(from, p);
    const after = distance(to, p);
    if (before <= CAMPUS_SPACING) return after > before;
    return campusSegmentClear(from, to, [campusFootprint(p)]);
  });
}

/** A chair and the clear floor point used to get in and out of it. */
export type CampusSeatLeg = {seat: Point; approach: Point};

export type CampusWalker = {
  path: Point[];
  step: number;
  /** Present while the first leg is still getting out of this chair. */
  rise?: CampusSeatLeg;
  /** Present when the last leg gets into this chair. */
  sit?: CampusSeatLeg;
  /** Floor point to reach: the chair's approach when sitting down, else the final position. */
  goal: Point;
  /** True while stepping aside to let someone else through. */
  yielding: boolean;
  /** Consecutive replans that found no way around the others. */
  failures: number;
  /** Seconds between replans. Staggered so two agents meeting head-on do not sidestep in unison. */
  patience: number;
  /** Seconds since the last replan, and in total since the walk began or resumed. */
  wait: number;
  waited: number;
  parked: boolean;
};

export type CampusActor = {position: Point; heading: number; walker: CampusWalker | null};
export type CampusTraffic = {
  walking: CampusActor[];
  waiting: CampusActor[];
  parked: CampusActor[];
  arrived: CampusActor[];
  /** False when nothing can change without outside input, so the caller can stop animating. */
  active: boolean;
};

/**
 * Build a walk from an exact position. `rise` is the chair the agent is in, or part-way in or out of;
 * `sit` is the chair at the destination. Returns null when the floor route is unavailable.
 */
export function createCampusWalker(
  from: Point, to: Point, obstacles: Obstacle[], order = 0, legs: {rise?: CampusSeatLeg; sit?: CampusSeatLeg} = {},
): CampusWalker | null {
  const {rise, sit} = legs;
  const goal = sit ? {x: sit.approach.x, z: sit.approach.z} : {x: to.x, z: to.z};
  const state = {step: 1, goal, yielding: false, failures: 0, patience: 0.4 + (order % 12) * 0.1, wait: 0, waited: 0, parked: false};
  // Interrupted while getting in or out of the same chair: go straight back to it.
  if (rise && sit && rise.seat.x === sit.seat.x && rise.seat.z === sit.seat.z) {
    return {...state, path: [{...from}, {...sit.seat}], sit};
  }
  const route = campusRoute(rise ? rise.approach : from, goal, obstacles);
  if (!route) return null;
  const path = [...route];
  if (rise) path.unshift({...from});
  if (sit) path.push({...sit.seat});
  return {...state, path, rise, sit};
}

/** How far into a chair the agent is: 0 standing on the floor, 1 fully seated. */
export function campusSeatedAmount(actor: CampusActor): number {
  const leg = campusSeatLeg(actor.walker);
  if (!leg) return 0;
  const span = Math.hypot(leg.seat.x - leg.approach.x, leg.seat.z - leg.approach.z);
  const inside = Math.hypot(actor.position.x - leg.approach.x, actor.position.z - leg.approach.z);
  return span ? Math.min(1, inside / span) : 1;
}

/** The chair a walker is currently getting out of or into, if any. */
export function campusSeatLeg(walker: CampusWalker | null): CampusSeatLeg | undefined {
  if (!walker) return undefined;
  if (walker.rise && walker.step === 1) return walker.rise;
  if (walker.sit && !walker.yielding && walker.step >= walker.path.length - 1) return walker.sit;
  return undefined;
}

function replan(actor: CampusActor, walker: CampusWalker, others: Point[], obstacles: Obstacle[]): void {
  // Chair legs are fixed; only the floor route between them can change.
  if (campusSeatLeg(walker)) return;
  const occupied = others.map(campusFootprint);
  const route = campusRoute(actor.position, walker.goal, obstacles, occupied);
  if (route) {
    walker.path = walker.sit ? [...route, walker.sit.seat] : route;
    walker.yielding = false;
    walker.failures = 0;
  } else {
    // No way round twice running: step back into open floor so whoever is opposite can get past.
    if (++walker.failures < 2) return;
    walker.failures = 0;
    const refuge = campusNearest(actor.position, obstacles, occupied, point => distance(point, actor.position) > 1 &&
      others.every(other => distance(point, other) > 2 * CAMPUS_SPACING + 0.25));
    const retreat = refuge && campusRoute(actor.position, refuge, obstacles, occupied);
    if (!retreat) return;
    walker.path = retreat;
    walker.yielding = true;
  }
  walker.step = 1;
  walker.rise = undefined;
}

/** Spend waiting time, replanning now and then, until the budget runs out. */
function hold(actor: CampusActor, walker: CampusWalker, others: Point[], obstacles: Obstacle[], dt: number): void {
  walker.wait += dt;
  walker.waited += dt;
  if (walker.waited >= CAMPUS_PATIENCE) walker.parked = true;
  else if (walker.wait >= walker.patience) { walker.wait = 0; replan(actor, walker, others, obstacles); }
}

/** Neighbouring chairs can share an approach, so stay seated until it is empty and nobody else is using it. */
function mustStaySeated(actor: CampusActor, walker: CampusWalker, others: CampusActor[]): boolean {
  const {rise} = walker;
  if (!rise || walker.step !== 1 || distance(actor.position, rise.seat) > EPSILON) return false;
  return others.some(other => {
    if (distance(other.position, rise.approach) <= CAMPUS_SPACING) return true;
    const leg = campusSeatLeg(other.walker);
    return !!leg && distance(other.position, leg.seat) > EPSILON && distance(leg.approach, rise.approach) <= CAMPUS_SPACING;
  });
}

function advance(actor: CampusActor, walker: CampusWalker, neighbours: CampusActor[], obstacles: Obstacle[], dt: number): boolean {
  const others = neighbours.map(other => other.position);
  if (mustStaySeated(actor, walker, neighbours)) { hold(actor, walker, others, obstacles, dt); return false; }
  // Standing aside at the end of a retreat: wait there until the way is open again.
  if (walker.yielding && walker.step >= walker.path.length) { hold(actor, walker, others, obstacles, dt); return false; }
  let remaining = dt * SPEED;
  while (remaining > EPSILON && walker.step < walker.path.length) {
    const {position} = actor;
    const target = walker.path[walker.step];
    const dx = target.x - position.x;
    const dz = target.z - position.z;
    const length = Math.hypot(dx, dz);
    if (length <= EPSILON) { walker.step++; continue; }
    actor.heading = Math.atan2(dx, dz);
    const travel = Math.min(length, remaining);
    const next = travel === length ? {x: target.x, z: target.z} :
      {x: position.x + dx / length * travel, z: position.z + dz / length * travel};
    if (!campusTrafficClear(position, next, others)) {
      hold(actor, walker, others, obstacles, dt);
      return false;
    }
    actor.position = next;
    remaining -= travel;
    if (travel === length) walker.step++;
  }
  return true;
}

/**
 * Advance every walker by one frame. Work is bounded: each walker has a fixed waiting budget and then
 * parks. A parked walker only retries after another walker arrives, which can happen once per walk.
 */
export function stepCampusTraffic(actors: CampusActor[], obstacles: Obstacle[], dt: number): CampusTraffic {
  const result: CampusTraffic = {walking: [], waiting: [], parked: [], arrived: [], active: false};
  for (const actor of actors) {
    const {walker} = actor;
    if (!walker || walker.parked) continue;
    const others = actors.filter(other => other !== actor);
    const moved = advance(actor, walker, others, obstacles, dt);
    if (!walker.yielding && walker.step >= walker.path.length) { actor.walker = null; result.arrived.push(actor); }
    else if (!walker.parked) (moved ? result.walking : result.waiting).push(actor);
  }
  for (const actor of actors) {
    const {walker} = actor;
    if (!walker?.parked) continue;
    if (result.arrived.length) {
      walker.parked = false;
      walker.wait = walker.waited = 0;
      result.waiting.push(actor);
    } else result.parked.push(actor);
  }
  result.active = result.walking.length + result.waiting.length > 0;
  return result;
}
