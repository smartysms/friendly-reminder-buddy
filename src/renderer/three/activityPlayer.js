// Plays the "doing it" animation of an activity, its little reward flourish and the consequence cartoon
// after a No, on any character. Everything is authored once, relative to the head, mouth and chest of
// whoever is on stage: characters with arms reach for the prop (two-bone IK, clamped to what the arm
// can do), the others get props that float to the same places while the body leans, bobs and squashes.
import * as THREE from 'three';
import { makeProp, PROP_NAMES } from './props.js';
import { blended, pump, rubPalms, stroke, admire, shine } from './lotion.js';
import { cup, palms, backs, rubDry, suds, soapBar, pour, drip, towel, gleam, FALL } from './handwash.js';
import { clamp, lerp, smoothstep, ease } from '../common/util.js';
import { themeFor, GULPS, PILL_DRINK_AT, WASH } from '../overlay/soundbank.js';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
/** 0 before a, 1 between b and c, 0 after d. */
const win = (t, a, b, c, d) => smoothstep(a, b, t) * (1 - smoothstep(c, d, t));
/** One smooth bump of length `len` starting at `at`. */
const bump = (t, at, len) => { const k = (t - at) / len; return k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0; };

const _a = new THREE.Vector3(); const _b = new THREE.Vector3(); const _c = new THREE.Vector3(); const _d = new THREE.Vector3();
const _x = new THREE.Vector3(); const _z = new THREE.Vector3(); const _m = new THREE.Matrix4();

/** Consequence cartoons: do they stand on the ground or hover, and how big (in prop units). */
const ASIDE = {
  plant: { ground: true, size: 1.25 }, cactus: { ground: true, size: 1.2 }, plateEmpty: { ground: true, size: 1.15, lift: 0.06 },
  toothSad: { size: 1.2 }, eyeTired: { size: 1.15 }, sun: { size: 1.2, high: true }, clock: { size: 1.1 }, knot: { size: 1.15 },
  cloudGrey: { size: 1.25, high: true }, germ: { size: 1.1 }, moon: { size: 1.2, high: true }
};

// ---- the "doing it" scripts --------------------------------------------------------------------
// Each gets the player `p` (helpers and anchors for this frame) and the time `t` in seconds.

function drink(p, t, t0 = 0, side = p.main, key = 'glass') {
  t -= t0;
  const up = win(t, 0.1, 0.7, 2.2, 2.75);
  const sip = win(t, 0.75, 1.1, 1.9, 2.2);
  const glass = p.prop(key, 'glass');
  const aim = _a.copy(UP).addScaledVector(p.A.fwd, -1.15 * sip).normalize();
  const tip = p.M(_b).addScaledVector(p.A.fwd, p.A.r * 0.1);
  const grip = p.gripFor(glass, tip, aim, _c);
  const rest = p.C(side === p.main ? 0.95 : -0.95, -0.4, 1.25, _d);
  grip.lerpVectors(rest, grip, up);
  const pos = p.hand(side, grip, win(t, 0, 0.3, 2.65, 3.1));
  p.place(glass, pos, aim, win(t, 0, 0.22, 2.8, 3.1), 1 - 0.75 * smoothstep(0.95, 1.95, t));
  const g = p.g;
  g.headX += -12 * sip; g.eyes = Math.max(g.eyes, sip); g.mouth = Math.max(g.mouth, 0.35 * sip);
  // each swallow shows: the body gives a little and the head bobs, just as the gulp is heard
  for (const at of GULPS) { const k = bump(t, at - 0.02, 0.24); g.squash -= 0.045 * k; g.headX += 5 * k; g.y -= 0.006 * k; }
  g.mouth = Math.max(g.mouth, bump(t, 2.3, 0.55) * 0.75);                 // "aah"
  p.once(`${key}-aah`, t, 2.35, () => p.effects.sparkles(p.M(_a), 3));
}

/** Drinking while red hot: each gulp lands with a hiss, steam rolls off and the body sags as the heat leaves. */
function quench(p, t) {
  drink(p, t);
  const cool = win(t, 1.15, 1.7, 3.1, 3.7);
  p.g.squash += -0.03 * cool; p.g.headX += 5 * win(t, 2.7, 3.0, 3.4, 3.7);
  p.g.eyes = Math.max(p.g.eyes, win(t, 2.7, 2.95, 3.4, 3.7) * 0.8);
}

function pill(p, t, name) {
  const item = p.prop('pill', name);
  const up = win(t, 0.1, 0.65, 0.95, 1.2);
  const tip = p.M(_b).addScaledVector(p.A.fwd, p.A.r * 0.18);
  const rest = p.C(0.95, 0.1, 1.3, _d);
  const grip = _c.lerpVectors(rest, tip, up);
  const pos = p.hand(p.main, grip, win(t, 0, 0.3, 1.0, 1.35));
  p.place(item, pos, UP, win(t, 0, 0.2, 0.82, 0.95), 1, 0.8);
  p.g.mouth = Math.max(p.g.mouth, win(t, 0.5, 0.75, 0.9, 1.05) * 0.8);
  drink(p, t, PILL_DRINK_AT, p.off, 'glass');
  const nod = bump(t, 4.0, 0.55);
  p.g.headX += 10 * nod; p.g.blush = Math.max(p.g.blush, win(t, 3.6, 3.9, 4.6, 4.8) * 0.6);
}

