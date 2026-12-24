import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CAMPUS_PATIENCE, CAMPUS_SPACING, campusSeatedAmount, campusTrafficClear, createCampusWalker, stepCampusTraffic,
  type CampusActor, type CampusTraffic} from './campus3dTraffic.js';
import type {Obstacle, Point} from './campus3dNavigation.js';
test('stops before another agent and prevents tunnelling across them',()=>{
 assert.equal(campusTrafficClear({x:0,z:0},{x:.5,z:0},[{x:1,z:0}]),false);
 assert.equal(campusTrafficClear({x:0,z:0},{x:2,z:0},[{x:1,z:0}]),false);
});
test('permits clear passing and retreat from an existing overlap',()=>{
 assert.equal(campusTrafficClear({x:0,z:0},{x:2,z:0},[{x:1,z:1}]),true);
 assert.equal(campusTrafficClear({x:0,z:0},{x:-.1,z:0},[{x:.4,z:0}]),true);
 assert.equal(campusTrafficClear({x:0,z:0},{x:.1,z:0},[{x:.4,z:0}]),false);
});

const walk = (from: Point, to: Point, obstacles: Obstacle[] = [], order = 0): CampusActor => {
  const walker = createCampusWalker(from, to, obstacles, order);
  assert.ok(walker);
  return {position: from, heading: 0, walker};
};
const standing = (position: Point): CampusActor => ({position, heading: 0, walker: null});
/** Runs until the traffic goes quiet, failing if it never does. */
function settle(actors: CampusActor[], obstacles: Obstacle[] = [], limit = 60): {traffic: CampusTraffic; seconds: number} {
  const dt = 1 / 30;
  for (let frame = 1; frame <= limit / dt; frame++) {
    const traffic = stepCampusTraffic(actors, obstacles, dt);
    for (let i = 0; i < actors.length; i++) for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i].position, b = actors[j].position;
      assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) >= CAMPUS_SPACING - 1e-6, 'agents overlapped');
    }
    if (!traffic.active) return {traffic, seconds: frame * dt};
  }
  assert.fail(`traffic still active after ${limit}s`);
}

test('two agents meeting head-on pass each other and both arrive', () => {
  const a = walk({x: -5, z: 0}, {x: 5, z: 0}, [], 0);
  const b = walk({x: 5, z: 0}, {x: -5, z: 0}, [], 1);
  const {traffic} = settle([a, b]);
  assert.deepEqual(traffic.parked, []);
  assert.deepEqual([a.position, b.position], [{x: 5, z: 0}, {x: -5, z: 0}]);
});

test('head-on in an aisle too narrow to pass: one steps back out so both arrive', () => {
  const aisle: Obstacle[] = [{minX: -4, maxX: 4, minZ: -11, maxZ: -0.6}, {minX: -4, maxX: 4, minZ: 0.6, maxZ: 11}];
  const a = walk({x: -6, z: 0}, {x: 6, z: 0}, aisle, 0);
  const b = walk({x: 6, z: 0}, {x: -6, z: 0}, aisle, 1);
  const {traffic} = settle([a, b], aisle);
  assert.deepEqual(traffic.parked, []);
  assert.deepEqual([a.position, b.position], [{x: 6, z: 0}, {x: -6, z: 0}]);
});

test('a permanently blocked agent waits a bounded time, then parks and animation stops', () => {
  const aisle: Obstacle[] = [{minX: -1, maxX: 1, minZ: -11, maxZ: -0.6}, {minX: -1, maxX: 1, minZ: 0.6, maxZ: 11}];
  const a = walk({x: -6, z: 0}, {x: 6, z: 0}, aisle);
  const actors = [a, standing({x: 0, z: 0})];
  const first = stepCampusTraffic(actors, aisle, 1 / 30);
  assert.equal(first.active, true);
  const {traffic, seconds} = settle(actors, aisle);
  assert.deepEqual(traffic.parked, [a]);
  assert.equal(traffic.active, false);
  assert.ok(seconds < CAMPUS_PATIENCE + 10, `took ${seconds}s`);
  // Later frames do no work and leave it where it stopped.
  const {position} = a, path = a.walker!.path;
  assert.equal(stepCampusTraffic(actors, aisle, 1 / 30).active, false);
  assert.equal(a.position, position);
  assert.equal(a.walker!.path, path);
});

test('a parked agent tries again once another walker arrives', () => {
  const a = walk({x: -3, z: 0}, {x: 3, z: 0});
  a.walker!.parked = true;
  const b = walk({x: 0, z: 5}, {x: 0, z: 8});
  const {traffic} = settle([a, b]);
  assert.deepEqual(traffic.parked, []);
  assert.deepEqual(a.position, {x: 3, z: 0});
});

test('sitting and standing are continuous, and an interrupted sit returns to the same chair', () => {
  const chair: Obstacle = {minX: 2.6, maxX: 3.4, minZ: -0.4, maxZ: 0.4};
  const leg = {seat: {x: 3, z: 0}, approach: {x: 1.9, z: 0}};
  const walker = createCampusWalker({x: -2, z: 0}, leg.approach, [chair], 0, {sit: leg});
  assert.ok(walker);
  const actor: CampusActor = {position: {x: -2, z: 0}, heading: 0, walker};
  const amounts: number[] = [];
  for (let last = actor.position; actor.walker; last = actor.position) {
    stepCampusTraffic([actor], [chair], 1 / 30);
    assert.ok(Math.hypot(actor.position.x - last.x, actor.position.z - last.z) < 0.12, 'moved without a jump');
    if (actor.walker) amounts.push(campusSeatedAmount(actor));
  }
  assert.deepEqual(actor.position, leg.seat);
  assert.ok(amounts.some(v => v > 0.2 && v < 0.8));
  assert.deepEqual(amounts, [...amounts].sort((a, b) => a - b));

  actor.walker = createCampusWalker(actor.position, {x: -2, z: 0}, [chair], 0, {rise: leg});
  stepCampusTraffic([actor], [chair], 1 / 30);
  assert.ok(campusSeatedAmount(actor) > 0.8);
  actor.walker = createCampusWalker(actor.position, leg.approach, [chair], 0, {rise: leg, sit: leg});
  settle([actor], [chair]);
  assert.deepEqual(actor.position, leg.seat);
});

test('neighbours sharing the floor between their chairs stand up one after the other', () => {
  const chairs: Obstacle[] = [{minX: -1.2, maxX: -0.6, minZ: -0.3, maxZ: 0.3}, {minX: 0.6, maxX: 1.2, minZ: -0.3, maxZ: 0.3}];
  const actors = [-1, 1].map((side, order): CampusActor => {
    const rise = {seat: {x: side * 0.9, z: 0}, approach: {x: side * -0.2, z: 0}};
    return {position: rise.seat, heading: 0, walker: createCampusWalker(rise.seat, {x: side * 4, z: 4}, chairs, order, {rise})};
  });
  const {traffic} = settle(actors, chairs);
  assert.deepEqual(traffic.parked, []);
  assert.deepEqual(actors.map(a => a.position), [{x: -4, z: 4}, {x: 4, z: 4}]);
});
