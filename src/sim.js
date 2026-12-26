// The game itself: bus physics, navigation, stops, passengers and traffic.
// Input goes in through requestSpeed / requestSteer / openDoors / closeDoors,
// and anything worth a sound or a message comes out through `onEvent`.

import {
  S, HALF, LANE, TURN, allEdges, clamp, edgeEnd, edgePoint, findPath, junctionCurve, kerbDepth,
  lanePoints, locate, makeRoute, nextEdges, rng, sameEdge, wrapAngle,
} from './world.js';

export const MAX_SPEED = 14;                 // m/s, about 50 km/h or 30 mph
export const MAX_STEER = 42 * Math.PI / 180; // road wheel angle at full lock
const WHEELBASE = 5.5, FRONT = 7, REAR = -2.5, WIDTH = 1.25; // from the rear axle
export const DOOR = 6.3;                     // front door, and the driver, from the rear axle
const ACCEL = 1.7, BRAKE = 3.4;
const STEER_RATE = MAX_STEER / 1.1;          // straight to full lock in 1.1 s
const ZONE_BACK = 7, ZONE_FRONT = 4;         // how exact a stop has to be
const MISSED_AFTER = 26;
const CARS = 34, WALKERS = 70;

const TINTS = [[.86, .25, .22], [.16, .45, .75], [.95, .72, .2], [.2, .6, .42], [.93, .93, .9],
  [.25, .27, .32], [.9, .5, .55], [.45, .35, .65], [.3, .7, .75]];

export class Sim {
  constructor({ seed = 1, side = 1, traffic = true } = {}) {
    this.random = rng(seed);
    this.side = side; // 1: drive on the right, -1: on the left
    this.onEvent = () => {};
    this.route = makeRoute(this.random);
    this.stops = this.route.stops;
    this.stopIndex = 0;
    this.finished = false;
    this.time = 0;

    const start = edgePoint(this.route.start, 16, side * LANE);
    this.bus = { x: start.x, z: start.z, h: this.route.start.d * Math.PI / 2, v: 0, a: 0, steer: 0 };
    this.speedRequest = 0; // m/s
    this.steerRequest = 0; // -1 full left .. 1 full right
    this.doorsWanted = false;
    this.doors = 0;        // 0 shut .. 1 open
    this.blockedFor = 0;
    this.cooldown = { kerb: 0, crash: 0 };

    this.onboard = [];     // stop index each passenger is going to
    this.stats = { carried: 0, bumps: 0, crashes: 0, missedStops: 0, served: 0 };
    this.comfort = 100;

    this.people = [];      // passengers waiting at, boarding or leaving at stops
    this.exchange = null;
    this.stops.forEach((stop, k) => {
      stop.index = k;
      const last = k === this.stops.length - 1;
      stop.waiting = last ? 0 : this.random.int(2, 5);
      for (let q = 0; q < stop.waiting; q++) this.people.push(this.makeWaiting(stop, q));
    });

    this.cars = [];
    this.junctions = new Map();
    if (traffic) this.addTraffic();
    this.walkers = Array.from({ length: WALKERS }, () => this.makeWalker());

    this.path = [this.route.start];
    this.along = 16;
    this.repath(this.route.start, false);
  }

  get stop() { return this.stops[this.stopIndex]; }
  get stars() { return clamp(Math.round(this.comfort / 20), 1, 5); }
  emit(type, data = {}) { this.onEvent(type, data); }

  // --- Controls -------------------------------------------------------------

  requestSpeed(v) { this.speedRequest = clamp(v, 0, MAX_SPEED); }
  requestSteer(x) { this.steerRequest = Math.abs(x) < 0.06 ? 0 : clamp(x, -1, 1); }

  openDoors() {
    if (this.doorsWanted || this.finished) return;
    if (this.bus.v > 0.05) return this.emit('refuse', { text: 'Stop the bus before opening the doors' });
    this.doorsWanted = true;
    this.speedRequest = 0;
    this.emit('doorsOpen');
    const where = this.atStop();
    if (where.ok) this.beginExchange();
    else if (where.near) this.emit('refuse', { text: where.why });
  }

