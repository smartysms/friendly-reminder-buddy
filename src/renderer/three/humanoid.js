// Humanoid rig abstraction: finds the main body bones of any model (VRM humanoid or name matching)
// and lets the animator pose them in one canonical space, whatever the rest pose or bone axes are.
//
// Canonical space: the character faces +Z, +Y is up, +X is the character's left, and the rest
// pose is a T-pose. For every bone we precompute `pre` and `post` so that
//     bone.quaternion = pre * Q * post
// makes the bone take the rotation Q (given in canonical space, relative to its parent).
import * as THREE from 'three';
import { matchHumanBones } from '../../shared/naming.js';
import { DEG } from '../common/util.js';

const VRM_BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _v1 = new THREE.Vector3(); const _v2 = new THREE.Vector3(); const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion(); const _q2 = new THREE.Quaternion(); const _q3 = new THREE.Quaternion(); const _q4 = new THREE.Quaternion();

export const logicalName = (o) => (o.userData && typeof o.userData.name === 'string' && o.userData.name) || o.name || '';

/** Returns canonical bone -> Object3D, or null when the model is not a usable humanoid. */
export function findHumanBones(scene, vrm) {
  const bones = {};
  if (vrm && vrm.humanoid) {
    for (const n of VRM_BONES) {
      const node = vrm.humanoid.getRawBoneNode(n);
      if (node) bones[n] = node;
    }
    if (bones.upperChest) { if (!bones.spine) bones.spine = bones.chest; bones.chest = bones.upperChest; }
    delete bones.upperChest;
  } else {
    const byName = new Map();
    const names = [];
    scene.traverse((o) => {
      if (!o.isBone) return;
      const n = logicalName(o);
      if (!n || byName.has(n)) return;
      byName.set(n, o); names.push(n);
    });
    if (names.length < 8) return null;
    const m = matchHumanBones(names);
    if (!m.humanoid) return null;
    for (const [k, n] of Object.entries(m.map)) bones[k] = byName.get(n);
  }
  for (const need of ['hips', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg']) {
    if (!bones[need]) return null;
  }
  // Shape check: a name match on a four-legged or lying rig must not be treated as a standing person.
  const p = (k) => bones[k].getWorldPosition(new THREE.Vector3());
  const up = p('head').sub(p('hips'));
  if (up.length() < 1e-6 || up.clone().normalize().y < 0.8) return null;
  for (const s of ['left', 'right']) {
    const leg = p(`${s}LowerLeg`).sub(p(`${s}UpperLeg`));
    if (leg.length() < 1e-6 || leg.normalize().y > -0.55) return null;
  }
  return bones;
}

/** Yaw (around Y, scene space) that turns the model to face +Z, from where its left and right sides are. */
export function facingYaw(bones) {
  const l = bones.leftUpperArm.getWorldPosition(_v1);
  const r = bones.rightUpperArm.getWorldPosition(_v2);
  const left = _v3.subVectors(l, r); left.y = 0;
  if (left.lengthSq() < 1e-10) return 0;
  left.normalize();
  const fwd = new THREE.Vector3().crossVectors(left, Y);      // left x up = forward
  return -Math.atan2(fwd.x, fwd.z);
}

export const H_CHANNELS = ['hipsYaw', 'hipsPitch', 'hipsRoll', 'spineX', 'spineY', 'spineZ', 'headX', 'headY', 'headZ',
  'lDown', 'lSwing', 'lFwd', 'lTwist', 'lElbow', 'rDown', 'rSwing', 'rFwd', 'rTwist', 'rElbow',
  'lLeg', 'lLegSide', 'lKnee', 'lFoot', 'rLeg', 'rLegSide', 'rKnee', 'rFoot', 'crouch'];

export class HumanoidRig {
  /**
   * @param {Record<string, THREE.Object3D>} bones canonical name -> node
   * @param {THREE.Object3D} space node whose local frame is the canonical space (after fit and facing)
   */
  constructor(bones, space) {
    this.bones = bones;
    this.space = space;
    this.b = {};
    this.all = [];          // every bone under the skeleton root with its rest transform
    this.capture();
  }

  capture() {
    const { bones, space } = this;
    space.updateWorldMatrix(true, true);
    const spaceInv = space.getWorldQuaternion(new THREE.Quaternion()).invert();
    const pos = (k) => (bones[k] ? space.worldToLocal(bones[k].getWorldPosition(new THREE.Vector3())) : null);
    const P = {};
    for (const k of Object.keys(bones)) P[k] = pos(k);
    const dir = (a, b, fallback) => {
      if (!P[a] || !P[b]) return fallback.clone();
      const d = new THREE.Vector3().subVectors(P[b], P[a]);
      return d.lengthSq() > 1e-10 ? d.normalize() : fallback.clone();
    };
    const fix = (restDir, canon) => new THREE.Quaternion().setFromUnitVectors(restDir, canon);
    const I = new THREE.Quaternion();
    const F = { I };
    for (const [s, sx] of [['left', 1], ['right', -1]]) {
      const arm = new THREE.Vector3(sx, 0, 0);
      const down = new THREE.Vector3(0, -1, 0);
      const ua = dir(`${s}UpperArm`, `${s}LowerArm`, arm);
      F[`${s}UpperArm`] = fix(ua, arm);
      F[`${s}LowerArm`] = fix(dir(`${s}LowerArm`, `${s}Hand`, ua), arm);
      const ul = dir(`${s}UpperLeg`, `${s}LowerLeg`, down);
      F[`${s}UpperLeg`] = fix(ul, down);
      // The foot may hang on an IK bone outside the leg chain; then the shin direction is unknown.
      const footInChain = bones[`${s}Foot`] && isAncestor(bones[`${s}LowerLeg`], bones[`${s}Foot`]);
      F[`${s}LowerLeg`] = fix(footInChain ? dir(`${s}LowerLeg`, `${s}Foot`, ul) : ul, down);
    }
    const table = [
      ['hips', 'I', 'I'], ['spine', 'I', 'I'], ['chest', 'I', 'I'], ['neck', 'I', 'I'], ['head', 'I', 'I']
    ];
    for (const s of ['left', 'right']) {
      table.push([`${s}UpperArm`, `${s}UpperArm`, 'I'], [`${s}LowerArm`, `${s}LowerArm`, `${s}UpperArm`], [`${s}Hand`, `${s}LowerArm`, `${s}LowerArm`],
        [`${s}UpperLeg`, `${s}UpperLeg`, 'I'], [`${s}LowerLeg`, `${s}LowerLeg`, `${s}UpperLeg`]);
      if (bones[`${s}Foot`] && isAncestor(bones[`${s}LowerLeg`], bones[`${s}Foot`])) table.push([`${s}Foot`, `${s}LowerLeg`, `${s}LowerLeg`]);
    }
    this.b = {};
    for (const [key, fKey, pfKey] of table) {
      const node = bones[key];
      if (!node) continue;
      const Lr = node.quaternion.clone();
      const Wr = spaceInv.clone().multiply(node.getWorldQuaternion(new THREE.Quaternion()));
      const pre = Lr.clone().multiply(Wr.clone().invert()).multiply(F[pfKey].clone().invert());
      const post = F[fKey].clone().multiply(Wr);
      this.b[key] = { node, pre, post, rest: Lr };
    }
    // rest transforms of every bone below the hips' parent, for blending away from clips
    this.all = [];
    const root = bones.hips.parent || bones.hips;
    root.traverse((o) => { if (o.isBone || o === bones.hips) this.all.push({ node: o, q: o.quaternion.clone(), p: o.position.clone(), s: o.scale.clone() }); });
    this.driven = new Set(Object.values(this.b).map((x) => x.node));

    const len = (a, b) => (P[a] && P[b] ? P[a].distanceTo(P[b]) : 0);
    const shin = (s) => (bones[`${s}Foot`] ? len(`${s}LowerLeg`, `${s}Foot`) : len(`${s}UpperLeg`, `${s}LowerLeg`));
    this.thigh = (len('leftUpperLeg', 'leftLowerLeg') + len('rightUpperLeg', 'rightLowerLeg')) / 2;
    this.shin = (shin('left') + shin('right')) / 2;
    this.legLength = this.thigh + this.shin;
    this.headRest = P.head.clone();
    this.hipsRest = P.hips.clone();
  }

  /** Sets one bone from a canonical rotation. `w` blends from whatever the bone has now. */
  set(key, q, w = 1) {
    const b = this.b[key];
    if (!b) return;
    _q.copy(b.pre).multiply(q).multiply(b.post);
    if (w >= 0.999) b.node.quaternion.copy(_q); else b.node.quaternion.slerp(_q, w);
  }

  /** Pulls every bone that the animator does not drive back to its rest transform. */
  relax(w) {
    for (const r of this.all) {
      if (w >= 0.999) { r.node.position.copy(r.p); if (!this.driven.has(r.node)) r.node.quaternion.copy(r.q); } else {
        r.node.position.lerp(r.p, w);
        if (!this.driven.has(r.node)) r.node.quaternion.slerp(r.q, w);
      }
    }
  }

  /**
   * Applies channel values (degrees) to the skeleton.
   * @param {Record<string, number>} c see H_CHANNELS
   */
  apply(c, w = 1) {
    const has = (k) => !!this.b[k];
    // hips
    this.set('hips', euler(_q2, c.hipsPitch, c.hipsYaw, c.hipsRoll), w);
    // spine split over spine and chest
    const parts = (has('spine') ? 1 : 0) + (has('chest') ? 1 : 0);
    if (parts) {
      const k = 1 / parts;
      euler(_q2, c.spineX * k, c.spineY * k, c.spineZ * k);
      this.set('spine', _q2, w); this.set('chest', _q2, w);
    }
    // head split over neck and head
    if (has('neck')) {
      this.set('neck', euler(_q2, c.headX * 0.35, c.headY * 0.35, c.headZ * 0.35), w);
      this.set('head', euler(_q2, c.headX * 0.65, c.headY * 0.65, c.headZ * 0.65), w);
    } else this.set('head', euler(_q2, c.headX, c.headY, c.headZ), w);
    // arms
    for (const [s, p, sx] of [['left', 'l', 1], ['right', 'r', -1]]) {
      // Rx(-swing) * Rz(-+down) * Ry(-+fwd) * Rx(twist)
      _q2.setFromAxisAngle(X, -c[`${p}Swing`] * DEG);
      _q2.multiply(_q3.setFromAxisAngle(Z, -sx * c[`${p}Down`] * DEG));
      _q2.multiply(_q3.setFromAxisAngle(Y, -sx * c[`${p}Fwd`] * DEG));
      _q2.multiply(_q3.setFromAxisAngle(X, c[`${p}Twist`] * DEG));
      this.set(`${s}UpperArm`, _q2, w);
      this.set(`${s}LowerArm`, _q3.setFromAxisAngle(Y, -sx * c[`${p}Elbow`] * DEG), w);
      this.set(`${s}Hand`, _q4.identity(), w);
      // legs; a crouch bends hip, knee and ankle together so the feet stay under the body
      const cr = c.crouch;
      _q2.setFromAxisAngle(Z, sx * c[`${p}LegSide`] * DEG).multiply(_q3.setFromAxisAngle(X, -(c[`${p}Leg`] + cr) * DEG));
      this.set(`${s}UpperLeg`, _q2, w);
      this.set(`${s}LowerLeg`, _q3.setFromAxisAngle(X, (c[`${p}Knee`] + cr * 2) * DEG), w);
      this.set(`${s}Foot`, _q3.setFromAxisAngle(X, (c[`${p}Foot`] - cr) * DEG), w);
    }
    this.relax(w);
  }

  /** Nearest point to `target` (world) that the hand of that arm can get to. */
  clampReach(side, target, out) {
    const s = side === 'l' ? 'left' : 'right';
    const up = this.bones[`${s}UpperArm`]; const lo = this.bones[`${s}LowerArm`]; const hand = this.bones[`${s}Hand`];
    if (!up || !lo || !hand) return out.copy(target);
    const S = up.getWorldPosition(_v1); const E = lo.getWorldPosition(_v2); const W = hand.getWorldPosition(_v3);
    const max = (S.distanceTo(E) + E.distanceTo(W)) * 0.97;
    out.subVectors(target, S);
    const d = out.length();
    if (d > max) out.multiplyScalar(max / d);
    return out.add(S);
  }

  /**
   * Two-bone reach on top of the pose already applied: turns upper and lower arm so the hand lands on
   * `target` (world). The elbow swings toward `pole` (world direction). `w` blends it in.
   */
  reach(side, target, w = 1, pole = null) {
    const s = side === 'l' ? 'left' : 'right';
    const up = this.bones[`${s}UpperArm`]; const lo = this.bones[`${s}LowerArm`]; const hand = this.bones[`${s}Hand`];
    if (!up || !lo || !hand || w <= 0.001) return;
    hand.updateWorldMatrix(true, false);
    const S = _v1.setFromMatrixPosition(up.matrixWorld); const E = _v2.setFromMatrixPosition(lo.matrixWorld); const W = _v3.setFromMatrixPosition(hand.matrixWorld);
    const a = S.distanceTo(E); const b = E.distanceTo(W);
    if (a < 1e-6 || b < 1e-6) return;
    const dir = _r1.subVectors(target, S);
    const d = Math.min((a + b) * 0.985, Math.max(Math.abs(a - b) + (a + b) * 0.03, dir.length()));
    if (dir.lengthSq() < 1e-10) return;
    dir.normalize();
    const x = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    const p = _r2.copy(pole || DOWN);
    p.addScaledVector(dir, -p.dot(dir));
    if (p.lengthSq() < 1e-8) { p.set(0, 0, -1); p.addScaledVector(dir, -p.dot(dir)); }
    p.normalize();
    const E2 = _r3.copy(S).addScaledVector(dir, x).addScaledVector(p, h);
    const T = _r4.copy(S).addScaledVector(dir, d);
    aim(up, _r5.subVectors(E, S).normalize(), _r6.subVectors(E2, S).normalize(), w);
    hand.updateWorldMatrix(true, false);
    E.setFromMatrixPosition(lo.matrixWorld); W.setFromMatrixPosition(hand.matrixWorld);
    aim(lo, _r5.subVectors(W, E).normalize(), _r6.subVectors(T, E).normalize(), w);
  }

  /** How far the hips drop for a given crouch angle, in canonical space units. */
  crouchDrop(deg) { return this.legLength * (1 - Math.cos(deg * DEG)); }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const _r1 = new THREE.Vector3(); const _r2 = new THREE.Vector3(); const _r3 = new THREE.Vector3();
const _r4 = new THREE.Vector3(); const _r5 = new THREE.Vector3(); const _r6 = new THREE.Vector3();
const _qa = new THREE.Quaternion(); const _qb = new THREE.Quaternion(); const _qc = new THREE.Quaternion();

/** Turns a bone so that world direction `from` (as it points now) becomes `to`. */
function aim(bone, from, to, w) {
  _qa.setFromUnitVectors(from, to);
  bone.getWorldQuaternion(_qb);
  bone.parent.getWorldQuaternion(_qc);
  _qa.multiply(_qb);                         // new world orientation
  _qc.invert().multiply(_qa);                // back into the parent's frame
  if (w >= 0.999) bone.quaternion.copy(_qc); else bone.quaternion.slerp(_qc, w);
}

function isAncestor(a, node) {
  for (let p = node.parent; p; p = p.parent) if (p === a) return true;
  return false;
}

/** Ry(yaw) * Rx(pitch) * Rz(roll), degrees. */
function euler(out, pitch, yaw, roll) {
  out.setFromAxisAngle(Y, yaw * DEG);
  out.multiply(_q3.setFromAxisAngle(X, pitch * DEG));
  out.multiply(_q4.setFromAxisAngle(Z, roll * DEG));
  return out;
}
