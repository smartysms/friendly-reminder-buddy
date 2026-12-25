// The character as an instructor: holds the pose of the current step of a full-screen routine and eases into
// the next one. Same helpers and channels as the activity animations, but steady instead of a short play.
// Sides are mirrored: when the text says "right", the character moves toward the right of the screen.
import * as THREE from 'three';
import { ActivityPlayer } from './activityPlayer.js';
import { blended, pump, rubPalms, stroke, fingers, admire, shine } from './lotion.js';
import { cup, palms, backs, laced, thumbs, nails, rubDry, firstHand, suds, soapBar, pour, drip, towel, gleam, FALL } from './handwash.js';
import { clamp, lerp, smoothstep, ease, DEG } from '../common/util.js';
import { STEADY_SOUNDS, GLEAM } from '../overlay/soundbank.js';

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(); const _b = new THREE.Vector3(); const _c = new THREE.Vector3(); const _d = new THREE.Vector3();
const EASE_S = 1.0;             // from one pose to the next
const TURN = 55;                // degrees, for poses that only read from the side

/** Fingertips circle over the cheeks. */
function face(p, e, speed = 5) {
  for (const s of [1, -1]) p.hand(s > 0 ? p.main : p.off, p.H((0.48 + Math.cos(e.t * speed) * 0.1) * s, -0.12 + Math.sin(e.t * speed) * 0.2, 1.0, _a), e.k);
  p.g.eyes = Math.max(p.g.eyes, e.k); p.g.headX += 5 * e.k;
}
/** Runs fn every `s` seconds while the pose is held. */
function every(p, e, s, fn) {
  const n = Math.floor(e.t / s);
  if (n > e.n && e.k > 0.8) { e.n = n; if (!p.character.reducedMotion) fn(); }
}
function breathing(p, e, full) {
  const g = p.g; const k = e.k;
  g.squash += (0.1 * full - 0.02) * k; g.headX += (-7 * full + 3) * k; g.y += 0.014 * full * k; g.eyes = Math.max(g.eyes, 0.55 * k);
  for (const s of [1, -1]) p.hand(s > 0 ? p.main : p.off, p.C(0.85 * s, -0.35 + 0.95 * full, 1.25, _a), k * 0.9);
}
function lean(p, e, pitch, head) { p.g.pitch += pitch * e.k; p.g.spineX += pitch * 0.6 * e.k; p.g.headX += head * e.k; }

/** side: 1 is the right of the screen. */
function neck(p, e, side) {
  const g = p.g;
  g.headZ += -27 * side * e.k;
  if (!p.body) g.lean += -13 * side * e.k;                    // no neck of its own: the whole toy tips over
}
function legs(p, e, back) {
  const g = p.g;
  g.lunge += back * e.k; g.handsHips = Math.max(g.handsHips, e.k); g.headX += -2 * e.k;
  if (!p.body) { g.pitch += 7 * e.k; g.squash += -0.05 * e.k + Math.sin(e.t * 1.6) * 0.015 * e.k; }
}

/** Hands that rub each other with soap on: foam grows from `from` to `to` over the step. */
function scrub(p, e, from, to, move) {
  const h = blended(p);
  move(h.reach);
  h.apply();
  suds(p, lerp(from, to, e.u), e.k);
  drip(p);
  p.g.headX += 9 * e.k;
}
/** The same movement for one hand and then the other. */
const eachHand = (p, e, move) => (reach) => { const a = firstHand(e.u); move(p, reach, p.off, e.t, e.k * a); move(p, reach, p.main, e.t, e.k * (1 - a)); };
/** Water starts a moment into the step and runs dry when the next one begins. */
const flow = (e, start) => ({ blob: e.out ? smoothstep(0.25, 0.7, e.k) : smoothstep(start - 0.45, start, e.t), head: clamp((e.t - start) / FALL, 0, 1.6), tail: e.out ? (1 - e.k) * 1.7 : 0 });