function brush(p, t) {
  const b = p.prop('brush', 'toothbrush');
  const up = win(t, 0.1, 0.65, 2.95, 3.45);
  const go = win(t, 0.7, 0.9, 2.75, 2.95);
  const aim = _a.copy(p.A.right).multiplyScalar(-p.sm).addScaledVector(UP, 0.18).addScaledVector(p.A.fwd, -0.12).normalize();
  const tip = p.M(_b).addScaledVector(p.A.fwd, p.A.r * 0.14).addScaledVector(p.A.right, Math.sin(t * 15) * p.A.r * 0.2 * go * p.sm);
  const grip = p.gripFor(b, tip, aim, _c);
  const rest = p.C(0.95, -0.4, 1.25, _d);
  grip.lerpVectors(rest, grip, up);
  const pos = p.hand(p.main, grip, win(t, 0, 0.3, 3.0, 3.5));
  p.place(b, pos, _a.lerp(UP, 1 - up).normalize(), win(t, 0, 0.22, 3.2, 3.5), smoothstep(0.8, 2.4, t));
  const g = p.g;
  g.mouth = Math.max(g.mouth, 0.55 * go); g.headZ += Math.sin(t * 3.2) * 5 * go; g.headX += -4 * go;
  g.squash += Math.sin(t * 15) * 0.006 * go;
  for (const at of [1.2, 1.7, 2.2, 2.6]) p.once(`foam${at}`, t, at, () => p.puff(p.M(_a), 2, 0.05));
  g.mouth = Math.max(g.mouth, bump(t, 3.05, 0.5) * 0.9); g.blush = Math.max(g.blush, win(t, 3.0, 3.2, 3.7, 3.9));
  p.once('ting', t, 3.1, () => { p.effects.sparkles(p.M(_a), 4); });
}

function washFace(p, t) {
  const splash = win(t, 0.15, 0.6, 1.45, 1.7);
  const rub = Math.sin(t * 9) * 0.28 * splash;
  for (const s of [1, -1]) {
    const tgt = p.H(0.5 * s, -0.12 + rub * s, 0.98, _a);
    tgt.lerpVectors(p.C(0.8 * s, -0.5, 1.1, _b), tgt, splash);
    p.hand(s > 0 ? p.main : p.off, tgt, s > 0 ? Math.max(splash, win(t, 1.6, 1.9, 3.05, 3.45)) : splash);
  }
  for (const at of [0.55, 0.9, 1.25]) p.once(`drop${at}`, t, at, () => p.drops(p.A.head, 4));
  const towel = p.prop('towel', 'towel');
  const pat = win(t, 1.75, 2.05, 2.95, 3.25);
  const face = p.H(Math.sin(t * 5.5) * 0.3, -0.05 + Math.cos(t * 5.5) * 0.12, 1.02, _a);
  face.lerpVectors(p.C(0.9, -0.3, 1.2, _b), face, pat);
  const pos = p.hand(p.main, face, win(t, 1.6, 1.9, 3.1, 3.5));
  p.place(towel, pos, UP, win(t, 1.6, 1.85, 3.15, 3.45), 1, 1.15);
  const g = p.g;
  g.eyes = Math.max(g.eyes, win(t, 0.3, 0.5, 2.95, 3.15)); g.headX += 6 * splash + 3 * pat;
  g.blush = Math.max(g.blush, win(t, 3.1, 3.3, 3.8, 4.0)); g.mouth = Math.max(g.mouth, bump(t, 3.2, 0.5) * 0.6);
  p.once('fresh', t, 3.25, () => { p.effects.sparkles(p.A.head, 6); });
}

function lotion(p, t) {
  const pumping = win(t, 0.02, 0.55, 1.5, 1.8);
  const palms = win(t, 1.5, 1.8, 2.45, 2.75);
  const offBack = win(t, 2.45, 2.75, 3.25, 3.55);
  const mainBack = win(t, 3.25, 3.55, 4.05, 4.4);
  const look = win(t, 4.05, 4.45, 4.8, 5.2);
  const h = blended(p);
  pump(p, h.reach, t, pumping);
  rubPalms(p, h.reach, t, palms, 1 - 0.3 * smoothstep(1.9, 2.6, t));
  stroke(p, h.reach, p.off, t, offBack, 1 - 0.8 * smoothstep(2.8, 3.4, t));
  stroke(p, h.reach, p.main, t, mainBack, 1 - 0.8 * smoothstep(3.6, 4.2, t));
  admire(p, h.reach, t, look);
  h.apply();
  const g = p.g;
  g.headX += 9 * Math.max(pumping, palms, offBack, mainBack);
  g.eyes = Math.max(g.eyes, win(t, 4.45, 4.6, 4.95, 5.15));
  g.blush = Math.max(g.blush, look); g.mouth = Math.max(g.mouth, bump(t, 4.4, 0.6) * 0.5);
  p.once('soft', t, 4.4, () => shine(p, 4));
}