  closeDoors() {
    if (!this.doorsWanted) return;
    this.doorsWanted = false;
    this.speedRequest = 0;
    this.emit('doorsClose');
    const ex = this.exchange;
    this.exchange = null;
    if (!ex) return;
    for (const p of this.people) if (p.state === 'boarding') { p.state = 'waiting'; p.path = [p.home]; }
    if (ex.done) this.completeStop();
    else this.emit('refuse', { text: 'Not everyone is on yet. Open the doors again' });
  }

  /** Put the bus back in its lane, for when it is wedged against a kerb. */
  recover() {
    const e = this.path[0], b = this.bus;
    const s = clamp(this.along - DOOR, TURN + 2, S - 26);
    Object.assign(b, edgePoint(e, s, this.side * LANE), { h: e.d * Math.PI / 2, v: 0, a: 0, steer: 0 });
    this.speedRequest = this.steerRequest = this.blockedFor = 0;
    this.repath(e, false);
  }

  // --- Main step ------------------------------------------------------------

  step(dt) {
    this.time += dt;
    this.cooldown.kerb -= dt;
    this.cooldown.crash -= dt;
    this.doors = clamp(this.doors + (this.doorsWanted ? dt : -dt) / 0.8, 0, 1);
    this.moveBus(dt);
    this.moveCars(dt);
    this.hitCars();
    this.navigate();
    this.runExchange(dt);
    this.movePeople(dt);
  }

  moveBus(dt) {
    const b = this.bus;
    const target = this.doors > 0 || this.finished ? 0 : this.speedRequest;
    const wantA = clamp((target - b.v) * 2, -BRAKE, ACCEL);
    b.a += clamp(wantA - b.a, -9 * dt, 9 * dt);
    b.v = Math.max(0, b.v + b.a * dt);
    if (target === 0 && b.v < 0.35) { b.v = 0; b.a = 0; }

    // Full lock is only available slowly; the limit keeps cornering believable.
    const lock = Math.min(MAX_STEER, Math.atan(WHEELBASE * 2.8 / Math.max(b.v * b.v, 0.1)));
    const r = this.steerRequest;
    let want = Math.sign(r) * Math.abs(r) ** 1.5 * lock;
    if (r === 0 && b.v > 0.5) {
      // Slider centred: straighten up along the street, so "straight on" means it.
      const off = wrapAngle(Math.round(b.h / (Math.PI / 2)) * Math.PI / 2 - b.h);
      if (Math.abs(off) < 0.4) want = clamp(off * 1.4, -0.16, 0.16);
    }
    b.steer += clamp(want - b.steer, -STEER_RATE * dt, STEER_RATE * dt);

    b.h = wrapAngle(b.h + b.v / WHEELBASE * Math.tan(b.steer) * dt);
    b.x += Math.sin(b.h) * b.v * dt;
    b.z -= Math.cos(b.h) * b.v * dt;
    this.hitKerbs(dt);
  }

  /** World position of a point on the bus: metres forward of the rear axle, metres right. */
  busPoint(forward, right = 0) {
    const { x, z, h } = this.bus, sn = Math.sin(h), cs = Math.cos(h);
    return { x: x + sn * forward + cs * right, z: z - cs * forward + sn * right };
  }

  hitKerbs(dt) {
    const b = this.bus;
    let touching = false, wedged = false;
    for (const f of [FRONT, 3.5, 0, REAR]) for (const r of [WIDTH, -WIDTH]) {
      const p = this.busPoint(f, r), k = kerbDepth(p.x, p.z);
      if (!k) continue;
      touching = true;
      const over = k.depth - 0.7; // wheels may ride up a little, then it is a wall
      if (over <= 0) continue;
      b.x += k.nx * over;
      b.z += k.nz * over;
      const sideways = k.nx * Math.cos(b.h) + k.nz * Math.sin(b.h);
      const headOn = -(k.nx * Math.sin(b.h) - k.nz * Math.cos(b.h));
      if (f > 3) b.h += clamp(sideways * over / f, -0.02, 0.02);
      if (f === FRONT && headOn > 0.75) { b.v = Math.min(b.v, 0.3); wedged = true; }
    }
    if (touching) {
      if (b.v > 3) b.v = Math.max(3, b.v - 7 * dt);
      if (this.cooldown.kerb <= 0 && b.v > 0.8) {
        this.stats.bumps++;
        this.comfort -= 4;
        this.emit('kerb');
      }
      if (b.v > 0.8 || this.cooldown.kerb > 0) this.cooldown.kerb = 1.5;
    }
    this.blockedFor = wedged && this.speedRequest > 0 ? this.blockedFor + dt : 0;
  }

