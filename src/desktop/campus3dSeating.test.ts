import {test} from 'node:test';
import assert from 'node:assert/strict';
import {campusRoute, campusSegmentClear, type Obstacle, type Point} from './campus3dNavigation.js';
import {campusSeatApproaches, planCampusPlaces, type CampusPlaceRequest, type CampusSeat} from './campus3dSeating.js';
import {CAMPUS_SPACING, createCampusWalker, stepCampusTraffic, type CampusActor} from './campus3dTraffic.js';

// The renderer is bundled by Vite, not compiled to dist, so load the real furniture from source (Node strips the types).
const world = await import(new URL('../../src/desktop/renderer/lib/campus3dWorld.ts', import.meta.url).href);
const {obstacles, seats}: {obstacles: Obstacle[]; seats: CampusSeat[]} = world.campusLayout(world.createCampusWorld());
const hub: Point = {x: 0, z: 0};
const team = (room?: string): CampusPlaceRequest[] => Array.from({length: 12}, (_, i) => ({
  id: `agent-${i}`, room, stand: room ? {x: -11.4 + (i % 4) * 1.6, z: -2.4 + Math.floor(i / 4) * 0.85} : {x: -11 + i * 2, z: 0},
}));
const spacing = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z));

test('every campus chair has a reachable approach whose step into the chair misses all other furniture', () => {
  assert.equal(seats.length, 16);
  for (const seat of seats) {
    const approaches = campusSeatApproaches(seat, obstacles);
    assert.ok(approaches.length, `${seat.room} chair at ${seat.x},${seat.z}`);
    const furniture = obstacles.filter(o => !seat.footprint.includes(o));
    for (const approach of approaches) {
      assert.ok(campusSegmentClear(approach, seat, furniture));
      assert.ok(campusRoute(hub, approach, obstacles));
      const forward = (approach.x - seat.x) * Math.sin(seat.rotation) + (approach.z - seat.z) * Math.cos(seat.rotation);
      assert.ok(forward > -1e-6, 'never enters through the chair back');
    }
  }
});

test('an approach that would cut through a table is rejected', () => {
  const seat: CampusSeat = {x: 0, z: 0, rotation: 0, room: 'test', footprint: []};
  const table: Obstacle = {minX: -0.5, maxX: 0.5, minZ: 0.4, maxZ: 0.6};
  assert.ok(campusSeatApproaches(seat, []).some(p => p.z > 1));
  const approaches = campusSeatApproaches(seat, [table]);
  assert.ok(approaches.length);
  assert.ok(approaches.every(p => p.z < 0.5));
});

test('seat overflow: extra agents stand apart, and everyone walks from home to their place', () => {
  const homes = planCampusPlaces(team(), seats, obstacles);
  const places = planCampusPlaces(team('meeting'), seats, obstacles);
  const chairs = [...places.values()].flatMap(p => p.seat ? [p.seat] : []);
  assert.equal(chairs.length, 3);
  assert.equal(new Set(chairs).size, 3);
  const ends = [...places.values()].map(p => p.seat ?? p);
  ends.forEach((a, i) => ends.slice(i + 1).forEach(b => assert.ok(spacing(a, b) > CAMPUS_SPACING)));

  const actors: CampusActor[] = [...places].map(([id, place], order) => {
    const {x, z} = homes.get(id)!;
    const sit = place.seat && {seat: place.seat, approach: place};
    const walker = createCampusWalker({x, z}, place, obstacles, order, {sit});
    assert.ok(walker, id);
    return {position: {x, z}, heading: 0, walker};
  });
  let frames = 0;
  while (stepCampusTraffic(actors, obstacles, 1 / 30).active) assert.ok(++frames < 60 * 30, 'crowd never settled');
  actors.forEach((actor, i) => assert.deepEqual({x: actor.position.x, z: actor.position.z}, {x: ends[i].x, z: ends[i].z}));
});

test('agents keep their chair while they stay in the room, even when others leave', () => {
  const before = planCampusPlaces(team('meeting').slice(0, 3), seats, obstacles);
  const last = before.get('agent-2')!;
  const after = planCampusPlaces([
    {id: 'agent-0', stand: {x: -11, z: 0}},
    {id: 'agent-2', room: 'meeting', stand: hub, current: {seat: last.seat!, approach: {x: last.x, z: last.z}}},
  ], seats, obstacles);
  assert.deepEqual(after.get('agent-2'), last);
  assert.equal(after.get('agent-0')!.seat, undefined);
});
