// Turns the grid in world.js into buildings, parks, streets and vehicles.
import { CHAMFER, HALF, LANE, N, PAVE, S, allEdges, blockRect, edgePoint, rng } from './world.js';
import { Decals, Flat, GROUND, Mesh, PLAIN, TINT, hull } from './mesh.js';
import { shopCount } from './signs.js';

export const SUN = [0.52, 0.74, 0.42]; // towards the sun

const hex = (s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16) / 255);
const C = Object.fromEntries(Object.entries({
  road: '#565a63', paint: '#f1eee6', yellow: '#f2c230', kerb: '#d9d4c8', paving: '#bdb5a8', grass: '#7db955',
  lawn: '#8cc561', path: '#dcc79c', water: '#4fb3cf', trunk: '#7b5437', leaf: '#4f9b45', leaf2: '#69b04a',
  leaf3: '#3d8757', pole: '#3f4650', glass: '#38505f', glassLight: '#a9d3dc', dark: '#26282e', white: '#fbf7ee',
  wood: '#a8703f', roof: '#8a8580', skin: '#d9a37a', trousers: '#394766', hedge: '#47873f', lamp: '#fff3c4',
}).map(([k, v]) => [k, hex(v)]));
const WALLS = ['#d98e6b', '#e8c48f', '#c9695a', '#f0dcc0', '#8fb3ad', '#d5a24c', '#b57a68', '#a9b8c9', '#e3a89a'].map(hex);
const TOWERS = ['#c7d3da', '#e6d8c3', '#9fb6c4', '#d8a88c', '#b9c4b0', '#e9e4da'].map(hex);
const ROOFS = ['#a4483c', '#7d4a40', '#5d6470', '#b86544'].map(hex);
const shade = (c, k) => c.map((v) => Math.min(1, v * k));

const SHADOW_Y = 0.2, SHADOW = [0.06, 0.08, 0.2, 0.34];

