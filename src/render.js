// A small WebGL2 renderer: sky, lit low-poly meshes, shadows, lettering and overlays.
import { SUN, buildCity, buildModels, buildStops } from './city.js';
import { DOOR } from './sim.js';
import { HALF, LANE, edgePoint } from './world.js';
import { Signs } from './signs.js';

const FOG = `
uniform vec3 uEye;
vec3 fog(vec3 c, vec3 p) {
  float d = length(p - uEye) * .0036;
  return mix(c, vec3(.80, .90, .95), 1. - exp(-d * d));
}`;
const HEAD = '#version 300 es\nprecision highp float;\n';

const SHADERS = {
  lit: [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in vec4 aCol; layout(location=3) in vec2 aUv;
uniform mat4 uView, uModel;
out vec3 vPos, vNor, vCol; out vec2 vUv; flat out float vMat;
void main() {
  vec4 p = uModel * vec4(aPos, 1.);
  vPos = p.xyz; vNor = mat3(uModel) * aNor; vCol = aCol.rgb; vMat = aCol.a; vUv = aUv;
  gl_Position = uView * p;
}`, `${HEAD}
in vec3 vPos, vNor, vCol; in vec2 vUv; flat in float vMat; out vec4 o;
uniform vec3 uSun, uTint;
${FOG}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec3 n = normalize(vNor), c = vCol;
  if (vMat < .1) c *= uTint;
  else if (vMat < .4) { // speckled ground, so speed can be felt
    float fade = clamp(1.5 - length(vPos - uEye) / 13., 0., 1.);
    c *= 1. + (hash(floor(vPos.xz * 11.)) - .5) * .13 * fade;
  } else if (vMat < .7) { // rows of windows
    vec2 f = fract(vUv), w = fwidth(vUv) + 1e-4;
    vec2 lo = smoothstep(vec2(.24, .24) - w, vec2(.24, .24) + w, f), hi = 1. - smoothstep(vec2(.76, .78) - w, vec2(.76, .78) + w, f);
    float win = lo.x * lo.y * hi.x * hi.y, r = hash(floor(vUv) + floor(vCol.rg * 90.));
    float blur = clamp(max(w.x, w.y) * 1.6 - .4, 0., 1.);
    win = mix(win, .28, blur);
    vec3 glass = mix(vec3(.22, .33, .42), vec3(.55, .74, .84), mix(r, .4, blur) * .8 + f.y * .2);
    if (r > .86) glass = vec3(.98, .88, .62);
    c = mix(c, glass, win);
  }
  float sun = max(dot(n, uSun), 0.);
  vec3 light = mix(vec3(.50, .50, .56), vec3(.62, .70, .82), n.y * .5 + .5) + vec3(.62, .55, .42) * sun;
  o = vec4(fog(c * light, vPos), 1.);
}`],
  flat: [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol;
uniform mat4 uView, uModel; uniform vec4 uTint4; out vec4 vCol; out vec3 vPos;
void main() { vec4 p = uModel * vec4(aPos, 1.); vPos = p.xyz; vCol = aCol * uTint4; gl_Position = uView * p; }`, `${HEAD}
in vec4 vCol; in vec3 vPos; out vec4 o; ${FOG}
void main() { o = vec4(fog(vCol.rgb, vPos), vCol.a); }`],
  sign: [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUv;
uniform mat4 uView; out vec2 vUv; out vec3 vPos;
void main() { vUv = aUv; vPos = aPos; gl_Position = uView * vec4(aPos, 1.); }`, `${HEAD}
in vec2 vUv; in vec3 vPos; out vec4 o; uniform sampler2D uTex; ${FOG}
void main() { vec4 t = texture(uTex, vUv); if (t.a < .1) discard; o = vec4(fog(t.rgb, vPos), t.a); }`],
  sky: [`${HEAD}
uniform vec2 uTan; uniform float uYaw, uPitch; out vec3 vDir;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vec3 d = vec3(p * uTan, -1.);
  d = vec3(d.x, d.y * cos(uPitch) - d.z * sin(uPitch), d.y * sin(uPitch) + d.z * cos(uPitch));
  vDir = vec3(d.x * cos(uYaw) - d.z * sin(uYaw), d.y, d.x * sin(uYaw) + d.z * cos(uYaw));
  gl_Position = vec4(p, 1., 1.);
}`, `${HEAD}
in vec3 vDir; out vec4 o; uniform vec3 uSun; uniform float uTime;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir); float y = max(d.y, 0.);
  vec3 c = mix(vec3(.80, .90, .95), vec3(.27, .60, .88), pow(y, .55));
  vec2 p = d.xz / (y + .16) * 1.5 + uTime * .006;
  float n = noise(p) * .55 + noise(p * 2.1) * .3 + noise(p * 4.3) * .15;
  c = mix(c, vec3(1., .99, .96), smoothstep(.52, .66, n) * smoothstep(.03, .22, y) * .92);
  c += vec3(1., .85, .5) * pow(max(dot(d, uSun), 0.), 60.) * .35;
  o = vec4(c, 1.);
}`],
};

const LAYOUTS = { lit: [3, 3, 4, 2], flat: [3, 4], sign: [3, 2] };
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
const rotation = (axis, a) => {
  const c = Math.cos(a), s = Math.sin(a), m = new Float32Array(IDENTITY);
  const [p, q] = [[1, 2], [2, 0], [0, 1]][axis];
  m[p * 4 + p] = m[q * 4 + q] = c; m[p * 4 + q] = s; m[q * 4 + p] = -s;
  return m;
};
/** Place something modelled facing -z at a position and heading. */
function place(x, y, z, h, sx = 1, sy = 1, sz = 1) {
  const c = Math.cos(h), s = Math.sin(h);
  return new Float32Array([c * sx, 0, s * sx, 0, 0, sy, 0, 0, -s * sz, 0, c * sz, 0, x, y, z, 1]);
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This game needs WebGL 2, which this browser does not offer.');
    this.gl = gl;
    this.canvas = canvas;
    this.scale = 1;
    this.slow = 0;
    this.programs = Object.fromEntries(Object.entries(SHADERS).map(([k, [v, f]]) => [k, this.compile(v, f)]));
    this.emptyVao = gl.createVertexArray();
    this.signs = new Signs();
    this.texture = gl.createTexture();
    const models = buildModels(), kind = { blob: 'flat', arrow: 'flat', bay: 'flat' };
    this.models = Object.fromEntries(Object.entries(models).map(([k, m]) => [k, this.upload(m, kind[k] || 'lit')]));
    this.sun = SUN.map((v) => v / Math.hypot(...SUN));
    gl.enable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  compile(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const uniforms = {};
    for (let k = 0; k < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); k++) {
      const { name } = gl.getActiveUniform(p, k);
      uniforms[name] = gl.getUniformLocation(p, name);
    }
    return { p, u: uniforms };
  }

  upload(mesh, layout) {
    const gl = this.gl, sizes = LAYOUTS[layout], stride = sizes.reduce((a, b) => a + b, 0);
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.data), gl.STATIC_DRAW);
    let offset = 0;
    sizes.forEach((n, k) => {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, n, gl.FLOAT, false, stride * 4, offset * 4);
      offset += n;
    });
    gl.bindVertexArray(null);
    return { vao, buffer, count: mesh.data.length / stride };
  }
  free(list) { for (const m of list) { this.gl.deleteVertexArray(m.vao); this.gl.deleteBuffer(m.buffer); } }
  draw(m) { this.gl.bindVertexArray(m.vao); this.gl.drawArrays(this.gl.TRIANGLES, 0, m.count); }

  /** Get ready for a new route. The city is only rebuilt if the driving side changes. */
  setSim(sim) {
    const gl = this.gl;
    if (this.side !== sim.side) {
      if (this.city) this.free([...this.city.chunks.map((c) => c.gpu), ...this.city.always, this.city.signage, this.city.shadows]);
      const c = buildCity(this.signs, sim.side);
      this.city = {
        chunks: c.chunks.map(({ mesh, ...rest }) => ({ ...rest, gpu: this.upload(mesh, 'lit') })),
        always: c.always.map((m) => this.upload(m, 'lit')),
        signage: this.upload(c.signage, 'sign'), shadows: this.upload(c.shadows, 'flat'),
      };
      this.side = sim.side;
    }
    if (this.stops) this.free(Object.values(this.stops));
    this.signs.setStops(sim.stops);
    const s = buildStops(sim.stops, this.signs, sim.side);
    this.stops = { mesh: this.upload(s.mesh, 'lit'), decals: this.upload(s.decals, 'sign'), shadows: this.upload(s.shadows, 'flat') };
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.signs.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  /** Drop the resolution a step at a time if the device cannot keep up. */
  adapt(frameMs) {
    this.slow = frameMs > 26 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow > 50 && this.scale > 0.5) { this.scale -= 0.15; this.slow = 0; }
  }

  resize() {
    const c = this.canvas, k = Math.min(window.devicePixelRatio || 1, 2) * this.scale;
    const w = Math.max(1, Math.round(c.clientWidth * k)), h = Math.max(1, Math.round(c.clientHeight * k));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return w / h;
  }

  use(name, view, eye) {
    const { p, u } = this.programs[name], gl = this.gl;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uView, false, view);
    gl.uniform3fv(u.uEye, eye);
    if (u.uModel) gl.uniformMatrix4fv(u.uModel, false, IDENTITY);
    if (u.uSun) gl.uniform3fv(u.uSun, this.sun);
    if (u.uTint) gl.uniform3f(u.uTint, 1, 1, 1);
    if (u.uTint4) gl.uniform4f(u.uTint4, 1, 1, 1, 1);
    return u;
  }

  frame(sim, shake = 0) {
    const gl = this.gl, aspect = this.resize(), bus = sim.bus, t = sim.time;
    const eyeAt = sim.busPoint(DOOR), rumble = Math.min(bus.v / 14, 1) * 0.012;
    const eye = [eyeAt.x, 2.55 + Math.sin(t * 11) * rumble + Math.sin(t * 47) * shake * 0.09, eyeAt.z];
    // Look into bends, and towards the kerb while people get on and off.
    const glance = sim.doors * sim.doors * (3 - 2 * sim.doors) * 0.3 * sim.side;
    const yaw = bus.h + bus.steer * 0.12 + glance, pitch = -0.115 - bus.a * 0.006 + Math.sin(t * 39) * shake * 0.02;
    const roll = bus.steer * bus.v * 0.008 + Math.sin(t * 33) * shake * 0.02;

    const tanX = Math.max(Math.tan(0.62), aspect * Math.tan(0.4)), tanY = tanX / aspect, near = 0.4, far = 1100;
    const projection = new Float32Array([1 / tanX, 0, 0, 0, 0, 1 / tanY, 0, 0, 0, 0, (near + far) / (near - far), -1, 0, 0, 2 * near * far / (near - far), 0]);
    const shift = new Float32Array(IDENTITY);
    shift.set([-eye[0], -eye[1], -eye[2]], 12);
    const view = multiply(projection, multiply(rotation(2, roll), multiply(rotation(0, -pitch), multiply(rotation(1, yaw), shift))));

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    const sky = this.programs.sky;
    gl.useProgram(sky.p);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.uniform2f(sky.u.uTan, tanX, tanY);
    gl.uniform1f(sky.u.uYaw, yaw);
    gl.uniform1f(sky.u.uPitch, pitch);
    gl.uniform1f(sky.u.uTime, t);
    gl.uniform3fv(sky.u.uSun, this.sun);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    const fx = Math.sin(yaw), fz = -Math.cos(yaw), wide = Math.hypot(1, tanX);
    const visible = (x, z, r, reach) => {
      const dx = x - eye[0], dz = z - eye[2], f = dx * fx + dz * fz, side = Math.abs(dz * fx - dx * fz);
      return f > -r && f < reach + r && side < Math.max(f, 0) * tanX + r * wide + 1;
    };

    // Solid things
    let u = this.use('lit', view, eye);
    for (const m of this.city.always) this.draw(m);
    for (const c of this.city.chunks) if (visible(c.x, c.z, c.radius, 560)) this.draw(c.gpu);
    this.draw(this.stops.mesh);
    const cars = sim.cars.filter((c) => visible(c.x, c.z, 3, 320));
    for (const c of cars) {
      gl.uniform3fv(u.uTint, c.tint);
      gl.uniformMatrix4fv(u.uModel, false, place(c.x, 0, c.z, c.h));
      this.draw(this.models[c.kind]);
    }
    const folk = [...sim.people, ...sim.walkers].filter((p) => visible(p.x, p.z, 1, 130));
    for (const p of folk) {
      const swing = p.moving ? Math.sin(p.phase) * 0.55 : 0, k = p.size;
      const y = 0.15 + (p.moving ? Math.abs(Math.cos(p.phase)) * 0.04 : 0);
      const base = place(p.x, y, p.z, p.h, k, k, k);
      gl.uniform3fv(u.uTint, p.tint);
      gl.uniformMatrix4fv(u.uModel, false, base);
      this.draw(this.models.body);
      for (const s of [-1, 1]) {
        const hip = rotation(0, swing * s);
        hip.set([s * 0.12, 0.8, 0], 12);
        gl.uniformMatrix4fv(u.uModel, false, multiply(base, hip));
        this.draw(this.models.leg);
      }
    }

    // Lettering
    gl.enable(gl.BLEND);
    this.use('sign', view, eye);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    this.draw(this.city.signage);
    this.draw(this.stops.decals);

    // Shadows: the stencil stops overlapping ones from darkening twice.
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    u = this.use('flat', view, eye);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    this.draw(this.city.shadows);
    this.draw(this.stops.shadows);
    gl.disable(gl.STENCIL_TEST);
    for (const c of cars) {
      gl.uniformMatrix4fv(u.uModel, false, place(c.x, 0.045, c.z, c.h, 1.5, 1, 3));
      this.draw(this.models.blob);
    }
    for (const p of folk) {
      gl.uniformMatrix4fv(u.uModel, false, place(p.x, 0.215, p.z, 0, 0.5, 1, 0.5));
      this.draw(this.models.blob);
    }

    if (!sim.finished) this.drawGuide(sim, u, t);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  /** Chevrons along the road to follow, and a glowing bay at the next stop. */
  drawGuide(sim, u, t) {
    const gl = this.gl, { guide, bus } = sim;
    let near = 0, best = Infinity;
    guide.forEach((p, k) => {
      const d = (p.x - bus.x) ** 2 + (p.z - bus.z) ** 2;
      if (d < best) { best = d; near = k; }
    });
    for (let k = near + 5; k < Math.min(near + 46, guide.length - 9); k++) {
      if (k % 4) continue;
      const p = guide[k], fade = Math.min(1, (near + 46 - k) / 12, (k - near - 4) / 4);
      const pulse = 0.78 + 0.2 * Math.sin(t * 5 - k * 0.35);
      gl.uniform4f(u.uTint4, 0.3, 0.76, 1, fade * pulse);
      gl.uniformMatrix4fv(u.uModel, false, place(p.x, 0.06, p.z, p.h));
      this.draw(this.models.arrow);
    }
    const { edge, s } = sim.stop, at = edgePoint(edge, s - 2, sim.side * (LANE + HALF) / 2 - sim.side * 0.3);
    if (Math.hypot(at.x - bus.x, at.z - bus.z) < 140 && !sim.exchange) {
      const ready = sim.atStop().ok;
      gl.uniform4f(u.uTint4, ready ? 0.2 : 1, ready ? 0.9 : 0.8, ready ? 0.4 : 0.15, 0.22 + 0.1 * Math.sin(t * 4));
      gl.uniformMatrix4fv(u.uModel, false, place(at.x, 0.05, at.z, edge.d * Math.PI / 2, 2.2, 1, 7));
      this.draw(this.models.bay);
    }
  }
}