function sunscreen(p, t) {
  const tube = p.prop('tube', 'tube');
  const hold = win(t, 0.1, 0.45, 1.0, 1.3);
  const squeeze = bump(t, 0.5, 0.45);
  const tpos = p.hand(p.off, p.C(-0.6, 0.25, 1.4, _a), hold);
  p.place(tube, tpos, _b.copy(UP).addScaledVector(p.A.right, 0.5 * p.sm).normalize(), win(t, 0.05, 0.3, 1.05, 1.3), squeeze);
  // dab the nose and both cheeks, then rub it in
  const spots = [[0, -0.1, 1.06, 1.3], [0.42, -0.2, 0.96, 1.8], [-0.42, -0.2, 0.96, 2.3]];
  const tgt = p.C(0.2, 0.35, 1.45, _c);
  let w = hold;
  for (const [x, y, z, at] of spots) {
    const k = win(t, at - 0.28, at, at + 0.12, at + 0.4);
    if (k > 0.001) { tgt.lerp(p.H(x, y, z, _d), k); w = Math.max(w, k); }
    p.once(`dab${at}`, t, at, () => p.dab(x, y, z));
  }
  const rub = win(t, 2.7, 2.9, 3.3, 3.6);
  if (rub > 0.001) { tgt.lerp(p.H(Math.sin(t * 9) * 0.35, -0.15 + Math.cos(t * 9) * 0.1, 1.0, _d), rub); w = Math.max(w, rub); }
  p.hand(p.main, tgt, w);
  const g = p.g;
  g.eyes = Math.max(g.eyes, Math.max(bump(t, 1.2, 0.3), bump(t, 1.7, 0.3), bump(t, 2.2, 0.3), rub * 0.8));
  g.blush = Math.max(g.blush, win(t, 3.3, 3.5, 3.9, 4.1));
  p.once('sun', t, 3.4, () => { p.effects.sparkles(p.A.head, 6); });
}

function eyeDrops(p, t) {
  const d = p.prop('dropper', 'dropper');
  const back = win(t, 0.2, 0.7, 2.65, 3.1);
  const second = smoothstep(1.55, 1.9, t);
  const eyeX = lerp(0.36, -0.36, second);
  const tip = p.H(eyeX, 0.62, 0.72, _b);
  const aim = _a.copy(DOWN).addScaledVector(p.A.fwd, -0.25).normalize();
  const grip = p.gripFor(d, tip, aim, _c);
  grip.lerpVectors(p.C(0.9, -0.2, 1.2, _d), grip, back);
  const pos = p.hand(p.main, grip, win(t, 0, 0.35, 2.75, 3.2));
  const form = Math.max(win(t, 0.8, 1.15, 1.2, 1.25), win(t, 1.95, 2.3, 2.35, 2.4));
  p.place(d, pos, _a.lerp(UP, 1 - back).normalize(), win(t, 0, 0.22, 2.9, 3.2), form);
  for (const at of [1.22, 2.37]) p.once(`drop${at}`, t, at, () => p.fall(tip, p.A.r * 0.5));
  const g = p.g;
  g.headX += -20 * back; g.pitch += -3 * back;
  g.eyes = Math.max(g.eyes, Math.max(bump(t, 1.35, 0.22), bump(t, 2.5, 0.22), bump(t, 2.85, 0.2), bump(t, 3.15, 0.2)));
}

function eat(p, t, variant) {
  const bowl = p.prop('bowl', 'bowl', { variant });
  const hold = win(t, 0.1, 0.5, 3.25, 3.6);
  const bpos = p.hand(p.off, p.C(-0.45, -0.15, 1.5, _a), hold);
  const bites = [0.45, 1.85];
  let eaten = 0;
  for (const at of bites) eaten += smoothstep(at + 0.85, at + 1.0, t);
  p.place(bowl, bpos, UP, win(t, 0.05, 0.3, 3.3, 3.6), 1 - eaten * 0.33, 1.05);
  const spoon = p.prop('spoon', 'spoon');
  const rimTop = _b.copy(bpos).addScaledVector(UP, p.len(bowl) * 0.3);
  const grip = p.C(0.75, 0.35, 1.5, _c);
  const tip = _d.copy(rimTop);
  let w = hold; let load = 0; let chew = 0; let open = 0;
  for (const at of bites) {
    const toMouth = win(t, at + 0.3, at + 0.75, at + 0.95, at + 1.3);
    if (toMouth > 0.001) tip.lerp(p.M(_x).addScaledVector(p.A.fwd, p.A.r * 0.12), toMouth);
    load = Math.max(load, win(t, at + 0.15, at + 0.25, at + 0.85, at + 0.9));
    open = Math.max(open, win(t, at + 0.55, at + 0.75, at + 0.9, at + 1.0));
    chew = Math.max(chew, win(t, at + 0.95, at + 1.05, at + 1.45, at + 1.6));
    w = Math.max(w, toMouth);
  }
  const aim = _a.subVectors(tip, grip);
  const far = aim.length(); aim.normalize();
  const g2 = p.gripFor(spoon, tip, aim, _x);
  if (far < p.len(spoon)) g2.copy(grip);
  const pos = p.hand(p.main, g2, w);
  p.place(spoon, pos, aim, win(t, 0.1, 0.35, 3.25, 3.55), load);
  const g = p.g;
  g.mouth = Math.max(g.mouth, open * 0.85); g.squash += Math.sin(t * 16) * 0.012 * chew; g.blush = Math.max(g.blush, chew * 0.8);
  g.headX += 5 * hold - 4 * open; g.headZ += Math.sin(t * 16) * 2 * chew;
  p.once('yum', t, 3.3, () => p.effects.hearts(p.A.head, 2));
}

