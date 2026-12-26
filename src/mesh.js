// Geometry builders. Both keep a "frame" (position + rotation about y) so things can
// be modelled facing -z at the origin and then placed anywhere.

class Framed {
  setFrame(x = 0, z = 0, heading = 0, y = 0) {
    this.ox = x; this.oy = y; this.oz = z;
    this.c = Math.cos(heading); this.s = Math.sin(heading);
    return this;
  }
  point([x, y, z]) { return [this.ox + x * this.c - z * this.s, this.oy + y, this.oz + x * this.s + z * this.c]; }
  dir([x, y, z]) { return [x * this.c - z * this.s, y, x * this.s + z * this.c]; }
}

/** Materials, stored in vertex alpha. TINT is multiplied by a per-object colour. */
export const TINT = 0, GROUND = 0.25, WINDOWS = 0.5, PLAIN = 1;

/** Coloured, lit triangles: position 3, normal 3, colour 3 + material 1, uv 2. */
export class Mesh extends Framed {
  constructor() { super(); this.data = []; this.setFrame(); }

  tri(a, b, c, col, mat = PLAIN, uvs = null) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1, nn = this.dir([n[0] / l, n[1] / l, n[2] / l]);
    [a, b, c].forEach((p, k) => this.data.push(...this.point(p), ...nn, ...col, mat, ...(uvs ? uvs[k] : [0, 0])));
  }
  /** Corners anticlockwise seen from the front. uv is [width, height] in windows. */
  quad(a, b, c, d, col, mat = PLAIN, uv = null) {
    const [w, h] = uv || [0, 0];
    this.tri(a, b, c, col, mat, uv && [[0, 0], [w, 0], [w, h]]);
    this.tri(a, c, d, col, mat, uv && [[0, 0], [w, h], [0, h]]);
  }
  /** Flat polygon facing up; points clockwise seen from above is handled for you. */
  flat(points, y, col, mat = PLAIN) {
    const [a, b, c] = points;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const p = (area > 0 ? [...points].reverse() : points).map(([x, z]) => [x, y, z]);
    for (let k = 2; k < p.length; k++) this.tri(p[0], p[k - 1], p[k], col, mat);
  }
  rect(x0, z0, x1, z1, y, col, mat) { this.flat([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, col, mat); }

  /** Box whose top can be inset, for cars and roofs. `wall` gives window counts per metre. */
  box(x0, y0, z0, x1, y1, z1, col, { mat = PLAIN, top = col, inset = [0, 0, 0, 0], win = null, roof = true } = {}) {
    const [l, r, f, b] = inset; // left, right, front (-z), back (+z)
    const X0 = x0 + l, X1 = x1 - r, Z0 = z0 + f, Z1 = z1 - b;
    const uv = (w) => win && [Math.max(1, Math.round(w / win[0])), Math.max(1, Math.round((y1 - y0) / win[1]))];
    const m = win ? WINDOWS : mat;
    this.quad([x0, y0, z1], [x1, y0, z1], [X1, y1, Z1], [X0, y1, Z1], col, m, uv(x1 - x0));
    this.quad([x1, y0, z0], [x0, y0, z0], [X0, y1, Z0], [X1, y1, Z0], col, m, uv(x1 - x0));
    this.quad([x1, y0, z1], [x1, y0, z0], [X1, y1, Z0], [X1, y1, Z1], col, m, uv(z1 - z0));
    this.quad([x0, y0, z0], [x0, y0, z1], [X0, y1, Z1], [X0, y1, Z0], col, m, uv(z1 - z0));
    if (roof) this.quad([X0, y1, Z1], [X1, y1, Z1], [X1, y1, Z0], [X0, y1, Z0], top, mat);
  }

  /** Low-poly blob for trees, bushes and heads. */
  blob(x, y, z, rx, ry, col, mat = PLAIN, seg = 7, rings = 4) {
    const at = (i, j) => {
      const a = i / seg * Math.PI * 2, b = j / rings * Math.PI;
      return [x + Math.sin(a) * Math.sin(b) * rx, y + Math.cos(b) * ry, z + Math.cos(a) * Math.sin(b) * rx];
    };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      if (j) this.tri(a, c, b, col, mat);
      if (j < rings - 1) this.tri(a, d, c, col, mat);
    }
  }
}

/** Unlit triangles with alpha: shadows, road arrows, highlights. Position 3, colour 4. */
export class Flat extends Framed {
  constructor() { super(); this.data = []; this.setFrame(); }
  poly(points, y, col, centre = null) { // centre: [x, z, alpha] for a soft-edged fan
    const put = ([x, z], alpha = col[3]) => this.data.push(...this.point([x, y, z]), col[0], col[1], col[2], alpha);
    if (centre) points.forEach((p, k) => { put(centre, centre[2]); put(p); put(points[(k + 1) % points.length]); });
    else for (let k = 2; k < points.length; k++) { put(points[0]); put(points[k - 1]); put(points[k]); }
  }
}

/** Textured quads: position 3, uv 2. */
export class Decals extends Framed {
  constructor() { super(); this.data = []; this.setFrame(); }
  quad(a, b, c, d, [u0, v0, u1, v1]) {
    const v = [[a, u0, v1], [b, u1, v1], [c, u1, v0], [d, u0, v0]];
    for (const k of [0, 1, 2, 0, 2, 3]) this.data.push(...this.point(v[k][0]), v[k][1], v[k][2]);
  }
}

/** Convex hull of [x, z] points. */
export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}