/** Static scenery: a list of chunks for culling, plus lettering, shadows and markings. */
export function buildCity(signs, side) {
  const random = rng(20);
  const signage = new Decals(), shadows = new Flat(), chunks = [];

  const shadowBox = (m, x0, z0, x1, z1, h) => { // in the mesh's current frame
    const k = Math.min(h, 20) / SUN[1], pts = [];
    for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
      const [wx, , wz] = m.point([x, 0, z]);
      pts.push([wx, wz], [wx - SUN[0] * k, wz - SUN[2] * k]);
    }
    shadows.poly(hull(pts), SHADOW_Y, SHADOW);
  };
  const tree = (m, x, z, size = random.range(0.85, 1.25)) => {
    const leaf = random.pick([C.leaf, C.leaf2, C.leaf3]), h = 2.1 * size;
    m.box(x - 0.16, 0, z - 0.16, x + 0.16, h + 0.6, z + 0.16, C.trunk, { roof: false });
    m.blob(x, h + 1.6 * size, z, 1.75 * size, 1.9 * size, leaf);
    m.blob(x + 0.5 * size, h + 2.9 * size, z - 0.3, 1.15 * size, 1.25 * size, shade(leaf, 1.12));
    const [wx, , wz] = m.point([x, 0, z]), off = (h + 1.6 * size) / SUN[1], pts = [];
    for (let k = 0; k < 9; k++) pts.push([wx - SUN[0] * off + Math.sin(k * 0.7) * 1.9 * size, wz - SUN[2] * off + Math.cos(k * 0.7) * 1.7 * size]);
    shadows.poly(pts, SHADOW_Y, SHADOW);
  };

  // Buildings are modelled facing +z, on a plot running x = 0..w, z = -depth..0.
  const tower = (m, w, depth, h) => {
    const wall = h > 16 ? random.pick(TOWERS) : random.pick(WALLS), shopH = 4;
    const trim = shade(wall, 0.72);
    m.box(0, 0, -depth, w, shopH, 0, shade(wall, 0.8), { roof: false });
    m.box(0, shopH, -depth, w, h, 0, wall, { win: [2.6, 3.3], roof: false });
    m.box(-0.15, h, -depth - 0.15, w + 0.15, h + 0.7, 0.15, trim, { top: C.roof });
    if (random() < 0.6) m.box(w * 0.3, h + 0.7, -depth * 0.7, w * 0.6, h + 2.6, -depth * 0.35, shade(wall, 0.85));
    // Shop front: window, door, sign and awning.
    m.box(0.7, 0.5, -0.02, w * 0.62, 2.7, 0.06, C.glass, { roof: false });
    m.box(w * 0.68, 0, -0.02, w * 0.68 + 1.5, 2.6, 0.06, shade(trim, 0.6), { roof: false });
    const awning = random.pick(WALLS.concat(ROOFS));
    const steps = 6, aw = w * 0.62 - 0.7;
    for (let k = 0; k < steps; k++) {
      const a = 0.7 + aw * k / steps, b = 0.7 + aw * (k + 1) / steps, c = k % 2 ? C.white : awning;
      m.quad([a, 2.5, 1.25], [b, 2.5, 1.25], [b, 3, 0.05], [a, 3, 0.05], c);
      m.quad([b, 2.49, 1.25], [a, 2.49, 1.25], [a, 2.99, 0.05], [b, 2.99, 0.05], shade(c, 0.6));
    }
    signage.ox = m.ox; signage.oz = m.oz; signage.oy = m.oy; signage.c = m.c; signage.s = m.s;
    const sw = Math.min(w - 1, 5.6), sx = (w - sw) / 2, uv = signs.shop(random.int(0, shopCount - 1));
    signage.quad([sx, 3.05, 0.09], [sx + sw, 3.05, 0.09], [sx + sw, 3.05 + sw / 5.6, 0.09], [sx, 3.05 + sw / 5.6, 0.09], uv);
    shadowBox(m, 0, -depth, w, 0, h);
  };
  const house = (m, w, depth, h) => {
    const wall = random.pick(WALLS), roof = random.pick(ROOFS), front = -3.6, back = -depth, a = 0.7, b = w - 0.7;
    m.rect(0, back, w, 0, 0.04, C.lawn, GROUND);
    m.box(0.1, 0, -0.7, w * 0.4, 0.95, -0.15, C.hedge);
    m.box(w * 0.4 + 1.5, 0, -0.7, w - 0.1, 0.95, -0.15, C.hedge);
    m.rect(w * 0.4, front, w * 0.4 + 1.5, 0, 0.07, C.path);
    m.box(a, 0, back, b, h, front, wall, { win: [2.7, 2.9], roof: false });
    m.box(w * 0.4, 0, front, w * 0.4 + 1.4, 2.4, front + 0.12, random.pick(ROOFS));
    const mid = (front + back) / 2, top = h + 3, e = 0.4;
    m.quad([a - e, h - 0.2, front + e], [b + e, h - 0.2, front + e], [b + e, top, mid], [a - e, top, mid], roof);
    m.quad([b + e, h - 0.2, back - e], [a - e, h - 0.2, back - e], [a - e, top, mid], [b + e, top, mid], roof);
    m.tri([b, h, front], [b, h, back], [b, top - 0.1, mid], wall);
    m.tri([a, h, back], [a, h, front], [a, top - 0.1, mid], wall);
    m.box(b - 1.6, h + 1, mid - 0.4, b - 0.9, top + 0.8, mid + 0.4, shade(wall, 0.7));
    shadowBox(m, a, back, b, front, h + 1.5);
    if (random() < 0.5) tree(m, w * 0.82, -2, 0.7);
  };
  const row = (m, length, depth, homely, height) => {
    let x = 0;
    while (x < length - 0.5) {
      let w = homely ? random.range(9, 12) : random.range(10, 17);
      if (length - x - w < 8) w = length - x;
      if (w > 18) w /= 2;
      const base = [m.ox, m.oz], [px, , pz] = m.point([x, 0, 0]);
      m.ox = px; m.oz = pz;
      if (homely) house(m, w, depth, random.pick([5.6, 5.8, 6]));
      else tower(m, w, depth - random.range(0, 1.5), height());
      [m.ox, m.oz] = base;
      x += w;
    }
  };
  const park = (m, x0, z0, x1, z1) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0;
    m.setFrame(0, 0, 0, 0.15);
    m.rect(x0, z0, x1, z1, 0.03, C.grass, GROUND);
    m.rect(cx - 1.6, z0, cx + 1.6, z1, 0.06, C.path);
    m.rect(x0, cz - 1.6, x1, cz + 1.6, 0.06, C.path);
    const ring = (r, squash = 1) => Array.from({ length: 16 }, (_, k) => [cx + Math.sin(k * Math.PI / 8) * r, cz + Math.cos(k * Math.PI / 8) * r * squash]);
    m.flat(ring(15), 0.08, C.path);
    m.flat(ring(11.5), 0.1, C.water);
    m.box(cx - 1.3, 0, cz - 1.3, cx + 1.3, 1.2, cz + 1.3, C.paving);
    m.box(cx - 0.4, 1.2, cz - 0.4, cx + 0.4, 3, cz + 0.4, C.kerb);
    m.blob(cx, 3.6, cz, 0.9, 0.9, C.glassLight);
    for (let k = 0; k < 46; k++) {
      const x = random.range(x0 + 3, x1 - 3), z = random.range(z0 + 3, z1 - 3);
      if (Math.hypot(x - cx, z - cz) < 19 || Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
      tree(m, x, z);
    }
    for (const [a, b] of [[x0, cx - 2.5], [cx + 2.5, x1]]) for (const z of [z0 + 0.4, z1 - 0.4]) m.box(a, 0, z - 0.35, b, 0.9, z + 0.35, C.hedge);
    for (const [a, b] of [[z0, cz - 2.5], [cz + 2.5, z1]]) for (const x of [x0 + 0.4, x0 + w - 0.4]) m.box(x - 0.35, 0, a, x + 0.35, 0.9, b, C.hedge);
  };

  for (let i = -1; i < N; i++) for (let j = -1; j < N; j++) {
    const m = new Mesh(), r = blockRect(i, j), { road } = r;
    const cut = (inset) => {
      const x0 = r.x0 + (road.w && inset), x1 = r.x1 - (road.e && inset), z0 = r.z0 + (road.n && inset), z1 = r.z1 - (road.s && inset);
      const k = (a, b) => (a && b ? CHAMFER - inset * 0.59 : 0), nw = k(road.n, road.w), ne = k(road.n, road.e), se = k(road.s, road.e), sw = k(road.s, road.w);
      return [[x0, z0 + nw], [x0 + nw, z0], [x1 - ne, z0], [x1, z0 + ne], [x1, z1 - se], [x1 - se, z1], [x0 + sw, z1], [x0, z1 - sw]]
        .filter((p, q, all) => { const o = all[(q + 7) % 8]; return Math.hypot(p[0] - o[0], p[1] - o[1]) > 1e-6; });
    };
    const outer = cut(0);
    // Kerb: outline walls, a pale lip, then paving.
    outer.forEach((a, k) => {
      const b = outer[(k + 1) % outer.length];
      m.quad([b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], 0.15, a[1]], [b[0], 0.15, b[1]], shade(C.kerb, 0.8));
    });
    m.flat(outer, 0.15, C.kerb);
    m.flat(cut(0.4), 0.165, C.paving, GROUND);

    const x0 = r.x0 + (road.w ? PAVE : 0), x1 = r.x1 - (road.e ? PAVE : 0), z0 = r.z0 + (road.n ? PAVE : 0), z1 = r.z1 - (road.s ? PAVE : 0);
    const inner = i >= 0 && j >= 0 && i < N - 1 && j < N - 1;
    const fromCentre = Math.max(Math.abs(i - (N - 2) / 2), Math.abs(j - (N - 2) / 2));
    const isPark = inner && ((i === 1 && j === 2) || (i === 3 && j === 0) || (i === 3 && j === 4));
    if (isPark) park(m, x0, z0, x1, z1);
    else {
      m.setFrame();
      m.rect(x0 + 6, z0 + 6, x1 - 6, z1 - 6, 0.17, C.grass, GROUND);
      const homely = fromCentre >= 2 && (i + j * 3) % 3 !== 0, depth = homely ? 15 : 14;
      const height = fromCentre < 1 ? () => random.range(20, 42) : fromCentre < 2 ? () => random.range(11, 25) : () => random.range(8, 14);
      const rows = [ // origin and heading that make local +z point at the road
        [road.s, x0, z1, 0, x1 - x0, 0], [road.e, x1, z1, -Math.PI / 2, z1 - z0, 1],
        [road.n, x1, z0, Math.PI, x1 - x0, 0], [road.w, x0, z0, Math.PI / 2, z1 - z0, 1]];
      for (const [has, x, z, h, len, inset] of rows) {
        if (!has) continue;
        const pull = inset && inner ? depth : 0;
        m.setFrame(x, z, h, 0.15);
        const [px, , pz] = m.point([pull, 0, 0]);
        m.ox = px; m.oz = pz;
        row(m, len - pull * 2, depth, homely, height);
      }
      m.setFrame(0, 0, 0, 0.15);
      if (inner) for (let k = 0; k < 7; k++) tree(m, random.range(x0 + 20, x1 - 20), random.range(z0 + 20, z1 - 20), 1.3);
    }
    chunks.push(chunk(m, r));
  }

  // Street furniture goes along the kerb of every edge.
  const streets = new Mesh(), marks = new Mesh();
  const edges = allEdges();
  for (const e of edges) {
    const o = edgePoint(e, 0), k = 1;
    const m = new Mesh();
    m.setFrame(o.x, o.z, e.d * Math.PI / 2, 0.15);
    for (const s of [24, 48, 88]) { // lamps, reaching over the road; clear of the bus shelters
      const x = k * (HALF + 0.8);
      m.box(x - 0.08, 0, -s - 0.08, x + 0.08, 6.4, -s + 0.08, C.pole);
      m.box(x - 2, 6.3, -s - 0.07, x + 0.08, 6.45, -s + 0.07, C.pole);
      m.box(x - 2.1, 6.15, -s - 0.16, x - 1.2, 6.32, -s + 0.16, C.lamp);
    }
    for (const s of [18, 36, 84, 95]) if (random() < 0.75) {
      m.rect(HALF + 0.7, -s - 0.6, HALF + 1.9, -s + 0.6, 0.02, shade(C.trunk, 0.8));
      tree(m, HALF + 1.3, -s, random.range(0.7, 0.95));
    }
    chunks.push(chunk(m, { x0: Math.min(o.x, edgePoint(e, S).x), x1: Math.max(o.x, edgePoint(e, S).x), z0: Math.min(o.z, edgePoint(e, S).z), z1: Math.max(o.z, edgePoint(e, S).z) }));

    // Markings: this edge owns its half of the road.
    marks.setFrame(o.x, o.z, e.d * Math.PI / 2);
    const y = 0.025, x0 = side > 0 ? 0 : -HALF, x1 = side > 0 ? HALF : 0;
    marks.rect(x0 + 0.3, -(S - 14), x1 - 0.3, -(S - 14.5), y, C.paint);
    for (let q = 0; q < 6; q++) {
      const x = 0.7 + q * 1.25;
      for (const z of [-13, -(S - 9.8)]) marks.rect(x, z, x + 0.7, z + 3.2, y, C.paint);
    }
    marks.rect(HALF - 0.45, -(S - 15), HALF - 0.3, -15, y, C.yellow);
    if (e.d < 2) for (let s = 17; s < S - 18; s += 6) marks.rect(-0.1, -s - 3, 0.1, -s, y, C.paint);
  }
  const far = (N - 1) * S;
  streets.rect(-HALF, -HALF, far + HALF, far + HALF, 0, C.road, GROUND);
  streets.rect(-900, -900, far + 900, far + 900, -0.4, C.grass, GROUND);
  return { chunks, always: [streets, marks], signage, shadows };
}