function stretch(p, t) {
  const up = win(t, 0.2, 0.9, 2.8, 3.3);
  const g = p.g;
  g.armsUp = up; g.y += 0.018 * up; g.squash += 0.07 * up; g.headX += -7 * up;
  g.lean += Math.sin((t - 1.0) * 2.6) * 9 * win(t, 1.0, 1.3, 2.5, 2.8);
  g.eyes = Math.max(g.eyes, up * 0.9);
  if (!p.A.hands) g.y += 0.03 * up;
  p.once('ahh', t, 3.0, () => { p.effects.huff(p.M(_a), p.sm, true); });
}

function posture(p, t) {
  const slump = win(t, 0.1, 0.5, 1.1, 1.45);
  const tall = win(t, 1.4, 1.75, 2.55, 2.95);
  const g = p.g;
  g.pitch += 11 * slump - 4 * tall; g.headX += 15 * slump - 5 * tall; g.squash += -0.07 * slump + 0.06 * tall; g.y += 0.012 * tall;
  g.eyes = Math.max(g.eyes, slump * 0.5); g.blush = Math.max(g.blush, tall * 0.5);
  p.once('tall', t, 1.75, () => { p.effects.sparkles(p.A.head, 5); });
}

function march(p, t) {
  const k = win(t, 0.1, 0.45, 2.8, 3.2);
  const g = p.g;
  g.march = k; g.marchPhase = t * 8.6; g.headZ += Math.sin(t * 8.6) * 3 * k; g.yaw += Math.sin(t * 4.3) * 5 * k;
  // a foot comes down every half turn of the march
  const ch = p.character; const lag = ch.footLag || 0;
  const n = (p.state.step || 0) + 1;
  const wait = (n * Math.PI) / 8.6 + lag - t;
  if (wait <= ch.horizon) { p.state.step = n; if (k > 0.3 && !ch.reducedMotion) p.sounds({ name: 'footstep', style: 'normal', side: n % 2 ? 'L' : 'R', in: wait }); }
}

function breathe(p, t) {
  const inn = win(t, 0.3, 1.5, 1.7, 2.0);
  const out = win(t, 1.9, 2.3, 3.1, 3.5);
  const g = p.g;
  g.squash += 0.075 * inn - 0.035 * out; g.headX += -8 * inn + 4 * out; g.y += 0.012 * inn; g.eyes = Math.max(g.eyes, win(t, 0.2, 0.5, 3.2, 3.5));
  for (const s of [1, -1]) {
    const tgt = p.C(0.85 * s, -0.3 + 0.9 * inn, 1.25, _a);
    p.hand(s > 0 ? p.main : p.off, tgt, Math.max(inn, out) * 0.9);
  }
  for (const at of [2.05, 2.5]) p.once(`puff${at}`, t, at, () => p.effects.huff(p.M(_a), p.sm, true));
}