  // --- Navigation -----------------------------------------------------------

  repath(from, loop) {
    this.path = findPath(from, this.stop.edge, loop);
    this.guide = lanePoints(this.path, this.stop.s, this.side);
  }

  navigate() {
    if (this.finished) return;
    const front = this.busPoint(DOOR), here = locate(front.x, front.z, this.bus.h);
    if (here && !sameEdge(here.edge, this.path[0])) {
      if (sameEdge(here.edge, this.path[1])) this.path.shift();
      else {
        this.repath(here.edge, here.s > this.stop.s + ZONE_FRONT);
        this.emit('reroute');
      }
    }
    const e = this.path[0], origin = edgePoint(e, 0), ahead = edgePoint(e, 1);
    this.along = (front.x - origin.x) * (ahead.x - origin.x) + (front.z - origin.z) * (ahead.z - origin.z);
    if (this.path.length === 1 && this.along > this.stop.s + MISSED_AFTER && !this.exchange) this.missStop();
  }

  /** What the driver should do next. */
  instruction() {
    if (this.path.length === 1) return { kind: 'stop', distance: this.stop.s - this.along };
    const turn = (k) => ['straight', 'right', 'back', 'left'][(this.path[k + 1].d - this.path[k].d + 4) % 4];
    const then = this.path.length > 2 ? turn(1) : 'stop';
    return { kind: turn(0), distance: Math.max(0, S - HALF - this.along), then };
  }

  /** Is the bus standing where passengers can use the doors? */
  atStop() {
    const e = this.stop.edge, front = this.busPoint(DOOR);
    const here = locate(front.x, front.z, this.bus.h);
    if (this.finished || !here || !sameEdge(here.edge, e)) return { ok: false, near: false };
    const off = here.s - this.stop.s, origin = edgePoint(e, here.s, 0), right = edgePoint(e, here.s, 1);
    const lateral = (front.x - origin.x) * (right.x - origin.x) + (front.z - origin.z) * (right.z - origin.z);
    const gap = HALF - lateral * this.side - WIDTH;
    if (Math.abs(off) > 25) return { ok: false, near: false };
    if (off < -ZONE_BACK) return { ok: false, near: true, off, why: 'A bit further forward' };
    if (off > ZONE_FRONT) return { ok: false, near: true, off, why: 'Too far past the stop' };
    if (gap > 4) return { ok: false, near: true, off, why: 'Too far from the kerb' };
    return { ok: true, near: true, off, gap };
  }

  // --- Stops and passengers -------------------------------------------------

  makePerson(at, extra) {
    return { x: at.x, z: at.z, h: 0, phase: this.random() * 6, moving: false, size: this.random.range(0.88, 1.08),
      tint: this.random.pick(TINTS), path: [], speed: this.random.range(2.5, 3.1), ...extra };
  }

  makeWaiting(stop, q) {
    const home = edgePoint(stop.edge, stop.s + 7 + q * 1.15, this.side * (HALF + 1.5 + (q % 2) * 0.7));
    return this.makePerson(home, {
      state: 'waiting', stop: stop.index, home, h: stop.edge.d * Math.PI / 2 + Math.PI + this.side * 0.6,
    });
  }

  beginExchange() {
    const off = this.onboard.filter((to) => to === this.stopIndex).length;
    this.exchange = { off, timer: 0.9, done: false };
    this.emit('arrive', { stop: this.stop });
  }

  runExchange(dt) {
    const ex = this.exchange;
    if (!ex || ex.done || (ex.timer -= dt) > 0) return;
    const here = this.people.filter((p) => p.stop === this.stopIndex);
    if (ex.off > 0) {
      ex.off--;
      ex.timer = 0.75;
      this.onboard.splice(this.onboard.indexOf(this.stopIndex), 1);
      const { edge, s } = this.stop, lat = this.random.range(1.6, 3.2);
      this.people.push(this.makePerson(this.busPoint(DOOR, this.side * 1.4), {
        state: 'leaving',
        path: [edgePoint(edge, this.along + 1.5, this.side * (HALF + lat)), edgePoint(edge, s + 30, this.side * (HALF + lat))],
      }));
      this.emit('alight');
      return;
    }
    const next = here.find((p) => p.state === 'waiting');
    if (next) {
      next.state = 'boarding';
      next.path = [this.busPoint(DOOR, this.side * 1.4)];
      ex.timer = 0.7;
    } else if (!here.some((p) => p.state === 'boarding')) {
      ex.done = true;
      this.emit('allAboard');
    }
  }

