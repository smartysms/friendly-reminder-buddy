// All sound is synthesised with Web Audio: no audio files, nothing loaded from anywhere. Quiet by design.
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.6;
    this.master = null;
    this.noiseBuf = null;
  }

  configure({ enabled, volume }) {
    this.enabled = enabled !== false;
    this.volume = Math.min(1, Math.max(0, Number(volume ?? 0.6)));
    if (this.master) this.master.gain.value = this.volume * 0.5 * (this.duckK ?? 1);
  }

  /** Scales everything (0..1) without touching the user's volume setting. */
  duck(k) {
    this.duckK = Math.min(1, Math.max(0, k));
    if (this.master) this.master.gain.value = this.volume * 0.5 * this.duckK;
  }

  ensure() {
    if (!this.enabled || this.volume <= 0) return null;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume * 0.5 * (this.duckK ?? 1);
        this.master.connect(comp).connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch { return null; }
  }

  tone({ type = 'sine', f0, f1, at = 0, dur = 0.2, gain = 0.2, attack = 0.006, curve = 'exp' }) {
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) {
      if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      else osc.frequency.linearRampToValueAtTime(f1, t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.03);
  }

  noise({ at = 0, dur = 0.2, gain = 0.2, type = 'lowpass', f0 = 800, f1, q = 0.8, attack = 0.004 }) {
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
  }

  footstep(style = 'normal') {
    const loud = style === 'angry' ? 1.9 : style === 'sad' ? 0.6 : 1;
    this.tone({ f0: 150, f1: 70, dur: 0.07, gain: 0.07 * loud });
    this.noise({ dur: 0.045, gain: 0.035 * loud, f0: 900, f1: 300 });
  }
  pop() {
    this.tone({ f0: 480, f1: 900, dur: 0.09, gain: 0.16, curve: 'exp' });
    this.tone({ f0: 1350, dur: 0.12, gain: 0.04, at: 0.05 });
  }
  click() { this.tone({ f0: 720, f1: 540, dur: 0.045, gain: 0.08 }); }
  reward() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone({ type: 'triangle', f0: f, dur: 0.55, gain: 0.15, at: i * 0.085, attack: 0.008 });
      this.tone({ type: 'sine', f0: f * 2, dur: 0.4, gain: 0.035, at: i * 0.085 });
    });
    this.tone({ type: 'sine', f0: 1568, dur: 0.9, gain: 0.05, at: 0.36 });
  }
  point() { this.tone({ type: 'sine', f0: 1320, f1: 1760, dur: 0.07, gain: 0.05 }); }
  whoosh() { this.noise({ type: 'bandpass', dur: 0.3, gain: 0.05, f0: 500, f1: 2200, q: 1.2, attack: 0.08 }); }
  land(strength = 1) {
    this.tone({ f0: 120, f1: 55, dur: 0.12, gain: 0.1 * strength });
    this.noise({ dur: 0.07, gain: 0.04 * strength, f0: 700, f1: 200 });
  }
  stomp(strength = 1) {
    this.tone({ f0: 105, f1: 38, dur: 0.2, gain: 0.26 * Math.min(1.4, strength) });
    this.noise({ dur: 0.11, gain: 0.09 * strength, f0: 1200, f1: 180 });
  }
  /** A cartoon grumble. Higher levels are longer and rougher. */
  grumble(level = 1) {
    const ctx = this.ensure(); if (!ctx) return;
    level = Math.min(6, Math.max(1, level));
    const count = [1, 1, 2, 2, 3, 4, 5][level];
    for (let i = 0; i < count; i++) {
      const at = i * 0.2; const dur = 0.2 + Math.min(level, 4) * 0.045;
      const t = ctx.currentTime + at;
      const o1 = ctx.createOscillator(); const o2 = ctx.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'square';
      const base = 150 + level * 11 - i * 12;
      o1.frequency.setValueAtTime(base, t); o1.frequency.exponentialRampToValueAtTime(base * 0.62, t + dur);
      o2.frequency.setValueAtTime(base * 0.503, t); o2.frequency.exponentialRampToValueAtTime(base * 0.31, t + dur);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 27; const lg = ctx.createGain(); lg.gain.value = 0.5;
      const trem = ctx.createGain(); trem.gain.value = 0.6;
      lfo.connect(lg).connect(trem.gain);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500 + level * 60; lp.Q.value = 2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o1.connect(trem); o2.connect(trem); trem.connect(lp).connect(g).connect(this.master);
      for (const o of [o1, o2, lfo]) { o.start(t); o.stop(t + dur + 0.05); }
    }
  }
  huff(soft = false) {
    this.noise({ type: 'bandpass', dur: soft ? 0.7 : 0.3, gain: soft ? 0.05 : 0.09, f0: soft ? 1100 : 2400, f1: soft ? 420 : 1200, q: 0.9, attack: soft ? 0.12 : 0.01 });
  }
  steam() { this.noise({ type: 'highpass', dur: 0.45, gain: 0.07, f0: 2600, f1: 4200, q: 0.7, attack: 0.015 }); }
  /** Water on something hot: a sharp hiss that thins out. */
  sizzle(k = 1) {
    this.noise({ type: 'highpass', dur: 1.5, gain: 0.075 * k, f0: 5200, f1: 2400, q: 0.5, attack: 0.03 });
    this.noise({ type: 'bandpass', dur: 0.9, gain: 0.04 * k, f0: 3400, f1: 1100, q: 0.8, attack: 0.05 });
  }
  thunder() {
    this.noise({ dur: 0.6, gain: 0.12, f0: 240, f1: 60, q: 0.6, attack: 0.01 });
    this.tone({ f0: 70, f1: 38, dur: 0.45, gain: 0.1 });
  }
  chime() {
    this.tone({ type: 'sine', f0: 880, dur: 1.2, gain: 0.1 });
    this.tone({ type: 'sine', f0: 1318.5, dur: 1.4, gain: 0.08, at: 0.16 });
    this.tone({ type: 'sine', f0: 1760, dur: 1.5, gain: 0.04, at: 0.3 });
  }
  tick() { this.tone({ type: 'sine', f0: 660, dur: 0.05, gain: 0.025 }); }
}