/** Soap out of the air, foam, water out of the air, a paper towel, clean. Times are shared with the sounds. */
function washHands(p, t) {
  const W = WASH;
  if (p.character.reducedMotion) {                          // the hands stay down, so nothing is poured over them: just the soap
    p.place(p.prop('soap', 'soap'), p.C(0, 0.05, 1.7, _b), UP, win(t, 0.15, 0.6, W.end - 0.7, W.end - 0.2), 0.6, 0.9);
    return;
  }
  const wait = win(t, 0, W.lather - 0.26, W.lather - 0.25, W.lather + 0.05);
  const palm = win(t, W.lather - 0.25, W.lather + 0.05, W.backs - 0.15, W.backs + 0.15);
  const back = win(t, W.backs - 0.15, W.backs + 0.15, W.pour, W.hit);
  const rinse = win(t, W.pour, W.hit, W.towel, W.wipe - 0.05);
  const dry = win(t, W.towel, W.wipe - 0.05, W.clean - 0.45, W.clean - 0.05);
  const look = win(t, W.clean - 0.45, W.clean - 0.05, W.end - 0.6, W.end);
  const h = blended(p);
  cup(p, h.reach, t, wait, 1.6);
  palms(p, h.reach, t, palm, 0.35 * (1 - smoothstep(W.backs - 0.45, W.backs - 0.2, t)));
  backs(p, h.reach, p.off, t, back);
  cup(p, h.reach, t, rinse, 5);
  rubDry(p, h.reach, p.off, t, dry);
  admire(p, h.reach, t, look);
  h.apply();
  soapBar(p, t, { show: (t - W.soap) / 0.3, held: smoothstep(W.lather - 0.5, W.lather + 0.12, t), gone: smoothstep(W.backs - 0.45, W.backs + 0.4, t) });
  const left = 1 - smoothstep(W.hit, W.dry - 0.1, t);
  suds(p, 0.95 * smoothstep(W.lather, W.pour - 0.3, t) * left, Math.max(palm, back));
  pour(p, { blob: win(t, W.pour - 0.4, W.pour, W.dry, W.dry + 0.25), head: clamp((t - W.pour) / FALL, 0, 1.6), tail: clamp((t - W.dry) / FALL, 0, 1.6), white: left });
  drip(p, 14 * win(t, W.dry, W.dry + 0.2, W.towel, W.wipe));
  towel(p, t, { come: (t - W.dry - 0.22) / (W.wipe - W.dry - 0.1), gone: clamp((t - W.clean + 0.5) / 0.65, 0, 1) });
  const g = p.g;
  g.headX += 9 * Math.max(palm, back, rinse, dry); g.headY += 8 * -p.sm * wait;
  g.eyes = Math.max(g.eyes, win(t, W.clean, W.clean + 0.12, W.end - 0.5, W.end - 0.3)); g.blush = Math.max(g.blush, look); g.mouth = Math.max(g.mouth, bump(t, W.clean, 0.6) * 0.5);
  p.once('clean', t, W.clean, () => gleam(p, 3));
}

function windDown(p, t) {
  const moon = p.prop('moon', 'moon');
  p.place(moon, p.H(1.15, 1.75 + Math.sin(t * 1.6) * 0.06, -0.1, _a), UP, win(t, 0.1, 0.5, 3.3, 3.7), 1, 1.25);
  const yawn = win(t, 0.8, 1.35, 2.1, 2.6);
  p.hand(p.main, p.M(_b).addScaledVector(p.A.fwd, p.A.r * 0.2), yawn);
  const droop = win(t, 2.7, 3.1, 3.5, 3.8);
  const g = p.g;
  g.mouth = Math.max(g.mouth, yawn); g.eyes = Math.max(g.eyes, Math.max(yawn, droop)); g.headX += -12 * yawn + 12 * droop; g.squash += 0.04 * yawn - 0.03 * droop;
  p.once('stars', t, 0.5, () => p.effects.sparkles(p.H(1.15, 1.8, 0, _c), 4));
}

function lookFar(p, t) {
  const look = win(t, 0.2, 0.7, 2.1, 2.5);
  p.hand(p.main, p.H(0.38, 0.5, 0.95, _a), look);
  const g = p.g;
  g.headY += 26 * p.sm * look * -1; g.headX += -7 * look; g.yaw += -8 * p.sm * look; g.pitch += -2 * look;
  g.eyes = Math.max(g.eyes, Math.max(bump(t, 2.5, 0.45), bump(t, 2.95, 0.3))); g.blush = Math.max(g.blush, win(t, 2.6, 2.8, 3.2, 3.4) * 0.6);
}

function relax(p, t) {
  const k = win(t, 0.2, 0.9, 2.9, 3.4);
  const g = p.g;
  g.pitch += -7 * k; g.headX += -4 * k; g.squash += -0.02 * k + Math.sin(t * 1.9) * 0.03 * k; g.eyes = Math.max(g.eyes, k); g.blush = Math.max(g.blush, k * 0.5);
  p.once('sigh', t, 1.6, () => p.effects.huff(p.M(_a), p.sm, true));
}

const SCRIPTS = {
  water: { d: 3.2, run: (p, t) => drink(p, t) },
  quench: { d: 3.7, run: quench },
  medicine: { d: 4.8, run: (p, t) => pill(p, t, 'capsule') },
  vitamins: { d: 4.8, run: (p, t) => pill(p, t, 'tablet') },
  brush: { d: 3.9, run: brush },
  washface: { d: 4.0, run: washFace },
  lotion: { d: 5.2, run: lotion, hands: true },   // makes no sense without hands: skipped, not faked
  sunscreen: { d: 4.1, run: sunscreen },
  eyedrops: { d: 3.4, run: eyeDrops },
  breakfast: { d: 3.7, run: (p, t) => eat(p, t, 'breakfast') },
  lunch: { d: 3.7, run: (p, t) => eat(p, t, 'lunch') },
  dinner: { d: 3.7, run: (p, t) => eat(p, t, 'dinner') },
  meal: { d: 3.7, run: (p, t) => eat(p, t, 'snack') },
  stretch: { d: 3.5, run: stretch },
  posture: { d: 3.1, run: posture },
  walk: { d: 3.3, run: march },
  breathe: { d: 3.7, run: breathe },
  hands: { d: WASH.end, run: washHands, hands: true },
  sleep: { d: 3.9, run: windDown },
  eyes: { d: 3.5, run: lookFar },
  rest: { d: 3.6, run: relax }
};