  movePeople(dt) {
    this.people = this.people.filter((p) => {
      p.moving = p.path.length > 0;
      if (!p.moving) return p.state !== 'leaving';
      const to = p.path[0], dx = to.x - p.x, dz = to.z - p.z, left = Math.hypot(dx, dz), go = p.speed * dt;
      p.phase += dt * 9;
      if (left > go) {
        p.h = Math.atan2(dx, -dz);
        p.x += dx / left * go;
        p.z += dz / left * go;
        return true;
      }
      p.path.shift();
      if (p.state === 'boarding') {
        this.onboard.push(this.random.int(this.stopIndex + 1, this.stops.length - 1));
        this.stats.carried++;
        this.emit('board');
        return false;
      }
      return true;
    });
    for (const w of this.walkers) this.moveWalker(w, dt);
  }

  completeStop() {
    this.stats.served++;
    this.comfort = Math.min(100, this.comfort + 2);
    this.nextStop();
  }

  missStop() {
    this.stats.missedStops++;
    this.comfort -= 15;
    // Anyone who wanted this stop has to get off at the next one instead.
    this.onboard = this.onboard.map((to) => (to === this.stopIndex ? Math.min(to + 1, this.stops.length - 1) : to));
    this.emit('missed', { stop: this.stop });
    this.nextStop();
  }

  nextStop() {
    if (this.stopIndex === this.stops.length - 1) {
      this.finished = true;
      this.speedRequest = 0;
      return this.emit('finished');
    }
    this.stopIndex++;
    this.repath(this.path[0], true);
    this.emit('nextStop', { stop: this.stop });
  }

  // Passers-by stroll round and round their own block.
  makeWalker() {
    const w = this.makePerson({ x: 0, z: 0 }, { speed: this.random.range(1.1, 1.7), way: this.random() < 0.5 ? 1 : -1 });
    w.block = [this.random.int(0, 4), this.random.int(0, 4)];
    w.inset = this.random.range(2.9, 3.9);
    w.at = this.random() * 1000;
    w.moving = true;
    this.moveWalker(w, 0);
    return w;
  }

  moveWalker(w, dt) {
    const len = S - 2 * HALF - 2 * w.inset;
    w.at = (w.at + w.way * w.speed * dt + 4 * len) % (4 * len);
    w.phase += dt * w.speed * 4;
    const leg = Math.floor(w.at / len) % 4, t = w.at - leg * len;
    const x = w.block[0] * S + HALF + w.inset, z = w.block[1] * S + HALF + w.inset;
    [w.x, w.z] = [[x + t, z], [x + len, z + t], [x + len - t, z + len], [x, z + len - t]][leg];
    w.h = (leg + 1) * Math.PI / 2 + (w.way < 0 ? Math.PI : 0);
  }

  // --- Traffic --------------------------------------------------------------

  addTraffic() {
    const edges = allEdges().filter((e) => !sameEdge(e, this.route.start)).sort(() => this.random() - 0.5);
    for (let k = 0; k < CARS; k++) {
      const e = edges[k];
      this.cars.push({
        edge: e, s: this.random.range(20, 80), v: 6, cruise: this.random.range(7.5, 10), next: this.random.pick(nextEdges(e)),
        curve: null, t: 0, waited: 0, ghost: 0, kind: this.random.pick(['car', 'car', 'car', 'van']),
        tint: this.random.pick(TINTS), x: 0, z: 0, h: 0,
      });
      this.placeCar(this.cars[k]);
    }
  }

  placeCar(c) {
    if (c.curve) Object.assign(c, c.curve.at(clamp(c.t, 0, 1)));
    else Object.assign(c, edgePoint(c.edge, c.s, this.side * LANE), { h: c.edge.d * Math.PI / 2 });
  }