/** name: { run(p, e), turn, mood } with e = { t: seconds held, u: 0..1 through the step, k: weight, out: on its way out } */
export const POSES = {
  tall: { run: (p, e) => { p.g.squash += 0.035 * e.k; p.g.headX += -3 * e.k; } },
  neckRight: { run: (p, e) => neck(p, e, 1) },
  neckLeft: { run: (p, e) => neck(p, e, -1) },
  shoulders: { run: (p, e) => {
    const a = (e.t / 2.6) * Math.PI * 2; const up = 0.5 + 0.5 * Math.sin(a - Math.PI / 2); const back = Math.sin(a - Math.PI);
    const g = p.g;
    g.shrug += up * e.k; g.shoulderBack += back * e.k; g.squash += (0.05 * up - 0.02) * e.k; g.headX += -2 * up * e.k;
    if (!p.body) { g.lean += Math.sin(a) * 5 * e.k; g.squash += 0.05 * up * e.k; }
  } },
  reach: { run: (p, e) => {
    const g = p.g; const k = e.k; const sway = Math.sin(e.t * 1.3) * 0.006;
    // arms shorter than the head is wide go up in a V, or they would vanish behind it
    if (p.wideReach) g.armsWide = Math.max(g.armsWide, k); else g.armsUp = Math.max(g.armsUp, k);
    g.y += (0.02 + sway) * k; g.squash += (0.08 + sway) * k; g.headX += -5 * k;
  } },
  back: { turn: 1, run: (p, e) => {
    p.g.handsBack = Math.max(p.g.handsBack, e.k);
    lean(p, e, p.body ? -9 : -13, -3);
  } },
  // the leg that goes back is the one nearer to the viewer, so the step is easy to read
  legLeft: { turn: 1, run: (p, e) => legs(p, e, 1) },
  legRight: { turn: -1, run: (p, e) => legs(p, e, -1) },

  breatheIn: { mood: 'calm', run: (p, e) => breathing(p, e, ease.inOutSine(e.u)) },
  breatheOut: { mood: 'calm', run: (p, e) => { breathing(p, e, 1 - ease.inOutSine(e.u)); p.g.mouth = Math.max(p.g.mouth, 0.3 * e.k); every(p, e, 0.9, () => { if (e.u < 0.7) p.effects.huff(p.M(_a), p.sm, true); }); } },

  far: { run: (p, e) => {
    p.hand(p.main, p.H(0.38, 0.5, 0.95, _a), e.k);
    p.g.headY += 24 * p.sm * -1 * e.k; p.g.headX += -7 * e.k; p.g.yaw += -8 * p.sm * e.k;
  } },
  blink: { run: (p, e) => { p.g.eyes = Math.max(p.g.eyes, smoothstep(0.2, 0.75, Math.sin(e.t * 4.2)) * e.k); p.g.headY += 12 * p.sm * -1 * e.k; } },
  leanBack: { mood: 'calm', run: (p, e) => lean(p, e, -6, -3) },
  drop: { mood: 'calm', run: (p, e) => { lean(p, e, -5, 2); p.g.squash += (-0.03 + Math.sin(e.t * 1.2) * 0.015) * e.k; p.g.shrug += -0.35 * e.k; p.g.eyes = Math.max(p.g.eyes, 0.5 * e.k); } },
  sleepy: { mood: 'rest', run: (p, e) => { lean(p, e, -5, 2); p.g.squash += Math.sin(e.t * 1.1) * 0.03 * e.k; p.g.eyes = Math.max(p.g.eyes, e.k); } },

  washWet: { hands: true, run: (p, e) => {
    const h = blended(p);
    cup(p, h.reach, e.t, e.k);
    h.apply();
    suds(p, 0);
    pour(p, flow(e, 0.45));
    p.g.headX += 8 * e.k;
  } },
  washSoap: { hands: true, run: (p, e) => {
    const held = smoothstep(1.35, 2.1, e.t);                    // it comes once the water is gone
    const h = blended(p);
    cup(p, h.reach, e.t, e.k * (1 - held), 1.6);
    palms(p, h.reach, e.t, e.k * held, 0.35);
    h.apply();
    soapBar(p, e.t, { show: (e.t - 0.65) / 0.35, held, gone: e.out ? 1 - e.k : 0 });
    suds(p, 0.4 * Math.max(smoothstep(2.0, 3.8, e.t), smoothstep(0.6, 1, e.u)), held * 0.6 * e.k);
    drip(p, 5 * (1 - smoothstep(0.4, 2, e.t)));
    p.g.headX += 8 * e.k; p.g.headY += 7 * -p.sm * (1 - held) * e.k;
  } },
  washPalms: { hands: true, run: (p, e) => scrub(p, e, 0.4, 0.62, (reach) => palms(p, reach, e.t, e.k)) },
  washBacks: { hands: true, run: (p, e) => scrub(p, e, 0.62, 0.76, eachHand(p, e, backs)) },
  washBetween: { hands: true, run: (p, e) => scrub(p, e, 0.76, 0.86, (reach) => laced(p, reach, e.t, e.k)) },
  washThumbs: { hands: true, run: (p, e) => scrub(p, e, 0.86, 0.94, eachHand(p, e, thumbs)) },
  washNails: { hands: true, run: (p, e) => scrub(p, e, 0.94, 1, eachHand(p, e, nails)) },
  washRinse: { hands: true, run: (p, e) => {
    const left = e.out ? 0 : 1 - smoothstep(0.12, 0.72, e.u);
    const h = blended(p);
    cup(p, h.reach, e.t, e.k, 4.2);
    h.apply();
    suds(p, left);
    pour(p, { ...flow(e, 0.45), white: 0.85 * left });
    p.g.headX += 8 * e.k;
  } },
  washDry: { hands: true, run: (p, e) => {
    const gone = smoothstep(0.8, 0.88, e.u); const first = firstHand(e.u / 0.8);
    const h = blended(p);
    cup(p, h.reach, e.t, e.k * (1 - smoothstep(1.3, 1.9, e.t)), 1.2);
    const rubbing = e.k * smoothstep(1.3, 1.9, e.t) * (1 - gone);
    rubDry(p, h.reach, p.off, e.t, rubbing * first);
    rubDry(p, h.reach, p.main, e.t, rubbing * (1 - first));
    admire(p, h.reach, e.t * 0.6, e.k * gone);
    h.apply();
    drip(p, 9 * (1 - smoothstep(0.3, 1.3, e.t)));
    towel(p, e.t, { come: (e.t - 0.65) / 1.1, gone: smoothstep(0.8, 0.9, e.u), first });
    p.g.headX += 8 * e.k * (1 - gone); p.g.eyes = Math.max(p.g.eyes, smoothstep(0.87, 0.9, e.u) * (1 - smoothstep(0.95, 0.98, e.u)) * e.k);
    if (e.u > 0.87 && !e.shone) { e.shone = true; if (!p.character.reducedMotion) gleam(p, 3); if (p.sound) p.sound.play(GLEAM); }
  } },
  brush: { run: (p, e) => {
    const b = p.prop('brush', 'toothbrush'); const A = p.A; const k = e.k; const s = Math.sin(e.t * 9);
    const aim = _a.copy(A.right).multiplyScalar(-p.sm).addScaledVector(UP, 0.18).addScaledVector(A.fwd, -0.12).normalize();
    const tip = p.M(_b).addScaledVector(A.fwd, A.r * 0.14).addScaledVector(A.right, s * A.r * 0.2 * p.sm);
    const grip = p.gripFor(b, tip, aim, _c);
    grip.lerpVectors(p.C(0.95, -0.4, 1.25, _d), grip, k);
    p.place(b, p.hand(p.main, grip, k), aim, k, smoothstep(0.8, 3, e.t));
    const g = p.g;
    g.mouth = Math.max(g.mouth, 0.55 * k); g.headZ += Math.sin(e.t * 1.1) * 7 * k; g.headX += -4 * k; g.squash += s * 0.006 * k;
    every(p, e, 1.3, () => p.puff(p.M(_a), 2, 0.05));
  } },
  splash: { run: (p, e) => { face(p, e, 7); every(p, e, 0.55, () => p.drops(p.A.head, 4)); } },
  cleanse: { run: (p, e) => { face(p, e, 4.5); every(p, e, 0.9, () => p.puff(p.H(Math.random() - 0.5, -0.2, 1.05, _a), 2, 0.05)); } },
  towel: { run: (p, e) => {
    const pos = p.hand(p.main, p.H(Math.sin(e.t * 3.5) * 0.3, -0.05 + Math.cos(e.t * 3.5) * 0.12, 1.02, _a), e.k);
    p.place(p.prop('towel', 'towel'), pos, UP, e.k, 1, 1.15);
    p.g.eyes = Math.max(p.g.eyes, e.k); p.g.headX += 3 * e.k;
  } },
  pump: { hands: true, run: (p, e) => {
    const away = smoothstep(2.9, 3.6, e.t);                     // the bottle goes, the rubbing starts
    const h = blended(p);
    pump(p, h.reach, e.t - 0.6, e.k * (1 - away));
    rubPalms(p, h.reach, e.t, e.k * away, 1 - 0.2 * e.u);
    h.apply();
    p.g.headX += 8 * e.k;
  } },
  creamBacks: { hands: true, run: (p, e) => {
    const start = smoothstep(2.6, 3.2, e.t);                    // palms first, then the backs
    const turn = clamp(0.5 + 2 * Math.sin((Math.PI * (e.t - 2.9)) / 3.4), 0, 1);
    const amount = 0.9 - 0.45 * e.u;
    const h = blended(p);
    rubPalms(p, h.reach, e.t, e.k * (1 - start), amount);
    stroke(p, h.reach, p.off, e.t, e.k * start * turn, amount);
    stroke(p, h.reach, p.main, e.t, e.k * start * (1 - turn), amount);
    h.apply();
    p.g.headX += 9 * e.k;
  } },
  creamFingers: { hands: true, run: (p, e) => {
    const turn = clamp(0.5 + 2 * Math.sin((Math.PI * e.t) / 3.2), 0, 1);
    const amount = 0.95 - 0.9 * e.u;
    const h = blended(p);
    fingers(p, h.reach, p.off, e.t, e.k * turn, amount);
    fingers(p, h.reach, p.main, e.t, e.k * (1 - turn), amount);
    h.apply();
    p.g.headX += 9 * e.k;
    every(p, e, 3, () => { if (e.u > 0.75) shine(p, 3); });
  } },
  march: { run: (p, e) => { p.g.march = Math.max(p.g.march, e.k); p.g.marchPhase = e.t * 6; } }
};
/** Props the poses use, by routine. */
export const GUIDE_PROPS = { hands: ['soap', 'stream', 'droplets', 'bubbles', 'foam', 'papertowel'], brush: ['toothbrush'], washface: ['towel'], lotion: ['bottle', 'cream'] };
const KEYS = ['headX', 'headY', 'headZ', 'spineX', 'spineZ', 'pitch', 'lean', 'yaw', 'y', 'squash', 'march', 'armsUp', 'armsWide', 'eyes', 'mouth', 'blush', 'lunge', 'handsHips', 'handsBack', 'shrug', 'shoulderBack'];