export const ACTIVITY_SECONDS = Object.fromEntries(Object.entries(SCRIPTS).map(([k, v]) => [k, v.d]));

const ALSO = { bowl: ['spoon'], bottle: ['cream'], soap: ['stream', 'droplets', 'bubbles', 'foam', 'papertowel'], capsule: ['glass'], tablet: ['glass'] };       // what a script uses next to the activity's own prop

export class ActivityPlayer {
  /** @param {{ stage: object, effects: object, sound?: object, character?: object }} deps */
  constructor({ stage, effects, sound = null, character = null }) {
    Object.assign(this, { stage, effects, sound, character });
    this.current = null;          // the "doing it" animation
    this.aside = null;            // the consequence cartoon or the reward flourish beside the character
    this.A = {};
    this.g = {};
    this.reachL = { pos: new THREE.Vector3(), w: 0 };
    this.reachR = { pos: new THREE.Vector3(), w: 0 };
    this.state = {};
    this.sm = 1; this.main = 'r'; this.off = 'l';
  }

  setCharacter(character) { this.stop(); this.character = character; }
  get busy() { return !!this.current; }

  // ---- public ----------------------------------------------------------------------------------

  /** False when this character cannot act the activity out in any way that makes sense. */
  can(activity) {
    const script = activity && SCRIPTS[activity.id];
    return !!script && (!script.hands || this.character?.activityTier === 'hands');
  }

  /**
   * Acts the activity out. Resolves true when it ran to the end, false when it was stopped or unknown.
   * `loud` (0..1) scales its sounds, so a demo that repeats can fall silent. `marks` are [seconds, fn] pairs
   * called on the clock of the animation.
   */
  perform(activity, { speed = 1, loud = 1, marks = [] } = {}) {
    this.stopPerform();
    const script = activity && SCRIPTS[activity.id];
    if (!this.character || !this.can(activity)) return Promise.resolve(false);
    return new Promise((resolve) => {
      this.current = { script, t: 0, speed, loud, marks: [...marks], beats: themeFor(activity.id).doing, beat: 0, props: new Map(), fired: new Set(), resolve };
      this.state = {};
    });
  }

  /** Shows the props of a visit for the hidden first frame (see Effects.warm), then keeps them, unseen, until the next. */
  warm(activity, on) {
    if (on) {
      this.unwarm();
      const { prop, variant, consequence } = activity || {};
      const names = new Set([prop, consequence, ...(ALSO[prop] || [])]);
      for (const name of names) if (PROP_NAMES.includes(name)) this.warmProps.push(this.spawn(name, name === prop ? { variant } : undefined));
    }
    for (const obj of this.warmProps) obj.visible = on;
  }
  unwarm() { for (const obj of this.warmProps || []) this.drop(obj); this.warmProps = []; }

  /**
   * The consequence cartoon beside the character. `level` 1..6 makes it more dramatic.
   * With `hold` it stays until stop() or cheerUp(); otherwise it leaves after a moment.
   */
  consequence(activity, level = 1, { hold = false } = {}) {
    this.stopAside();
    const name = activity && activity.consequence;
    if (!name || !this.character) return Promise.resolve(false);
    return new Promise((resolve) => {
      const obj = this.spawn(name);
      this.aside = { kind: 'consequence', obj, name, t: 0, d: hold ? Infinity : 2.9, level: clamp(level, 1, 6), spec: ASIDE[name] || {}, resolve, out: -1 };
      if (this.sound) this.sound.pop();
    });
  }

  /** A held consequence recovers (the plant perks up) and leaves. */
  cheerUp() {
    const a = this.aside;
    if (a && a.kind === 'consequence' && a.out < 0) { a.recover = a.t; a.d = a.t + 0.9; }
  }

  /** A small flourish with the activity's own prop when the answer is Yes. */
  reward(activity) {
    this.stopAside();
    if (!activity || !this.character) return Promise.resolve(false);
    const name = activity.prop && activity.prop !== 'none' ? activity.prop : null;
    return new Promise((resolve) => {
      const obj = name ? this.spawn(name, { variant: activity.variant }) : null;
      this.aside = { kind: 'reward', obj, name, t: 0, d: 1.5, spec: {}, resolve, out: -1 };
    });
  }

