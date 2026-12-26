// The city as data: a square grid of roads, plus route finding on it.
// No DOM or WebGL in here, so it can be tested in Node.
//
// Axes: x is east, z is south, y is up. Headings are clockwise from north (-z).

export const N = 6;        // junctions per side
export const S = 110;      // metres between junctions
export const HALF = 8;     // half the road width
export const PAVE = 4.5;   // pavement width
export const LANE = 4;     // lane centre, measured from the middle of the road
export const CHAMFER = 4;  // how much is cut off each block corner
const TURN = 12;           // junction curves start and end this far from its centre

export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N E S W

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(next.range(lo, hi + 1));
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// --- Edges: one direction of travel along one stretch of road ---------------

export function edge(i, j, d) {
  const [dx, dz] = DIRS[d];
  const ok = (v) => v >= 0 && v < N;
  return ok(i) && ok(j) && ok(i + dx) && ok(j + dz) ? { i, j, d } : null;
}
export const sameEdge = (a, b) => !!a && !!b && a.i === b.i && a.j === b.j && a.d === b.d;
export const edgeEnd = (e) => [e.i + DIRS[e.d][0], e.j + DIRS[e.d][1]];

/** Every edge you can take at the end of this one, without U-turns. */
export function nextEdges(e) {
  const [i, j] = edgeEnd(e);
  return [0, 1, 3].map((t) => edge(i, j, (e.d + t) % 4)).filter(Boolean);
}

export function allEdges() {
  const out = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let d = 0; d < 4; d++) {
    const e = edge(i, j, d);
    if (e) out.push(e);
  }
  return out;
}

/** World position `s` metres along an edge and `lat` metres right of its centre. */
export function edgePoint(e, s, lat = 0) {
  const [dx, dz] = DIRS[e.d];
  return { x: e.i * S + dx * s - dz * lat, z: e.j * S + dz * s + dx * lat };
}

/** Which edge is something at (x, z) with this heading on? Null inside junctions. */
export function locate(x, z, heading) {
  const near = HALF + PAVE;
  const i = Math.round(x / S), j = Math.round(z / S);
  const onNS = Math.abs(x - i * S) < near, onEW = Math.abs(z - j * S) < near;
  if (onNS === onEW) return null;
  let e, s;
  if (onNS) {
    const south = Math.cos(heading) < 0;
    const from = south ? Math.floor(z / S) : Math.ceil(z / S);
    e = edge(i, from, south ? 2 : 0);
    s = Math.abs(z - from * S);
  } else {
    const east = Math.sin(heading) > 0;
    const from = east ? Math.floor(x / S) : Math.ceil(x / S);
    e = edge(from, j, east ? 1 : 3);
    s = Math.abs(x - from * S);
  }
  return e && { edge: e, s };
}

/** Shortest list of edges from one edge to another, preferring fewer turns. */
export function findPath(from, to, forceLoop = false) {
  if (sameEdge(from, to) && !forceLoop) return [from];
  const key = (e) => e.i * 100 + e.j * 10 + e.d;
  const best = new Map(), open = [];
  const expand = (node) => {
    for (const e of nextEdges(node.e)) {
      const cost = node.cost + 1 + (e.d === node.e.d ? 0 : 0.2);
      if (cost < (best.get(key(e)) ?? Infinity)) {
        best.set(key(e), cost);
        open.push({ e, cost, prev: node });
      }
    }
  };
  expand({ e: from, cost: 0, prev: null });
  while (open.length) {
    open.sort((a, b) => b.cost - a.cost);
    const node = open.pop();
    if (sameEdge(node.e, to)) {
      const path = [];
      for (let n = node; n; n = n.prev) path.unshift(n.e);
      return path;
    }
    expand(node);
  }
  return [from];
}

/** Curve through a junction from the lane of one edge into the lane of the next. */
export function junctionCurve(a, b, side) {
  const p0 = edgePoint(a, S - TURN, side * LANE);
  const p2 = edgePoint(b, TURN, side * LANE);
  // Where the two lanes cross: the control point that keeps both ends straight.
  const p1 = a.d === b.d ? { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 }
    : a.d % 2 ? { x: p2.x, z: p0.z } : { x: p0.x, z: p2.z };
  const length = (Math.hypot(p1.x - p0.x, p1.z - p0.z) + Math.hypot(p2.x - p1.x, p2.z - p1.z)
    + Math.hypot(p2.x - p0.x, p2.z - p0.z)) / 2;
  return {
    length,
    at(t) {
      const u = 1 - t;
      const dx = u * (p1.x - p0.x) + t * (p2.x - p1.x), dz = u * (p1.z - p0.z) + t * (p2.z - p1.z);
      return {
        x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
        z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
        h: Math.atan2(dx, -dz),
      };
    },
  };
}
export { TURN };

