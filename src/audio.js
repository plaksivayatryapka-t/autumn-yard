// Small procedural sound kit (no audio files): wind, birds, leaf crunch, meow, purr, chimes.
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; }

  start() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext;
    this.ctx = new C();
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(ctx.destination);
    // noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; }
    this.white = ctx.createBuffer(1, len, ctx.sampleRate);
    const wd = this.white.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;
    // wind bed
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.16;
    src.connect(lp).connect(this.windGain).connect(this.master); src.start();
    this.windLP = lp;
    // purr bed (off by default)
    const ps = ctx.createBufferSource(); ps.buffer = this.noise; ps.loop = true;
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 180;
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 24;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(am.gain);
    this.purrGain = ctx.createGain(); this.purrGain.gain.value = 0;
    ps.connect(pf).connect(am).connect(this.purrGain).connect(this.master);
    const bias = ctx.createConstantSource(); bias.offset.value = 0.5; bias.connect(am.gain); bias.start();
    ps.start(); lfo.start();
    this.birdT = 2;
  }

  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; }

  update(dt, wind = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.1 + 0.08 * wind + Math.sin(t * 0.3) * 0.04, t, 0.5);
    this.windLP.frequency.setTargetAtTime(380 + 250 * wind + Math.sin(t * 0.17) * 120, t, 0.5);
    this.birdT -= dt;
    if (this.birdT < 0) { this.bird(); this.birdT = 1.5 + Math.random() * 6; }
  }

  purr(level) { if (this.ctx) this.purrGain.gain.setTargetAtTime(level * 0.5, this.ctx.currentTime, 0.4); }

  _noiseBurst(dur, freq, q, gain, when = 0, type = 'bandpass') {
    const ctx = this.ctx, t = ctx.currentTime + when;
    const s = ctx.createBufferSource(); s.buffer = this.white;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  step(onLeaves, run) {
    if (!this.ctx) return;
    if (onLeaves) {
      for (let i = 0; i < 3; i++) this._noiseBurst(0.05 + Math.random() * 0.05, 2500 + Math.random() * 3000, 0.8, (run ? 0.12 : 0.06) * Math.random(), i * 0.018);
    } else {
      this._noiseBurst(0.03, 900, 1, run ? 0.03 : 0.015);
    }
  }

  rustle(n) { if (this.ctx) for (let i = 0; i < Math.min(5, n); i++) this._noiseBurst(0.12, 3000 + Math.random() * 2500, 0.6, 0.05, i * 0.03); }

  land() { if (this.ctx) this._noiseBurst(0.08, 600, 0.8, 0.12, 0, 'lowpass'); }

  chime(notes = [880, 1320]) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    notes.forEach((f, i) => {
      const t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.85);
    });
  }

  meow(pitch = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const dur = 0.55 + Math.random() * 0.2;
    o.frequency.setValueAtTime(480 * pitch, t);
    o.frequency.linearRampToValueAtTime(720 * pitch, t + dur * 0.35);
    o.frequency.linearRampToValueAtTime(430 * pitch, t + dur);
    // formant sweep "m-ee-ow"
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
    f1.frequency.setValueAtTime(700, t); f1.frequency.linearRampToValueAtTime(1800, t + dur * 0.35); f1.frequency.linearRampToValueAtTime(800, t + dur);
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 8;
    f2.frequency.setValueAtTime(2400, t); f2.frequency.linearRampToValueAtTime(3000, t + dur * 0.4); f2.frequency.linearRampToValueAtTime(1100, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.08);
    g.gain.setValueAtTime(0.35, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const vib = ctx.createOscillator(); vib.frequency.value = 6; const vg = ctx.createGain(); vg.gain.value = 12 * pitch;
    vib.connect(vg).connect(o.frequency);
    o.connect(f1).connect(g); o.connect(f2).connect(g); g.connect(this.master);
    o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
  }

  hedgehog() {
    if (!this.ctx) return;
    for (let i = 0; i < 4; i++) this._noiseBurst(0.07, 1400 + Math.random() * 600, 2, 0.12, i * 0.11);
  }

  bird() {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const n = 2 + ((Math.random() * 4) | 0);
    const base = 2600 + Math.random() * 1800;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 2 - 1; pan.connect(this.master); }
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.09 + Math.random() * 0.05);
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), t + 0.05);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
      o.connect(g).connect(pan || this.master); o.start(t); o.stop(t + 0.08);
    }
  }
}
