// Lotion you can see: it comes out of the pump, heaps up in the palm, is rubbed over both hands and thins
// away. The short "doing it" animation and the full-screen routine are built from these same movements.
// `p` is the player, `reach(side, target, w)` is how a movement asks for a hand, `k` is how much of the
// movement is on. It needs hands: a character without them does not act this one out at all.
import * as THREE from 'three';
import { lerp, smoothstep, ease } from '../common/util.js';

const UP = new THREE.Vector3(0, 1, 0);
/** How far in front of the chest the hands work. Much further and short arms cannot meet. */
export const DEPTH = 1.15;
/** Seconds after the bottle appears at which it is pumped. */
export const PUMPS = [0.65, 1.05];
const BOTTLE = 1.25;

const _palm = new THREE.Vector3(); const _elbow = new THREE.Vector3(); const _t = new THREE.Vector3();
const _mid = new THREE.Vector3(); const _along = new THREE.Vector3(); const _aim = new THREE.Vector3();
const _noz = new THREE.Vector3(); const _top = new THREE.Vector3(); const _n = new THREE.Vector3();
const _rest = new THREE.Vector3();
const _p2 = new THREE.Vector3(); const _e2 = new THREE.Vector3(); const _w2 = new THREE.Vector3();

/**
 * A person's chest joint sits high and their head is small, so their hands work lower than a toy's: without
 * this the bottle ends up in front of the chin.
 */
export const low = (p) => (p.character.kind === 'pip' ? 0 : -0.5);

const bump = (t, at, len) => { const k = (t - at) / len; return k > 0 && k < 1 ? Math.sin(Math.PI * k) : 0; };

/** Collects what several movements want of each hand and sends each hand to the weighted middle. */
export function blended(p) {
  const want = { l: { sum: 0, pos: new THREE.Vector3() }, r: { sum: 0, pos: new THREE.Vector3() } };
  return {
    reach: (side, target, w) => {
      if (w <= 0) return;
      const e = want[side];
      e.sum += w;
      e.pos.lerp(target, w / e.sum);
    },
    apply: () => {
      for (const side of ['l', 'r']) if (want[side].sum > 0) p.hand(side, want[side].pos, Math.min(1, want[side].sum));
    }
  };
}

/** Palm centre and elbow as the hand is now; returns how thick the hand is. */
export function handAt(p, side, palm, elbow) {
  return p.character.handPoints(side, palm, elbow);
}

/**
 * Puts the palm, not the wrist, on `target`: an arm is steered by its hand joint, and on a person the palm
 * is a little way past it. Without this the two hands run past each other and the forearms cross.
 */
export function toPalm(p, reach, side, target, k) {
  if (handAt(p, side, _p2, _e2)) {
    const joint = p.character.handPosition(side, _w2);
    if (joint) target.sub(_p2.sub(joint));
  }
  reach(side, target, k);
}

/** `base` moved toward the working hand, up, and toward the viewer, in world units. */
export function move(p, base, across, up, fwd, out) {
  return out.copy(base).addScaledVector(p.A.right, across * p.sm).addScaledVector(UP, up).addScaledVector(p.A.fwd, fwd);
}

/** One blob of cream: a peaked dollop, or with `along` a flat stroke lying that way, `long` times as long. */
function cream(p, key, pos, radius, along = null, long = 1) {
  if (radius <= 1e-4) return;
  const o = p.prop(key, 'cream', along ? { variant: 'smear' } : undefined).obj;
  o.visible = true;
  o.position.copy(pos);
  if (along) o.quaternion.setFromUnitVectors(UP, _n.copy(along).normalize()); else o.quaternion.identity();
  o.scale.set(radius, radius * long, radius);
}

/** The bottle tips over one palm and is pumped twice; cream runs out and heaps up there. */
export function pump(p, reach, t, k) {
  if (k <= 0.01) return;
  const A = p.A;
  const bottle = p.prop('bottle', 'bottle');
  const press = Math.max(bump(t, PUMPS[0], 0.32), bump(t, PUMPS[1], 0.32));
  const heap = 0.6 * smoothstep(PUMPS[0] + 0.12, PUMPS[0] + 0.32, t) + 0.4 * smoothstep(PUMPS[1] + 0.12, PUMPS[1] + 0.32, t);
  _aim.copy(A.right).multiplyScalar(p.sm).addScaledVector(UP, -0.55).normalize();

  const r = handAt(p, p.off, _palm, _elbow) || A.unit * 0.32;
  p.C(-0.5, 0.3 + low(p), DEPTH, _t);
  reach(p.off, _t, k);
  p.character.clampReach(p.off, _t, _rest);             // where that hand is heading
  move(p, _palm, 0, 0, r * 0.6, _t);
  // posed at full size first, so the nozzle is known from the first frame; then it pops in
  p.place(bottle, _t, _aim, 1, press, BOTTLE);
  if (p.sm > 0) bottle.obj.rotateY(Math.PI);            // the nozzle points down whichever hand holds it
  bottle.obj.updateWorldMatrix(true, true);
  bottle.obj.userData.tip.getWorldPosition(_noz);
  const show = smoothstep(0.78, 1, k);
  bottle.obj.scale.multiplyScalar(ease.outBack(show));
  bottle.obj.visible = show > 0.005;

  // the other palm waits where the nozzle will be once the bottle is up
  _top.copy(_noz).sub(bottle.obj.position).add(_rest);
  toPalm(p, reach, p.main, move(p, _top, 0, -r * 2.4, r * 0.6, _t), k);
  handAt(p, p.main, _palm, _elbow);
  move(p, _palm, 0, r * 0.8, r * 0.55, _top);

  cream(p, 'heap', _top, r * 1.05 * heap * k);
  if (press > 0.15) {
    const thick = r * 0.3 * press * k;
    const length = _noz.distanceTo(_top);
    cream(p, 'stream', _mid.addVectors(_noz, _top).multiplyScalar(0.5), thick, _along.subVectors(_noz, _top), length / (2 * thick));
  }
}