/** Evenly spaced points along the lane for a whole path, ending `endS` along its last edge. */
export function lanePoints(path, endS, side, step = 2) {
  const pts = [];
  path.forEach((e, k) => {
    const last = k === path.length - 1;
    const stop = last ? endS : S - TURN;
    for (let s = TURN; s < stop; s += step) pts.push({ ...edgePoint(e, s, side * LANE), h: e.d * Math.PI / 2 });
    if (last) return;
    const c = junctionCurve(e, path[k + 1], side), n = Math.round(c.length / step);
    for (let q = 0; q < n; q++) pts.push(c.at(q / n));
  });
  return pts;
}

// --- Blocks: what fills the space between the roads -------------------------

/** Kerb rectangle of a cell. Cells -1 and N-1 are the ring outside the outer roads. */
export function blockRect(i, j) {
  const inI = i >= 0 && i < N - 1, inJ = j >= 0 && j < N - 1;
  const road = { w: i >= 0 && inJ, e: i < N - 1 && inJ, n: j >= 0 && inI, s: j < N - 1 && inI };
  // Ring blocks beside a corner stretch a little further, to meet the corner block.
  const span = (k, before, after) => [
    k < 0 ? -56 : k === N - 1 ? k * S + HALF : k * S + (before ? HALF : k === 0 ? -HALF : 0),
    k === N - 1 ? k * S + 56 : k < 0 ? -HALF : (k + 1) * S - (after ? HALF : k === N - 2 ? -HALF : 0),
  ];
  const [x0, x1] = span(i, road.w, road.e), [z0, z1] = span(j, road.n, road.s);
  return { road, x0, x1, z0, z1 };
}

/** How far over the kerb a point is, and which way leads back to the road. */
export function kerbDepth(x, z) {
  const far = (N - 1) * S + HALF;
  const outX = Math.max(-HALF - x, x - far), outZ = Math.max(-HALF - z, z - far);
  if (outX > 0 || outZ > 0) { // beyond the outermost roads
    return outX > outZ ? { depth: outX, nx: x < 0 ? 1 : -1, nz: 0 } : { depth: outZ, nx: 0, nz: z < 0 ? 1 : -1 };
  }
  const i = Math.floor(x / S), j = Math.floor(z / S);
  if (i < 0 || j < 0 || i > N - 2 || j > N - 2) return null;
  const r = blockRect(i, j);
  const w = x - r.x0, e = r.x1 - x, n = z - r.z0, so = r.z1 - z;
  const dx = Math.min(w, e), dz = Math.min(n, so);
  if (dx <= 0 || dz <= 0) return null;
  const nx = w < e ? -1 : 1, nz = n < so ? -1 : 1;
  const corner = (dx + dz - CHAMFER) * Math.SQRT1_2;
  if (corner <= 0) return null;
  const depth = Math.min(dx, dz, corner);
  if (depth === corner) return { depth, nx: nx * Math.SQRT1_2, nz: nz * Math.SQRT1_2 };
  return dx < dz ? { depth, nx, nz: 0 } : { depth, nx: 0, nz };
}

// --- Routes -----------------------------------------------------------------

const STOP_NAMES = ['Station Road', 'Market Square', 'Town Hall', 'The Library', 'City Hospital',
  'School Lane', 'Park Gates', 'Harbour Street', 'The Museum', 'Old Cinema', 'Swimming Pool',
  'Mill Bridge', 'Clock Tower', 'Garden Centre', 'Football Ground', 'Orchard Way'];

export const STOP_S = 62; // the bus's front door should be this far along the edge

/** A run of stops, each a few streets on from the last. The first is straight ahead. */
export function makeRoute(random, count = 7) {
  const names = [...STOP_NAMES].sort(() => random() - 0.5);
  let e = random.pick(allEdges().filter((x) => nextEdges(x).length === 3));
  const used = [], stops = [];
  for (let k = 0; k < count; k++) {
    if (k) {
      let tries = 0, candidate;
      do {
        candidate = e;
        const hops = random.int(2, 3);
        for (let h = 0; h < hops; h++) {
          const options = nextEdges(candidate), turns = options.filter((o) => o.d !== candidate.d);
          candidate = random.pick(h === 0 || random() < 0.5 ? turns : options);
        }
      } while (++tries < 60 && used.some((u) => sameEdge(u, candidate)));
      e = candidate;
    }
    used.push(e);
    stops.push({ name: names[k % names.length], edge: e, s: STOP_S });
  }
  return { start: stops[0].edge, stops };
}
