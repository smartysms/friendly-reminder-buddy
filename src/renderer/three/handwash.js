// Washing hands without a sink: water pours out of the air, a bar of soap turns up in it, foam builds while the
// hands rub, the water takes it away again and a fresh paper towel dries them. The short "doing it" animation and
// the full-screen routine are built from these same pieces. Same conventions as lotion.js: `reach(side, target, w)`
// asks for a hand and `k` is how much of the movement is on. It needs hands.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, ease } from '../common/util.js';
import { DEPTH, low, move } from './lotion.js';
import { WASH_BEAT } from '../overlay/soundbank.js';

const UP = new THREE.Vector3(0, 1, 0);
const _palm = new THREE.Vector3(); const _elbow = new THREE.Vector3(); const _t = new THREE.Vector3(); const _mid = new THREE.Vector3();
const _along = new THREE.Vector3(); const _to = new THREE.Vector3(); const _spot = new THREE.Vector3(); const _o = new THREE.Vector3(); const _p2 = new THREE.Vector3();
const _e2 = new THREE.Vector3(); const _w2 = new THREE.Vector3();

/** Angle of a rubbing movement: it turns round every WASH_BEAT seconds, which is when its sound is heard. */
const turnOf = (what, t) => (Math.PI * (t - 0.4)) / WASH_BEAT[what];
const others = (p, taker) => (taker === p.main ? p.off : p.main);
/** -1 for the hand that rests on the left of the working side, 1 for the working hand. */
const sideOf = (p, side) => (side === p.main ? 1 : -1);
/** Finds the middle of a hand (_palm) and its elbow; returns how thick it is. */
function measure(p, side, palm, elbow) {
  const ch = p.character;
  return (ch.handVolume ? ch.handVolume(side, palm, elbow) : ch.handPoints(side, palm, elbow)) || p.A.unit * 0.32;
}
const size = (p, side) => measure(p, side, _palm, _elbow);
/** Sends the middle of the hand, not the wrist that steers it, to `target`. */
function toPalm(p, reach, side, target, k) {
  measure(p, side, _p2, _e2);
  const joint = p.character.handPosition(side, _w2);
  if (joint) target.sub(_p2.sub(joint));
  reach(side, target, k);
}

/** The middle of both palms as they are now; returns how thick a hand is. */
function between(p, out) {
  size(p, p.off); out.copy(_palm);
  const r = size(p, p.main);
  out.add(_palm).multiplyScalar(0.5);
  return r;
}
/** Where water and soap come out of the air: beside the head, on the side away from the speech bubble. */
function spot(p, out) {
  const A = p.A; const tall = p.character.height;
  p.C(0, -0.08 + low(p), DEPTH, out);
  return move(p, out, Math.max(A.r * 1.45, tall * 0.19), Math.max(A.r * 1.4, tall * 0.21), 0, out);
}

// ---- what the hands do ---------------------------------------------------------------------------