  moveCars(dt) {
    const bus = this.bus, busMid = this.busPoint(2.2);
    for (const c of this.cars) {
      c.ghost = Math.max(0, c.ghost - dt);
      let limit = c.curve && c.next.d !== c.edge.d ? 5 : c.cruise;
      const sn = Math.sin(c.h), cs = Math.cos(c.h);
      const relative = (p) => ({ f: (p.x - c.x) * sn - (p.z - c.z) * cs, r: (p.x - c.x) * cs + (p.z - c.z) * sn });

      for (const o of this.cars) {
        if (o === c || Math.abs(o.x - c.x) + Math.abs(o.z - c.z) > 22) continue;
        const { f, r } = relative(o);
        if (f > 0 && f < 16 && Math.abs(r) < 1.9 && Math.cos(o.h - c.h) > 0.3) limit = Math.min(limit, Math.max(0, (f - 6.5) * 0.9));
      }
      let busAhead = false;
      if (!c.ghost && Math.hypot(busMid.x - c.x, busMid.z - c.z) < 30) {
        for (const at of [FRONT, 3.5, 0, REAR]) {
          const { f, r } = relative(this.busPoint(at));
          if (f > 0 && f < 18 && Math.abs(r) < 2.5) { limit = Math.min(limit, Math.max(0, (f - 5) * 0.8)); busAhead = true; }
        }
      }

      // One car at a time through a junction, and never in front of the bus.
      const [ni, nj] = edgeEnd(c.edge), key = ni * 10 + nj;
      if (!c.curve) {
        const toLine = S - TURN - 2 - c.s;
        if (toLine < 12 && this.junctions.get(key) !== c) {
          const busNear = !c.ghost && Math.hypot(busMid.x - ni * S, busMid.z - nj * S) < (bus.v > 0.5 ? 26 : 14);
          const behindBus = busAhead && Math.cos(bus.h - c.h) > 0.7;
          // Only the car at the front of the queue may claim it, or the queue locks up.
          if (toLine < 5 && !this.junctions.has(key) && (!busNear || behindBus)) this.junctions.set(key, c);
          else limit = Math.min(limit, Math.max(0, toLine * 0.8));
        }
      }

      c.v += clamp(limit - c.v, -8 * dt, 2.5 * dt);
      if (c.v < 0.05 && limit < 0.1) c.v = 0;
      c.waited = c.v < 0.3 ? c.waited + dt : 0;
      if (c.waited > 9 && busAhead && Math.cos(bus.h - c.h) < 0.7) c.ghost = 6; // face to face: let it by

      if (c.curve) {
        c.t += c.v * dt / c.curve.length;
        if (c.t >= 1) {
          c.edge = c.next;
          c.curve = null;
          c.s = TURN;
          c.next = this.random.pick(nextEdges(c.edge));
          this.junctions.delete(key);
        }
      } else {
        c.s += c.v * dt;
        if (c.s >= S - TURN) {
          if (this.junctions.get(key) === c) { c.curve = junctionCurve(c.edge, c.next, this.side); c.t = 0; }
          else { c.s = S - TURN; c.v = 0; }
        }
      }
      this.placeCar(c);
    }
  }

  hitCars() {
    const b = this.bus, sn = Math.sin(b.h), cs = Math.cos(b.h);
    for (const c of this.cars) {
      if (c.ghost || Math.hypot(c.x - b.x, c.z - b.z) > 14) continue;
      for (const cf of [1.2, -1.2]) {
        const cx = c.x + Math.sin(c.h) * cf - b.x, cz = c.z - Math.cos(c.h) * cf - b.z;
        const f = cx * sn - cz * cs, r = cx * cs + cz * sn;
        const overF = f - clamp(f, REAR, FRONT), overR = r - clamp(r, -WIDTH, WIDTH);
        if (Math.hypot(overF, overR) > 0.9) continue;
        const ours = b.v > 0.8 && f > 3;
        c.v = 0;
        c.ghost = 5;
        if (ours) b.v *= 0.15;
        if (ours && this.cooldown.crash <= 0) {
          this.cooldown.crash = 3;
          this.stats.crashes++;
          this.comfort -= 10;
          this.emit('crash');
        }
        break;
      }
    }
  }
}