function chunk(mesh, r) {
  return { mesh, x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, radius: Math.hypot(r.x1 - r.x0, r.z1 - r.z0) / 2 + 6 };
}

/** Shelters, poles and painted bays for one route. */
export function buildStops(stops, signs, side) {
  const mesh = new Mesh(), decals = new Decals(), shadows = new Flat();
  stops.forEach((stop, k) => {
    // Everything stands a little ahead of the doors, where the driver can see it.
    const o = edgePoint(stop.edge, stop.s + 4.5), h = stop.edge.d * Math.PI / 2;
    for (const b of [mesh, decals, shadows]) b.setFrame(o.x, o.z, h, 0);
    const X = (a, b) => (side > 0 ? [a, b] : [-b, -a]);
    const box = (a, y0, z0, b, y1, z1, ...rest) => { const [p, q] = X(a, b); mesh.box(p, y0 + 0.15, z0, q, y1 + 0.15, z1, ...rest); };
    const [red, cream] = [[0.78, 0.13, 0.18], C.white];
    // Shelter, open towards the road.
    box(HALF + 1.1, 2.55, -9.2, HALF + 3.6, 2.75, -3.4, red);
    box(HALF + 3.35, 0.25, -9, HALF + 3.45, 2.5, -3.6, C.glassLight);
    for (const z of [-9.1, -3.6]) { box(HALF + 3.3, 0, z, HALF + 3.45, 2.6, z + 0.12, C.pole); box(HALF + 1.2, 0, z, HALF + 1.32, 2.6, z + 0.12, C.pole); }
    box(HALF + 2.7, 0.45, -8.4, HALF + 3.2, 0.56, -4.4, C.wood);
    box(HALF + 1.2, 2.78, -3.5, HALF + 3.5, 3.5, -3.4, cream);
    const [n0, n1] = X(HALF + 1.25, HALF + 3.45);
    decals.quad([n0, 2.98, -3.38], [n1, 2.98, -3.38], [n1, 3.6, -3.38], [n0, 3.6, -3.38], signs.stopName(k));
    // Flag on a pole.
    box(HALF + 0.5, 0, -10.6, HALF + 0.62, 3.9, -10.48, C.pole);
    const [f0, f1] = X(HALF + 0.62, HALF + 1.72);
    decals.quad([f0, 2.6, -10.5], [f1, 2.6, -10.5], [f1, 4.06, -10.5], [f0, 4.06, -10.5], signs.flag);
    decals.quad([f1, 2.6, -10.54], [f0, 2.6, -10.54], [f0, 4.06, -10.54], [f1, 4.06, -10.54], signs.flag);
    // Painted bay, with the lettering where you can read it as you pull in.
    const [b0, b1] = X(LANE - 1.9, HALF - 0.6), y = 0.032, back = 4.5;
    for (const [p, q, z0, z1] of [[b0, b1, back + 12, back + 11.8], [b0, b1, back - 4.2, back - 4.4]]) mesh.rect(p, z1, q, z0, y, C.yellow);
    const line = side > 0 ? b0 : b1 - 0.2;
    for (let z = back - 4.4; z < back + 11.5; z += 2) mesh.rect(line, z, line + 0.2, z + 1.2, y, C.yellow);
    decals.quad([b0 + 0.5, 0.036, back + 9], [b1 - 0.3, 0.036, back + 9], [b1 - 0.3, 0.036, back - 1], [b0 + 0.5, 0.036, back - 1], signs.roadPaint);
    const [s0, s1] = X(HALF + 1.1, HALF + 3.6), off = 2.7 / SUN[1], pts = [];
    for (const [x, z] of [[s0, -9.2], [s1, -9.2], [s1, -3.4], [s0, -3.4]]) pts.push([x, z]);
    const world = pts.map(([x, z]) => shadows.point([x, 0, z])).map(([x, , z]) => [x - SUN[0] * off, z - SUN[2] * off]);
    shadows.setFrame();
    shadows.poly(world, SHADOW_Y, SHADOW);
  });
  return { mesh, decals, shadows };
}