/** Side by side under the water, turning over slowly. */
export function cup(p, reach, t, k, speed = 2.6) {
  if (k <= 0.01) return;
  p.C(0, -0.08 + low(p), DEPTH, _mid);
  const apart = p.character.kind === 'pip' ? 0.92 : 0.62;             // flat hands close up; round mitts only touch
  for (const s of [1, -1]) {
    const side = s > 0 ? p.main : p.off; const r = size(p, side); const a = t * speed;
    toPalm(p, reach, side, move(p, _mid, s * r * (apart + 0.12 * Math.sin(a * 2)), Math.sin(a) * s * r * 0.42, Math.cos(a) * s * r * 0.5, _t), k);
  }
}
/** Palm on palm, round and round. `gap` keeps them apart when something is held in between. */
export function palms(p, reach, t, k, gap = 0) {
  if (k <= 0.01) return;
  const a = turnOf('palms', t);
  p.C(0, -0.08 + low(p), DEPTH, _mid);
  for (const s of [1, -1]) {
    const side = s > 0 ? p.main : p.off; const r = size(p, side);
    toPalm(p, reach, side, move(p, _mid, s * r * (0.8 + gap), s * Math.sin(a) * r * 0.85, s * Math.cos(a) * r * 0.45, _t), k);
  }
}
/** One hand held out low, the other strokes the back of it in long strokes from the wrist to the fingertips. */
export function backs(p, reach, taker, t, k) {
  if (k <= 0.01) return;
  toPalm(p, reach, taker, p.C(sideOf(p, taker) * 0.12, -0.2 + low(p), DEPTH, _t), k);
  const r = size(p, taker);
  _along.subVectors(_palm, _elbow);
  const at = lerp(0.35, 1.22, 0.5 - 0.5 * Math.cos(turnOf('backs', t)));
  toPalm(p, reach, others(p, taker), move(p, _t.copy(_elbow).addScaledVector(_along, at), 0, r * (p.character.kind === 'pip' ? 1.5 : 0.9), r * 0.8, _t), k);
}
/** Fingers laced: the hands are pushed into each other, high up, and saw up and down against each other. */
export function laced(p, reach, t, k) {
  if (k <= 0.01) return;
  const a = turnOf('laced', t);
  p.C(0, 0.12 + low(p), DEPTH, _mid);
  for (const s of [1, -1]) {
    const side = s > 0 ? p.main : p.off; const r = size(p, side);
    toPalm(p, reach, side, move(p, _mid, s * r * (0.36 + 0.22 * Math.abs(Math.cos(a))), s * Math.sin(a) * r * 1.15, s * r * 0.45, _t), k);
  }
}
/** One hand upright, the other closes round its thumb and twists. */
export function thumbs(p, reach, taker, t, k) {
  if (k <= 0.01) return;
  const s = sideOf(p, taker); const a = turnOf('thumbs', t);
  toPalm(p, reach, taker, p.C(s * 0.3, 0.06 + low(p), DEPTH, _t), k);
  const r = size(p, taker);
  toPalm(p, reach, others(p, taker), move(p, _t.copy(_palm), -s * r * (1.45 - 0.5 * Math.cos(a)), r * (0.1 + 0.7 * Math.sin(a)), r * (0.7 + 0.35 * Math.cos(a)), _t), k);
}
/** Fingertips stand in the open palm below and scrub in small quick rounds. */
export function nails(p, reach, taker, t, k) {
  if (k <= 0.01) return;
  const s = sideOf(p, taker); const a = turnOf('nails', t);
  toPalm(p, reach, taker, p.C(s * 0.04, -0.3 + low(p), DEPTH, _t), k);
  const r = size(p, taker);
  toPalm(p, reach, others(p, taker), move(p, _t.copy(_palm), -s * r * (0.12 + 0.42 * Math.cos(a)), r * (1.72 + 0.08 * Math.sin(a * 2)), r * (0.35 + 0.3 * Math.sin(a)), _t), k);
}
/** One hand in the towel, the other presses it on from the front and rubs. */
export function rubDry(p, reach, taker, t, k) {
  if (k <= 0.01) return;
  const s = sideOf(p, taker); const a = turnOf('dry', t);
  toPalm(p, reach, taker, p.C(s * 0.1, -0.06 + low(p), DEPTH * 0.92, _t), k);
  const r = size(p, taker);
  toPalm(p, reach, others(p, taker), move(p, _t.copy(_palm), -s * r * (0.75 - 0.35 * Math.sin(a)), r * (-0.15 + 0.45 * Math.cos(a)), r * 1.75, _t), k);
}
/** Which hand is worked on: the first half one, then the other. Returns the share of the first. */
export const firstHand = (u) => 1 - smoothstep(0.43, 0.57, u);

// ---- soap, foam and bubbles ----------------------------------------------------------------------