export class GuidePlayer extends ActivityPlayer {
  constructor(deps) { super(deps); this.held = []; }

  setCharacter(character) {
    super.setCharacter(character);
    this.body = character.poseTier === 'body';
    this.wideReach = character.kind === 'pip';
    this.held = [];
    if (character.setPosing) character.setPosing(true);
    for (const k of KEYS) this.g[k] = 0;
    this.state = {};
    this.current = { script: { d: Infinity, steady: true, run: (_p, t) => this.runHeld(t) }, t: 0, speed: 1, loud: 1, marks: [], beats: [], beat: 0,
      props: new Map(), fired: new Set(), resolve: () => {} };
  }

  /** Builds the props of a routine ahead of time, so the first use does not stall a frame. */
  warmProps3d(names, on) {
    if (on) { this.unwarm(); for (const n of names) this.warmProps.push(this.spawn(n)); }
    for (const obj of this.warmProps || []) obj.visible = on;
  }

  /** Eases into a pose. The same pose again just goes on, so a movement never restarts between two steps. */
  hold(name) {
    // a pose that needs hands is not faked on a character without them: it stands, and the text guides
    if (POSES[name]?.hands && this.character.activityTier !== 'hands') name = 'tall';
    const top = this.held[this.held.length - 1];
    const pose = POSES[name] || POSES.tall;
    if (top && top.pose === pose && !/^breathe/.test(name)) return;
    this.held.push({ name, pose, t: 0, u: 0, k: 0, from: 0, n: 0, beat: 0 });
    const ch = this.character;
    ch.setMood(pose.mood || 'content');
    ch.turnTo((pose.turn || 0) * TURN * DEG + (pose.turn ? 0 : ch.standTurn || 0), 0.8);
  }
  /** How far through the step we are, 0..1. */
  progress(u) { const top = this.held[this.held.length - 1]; if (top) top.u = clamp(u, 0, 1); }