/** Palm over palm: the hands meet and circle against each other, and the cream spreads and thins. */
export function rubPalms(p, reach, time, k, amount) {
  if (k <= 0.01) return;
  const a = time * 9;
  p.C(0, -0.08 + low(p), DEPTH, _mid);
  for (const s of [1, -1]) {
    const side = s > 0 ? p.main : p.off;
    const r = handAt(p, side, _palm, _elbow) || p.A.unit * 0.32;
    toPalm(p, reach, side, move(p, _mid, s * r * 0.8, s * Math.sin(a) * r * 0.9, s * Math.cos(a) * r * 0.4, _t), k);
    _along.copy(UP).addScaledVector(p.A.right, s * p.sm * 0.8);
    cream(p, `rub-${side}`, move(p, _palm, 0, s * r * 0.15, r * 0.95, _t), r * 0.62 * amount * k, _along, 1.35);
  }
}

/** One hand is held out and the other strokes cream along the back of it, from the wrist to the fingers. */
export function stroke(p, reach, taker, time, k, amount) {
  if (k <= 0.01) return;
  const giver = taker === p.main ? p.off : p.main;
  toPalm(p, reach, taker, p.C(taker === p.off ? 0.12 : -0.12, -0.2 + low(p), DEPTH, _t), k);
  const r = handAt(p, taker, _palm, _elbow) || p.A.unit * 0.32;
  _along.subVectors(_palm, _elbow);                      // down the forearm, elbow to palm
  const at = lerp(-0.05, 1.2, 0.5 - 0.5 * Math.cos(time * 7.5));
  toPalm(p, reach, giver, move(p, _t.copy(_elbow).addScaledVector(_along, at), 0, r * (p.character.kind === 'pip' ? 1.6 : 0.9), r * 0.8, _t), k);
  [0.72, 0.95, 1.14].forEach((f, i) => {
    move(p, _t.copy(_elbow).addScaledVector(_along, f), 0, r * 0.45, r * 0.92, _t);
    cream(p, `back-${taker}-${i}`, _t, r * 0.46 * amount * k, _along, 2.5);
  });
}

/** Finger by finger: one hand takes the other by the fingertips and works them, round the nails too. */
export function fingers(p, reach, taker, time, k, amount) {
  if (k <= 0.01) return;
  const giver = taker === p.main ? p.off : p.main;
  toPalm(p, reach, taker, p.C(taker === p.off ? 0.08 : -0.08, 0.06 + low(p), DEPTH, _t), k);
  const r = handAt(p, taker, _palm, _elbow) || p.A.unit * 0.32;
  _along.subVectors(_palm, _elbow).normalize();
  _t.copy(_palm).addScaledVector(_along, r * (0.9 + 0.55 * Math.sin(time * 8)));
  toPalm(p, reach, giver, move(p, _t, 0, Math.cos(time * 8) * r * 0.45, r * 1.3, _t), k);
  for (const s of [1, -1]) {
    _t.copy(_palm).addScaledVector(_along, r * 0.9);
    cream(p, `tips-${taker}-${s}`, move(p, _t, 0, s * r * 0.4, r * 0.85, _t), r * 0.36 * amount * k);
  }
}

/** Both hands up and turned this way and that, to see the result. */
export function admire(p, reach, time, k) {
  if (k <= 0.01) return;
  for (const s of [1, -1]) reach(s > 0 ? p.main : p.off, p.C(0.75 * s, 0.45 + low(p) * 0.6 + Math.sin(time * 6) * 0.08 * s, DEPTH, _t), k);
}

/** A sparkle on each hand: soft skin. */
export function shine(p, count) {
  for (const side of ['l', 'r']) if (handAt(p, side, _palm, _elbow)) p.effects.sparkles(_palm, count);
}