  /** Call once per frame, before character.update(dt). */
  update(dt) {
    const ch = this.character;
    if (!ch || (!this.current && !this.aside)) return;
    const A = ch.anchors(this.A);
    this.sm = ch.pointDir < 0 ? -1 : 1;                   // the working hand is the one away from the speech bubble
    this.main = this.sm > 0 ? 'r' : 'l'; this.off = this.sm > 0 ? 'l' : 'r';
    const cur = this.current;
    if (cur) {
      cur.t += dt * cur.speed;
      const g = this.g;
      for (const k of Object.keys(g)) g[k] = 0;
      g.eyes = 0; g.mouth = 0; g.blush = 0;
      this.reachL.w = 0; this.reachR.w = 0;
      for (const pr of cur.props.values()) pr.used = false;
      cur.script.run(this, cur.t);
      this.playBeats(cur);
      while (cur.marks.length && cur.t >= cur.marks[0][0]) cur.marks.shift()[1]();
      for (const pr of cur.props.values()) if (!pr.used) pr.obj.visible = false; else if (pr.obj.userData.update) pr.obj.userData.update(dt, cur.t);
      if (ch.reducedMotion && !cur.script.steady) { for (const k of ['headX', 'headY', 'headZ', 'pitch', 'lean', 'yaw', 'y', 'squash', 'march', 'armsUp']) g[k] = (g[k] || 0) * 0.3; }
      ch.gesture = g;
      ch.reach.l = A.hands && this.reachL.w > 0.002 ? this.reachL : null;
      ch.reach.r = A.hands && this.reachR.w > 0.002 ? this.reachR : null;
      if (cur.t >= cur.script.d) this.stopPerform(true);
    }
    const a = this.aside;
    if (a) { a.t += dt; this.updateAside(a, A, dt); }
  }

  /**
   * Sounds that fall due with the animation, sent ahead by the delay of the speakers. With reduced motion there
   * is little to follow, so only the first one plays.
   */
  playBeats(cur) {
    const ahead = this.character.horizon || 0;
    while (cur.beat < cur.beats.length && cur.beats[cur.beat][0] - cur.t <= ahead) {
      const [at, voices] = cur.beats[cur.beat];
      if (this.sound && (cur.beat === 0 || !this.character.reducedMotion)) this.sound.play(voices, { k: cur.loud, at: this.sound.sync(at - cur.t) });
      cur.beat += 1;
    }
  }
  sounds(e) { if (this.sound && this.current.loud > 0) this.sound.body(e); }

  stop() { this.stopPerform(false); this.stopAside(); }
  dispose() { this.stop(); this.unwarm(); }

  // ---- helpers the scripts use -------------------------------------------------------------------

  /** Head-relative point in head radii; x runs toward the working hand. */
  H(x, y, z, out) {
    const A = this.A;
    return out.copy(A.head).addScaledVector(A.right, x * this.sm * A.r).addScaledVector(UP, y * A.r).addScaledVector(A.fwd, z * A.r);
  }
  /** Chest-relative point in prop units; x runs toward the working hand. */
  C(x, y, z, out) {
    const A = this.A;
    return out.copy(A.chest).addScaledVector(A.right, x * this.sm * A.unit * 1.6).addScaledVector(UP, y * A.unit * 1.6).addScaledVector(A.fwd, z * A.unit * 1.6);
  }
  M(out) { return out.copy(this.A.mouth); }

  spawn(name, opts) {
    const obj = makeProp(name, opts);
    obj.visible = false;
    this.stage.scene.add(obj);
    return obj;
  }
  prop(key, name, opts) {
    const cur = this.current;
    let pr = cur.props.get(key);
    if (!pr) { pr = { obj: this.spawn(name, opts), used: false }; cur.props.set(key, pr); }
    pr.used = true;
    return pr;
  }
  /** Length from the grip to the working end, in world units at the current character's size. */
  len(pr) {
    const u = pr.obj.userData;
    const l = u.tip ? u.tip.position.length() : (u.length || 0.6) * 0.5;
    return l * this.A.unit * (pr.size || 1);
  }
  /** Where the grip has to be so that the working end lands on `tip` while the prop points along `aim`. */
  gripFor(pr, tip, aim, out) { return out.copy(tip).addScaledVector(aim, -this.len(pr)); }

  /** Sends a hand to a point (as far as the arm allows) and returns where it actually is. */
  hand(side, target, w) {
    const r = side === 'l' ? this.reachL : this.reachR;
    if (!this.A.hands) return target;
    const ch = this.character;
    ch.clampReach(side, target, r.pos);
    r.w = Math.max(r.w, clamp(ch.reducedMotion ? 0 : w, 0, 1));
    return w > 0.5 ? target.copy(r.pos) : target.lerp(r.pos, clamp(w * 2, 0, 1));
  }

  /** Puts a prop at `pos`, pointing along `aim`, with a pop-in factor and its level. */
  place(pr, pos, aim, show, level = 1, size = 1) {
    const o = pr.obj; const A = this.A;
    pr.size = size;
    if (show <= 0.005) { o.visible = false; return; }
    o.visible = true;
    o.position.copy(pos).addScaledVector(A.fwd, A.grip);
    _x.copy(aim).normalize();
    _z.copy(A.fwd).addScaledVector(_x, -A.fwd.dot(_x));
    if (_z.lengthSq() < 1e-6) _z.copy(UP).addScaledVector(_x, -UP.dot(_x));
    _z.normalize();
    _d.crossVectors(_x, _z);
    o.quaternion.setFromRotationMatrix(_m.makeBasis(_d, _x, _z));
    o.scale.setScalar(A.unit * size * ease.outBack(clamp(show, 0, 1)));
    if (o.userData.setLevel) o.userData.setLevel(clamp(level, 0, 1));
  }