  runHeld(t) {
    const dt = clamp(t - (this.lastT || 0), 0, 0.1); this.lastT = t;
    const last = this.held.length - 1;
    this.sumL = 0; this.sumR = 0;
    // the newest pose gains exactly what the older ones lose
    const top = this.held[last];
    if (top) top.from = clamp(top.from + dt / EASE_S, 0, 1);
    let left = 1;
    for (let i = last; i >= 0; i--) {
      const e = this.held[i]; e.out = i < last;
      e.k = left * ease.inOutSine(i === 0 && last === 0 ? Math.max(e.from, 0) : e.from);
      left -= e.k;
      e.t += this.character.reducedMotion ? dt * 0.45 : dt;       // reduced motion: the same poses, moving slowly
    }
    this.held = this.held.filter((e, i) => i === this.held.length - 1 || e.k > 0.002);
    for (const e of this.held) { e.pose.run(this, e); this.steadySound(e); }
  }

  steadySound(e) {
    const s = STEADY_SOUNDS[e.name];
    if (!s || !this.sound) return;
    const at = e.beat * s.every + 0.4;
    if (at - e.t > (this.character.horizon || 0)) return;
    // a sound that goes on for a minute settles into the background
    if (e.k > 0.5 && !(e.u > s.until)) this.sound.play(s.voices(e.beat), { k: 1 - 0.6 * smoothstep(3, 9, e.t), at: this.sound.sync(at - e.t) });
    e.beat += 1;
  }

  /** Several poses may want the same hand while one fades into the other: it goes to the weighted middle. */
  hand(side, target, w) {
    if (!this.A.hands) return target;
    const r = side === 'l' ? this.reachL : this.reachR; const sum = side === 'l' ? 'sumL' : 'sumR';
    const pos = this.character.clampReach(side, target, _d.clone());
    this[sum] += w;
    if (this[sum] > 1e-4) r.pos.lerp(pos, w / this[sum]);
    r.w = clamp(this[sum], 0, 1);                       // two halves of a cross-fade make a whole: the hands never sag between steps
    return target.copy(pos);
  }
}
