import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, DOOR, MAX_SPEED } from '../src/sim.js';
import { LANE, S, allEdges, edgePoint, findPath, kerbDepth, locate, nextEdges, rng, sameEdge } from '../src/world.js';
import { drive } from './autopilot.js';

const DT = 1 / 60;
const run = (sim, seconds, each = () => {}) => {
  for (let t = 0; t < seconds && !sim.finished; t += DT) { each(); sim.step(DT); }
};

test('locate finds every edge from a point in its lane', () => {
  for (const side of [1, -1]) for (const e of allEdges()) {
    const p = edgePoint(e, 40, side * LANE), here = locate(p.x, p.z, e.d * Math.PI / 2);
    assert.ok(sameEdge(here.edge, e));
    assert.ok(Math.abs(here.s - 40) < 1e-6);
    assert.equal(kerbDepth(p.x, p.z), null, 'lane is clear of kerbs');
    for (const lat of [10, -10]) {
      const q = edgePoint(e, 55, lat), k = kerbDepth(q.x, q.z);
      assert.ok(k && Math.abs(k.depth - 2) < 1e-6, `kerb on both sides of ${JSON.stringify(e)}`);
    }
  }
});

test('paths are connected, reach the goal and never U-turn', () => {
  const edges = allEdges();
  for (const a of edges) for (const b of edges) {
    const path = findPath(a, b, true);
    assert.ok(path.length > 1 && sameEdge(path.at(-1), b));
    for (let k = 1; k < path.length; k++) assert.ok(nextEdges(path[k - 1]).some((e) => sameEdge(e, path[k])));
  }
});

test('the bus works towards the requested speed and stays straight', () => {
  const sim = new Sim({ traffic: false });
  sim.requestSpeed(6);
  sim.step(DT);
  assert.ok(sim.bus.v < 0.1, 'no instant jump');
  run(sim, 5);
  assert.ok(Math.abs(sim.bus.v - 6) < 0.2);
  sim.requestSpeed(0);
  run(sim, 4);
  assert.equal(sim.bus.v, 0);
});

test('the wheels turn gradually towards the requested direction', () => {
  const sim = new Sim({ traffic: false });
  sim.requestSteer(1);
  sim.step(DT);
  assert.ok(sim.bus.steer > 0 && sim.bus.steer < 0.05);
  run(sim, 1.5);
  assert.ok(sim.bus.steer > 0.7);
});

test('doors only open at a standstill, and hold the bus while open', () => {
  const sim = new Sim({ traffic: false });
  sim.requestSpeed(5);
  run(sim, 2);
  sim.openDoors();
  assert.equal(sim.doorsWanted, false);
  sim.requestSpeed(0);
  run(sim, 4);
  sim.openDoors();
  run(sim, 1);
  sim.requestSpeed(MAX_SPEED);
  run(sim, 2);
  assert.equal(sim.bus.v, 0);
});

test('driving past a stop counts as missing it', () => {
  const sim = new Sim({ traffic: false });
  sim.requestSpeed(8);
  run(sim, 13);
  assert.equal(sim.stats.missedStops, 1);
  assert.equal(sim.stopIndex, 1);
});

test('taking a wrong turning finds a new way to the same stop', () => {
  const sim = new Sim({ traffic: false, seed: 5 });
  sim.nextStop();
  const wrong = nextEdges(sim.path[0]).find((e) => !sameEdge(e, sim.path[1]));
  const p = edgePoint(wrong, 30, LANE);
  Object.assign(sim.bus, p, { h: wrong.d * Math.PI / 2 });
  sim.step(DT);
  assert.ok(sameEdge(sim.path[0], wrong));
  assert.ok(sameEdge(sim.path.at(-1), sim.stop.edge));
});

test('a wedged bus can be put back on the road', () => {
  const sim = new Sim({ traffic: false });
  sim.requestSpeed(6);
  run(sim, 2);
  sim.requestSteer(1);
  run(sim, 12);
  sim.recover();
  const p = sim.busPoint(DOOR);
  assert.equal(kerbDepth(p.x, p.z), null);
  assert.ok(sim.along > 0 && sim.along < S);
});

test('wild driving never throws the bus out of the city', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const sim = new Sim({ seed, side: seed % 2 ? 1 : -1 }), random = rng(seed);
    for (let k = 0; k < 60 * 240 && !sim.finished; k++) {
      if (k % 45 === 0) {
        sim.requestSpeed(random() * 20);
        sim.requestSteer(random() * 2.4 - 1.2);
        if (random() < 0.1) sim.openDoors();
        if (random() < 0.3) sim.closeDoors();
      }
      if (sim.blockedFor > 5) sim.recover();
      sim.step(DT);
      const { x, z, h, v } = sim.bus, p = sim.busPoint(DOOR);
      assert.ok([x, z, h, v].every(Number.isFinite));
      assert.ok((kerbDepth(p.x, p.z)?.depth ?? 0) < 2.5, `seed ${seed}: bus is ${kerbDepth(p.x, p.z)?.depth} m over the kerb`);
    }
  }
});

for (const side of [1, -1]) test(`autopilot finishes whole routes, side ${side}`, () => {
  const report = [];
  for (let seed = 1; seed <= 20; seed++) {
    const sim = new Sim({ seed, side });
    const total = sim.people.length;
    run(sim, 900, () => drive(sim));
    report.push({ seed, t: Math.round(sim.time), stop: sim.stopIndex, ...sim.stats });
    assert.ok(sim.finished, `seed ${seed} stuck: ${JSON.stringify(report.at(-1))}`);
    assert.equal(sim.stats.served, 7, `seed ${seed}`);
    assert.equal(sim.stats.carried, total, 'everyone waiting was picked up');
    assert.equal(sim.onboard.length, 0, 'everyone got off by the end');
  }
  const sum = (k) => report.reduce((n, r) => n + r[k], 0);
  console.log(`side ${side}: ${sum('t') / 20}s a route, ${sum('bumps')} kerbs, ${sum('crashes')} crashes in 20 routes`);
  assert.ok(sum('bumps') <= 20 && sum('crashes') <= 20);
});
