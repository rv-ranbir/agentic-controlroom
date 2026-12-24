import {campusReachable, campusSegmentClear, type Obstacle, type Point} from './campus3dNavigation.js';
import {CAMPUS_SPACING, campusFootprint} from './campus3dTraffic.js';

/** `footprint` holds the chair's own obstacles, which only its occupant may cross. */
export type CampusSeat = Point & {rotation: number; room: string; footprint: Obstacle[]};
export type CampusPlace = Point & {seat?: CampusSeat};
export type CampusPlaceRequest = {
  id: string;
  /** Preferred standing point, used when no chair is wanted or none is free. */
  stand: Point;
  /** Room whose chairs this agent may use. */
  room?: string;
  /** Chair and approach the agent already has, kept while it stays in the same room. */
  current?: {seat: CampusSeat; approach: Point};
};

const APPROACH_DISTANCE = 1.1;
/** The open middle of the corridor; everyone must be able to walk between here and their place. */
const HUB: Point = {x: 0, z: 0};
/** Slightly wider than traffic spacing, so an arrived neighbour never blocks the last step. */
const SEPARATION = CAMPUS_SPACING + 0.05;

const apart = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) > SEPARATION;

/** Floor points beside or in front of a chair with a straight, furniture-free step into it. */
export function campusSeatApproaches(seat: CampusSeat, obstacles: Obstacle[]): Point[] {
  const own = new Set(seat.footprint);
  const furniture = obstacles.filter(o => !own.has(o));
  const points: Point[] = [];
  // Front first, then fan out to the sides. Never through the chair back.
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const angle = seat.rotation + turn * Math.PI / 8;
    const point = {x: seat.x + Math.sin(angle) * APPROACH_DISTANCE, z: seat.z + Math.cos(angle) * APPROACH_DISTANCE};
    if (campusSegmentClear(point, point, obstacles) && campusSegmentClear(point, seat, furniture)) points.push(point);
  }
  return points;
}

/**
 * Give every agent its own chair or standing point. Chairs are assigned first; agents beyond a room's
 * chairs stand near their preferred point. A place is only used if everyone already placed could still
 * walk to theirs with all the others standing or seated, so a settled crowd cannot seal off a room.
 */
export function planCampusPlaces(requests: CampusPlaceRequest[], seats: CampusSeat[], obstacles: Obstacle[]): Map<string, CampusPlace> {
  const places = new Map<string, CampusPlace>();
  // Where people end up, and the approaches they pass through. Approaches are only used in passing, so two
  // may be close together, but nobody may settle on one.
  const occupied: Point[] = [];
  const approaches: Point[] = [];
  const claimed = new Set<CampusSeat>();
  const clearOf = (points: Point[], point: Point) => points.every(other => apart(point, other));
  const free = (point: Point) => clearOf(occupied, point) && clearOf(approaches, point);
  // What stays on the floor once everyone has arrived: the chair for a seated agent, else the point.
  const keepsWaysOpen = (place: CampusPlace) => {
    const all = [...places.values(), place];
    return campusReachable(HUB, all, obstacles, all.map(p => campusFootprint(p.seat ?? p))).every(Boolean);
  };
  const claim = (id: string, seat: CampusSeat, approach: Point) => {
    claimed.add(seat);
    approaches.push(approach);
    occupied.push(seat);
    places.set(id, {x: approach.x, z: approach.z, seat});
  };

  for (const {id, room, current} of requests) {
    if (current && current.seat.room === room && !claimed.has(current.seat)) claim(id, current.seat, current.approach);
  }
  // Prefer chairs nobody is still getting out of.
  const leaving = new Set(requests.filter(r => r.current && !places.has(r.id)).map(r => r.current!.seat));
  for (const {id, room} of requests) {
    if (!room || places.has(id)) continue;
    const open = seats.filter(s => s.room === room && !claimed.has(s) && free(s))
      .sort((a, b) => Number(leaving.has(a)) - Number(leaving.has(b)));
    for (const seat of open) {
      const approach = campusSeatApproaches(seat, obstacles).find(p => clearOf(occupied, p) && keepsWaysOpen({...p, seat}));
      if (approach) { claim(id, seat, approach); break; }
    }
  }
  for (const {id, stand} of requests) {
    if (places.has(id)) continue;
    const point = standingPoint(stand, obstacles, p => free(p) && keepsWaysOpen(p));
    occupied.push(point);
    places.set(id, point);
  }
  return places;
}

function standingPoint(desired: Point, obstacles: Obstacle[], free: (point: Point) => boolean): Point {
  const usable = (point: Point) => campusSegmentClear(point, point, obstacles) && free(point);
  if (usable(desired)) return {x: desired.x, z: desired.z};
  for (let radius = 0.35; radius <= 7; radius += 0.35) {
    for (let i = 0; i < 16; i++) {
      const point = {x: desired.x + Math.cos(i * Math.PI / 8) * radius, z: desired.z + Math.sin(i * Math.PI / 8) * radius};
      if (usable(point)) return point;
    }
  }
  return {x: desired.x, z: desired.z};
}
