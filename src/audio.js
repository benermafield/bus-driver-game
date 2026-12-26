// All sounds are synthesised, so there is nothing to download.

export class Sound {
  constructor() { this.enabled = true; }

  /** Must be called from a tap: browsers keep audio locked until then. */
  start() {
    if (this.ctx) return this.ctx.resume();
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const c = this.ctx = new Context();
    this.out = c.createGain();
    this.out.gain.value = this.enabled ? 0.5 : 0;
    this.out.connect(c.destination);

    this.engine = c.createGain();
    this.engine.gain.value = 0;
    this.filter = c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.connect(this.engine).connect(this.out);
    this.oscillators = [[1, 'sawtooth'], [1.5, 'triangle'], [0.5, 'square']].map(([ratio, type]) => {
      const o = c.createOscillator();
      o.type = type;
      o.connect(this.filter);
      o.start();
      return { o, ratio };
    });
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate), d = n.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    this.noise = n;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.05);
  }

  /** speed and throttle are 0..1 */
  drive(speed, throttle, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // The pitch climbs and drops back as if changing gear.
    const gear = Math.min(3, Math.floor(speed * 4)), rev = speed * 4 - gear;
    const f = speed < 0.01 ? 38 : 44 + rev * 30 + gear * 7;
    for (const { o, ratio } of this.oscillators) o.frequency.setTargetAtTime(f * ratio, t, 0.12);
    this.filter.frequency.setTargetAtTime(170 + throttle * 260 + speed * 220, t, 0.1);
    this.engine.gain.setTargetAtTime(running ? 0.13 + throttle * 0.09 : 0, t, 0.1);
  }

  tone(freq, at, length, level = 0.25, type = 'sine') {
    if (!this.ctx) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + length + 0.05);
  }
  hiss(length, freq, level, type = 'highpass') {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    s.buffer = this.noise;
    f.type = type;
    f.frequency.value = freq;
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + length);
  }

  play(name) {
    const { tone, hiss } = { tone: this.tone.bind(this), hiss: this.hiss.bind(this) };
    ({
      doorsOpen() { hiss(0.7, 2500, 0.22); },
      doorsClose() { tone(740, 0, 0.14, 0.12, 'square'); tone(740, 0.2, 0.14, 0.12, 'square'); hiss(0.8, 1900, 0.2); },
      board() { tone(880, 0, 0.18, 0.2); tone(1320, 0.06, 0.2, 0.15); },
      alight() { tone(660, 0, 0.16, 0.14); },
      allAboard() { tone(1175, 0, 0.7, 0.28); tone(1175, 0.22, 0.9, 0.28); },
      kerb() { hiss(0.25, 180, 0.9, 'lowpass'); },
      crash() { hiss(0.5, 900, 0.8, 'lowpass'); tone(90, 0, 0.3, 0.5, 'square'); },
      refuse() { tone(200, 0, 0.22, 0.16, 'square'); },
      missed() { tone(392, 0, 0.3, 0.2); tone(294, 0.25, 0.5, 0.2); },
      brakes() { hiss(0.45, 3200, 0.13); },
      horn() { tone(311, 0, 0.6, 0.22, 'sawtooth'); tone(392, 0, 0.6, 0.22, 'sawtooth'); },
      finished() { [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.14, 0.6, 0.25)); },
    })[name]?.();
  }
}