// --- Moving things, all modelled facing -z ------------------------------------

function wheels(m, x, zs, r) {
  for (const z of zs) for (const s of [-1, 1]) {
    const a = s * x - 0.13, b = s * x + 0.13;
    m.box(a, 0.02, z - r * 0.72, b, r * 2, z + r * 0.72, C.dark);
    m.box(a, r * 0.3, z - r, b, r * 1.7, z + r, C.dark);
    m.box(a - 0.02, r * 0.65, z - r * 0.35, b + 0.02, r * 1.35, z + r * 0.35, C.kerb);
  }
}

export function buildModels() {
  const white = [1, 1, 1], lit = { mat: TINT, top: white };
  const lights = (m, x, z, y) => {
    m.box(-x, y, -z - 0.03, -x + 0.4, y + 0.22, -z + 0.1, C.lamp);
    m.box(x - 0.4, y, -z - 0.03, x, y + 0.22, -z + 0.1, C.lamp);
    m.box(-x, y, z - 0.1, -x + 0.35, y + 0.22, z + 0.03, [0.85, 0.12, 0.12]);
    m.box(x - 0.35, y, z - 0.1, x, y + 0.22, z + 0.03, [0.85, 0.12, 0.12]);
    m.box(-0.35, y - 0.25, z - 0.1, 0.35, y - 0.05, z + 0.03, C.yellow);
  };
  const car = new Mesh();
  car.box(-0.9, 0.3, -2.1, 0.9, 0.95, 2.1, white, { ...lit, inset: [0.05, 0.05, 0.12, 0.08] });
  car.box(-0.8, 0.95, -1.15, 0.8, 1.45, 1.75, C.glass, { inset: [0.14, 0.14, 0.65, 0.45], roof: false });
  car.box(-0.67, 1.44, -0.52, 0.67, 1.52, 1.32, white, lit);
  lights(car, 0.82, 2.08, 0.62);
  wheels(car, 0.82, [-1.3, 1.3], 0.32);
  const van = new Mesh();
  van.box(-1, 0.35, -2.5, 1, 1.15, 2.5, white, lit);
  van.box(-1, 1.15, -2.1, 1, 2.3, 2.5, white, { ...lit, inset: [0.06, 0.06, 0.6, 0] });
  van.box(-0.88, 1.2, -2.16, 0.88, 1.95, -1.4, C.glass, { inset: [0.05, 0.05, 0.42, 0], roof: false });
  lights(van, 0.92, 2.5, 0.75);
  wheels(van, 0.92, [-1.6, 1.6], 0.36);

  const body = new Mesh();
  body.box(-0.24, 0.78, -0.14, 0.24, 1.42, 0.14, white, { ...lit, inset: [0.03, 0.03, 0, 0] });
  for (const s of [-1, 1]) body.box(s * 0.3 - 0.06, 0.8, -0.08, s * 0.3 + 0.06, 1.36, 0.08, white, lit);
  body.blob(0, 1.62, 0, 0.17, 0.2, C.skin);
  body.box(-0.17, 1.66, -0.08, 0.17, 1.84, 0.18, C.trunk, { inset: [0.05, 0.05, 0.04, 0.05] });
  const leg = new Mesh(); // hangs from the hip, so it can swing
  leg.box(-0.09, -0.72, -0.09, 0.09, 0.04, 0.09, C.trousers);
  leg.box(-0.09, -0.8, -0.18, 0.09, -0.7, 0.09, C.dark);

  const blob = new Flat(), circle = Array.from({ length: 14 }, (_, k) => [Math.sin(k * Math.PI / 7), Math.cos(k * Math.PI / 7)]);
  blob.poly(circle, 0, [0.06, 0.08, 0.2, 0], [0, 0, 0.62]);
  const arrow = new Flat();
  arrow.poly([[-1.05, 0.95], [0, -0.35], [0, -1.35], [-1.05, -0.05]], 0, [1, 1, 1, 1]);
  arrow.poly([[1.05, 0.95], [1.05, -0.05], [0, -1.35], [0, -0.35]], 0, [1, 1, 1, 1]);
  const bay = new Flat(); // unit rectangle, for the "stop here" glow
  bay.poly([[-1, 1], [1, 1], [1, -1], [-1, -1]], 0, [1, 1, 1, 1]);
  return { car, van, body, leg, blob, arrow, bay };
}
export { PLAIN };