/** Lather on both hands; `work` 0..1 is how hard they rub, which sets bubbles free. */
export function suds(p, amount, work = 0) {
  for (const side of ['l', 'r']) {
    const r = size(p, side); const o = p.prop(`foam-${side}`, 'foam').obj;
    o.visible = amount > 0.01;
    if (!o.visible) continue;
    // real fingers stay visible through it; a mitt can take a full coat
    const mitt = p.character.kind === 'pip'; const long = mitt ? 1 : p.character.handShape || 1.4; const wide = mitt ? r : r * 0.88;
    _along.subVectors(_palm, _elbow).normalize();
    o.position.copy(_palm);
    o.quaternion.setFromUnitVectors(UP, _along);
    o.scale.set(wide, wide * long, wide);
    o.userData.setLevel(mitt ? amount : amount * 0.72);
  }
  const b = p.prop('bubbles', 'bubbles').obj; b.visible = true;
  if (work > 0) {
    const r = between(p, _mid);
    move(p, _mid, 0, r * 0.9, r * 0.9, _mid);
    b.userData.emit('rub', _mid, work * (p.character.reducedMotion ? 1.5 : 7), { size: r * 0.36, wide: r * 1.5, rise: p.character.height * 0.15 });
  }
}

/** The bar: pops up in mid-air, glides between the hands (`held` 0..1) and at the end lifts off again (`gone` 0..1). */
export function soapBar(p, t, { show, held, gone = 0 }) {
  const o = p.prop('soap', 'soap').obj;
  const k = ease.outBack(clamp(show, 0, 1)) * (1 - smoothstep(0.45, 1, gone));
  o.visible = k > 0.01;
  if (!o.visible) return;
  const r = between(p, _mid);
  spot(p, _spot);
  const q = ease.inOutSine(clamp(held - clamp(gone, 0, 1) * 0.8, 0, 1));
  const a = turnOf('palms', t);
  move(p, _mid, Math.sin(a) * r * 0.25, 0, r * 0.75, _to);
  o.position.lerpVectors(_spot, _to, q);
  o.position.y += Math.sin(Math.PI * q) * r * 1.3 + Math.sin(t * 2.6) * r * 0.18 * (1 - q);
  const free = 1 - q; const face = Math.atan2(p.A.fwd.x, p.A.fwd.z);
  o.rotation.set(0.22 * free + 0.12 * q, face + Math.sin(t * 2.1) * 0.55 * free, p.sm * (0.2 * free * Math.cos(t * 2.6) + 0.35 * Math.cos(a) * q));
  o.scale.setScalar(Math.max(1e-4, r * 2.5 * (1.12 - 0.12 * q) * k));
  o.userData.setLevel(lerp(0.3, 0.75, q));
  const b = p.prop('bubbles', 'bubbles').obj; b.visible = true;
  // it sheds a few bubbles in the air, and bursts into them when it goes
  const rate = gone > 0.3 && gone < 0.9 ? 34 : show < 1 ? 16 : 3 * free;
  b.userData.emit('soap', o.position, rate * (p.character.reducedMotion ? 0.3 : 1), { size: r * 0.42, wide: r * 1.3, rise: p.character.height * 0.13 });
}

// ---- water ---------------------------------------------------------------------------------------

/** Seconds from the moment water starts to pour until it reaches the hands. */
export const FALL = 0.42;

/**
 * Water out of the air over both hands. `head` and `tail` run 0..1 along the fall and on to 1.6 below the hands:
 * the water starts at `head` 0 and has run dry at `tail` 1.6. `white` is how much foam it carries off.
 */
