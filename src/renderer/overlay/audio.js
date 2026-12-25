// All sound is synthesised with Web Audio: no audio files, nothing loaded from anywhere.
// What is played lives in soundbank.js and voices.js; this file plays it, in time with the picture.
import { ANGER_SOUNDS, BODY_PREVIEW, NUDGES, themeFor } from './soundbank.js';
import { VOICES, voiceFor, speakAs, syllables, footstep, stomp, landing } from './voices.js';

/** Volume 100% ends up this much above the plain sum of the voices; the limiter takes care of the peaks. */
export const LOUDNESS = 2.4;
/** Nothing leaves the app above this level (full scale is 1), whatever is playing at once. */
export const CEILING = 0.8;
const KNEE = 0.5;
/** From the animation frame to the light on the screen: about two refreshes with a composited transparent window. */
export const DISPLAY_DELAY = 0.033;

/** Transfer curve of the final limiter: untouched up to KNEE, then rounded off towards CEILING. */
export function limiterCurve(n = 4097) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1; const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE)));
  }
  return curve;
}

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.6;
    this.duckK = 1;
    this.master = null;
    this.bus = null;              // everything that is playing; stopAll() swaps it for a fresh one
    this.speech = null;           // what the character is saying, part of the bus; hush() swaps it
    this.noiseBuf = null;
    this.profile = VOICES.pip;
    this.wanted = false;          // warm() was called: open the device as soon as sound is allowed
    this.trace = null;            // set to [] to record when each body sound is started (development)
  }

  // ---- levels ----------------------------------------------------------------------------------

  level() { return this.enabled ? this.volume * LOUDNESS * this.duckK : 0; }
  applyLevel() { if (this.master) this.master.gain.value = this.level(); }     // also for what is already playing

  configure({ enabled, volume }) {
    this.enabled = enabled !== false;
    const v = Number(volume ?? 0.6);
    this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6;
    this.applyLevel();
    if (this.wanted) this.ensure();
  }
  /** Scales everything (0..1) without touching the user's volume setting. */
  duck(k) { this.duckK = Math.min(1, Math.max(0, k)); this.applyLevel(); }

  setCharacter(descriptor, style) { this.profile = voiceFor(descriptor, style); }

  // ---- the audio graph -------------------------------------------------------------------------

  /** voices -> (speech) -> bus -> volume -> compressor -> limiter -> speakers */
  build(ctx) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
    const limit = ctx.createWaveShaper();
    limit.curve = limiterCurve();
    this.master = ctx.createGain();
    this.applyLevel();
    this.master.connect(comp).connect(limit).connect(ctx.destination);
    this.bus = ctx.createGain(); this.bus.connect(this.master);
    this.speech = ctx.createGain(); this.speech.connect(this.bus);
    const len = ctx.sampleRate;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  ensure() {
    if (!this.enabled || this.volume <= 0) return null;
    try {
      if (!this.ctx) this.build(new AudioContext({ latencyHint: 'interactive' }));
      if (this.ctx.state === 'suspended' && !this.offline) this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch { return null; }
  }

  /** Opens the audio device ahead of time, so the first sound is not the one that waits for it. */
  warm() { this.wanted = true; this.ensure(); }

  /** Resolves once the device is really running (or after `ms`: a missing device must not hold up a visit). */
  async ready(ms = 600) {
    const end = performance.now() + ms;
    while (this.ensure() && performance.now() < end) {
      const ts = this.ctx.getOutputTimestamp ? this.ctx.getOutputTimestamp() : null;
      if (this.ctx.state === 'running' && (!ts || ts.contextTime > 0)) return true;
      await new Promise((r) => setTimeout(r, 10));
    }
    return false;
  }

  /** Seconds between "play now" and the sound leaving the speaker, as the system reports it. */
  latency() {
    const ctx = this.ctx;
    if (!ctx || this.offline) return 0;
    const now = performance.now();
    if (this.latencyAt && now - this.latencyAt < 500) return this.latencyV;
    // the device plus the block the audio engine is always ahead
    const l = (ctx.outputLatency > 0 ? ctx.outputLatency : 0.03) + (ctx.baseLatency || 0.01);
    this.latencyAt = now;
    this.latencyV = Math.min(0.35, Math.max(0, l));
    return this.latencyV;
  }
  /** How early a sound that belongs to a pose has to be known, in seconds of animation. */
  lead() { return Math.max(0, this.latency() - DISPLAY_DELAY); }
  /** Start offset for something the picture shows `wait` seconds from this frame. */
  sync(wait = 0) { return this.offline ? wait : wait + DISPLAY_DELAY - this.latency(); }

  /** Renders whatever `fn(sound)` plays, through the same chain, without a speaker. */
  static render(fn, { seconds = 4, volume = 1, sampleRate = 44100 } = {}) {
    const s = new Sound();
    s.offline = true;
    s.configure({ enabled: true, volume });
    s.build(new OfflineAudioContext(1, Math.ceil(seconds * sampleRate), sampleRate));
    fn(s);
    return s.ctx.startRendering();
  }

  fadeOut(node) {
    const t = this.ctx.currentTime;
    node.gain.setValueAtTime(1, t);
    node.gain.linearRampToValueAtTime(0, t + 0.04);
    setTimeout(() => node.disconnect(), 250);
  }
  /** The character stops talking: its next reaction starts, or it was interrupted. */
  hush() {
    if (!this.ctx) return;
    this.fadeOut(this.speech);
    this.speech = this.ctx.createGain(); this.speech.connect(this.bus);
  }
  /** Cuts everything short with a tiny fade, for a visit that is taken off the screen. */
  stopAll() {
    if (!this.ctx) return;
    this.fadeOut(this.bus);
    this.bus = this.ctx.createGain(); this.bus.connect(this.master);
    this.speech = this.ctx.createGain(); this.speech.connect(this.bus);
  }

  dispose() {
    try { if (this.ctx) this.ctx.close(); } catch { /* already closed */ }
    this.ctx = null; this.master = null; this.bus = null; this.speech = null; this.noiseBuf = null;
    this.wanted = false;
  }

  // ---- voices ----------------------------------------------------------------------------------

  /** Slow or fast wobble on a parameter: vibrato on a frequency, tremolo on a gain. */
  wobble(param, [rate, depth], t, end) {
    const lfo = this.ctx.createOscillator(); const amount = this.ctx.createGain();
    lfo.frequency.value = rate; amount.gain.value = depth;
    lfo.connect(amount).connect(param);
    lfo.start(t); lfo.stop(end);
  }

  /** The tail every voice shares: optional tremolo, envelope, bus. */
  finish(node, t, { dur, gain, attack, sus = 0, trem, vox }, end) {
    let out = node;
    if (trem) {
      const g = this.ctx.createGain();
      g.gain.value = 1 - trem[1];
      this.wobble(g.gain, trem, t, end);
      out = out.connect(g);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    if (sus) g.gain.setValueAtTime(gain, t + Math.max(attack, dur * sus));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    out.connect(g).connect(vox ? this.speech : this.bus);
  }

  tone(v) {
    const ctx = this.ensure(); if (!ctx || !(v.gain > 0)) return;
    const { type = 'sine', f0, f1, at = 0, dur = 0.2, gain = 0.2, attack = 0.006, lp, vib } = v;
    const t = ctx.currentTime + Math.max(0, at); const end = t + dur + 0.03;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    if (vib) this.wobble(osc.frequency, vib, t, end);
    let node = osc;
    if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 1; node = osc.connect(f); }
    this.finish(node, t, { ...v, dur, gain, attack }, end);
    osc.start(t); osc.stop(end);
  }

  noise(v) {
    const ctx = this.ensure(); if (!ctx || !(v.gain > 0)) return;
    const { at = 0, dur = 0.2, gain = 0.2, type = 'lowpass', f0 = 800, f1, q = 0.8, attack = 0.004 } = v;
    const t = ctx.currentTime + Math.max(0, at); const end = t + dur + 0.03;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.finish(src.connect(filter), t, { ...v, dur, gain, attack }, end);
    src.start(t, Math.random() * 0.5); src.stop(end);
  }

  /** Plays a list of voices, `k` times as loud and `at` seconds from now. Speech takes on the character's voice. */
  play(voices, { k = 1, at = 0 } = {}) {
    for (const x of voices) {
      for (const v of (x.vox ? speakAs(this.profile, x) : [x])) this[v.kind]({ ...v, at: v.at + at, gain: v.gain * k });
    }
  }

  // ---- the body: called ahead of time by the animation, see CharacterBase.cue --------------------

  /** Something the body does `e.in` seconds from this frame: a step, a stomp, a huff, a word. */
  body(e) {
    const at = this.sync(e.in || 0);
    if (this.trace && this.ctx) this.trace.push({ name: e.name, side: e.side, in: e.in || 0, frame: performance.now(), starts: this.ctx.currentTime + Math.max(0, at) });
    const p = this.profile;
    switch (e.name) {
      case 'footstep': this.play(footstep(p, e.style, e.side), { at }); break;
      case 'stomp': this.play(stomp(p, e.strength || 1, e.side), { at }); break;
      case 'land': this.play(landing(p, e.strength || 1), { at }); break;
      case 'apex': this.whoosh(at); break;
      case 'huff': this.huff(!!e.soft, at); break;
      case 'steam': this.steam(at); break;
      case 'voice': this.play([{ ...e.voice, at: 0 }], { at }); break;
      default: break;
    }
  }

  // ---- whole sounds, for moments without a body clock and for the preview --------------------------

  /** One anger level as it sounds on stage: the voice and what the body does. */
  anger(level) {
    const l = Math.min(6, Math.max(1, level | 0));
    this.play(ANGER_SOUNDS[l]);
    for (const [t, name, data] of BODY_PREVIEW[l]) this.body({ name, ...data, in: t });
  }
  nudge(turn = 0) { this.play(NUDGES[turn % NUDGES.length]); }
  hello(opts) { this.play(syllables(this.profile.hello), opts); }
  /** The activity's signature, when its question appears. */
  arrive(id, opts) { this.play(themeFor(id).arrive, opts); }
  /** The reward for a Yes, in the activity's own colour; plain reminders get the classic one. */
  yes(id) { const v = themeFor(id).yes; if (v.length) this.play(v); else this.reward(); }
  /** All sounds of the activity animation at once, for a preview without the animation. */
  doing(id) {
    for (const [at, voices] of themeFor(id).doing) this.play(voices, { at });
    if (id === 'walk') for (let i = 0; i < 8; i++) this.body({ name: 'footstep', style: 'normal', side: i % 2 ? 'R' : 'L', in: 0.365 * (i + 1) });
  }

  pop() {
    this.tone({ f0: 480, f1: 900, dur: 0.09, gain: 0.16 });
    this.tone({ f0: 1350, dur: 0.12, gain: 0.04, at: 0.05 });
  }
  click() { this.tone({ f0: 720, f1: 540, dur: 0.045, gain: 0.08 }); }
  reward(after = 0) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.tone({ type: 'triangle', f0: f, dur: 0.55, gain: 0.15, at: after + i * 0.085, attack: 0.008 });
      this.tone({ type: 'sine', f0: f * 2, dur: 0.4, gain: 0.035, at: after + i * 0.085 });
    });
    this.tone({ type: 'sine', f0: 1568, dur: 0.9, gain: 0.05, at: after + 0.36 });
  }
  point() { this.tone({ type: 'sine', f0: 1320, f1: 1760, dur: 0.07, gain: 0.05 }); }
  whoosh(at = 0) { this.noise({ at, type: 'bandpass', dur: 0.3, gain: 0.06, f0: 500, f1: 2200, q: 1.2, attack: 0.08 }); }
  huff(soft = false, at = 0) {
    this.noise({ at, type: 'bandpass', dur: soft ? 0.7 : 0.3, gain: soft ? 0.08 : 0.12, f0: soft ? 1100 : 2400, f1: soft ? 420 : 1200, q: 0.9, attack: soft ? 0.12 : 0.01 });
  }
  steam(at = 0) { this.noise({ at, type: 'highpass', dur: 0.45, gain: 0.07, f0: 2600, f1: 4200, q: 0.7, attack: 0.015 }); }
  thunder() {
    this.noise({ dur: 0.7, gain: 0.16, type: 'bandpass', f0: 420, f1: 110, q: 0.5, attack: 0.01 });
    this.tone({ f0: 160, f1: 60, dur: 0.45, gain: 0.1 });
  }
  chime() {
    this.tone({ type: 'sine', f0: 880, dur: 1.2, gain: 0.1 });
    this.tone({ type: 'sine', f0: 1318.5, dur: 1.4, gain: 0.08, at: 0.16 });
    this.tone({ type: 'sine', f0: 1760, dur: 1.5, gain: 0.04, at: 0.3 });
  }
}