  once(key, t, at, fn) {
    const cur = this.current;
    if (t >= at && !cur.fired.has(key)) { cur.fired.add(key); if (!this.character.reducedMotion) fn(); }
  }

  puff(origin, n = 2, size = 0.05) {
    this.effects.floaters(this.effects.tex.soft, origin, n, { spread: this.A.r * 0.5, rise: 0.22, size: Math.max(0.03, size * (this.A.unit / 0.12)), life: 1.0, spin: 0.2 });
  }
  drops(origin, n = 4) {
    this.effects.floaters(this.effects.tex.drop, origin, n, { spread: this.A.r * 0.9, rise: 0.16, size: 0.05, life: 0.8, color: 0xbfe2ff, spin: 0.1 });
  }
  /** A white dab that sits on the face for a moment (sunscreen). */
  dab(x, y, z) {
    const s = this.effects.sprite(this.effects.tex.soft, { color: 0xffffff, order: 25 });
    let t = 0;
    this.effects.add(s, (dt) => {
      t += dt;
      if (t > 1.6 || !this.current) return false;
      this.H(x, y, z + 0.06, s.position);
      s.scale.setScalar(this.A.r * 0.3 * ease.outBack(clamp(t / 0.15, 0, 1)));
      s.material.opacity = clamp((1.6 - t) / 0.5, 0, 1) * 0.95;
      return true;
    });
  }
  /** One drop falling a short way (eye drops). */
  fall(from, distance) {
    const s = this.effects.sprite(this.effects.tex.drop, { color: 0xcfe8ff, order: 26 });
    const start = from.clone(); let t = 0;
    this.effects.add(s, (dt) => {
      t += dt;
      if (t > 0.3) return false;
      s.position.copy(start); s.position.y -= distance * (t / 0.3) ** 2;
      s.scale.setScalar(0.045);
      return true;
    });
  }

  // ---- internals -------------------------------------------------------------------------------

  updateAside(a, A, dt) {
    const ch = this.character;
    if (a.t >= a.d && a.out < 0) a.out = a.t;
    const leaving = a.out >= 0 ? clamp((a.t - a.out) / 0.28, 0, 1) : 0;
    if (leaving >= 1) { this.stopAside(true); return; }
    const show = ease.outBack(clamp(a.t / 0.38, 0, 1)) * (1 - leaving);
    const o = a.obj;
    if (a.kind === 'reward') {
      const k = clamp(a.t / a.d, 0, 1);
      if (o) {
        o.visible = true;
        this.H(1.0, 1.55 + ease.outCubic(k) * 0.35, 0.2, o.position);
        o.rotation.set(0, ease.inOutCubic(clamp(k * 1.3, 0, 1)) * Math.PI * 2, Math.sin(a.t * 5) * 0.08);
        o.scale.setScalar(Math.max(A.unit, A.height * 0.13) * 1.15 * show);
        if (o.userData.update) o.userData.update(dt, a.t);
      }
      if (!a.fx && a.t > 0.25) { a.fx = true; this.effects.sparkles(this.H(1.0, 1.7, 0.2, _a), 6); }
      return;
    }
    // consequence: on the speech-bubble side, on the ground or hovering at waist height
    const spec = a.spec; const b = ch.bounds();
    const size = Math.max(A.unit, A.height * 0.13) * (spec.size || 1.15) * (1 + (a.level - 1) * 0.04);
    const x = b.x + ch.pointDir * (b.halfW + size * 1.25);
    const baseY = spec.ground ? (spec.lift || 0) * size : (spec.high ? A.head.y - A.r * 0.2 : A.height * 0.34);
    const bob = spec.ground ? 0 : Math.sin(a.t * 2.4) * size * 0.07;
    o.visible = true;
    o.position.set(x, baseY + bob + (1 - show) * 0 , 0.18);
    o.rotation.set(0, -ch.pointDir * 0.32, spec.ground ? 0 : Math.sin(a.t * 1.7) * 0.06);
    o.scale.setScalar(size * show);
    const grow = smoothstep(0.45, 1.5, a.t) * clamp(0.3 + a.level * 0.14, 0, 1);
    const lvl = a.recover != null ? grow * (1 - smoothstep(a.recover, a.recover + 0.5, a.t)) : grow;
    if (o.userData.setLevel) o.userData.setLevel(lvl);
    if (o.userData.update) o.userData.update(dt, a.t);
    if (a.recover != null && !a.fx && a.t > a.recover + 0.45) { a.fx = true; this.effects.sparkles(o.position, 5); }
  }

  drop(obj) {
    if (!obj) return;
    obj.removeFromParent();
    if (obj.userData && obj.userData.dispose) { try { obj.userData.dispose(); } catch { /* already freed */ } }
  }

  stopPerform(done = false) {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    for (const pr of cur.props.values()) this.drop(pr.obj);
    const ch = this.character;
    if (ch) { ch.gesture = null; ch.reach.l = null; ch.reach.r = null; }
    cur.resolve(done);
  }

  stopAside(done = false) {
    const a = this.aside;
    if (!a) return;
    this.aside = null;
    this.drop(a.obj);
    a.resolve(done);
  }
}