export function pour(p, { blob = 1, head, tail = 0, white = 0 }) {
  const r = between(p, _mid);
  spot(p, _spot);
  move(p, _mid, 0, r * 0.75, r * 0.45, _to);
  const main = p.prop('stream', 'stream').obj; main.visible = true;
  main.userData.pour({ from: _spot, to: _to, r: r * 0.46, thin: 0.72, bend: 2.3, head: clamp(head, 0, 1), tail: clamp(tail, 0, 1), blob: r * 1.0 * ease.outBack(clamp(blob, 0, 1)) });
  const off = p.prop('runoff', 'stream').obj; off.visible = true;
  move(p, _mid, 0, -r * 0.45, r * 0.4, _o);
  _to.copy(_o); _to.y = Math.max(0.01, _o.y - p.character.height * 0.2);
  const on = (v) => smoothstep(1, 1.6, v);
  off.userData.pour({ from: _o, to: _to, r: r * 0.4, thin: 0.1, bend: 1, head: on(head), tail: on(tail), blob: 0 });
  const hit = smoothstep(0.9, 1.05, head) * (1 - smoothstep(0.9, 1.05, tail)) * (p.character.reducedMotion ? 0.3 : 1);
  const d = drip(p);
  if (hit > 0) {
    move(p, _mid, 0, r * 0.9, r * 0.5, _o);
    d.emit('splash', _o, 26 * hit, { size: r * 0.13, vx: 0.3, up: 0.42, wide: r * 0.7, foam: white });
    move(p, _mid, 0, -r * 0.9, r * 0.3, _o);
    d.emit('under', _o, 40 * hit, { size: r * 0.17, vx: 0.07, wide: r * 1.5, foam: white * 0.8 });
  }
}
/** Keeps drops in the air falling, and lets wet hands drip at `rate` drops a second. */
export function drip(p, rate = 0) {
  const d = p.prop('drops', 'droplets').obj; d.visible = true;
  if (rate > 0 && !p.character.reducedMotion) {
    const r = between(p, _mid);
    d.userData.emit('drip', move(p, _mid, 0, -r * 0.9, r * 0.2, _o), rate, { size: r * 0.15, vx: 0.02, wide: r * 1.4 });
  }
  return d.userData;
}

// ---- towel ---------------------------------------------------------------------------------------

/** A fresh paper towel floats down (`come` 0..1) over the hand that is dried, `first` of it the off hand, and lifts away (`gone`). */
export function towel(p, t, { come, gone = 0, first = 1 }) {
  const show = smoothstep(0, 0.22, come) * (1 - smoothstep(0.35, 1, gone));
  const o = p.prop('papertowel', 'papertowel').obj;
  o.visible = show > 0.01;
  if (!o.visible) return;
  const r = size(p, p.main); _p2.copy(_palm);
  size(p, p.off); _mid.lerpVectors(_p2, _palm, first);
  const wide = p.character.kind === 'pip' ? r : Math.max(r, p.A.unit * 0.55);                         // big arms need a bigger one than their hands do
  const down = ease.inOutSine(clamp((come - 0.12) / 0.88, 0, 1)) * (1 - ease.inOutSine(clamp(gone, 0, 1)));
  move(p, _mid, 0, r * 0.45, r * 0.05 + (wide - r) * 0.6, _to);
  spot(p, _spot); _spot.lerp(_to, 0.3); _spot.y += r * 1.6;
  o.position.lerpVectors(_spot, _to, down);
  o.position.addScaledVector(p.A.right, Math.sin(down * Math.PI * 2) * r * 0.6 * p.sm);      // it sways as it falls, like a leaf
  o.rotation.set(0.35 * (1 - down), Math.atan2(p.A.fwd.x, p.A.fwd.z), p.sm * Math.sin(down * Math.PI * 1.5) * 0.3 * (1 - down));
  o.scale.setScalar(wide * lerp(0.3, 1, show));
  const settle = smoothstep(0.55, 1, down);
  o.userData.drape(settle, Math.sin(turnOf('dry', t)) * settle * p.sm * lerp(-1, 1, first) * Math.sign(p.A.right.x || -1), settle);
}

/** Clean: a small sparkle on each hand. */
export function gleam(p, n = 2) {
  for (const side of ['l', 'r']) {
    const r = size(p, side);
    move(p, _palm, 0, r * 0.6, r * 0.6, _t);
    p.effects.floaters(p.effects.tex.star, _t, n, { spread: r * 1.5, rise: r * 1.6, size: r * 1.5, life: 0.95, spin: 1.2 });
  }
}
