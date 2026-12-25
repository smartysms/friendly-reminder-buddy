// Pip: the original built-in character. Everything is made in code: geometry, materials, face and motion.
// Feet are planted in world space while walking, so they never slide.
import * as THREE from 'three';
import { CharacterBase, disposeTree } from './characterBase.js';
import { makeHeadMaterial, faceTarget } from './pipFace.js';
import { Spring, damp, clamp, lerp, ease, rand, DEG, smoothstep } from '../common/util.js';

const COL = {
  cream: 0xf1e6d6, plum: 0x3a2a34, coral: 0xee6742, coralDeep: 0xd9532f,
  leaf: 0x86c96f, stem: 0x6aa658, petal: 0xfff4ea, pollen: 0xf7c04a, chest: 0xffd9a0
};
const HIP_Y = 0.2;
const ARM_A = 0.102;              // shoulder to elbow
const ARM_B = 0.094;              // elbow to the middle of the mitt
const ARM_STRETCH = 2.3;          // the arms telescope this far when a prop has to reach the face
const NECK_Y = 0.292;             // above the hip pivot
const HEAD_C = 0.242;             // head centre above the neck pivot
const HEAD = { a: 0.305, b: 0.262, c: 0.275, p: 3.1 };
const FOOT_X = 0.104;
const FOOT_Z = 0.014;
const STRIDE = 0.168;

function superEllipsoid({ a, b, c, p }, wSeg = 96, hSeg = 72) {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  const pos = g.attributes.position; const nor = g.attributes.normal;
  const v = new THREE.Vector3(); const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const s = (Math.abs(v.x) ** p + Math.abs(v.y) ** p + Math.abs(v.z) ** p) ** (1 / p);
    v.divideScalar(s);
    const taper = 1 + 0.045 * (-v.y);                         // a touch wider at the cheeks
    n.set(Math.sign(v.x) * Math.abs(v.x) ** (p - 1) / a, Math.sign(v.y) * Math.abs(v.y) ** (p - 1) / b,
      Math.sign(v.z) * Math.abs(v.z) ** (p - 1) / c).normalize();
    pos.setXYZ(i, v.x * a * taper, v.y * b, v.z * c * taper);
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

function bodyGeometry() {
  const pts = [[0.0, -0.036], [0.07, -0.036], [0.135, -0.022], [0.185, 0.02], [0.207, 0.085], [0.199, 0.15],
    [0.172, 0.21], [0.142, 0.258], [0.122, 0.292], [0.112, 0.315]].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(pts);
  return new THREE.LatheGeometry(curve.getPoints(44), 72);
}

function bootGeometry() {
  const g = new THREE.SphereGeometry(1, 40, 28);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let y = pos.getY(i);
    const x = pos.getX(i); let z = pos.getZ(i);
    if (y < -0.62) y = -0.62;                                  // flat sole
    const toe = z > 0 ? 1 + 0.16 * z : 1;                      // slightly longer toe
    z *= toe;
    pos.setXYZ(i, x * 0.07, (y + 0.62) * 0.062, z * 0.094);
  }
  g.computeVertexNormals();
  return g;
}

function leafGeometry(length, width) {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); const y = pos.getY(i); const z = pos.getZ(i);
    const t = (z + 1) / 2;                                     // 0 at the base, 1 at the tip
    const prof = Math.sin(Math.PI * t ** 0.72) ** 0.85;
    const px = x * prof * width * 0.5;
    const py = y * prof * width * 0.085 + (px * px) / (width * 0.9) - 0.22 * length * (t - 0.15) ** 2;
    pos.setXYZ(i, px, py, t * length);
  }
  g.computeVertexNormals();
  return g;
}

function knitBump() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const grad = g.createLinearGradient(x, y, x + 8, y + 8);
      grad.addColorStop(0, '#5a5a5a'); grad.addColorStop(0.5, '#b4b4b4'); grad.addColorStop(1, '#5a5a5a');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x + 4, y + 4, 3.2, 4.6, ((x / 8) % 2 ? 1 : -1) * 0.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const ACTIONS = {
  greet: 1.75, cheer: 2.55, celebrate: 3.7, relief: 2.0, pout: 2.3, sulk: 2.7, tap: 2.8, stomp: 2.5, rage: 3.1, tantrum: 3.3,
  nod: 0.8, sigh: 1.7, startle: 0.7, waveBye: 1.2, bow: 1.0, point: 1.6, glare: 2.0
};

export class Pip extends CharacterBase {
  constructor() {
    super();
    this.kind = 'pip';
    this.name = 'Pip';
    this.height = 1;
    this.scale = 1;
    this.headRadius = 0.31;
    this.walkSpeed = 0.5;
    this.labels = { idle: ['face', 'builtin'], greet: ['face', 'builtin'], happy: ['face', 'builtin'], angry1: ['face', 'builtin'],
      angry2: ['face', 'builtin'], angry3: ['face', 'builtin'], sad: ['face', 'builtin'], surprised: ['face', 'builtin'] };
    this.sproutStage = 0;
    this.ch = {};
    for (const [name, st, dp] of [
      ['bodyY', 160, 18], ['lean', 120, 15], ['roll', 120, 14], ['twist', 110, 15], ['squash', 210, 13],
      ['headPitch', 130, 15], ['headYaw', 120, 15], ['headRoll', 120, 13],
      ['lRaise', 150, 15], ['lSwing', 150, 15], ['lElbowX', 170, 16], ['lElbowZ', 170, 16],
      ['rRaise', 150, 15], ['rSwing', 150, 15], ['rElbowX', 170, 16], ['rElbowZ', 170, 16],
      ['sproutX', 60, 5.2], ['sproutZ', 60, 5.2], ['perk', 70, 9],
      ['tailX', 34, 4.2], ['tailZ', 34, 4.2]
    ]) this.ch[name] = new Spring(0, st, dp);
    this.face = faceTarget('neutral');
    this.faceLook = { x: 0, y: 0 };
    this.blink = { next: rand(1.2, 3), t: -1, double: false };
    this.jumpY = 0;
    this.spin = 0;
    this.feet = { L: { x: FOOT_X, y: 0, z: FOOT_Z, pitch: 0 }, R: { x: -FOOT_X, y: 0, z: FOOT_Z, pitch: 0 } };
    this.prevX = 0;
    this.vel = 0;
    this.breath = rand(0, 6);
    this.chestPulse = 0;
    this.build();
    this.setSprout(0);
  }

  // ---- construction -----------------------------------------------------------------------

  build() {
    const ceramic = (color = COL.cream) => new THREE.MeshPhysicalMaterial({
      color, roughness: 0.4, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.2, envMapIntensity: 1
    });
    const rubber = new THREE.MeshPhysicalMaterial({ color: COL.plum, roughness: 0.72, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.6 });
    const bump = knitBump();
    bump.repeat.set(14, 3);
    const fabric = new THREE.MeshPhysicalMaterial({
      color: COL.coral, roughness: 0.92, metalness: 0, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffb59a),
      bumpMap: bump, bumpScale: 1.4
    });
    const tailBump = bump.clone(); tailBump.repeat.set(3, 5); tailBump.needsUpdate = true;
    const fabricTail = fabric.clone(); fabricTail.bumpMap = tailBump;
    const leafMat = new THREE.MeshPhysicalMaterial({ color: COL.leaf, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xd9ffc4), sheenRoughness: 0.4, side: THREE.DoubleSide, clearcoat: 0.25, clearcoatRoughness: 0.4 });
    const stemMat = new THREE.MeshPhysicalMaterial({ color: COL.stem, roughness: 0.55 });
    this.materials = { rubber, fabric, leafMat, stemMat };
    const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

    const rig = new THREE.Group();
    this.rig = rig;
    this.root.add(rig);

    // --- body -------------------------------------------------------------
    this.bodyPivot = new THREE.Group();
    this.bodyPivot.position.set(0, HIP_Y, 0);
    rig.add(this.bodyPivot);
    this.squashNode = new THREE.Group();
    this.bodyPivot.add(this.squashNode);
    this.body = shadow(new THREE.Mesh(bodyGeometry(), ceramic()));
    this.squashNode.add(this.body);

    // chest light: a small glowing dot that breathes with the character
    this.chestMat = new THREE.MeshStandardMaterial({ color: 0x241a1e, emissive: new THREE.Color(COL.chest), emissiveIntensity: 1.2, roughness: 0.25 });
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 20, 14), this.chestMat);
    chest.position.set(0, 0.118, 0.197);
    chest.scale.set(1, 1, 0.45);
    this.squashNode.add(chest);
    const chestRing = new THREE.Mesh(new THREE.TorusGeometry(0.0215, 0.0048, 10, 28), new THREE.MeshPhysicalMaterial({ color: 0xa99c8f, roughness: 0.45 }));
    chestRing.position.copy(chest.position);
    chestRing.position.z -= 0.0015;
    chestRing.rotation.x = -0.2;
    this.squashNode.add(chestRing);

    // --- arms -------------------------------------------------------------
    this.arms = {};
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * 0.184, 0.222, 0.004);
      const upper = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.041, 0.08, 8, 18), this.body.material));
      upper.position.y = -0.05;
      const elbow = new THREE.Group();
      elbow.position.y = -0.102;
      const fore = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.039, 0.06, 8, 18), this.body.material));
      fore.position.y = -0.035;
      const mitt = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.061, 28, 20), rubber));
      mitt.scale.set(1, 1.1, 0.94);
      mitt.position.y = -0.094;
      const thumb = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 12), rubber));
      thumb.position.set(-sx * 0.036, -0.074, 0.036);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.009, 10, 28), fabric);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.054;
      elbow.add(fore, mitt, thumb, cuff);
      shoulder.add(upper, elbow);
      this.squashNode.add(shoulder);
      this.arms[side] = { shoulder, elbow, sx, upper, fore, mitt, thumb, cuff, stretch: 1 };
    }

    // --- scarf ------------------------------------------------------------
    const scarf = new THREE.Group();
    scarf.position.set(0, NECK_Y - 0.004, 0.004);
    scarf.rotation.set(0.1, 0, -0.03);
    const ring = shadow(new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.05, 22, 72), fabric));
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(1, 1, 0.82);
    scarf.add(ring);
    const knot = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 18), fabric));
    knot.scale.set(1.05, 0.9, 0.8);
    knot.position.set(0.1, -0.012, 0.125);
    scarf.add(knot);
    this.tails = [];
    for (let i = 0; i < 2; i++) {
      const pivot = new THREE.Group();
      pivot.position.set(0.1 + (i ? 0.022 : -0.018), -0.03, 0.137 + (i ? -0.004 : 0.01));
      const len = i ? 0.15 : 0.118;
      const geo = new THREE.CapsuleGeometry(0.03, len - 0.03, 6, 14);
      const tail = shadow(new THREE.Mesh(geo, fabricTail));
      tail.scale.set(1, 1, 0.36);
      tail.position.y = -len / 2;
      pivot.add(tail);
      pivot.userData.base = { x: i ? 0.14 : 0.2, z: i ? -0.2 : 0.14 };
      scarf.add(pivot);
      this.tails.push(pivot);
    }
    this.squashNode.add(scarf);
    this.scarf = scarf;

    // --- head -------------------------------------------------------------
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, NECK_Y, 0);
    this.squashNode.add(this.headPivot);
    const head = makeHeadMaterial(ceramic());
    this.faceUniforms = head.uniforms;
    this.head = shadow(new THREE.Mesh(superEllipsoid(HEAD), head.material));
    this.head.position.y = HEAD_C;
    this.headPivot.add(this.head);
    for (const sx of [1, -1]) {
      const puck = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.07, 0.03, 40), ceramic(COL.coral)));
      puck.rotation.z = Math.PI / 2;
      puck.position.set(sx * (HEAD.a + 0.004), HEAD_C - 0.012, 0.0);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.047, 24, 16), ceramic(COL.coralDeep));
      cap.scale.set(0.32, 1, 1);
      cap.position.set(sx * (HEAD.a + 0.017), HEAD_C - 0.012, 0.0);
      this.headPivot.add(puck, cap);
    }

    // --- sprout -----------------------------------------------------------
    this.sprout = new THREE.Group();
    this.sprout.position.set(0.0, HEAD_C + HEAD.b - 0.008, 0.01);
    this.sprout.scale.setScalar(1.32);
    this.headPivot.add(this.sprout);
    const base = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), stemMat));
    base.scale.y = 0.55;
    this.sprout.add(base);
    this.stemSegs = [];
    let parent = this.sprout;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.y = i === 0 ? 0 : 0.032;
      const r0 = 0.0095 - i * 0.0018;
      const cyl = shadow(new THREE.Mesh(new THREE.CylinderGeometry(r0 - 0.0015, r0, 0.036, 12), stemMat));
      cyl.position.y = 0.016;
      seg.add(cyl);
      parent.add(seg);
      parent = seg;
      this.stemSegs.push(seg);
    }
    this.tip = new THREE.Group();
    this.tip.position.y = 0.033;
    parent.add(this.tip);
    this.leaves = [];
    for (const sx of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.rotation.y = sx > 0 ? Math.PI / 2 - 0.25 : -Math.PI / 2 - 0.25;
      const leaf = shadow(new THREE.Mesh(leafGeometry(0.105, 0.058), leafMat));
      pivot.add(leaf);
      this.tip.add(pivot);
      this.leaves.push({ pivot, leaf, sx });
    }
    this.bud = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.02, 18, 14), ceramic(COL.coral)));
    this.bud.scale.set(0.85, 1.2, 0.85);
    this.bud.position.y = 0.02;
    this.tip.add(this.bud);
    this.flower = new THREE.Group();
    this.flower.position.y = 0.022;
    const petalMat = new THREE.MeshPhysicalMaterial({ color: COL.petal, roughness: 0.55, sheen: 0.8, sheenColor: new THREE.Color(0xffd0c0), side: THREE.DoubleSide });
    for (let i = 0; i < 6; i++) {
      const p = new THREE.Group();
      p.rotation.y = (i / 6) * Math.PI * 2;
      const petal = shadow(new THREE.Mesh(leafGeometry(0.046, 0.034), petalMat));
      petal.rotation.x = -0.55;
      p.add(petal);
      this.flower.add(p);
    }
    const pollen = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshPhysicalMaterial({ color: COL.pollen, roughness: 0.7 }));
    pollen.position.y = 0.006;
    this.flower.add(pollen);
    this.tip.add(this.flower);

    // --- legs and boots ---------------------------------------------------
    this.legs = {};
    for (const side of ['L', 'R']) {
      const foot = new THREE.Group();
      const boot = shadow(new THREE.Mesh(bootGeometry(), rubber));
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.011, 10, 28), fabric);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(0, 0.079, -0.012);
      trim.scale.set(1, 1.1, 1);
      foot.add(boot, trim);
      rig.add(foot);
      const leg = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.037, 1, 20), this.body.material));
      rig.add(leg);
      this.legs[side] = { foot, leg, sx: side === 'L' ? 1 : -1 };
    }
  }

  setScale(s) {
    this.scale = s;
    this.rig.scale.setScalar(s);
    this.height = s;
    this.headRadius = 0.31 * s;
  }

  /** 0: two small leaves, 1: bigger leaves, 2: bud, 3: flower. Grows with the daily streak. */
  setSprout(stage) {
    this.sproutStage = clamp(Math.round(stage), 0, 3);
    const s = [0.78, 1.0, 1.06, 1.1][this.sproutStage];
    for (const l of this.leaves) l.leaf.scale.setScalar(s);
    this.bud.visible = this.sproutStage === 2;
    this.flower.visible = this.sproutStage === 3;
  }

  // ---- interface --------------------------------------------------------------------------

  setMood(mood) {
    this.mood = mood;
  }

  onPlaced() {
    this.prevX = this.root.position.x;
    this.resetFeet();
  }

  resetFeet() {
    Object.assign(this.feet.L, { x: FOOT_X, y: 0, z: FOOT_Z, pitch: 0 });
    Object.assign(this.feet.R, { x: -FOOT_X, y: 0, z: FOOT_Z, pitch: 0 });
  }

  onWalkStart(w) {
    const stride = STRIDE * (w.style === 'angry' ? 1.12 : w.style === 'sad' ? 0.82 : 1);
    const dist = w.dist / this.scale;
    w.n = Math.max(2, Math.round(dist / stride));
    w.stride = dist / w.n;
    w.k = -1;
    w.along = { L: 0, R: 0 };          // foot positions along the path, in rig units from the start
    w.swing = null;
    w.closing = null;
  }

  act(name) {
    return new Promise((resolve) => {
      const duration = ACTIONS[name];
      if (!duration) { resolve(); return; }
      if (this.action && this.action.resolve) this.action.resolve();
      const d = this.reducedMotion ? Math.min(duration, 0.9) : duration;
      this.action = { name, t: 0, d, resolve, fired: new Set() };
    });
  }

  // ---- activities ----------------------------------------------------------------------------

  get activityTier() { return 'hands'; }
  get poseTier() { return 'body'; }

  anchors(out = {}) {
    super.anchors(out);
    out.r = HEAD.b * this.scale;
    out.mouth = this.head.localToWorld((out.mouth || new THREE.Vector3()).set(0, -0.078, HEAD.c * 0.985));
    out.chest = this.bodyPivot.localToWorld((out.chest || new THREE.Vector3()).set(0, 0.16, 0.12));
    out.unit = 0.155 * this.scale;
    out.grip = 0.05 * this.scale;
    return out;
  }

  /** Shoulder-space target of one arm, kept within what the short arms can reach. Returns the distance used. */
  armTarget(side, world, out) {
    const arm = this.arms[side === 'l' ? 'L' : 'R'];
    const parent = arm.shoulder.parent;
    parent.updateWorldMatrix(true, false);
    out.copy(world);
    parent.worldToLocal(out).sub(arm.shoulder.position);
    const d = out.length();
    const use = clamp(d, 0.03, (ARM_A + ARM_B) * 0.985 * ARM_STRETCH);
    if (d > 1e-6) out.multiplyScalar(use / d); else out.set(0, -use, 0);
    return use;
  }

  clampReach(side, target, out = new THREE.Vector3()) {
    const arm = this.arms[side === 'l' ? 'L' : 'R'];
    this.armTarget(side, target, out);
    return arm.shoulder.parent.localToWorld(out.add(arm.shoulder.position));
  }

  handPosition(side, out = new THREE.Vector3()) {
    const arm = this.arms[side === 'l' ? 'L' : 'R'];
    return arm.elbow.localToWorld(out.set(0, -ARM_B * arm.stretch, 0));
  }

  handPoints(side, palm, elbow) {
    this.handPosition(side, palm);
    this.arms[side === 'l' ? 'L' : 'R'].elbow.getWorldPosition(elbow);
    return 0.061 * this.scale;                          // the mitt
  }

  setArmStretch(arm, s) {
    if (Math.abs(s - arm.stretch) < 1e-4) return;
    arm.stretch = s;
    arm.upper.scale.y = 1 + (s - 1) * 1.55; arm.upper.position.y = -0.05 * s;
    arm.elbow.position.y = -ARM_A * s;
    arm.fore.scale.y = 1 + (s - 1) * 1.7; arm.fore.position.y = -0.035 * s;
    arm.cuff.position.y = -0.054 * s - (s - 1) * 0.004;
    arm.mitt.position.y = -ARM_B * s;
    arm.thumb.position.y = -ARM_B * s + 0.02;
  }

  /** Two-segment reach on top of the pose: the mitt goes to the target, the elbow swings down and out. */
  applyReach(side, r) {
    const arm = this.arms[side === 'l' ? 'L' : 'R'];
    const T = Pip.v1; const dir = Pip.v2; const pole = Pip.v3; const E = Pip.v4;
    const d = this.armTarget(side, r.pos, T);
    dir.copy(T).normalize();
    // a toy robot's arms telescope: both segments lengthen just enough for the mitt to arrive
    const s = lerp(1, Math.max(1, d / ((ARM_A + ARM_B) * 0.94)), r.w);
    this.setArmStretch(arm, s);
    const A = ARM_A * s; const B = ARM_B * s;
    const x = (A * A - B * B + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, A * A - x * x));
    pole.set(arm.sx * 0.7, -1, -0.25);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-8) pole.set(arm.sx, 0, 0);
    pole.normalize();
    E.copy(dir).multiplyScalar(x).addScaledVector(pole, h);          // elbow, relative to the shoulder
    Pip.q1.setFromUnitVectors(Pip.down, Pip.v5.copy(E).normalize());
    Pip.v5.copy(T).sub(E).normalize().applyQuaternion(Pip.q3.copy(Pip.q1).invert());
    Pip.q2.setFromUnitVectors(Pip.down, Pip.v5);
    arm.shoulder.quaternion.slerp(Pip.q1, r.w);
    arm.elbow.quaternion.slerp(Pip.q2, r.w);
  }

  headPosition(out = new THREE.Vector3()) {
    return this.head.getWorldPosition(out);
  }
  topPosition(out = new THREE.Vector3()) {
    this.head.getWorldPosition(out);
    out.y += HEAD.b * this.scale;
    return out;
  }
  bounds() {
    const s = this.scale;
    return { x: this.root.position.x, y: 0.52 * s + this.jumpY * s, halfW: 0.37 * s, halfH: 0.6 * s };
  }

  // ---- per-frame --------------------------------------------------------------------------

  fire(action, key, atTime, event, payload) {
    if (atTime - action.t <= this.horizon && !action.fired.has(`cue-${key}`)) {
      action.fired.add(`cue-${key}`);
      this.cue(event, payload, atTime - action.t);
    }
    if (action.t >= atTime && !action.fired.has(key)) {
      action.fired.add(key);
      this.events.emit(event, payload);
      return true;
    }
    return false;
  }

  update(dt) {
    super.update(dt);
    dt = Math.min(dt, 0.05);
    this.setHorizon(dt);
    const t = this.time;
    const rm = this.reducedMotion;
    const P = {
      bodyY: 0, lean: 0, roll: 0, twist: 0, squash: 0, headPitch: 0, headYaw: 0, headRoll: 0,
      lRaise: 17, lSwing: 0, lElbowX: 10, lElbowZ: 0, rRaise: 17, rSwing: 0, rElbowX: 10, rElbowZ: 0,
      perk: 0.25, jump: 0, spin: 0, footL: 0, footR: 0, footLz: 0, footRz: 0
    };
    const mood = this.mood;
    let lookGain = 1;

    // --- breathing and mood stance ---
    this.breath += dt * (mood === 'calm' || mood === 'rest' ? 0.9 : mood === 'angry1' ? 1.5 : mood.startsWith('angry') ? 3.4 : 1.75);
    const br = Math.sin(this.breath);
    P.squash += br * (mood === 'calm' ? 0.022 : 0.011);
    P.headPitch += br * 0.7;
    P.lRaise += br * 1.2; P.rRaise += br * 1.2;
    if (!rm) { P.roll += Math.sin(t * 0.43) * 0.9; P.headRoll += Math.sin(t * 0.31 + 1) * 1.3; }

    if (mood === 'happy' || mood === 'content' || mood === 'greet') { P.perk = 1; P.headRoll += 3; }
    const anger = /^angry[1-6]$/.test(mood) ? Number(mood[5]) : 0;
    if (anger === 1) {            // disappointed: everything droops a little
      P.headPitch += 12; P.lean = 3; P.lRaise = 9; P.rRaise = 9; P.perk = -0.6; P.squash -= 0.02; lookGain = 0.5;
    } else if (anger === 2) {     // sulking: arms crossed
      P.lRaise = 30; P.rRaise = 30; P.lElbowZ = -84; P.rElbowZ = -84; P.lSwing = 26; P.rSwing = 26; P.lElbowX = 30; P.rElbowX = 30;
      P.headPitch += 5; P.perk = -0.2; P.lean = -2;
    } else if (anger === 3) {     // annoyed: hands on hips
      P.lRaise = 40; P.rRaise = 40; P.lElbowZ = -74; P.rElbowZ = -74; P.lSwing = -6; P.rSwing = -6; P.lElbowX = 8; P.rElbowX = 8;
      P.lean = 4; P.headPitch += 6; P.perk = -0.35;
    } else if (anger >= 4) {      // fists down, leaning in, shaking more with every level
      const j = (anger - 3) / 3;
      P.lRaise = 20 + anger; P.rRaise = 20 + anger; P.lElbowX = 4; P.rElbowX = 4; P.lSwing = -8; P.rSwing = -8;
      P.lean = 4 + anger * 0.9; P.headPitch += 7; P.perk = -0.45 - j * 0.35;
      if (!rm) { P.roll += Math.sin(t * 31) * 0.55 * j; P.headRoll += Math.sin(t * 37) * 0.9 * j; }
    }
    if (mood === 'relief') { P.perk = 0.7; P.headRoll += 4; P.headPitch += 3; }
    if (mood === 'rest') { P.headPitch += 9; P.perk = 0.4; P.lRaise = 12; P.rRaise = 12; lookGain = 0; }
    if (mood === 'sad' || mood === 'sleepy') {
      P.headPitch += 17; P.lean = 5; P.lRaise = 7; P.rRaise = 7; P.perk = -1; P.squash -= 0.035; lookGain = 0.3;
    }
    if (mood === 'calm') { P.headPitch -= 4; P.perk = 0.6; P.headRoll += 4; lookGain = 0; }
    if (mood === 'surprised') { P.lRaise = 46; P.rRaise = 46; P.perk = 1; P.squash += 0.05; }

    // --- walking ---
    const w = this.walk;
    if (w) this.updateWalk(dt, P);
    else if (!this.action || !this.action.feet) this.settleFeet(dt);

    // --- turning (a little hop hides the pivot) ---
    if (this.turn) {
      const hop = this.advanceTurn(dt);
      if (!rm) { P.jump += hop * 0.034; P.lRaise += hop * 16; P.rRaise += hop * 16; }
    }

    // --- one-shot actions ---
    const a = this.action;
    if (a) {
      a.t += dt;
      this.runAction(a, P, dt);
      this.stepVoices(a, a.t >= a.d);
      if (a.t >= a.d && this.action === a) { this.action = null; a.resolve(); }
    }

    // --- activity overlay (drinking, brushing, stretching ...) ---
    const g = this.gesture;
    if (g) {
      P.headPitch += g.headX || 0; P.headYaw += g.headY || 0; P.headRoll += g.headZ || 0;
      P.lean += g.pitch || 0; P.roll += g.lean || 0; P.twist += g.yaw || 0;
      P.bodyY += (g.y || 0) * 0.9; P.squash += g.squash || 0;
      if (g.armsUp) { for (const k of ['l', 'r']) { P[`${k}Raise`] = lerp(P[`${k}Raise`], 158, g.armsUp); P[`${k}ElbowX`] = lerp(P[`${k}ElbowX`], 4, g.armsUp); P[`${k}ElbowZ`] = lerp(P[`${k}ElbowZ`], 0, g.armsUp); P[`${k}Swing`] = lerp(P[`${k}Swing`], 0, g.armsUp); } }
      if (g.armsWide) for (const k of ['l', 'r']) {
        P[`${k}Raise`] = lerp(P[`${k}Raise`], 134, g.armsWide); P[`${k}Swing`] = lerp(P[`${k}Swing`], 10, g.armsWide);
        P[`${k}ElbowX`] = lerp(P[`${k}ElbowX`], 4, g.armsWide); P[`${k}ElbowZ`] = lerp(P[`${k}ElbowZ`], 0, g.armsWide);
      }
      if (g.shrug || g.shoulderBack) {
        const up = g.shrug || 0; const back = g.shoulderBack || 0;
        for (const k of ['l', 'r']) { P[`${k}Raise`] += 26 * up; P[`${k}Swing`] -= 38 * back; P[`${k}ElbowX`] += 22 * up; }
        P.lean -= 3 * back; P.bodyY += 0.014 * up;
      }
      const hips = Math.max(g.handsHips || 0, g.handsBack || 0);
      if (hips) for (const k of ['l', 'r']) {
        P[`${k}Raise`] = lerp(P[`${k}Raise`], 40, hips); P[`${k}ElbowZ`] = lerp(P[`${k}ElbowZ`], -74, hips);
        P[`${k}ElbowX`] = lerp(P[`${k}ElbowX`], 8, hips); P[`${k}Swing`] = lerp(P[`${k}Swing`], -6 - 34 * (g.handsBack || 0), hips);
      }
      if (g.lunge) {
        const k = Math.abs(g.lunge); const [f, b] = g.lunge > 0 ? ['L', 'R'] : ['R', 'L'];
        P[`foot${f}z`] += 0.12 * k; P[`foot${b}z`] -= 0.16 * k; P.bodyY -= 0.03 * k; P.lean += 4 * k;
      }
      if (g.march) {
        const s = Math.sin(g.marchPhase || 0);
        P.footL += Math.max(0, s) * 0.075 * g.march; P.footR += Math.max(0, -s) * 0.075 * g.march;
        P.lSwing += -s * 30 * g.march; P.rSwing += s * 30 * g.march; P.bodyY += Math.abs(s) * 0.012 * g.march;
      }
      lookGain = 0;
    }

    // --- looking at the pointer ---
    let lookX = 0; let lookY = 0;
    if (this.lookTarget && lookGain > 0 && !w) {
      const head = Pip.v1; this.head.getWorldPosition(head);
      const local = Pip.v2.copy(this.lookTarget).sub(head);
      local.applyAxisAngle(Pip.up, -this.root.rotation.y);
      const yaw = Math.atan2(local.x, Math.max(0.4, local.z));
      const pitch = Math.atan2(local.y, Math.max(0.6, Math.hypot(local.x, local.z)));
      lookX = clamp(yaw / (40 * DEG), -1, 1) * lookGain;
      lookY = clamp(pitch / (30 * DEG), -1, 1) * lookGain;
      P.headYaw += lookX * 15; P.headPitch -= lookY * 9;
    }
    this.faceLook.x = damp(this.faceLook.x, lookX, 11, dt);
    this.faceLook.y = damp(this.faceLook.y, lookY, 11, dt);

    // --- springs to nodes ---
    const ch = this.ch;
    const vx = (this.root.position.x - this.prevX) / Math.max(dt, 1e-4);
    this.prevX = this.root.position.x;
    const acc = (vx - this.vel) / Math.max(dt, 1e-4);
    this.vel = vx;
    const fwd = Math.sin(this.root.rotation.y);        // 1 when facing +x
    const speedF = (vx * fwd) / this.scale;            // forward speed in rig units
    for (const key of ['bodyY', 'lean', 'roll', 'twist', 'squash', 'headPitch', 'headYaw', 'headRoll',
      'lRaise', 'lSwing', 'lElbowX', 'lElbowZ', 'rRaise', 'rSwing', 'rElbowX', 'rElbowZ', 'perk']) {
      ch[key].target = P[key];
      ch[key].update(dt);
    }
    // secondary motion: sprout and scarf lag behind the body
    ch.sproutX.target = clamp(-speedF * 0.9 - (acc * fwd) * 0.012, -1.2, 1.2) + (mood.startsWith('angry') && !rm ? Math.sin(t * 43) * 0.12 : 0);
    ch.sproutZ.target = clamp(-ch.headRoll.velocity * 0.004 - ch.headYaw.velocity * 0.003, -0.8, 0.8);
    ch.sproutX.update(dt); ch.sproutZ.update(dt);
    ch.tailX.target = clamp(-speedF * 1.1, -1.1, 1.1);
    ch.tailZ.target = clamp(-ch.twist.velocity * 0.004 + ch.roll.value * 0.02, -0.6, 0.6);
    ch.tailX.update(dt); ch.tailZ.update(dt);
    // vertical velocity feeds the scarf and sprout a little
    const jumpVel = (P.jump - this.jumpY) / Math.max(dt, 1e-4);
    this.jumpY = P.jump;
    this.spin = P.spin;
    if (Math.abs(jumpVel) > 0.01) { ch.tailX.velocity += -jumpVel * 0.9 * dt * 60 * 0.02; ch.sproutX.velocity += jumpVel * 0.5 * dt; }

    const sq = clamp(ch.squash.value, -0.3, 0.17);
    this.squashNode.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    // the head keeps most of its shape while the body squashes and stretches
    this.headPivot.scale.set((1 - sq * 0.2) / (1 - sq * 0.5), (1 + sq * 0.4) / (1 + sq), (1 - sq * 0.2) / (1 - sq * 0.5));
    this.bodyPivot.position.set(ch.roll.value * 0.0012, HIP_Y + ch.bodyY.value + this.jumpY + Math.min(0, sq) * 0.05, 0);
    this.bodyPivot.rotation.set(ch.lean.value * DEG, ch.twist.value * DEG + this.spin, -ch.roll.value * DEG);
    this.headPivot.rotation.set(ch.headPitch.value * DEG, ch.headYaw.value * DEG, ch.headRoll.value * DEG);
    for (const side of ['L', 'R']) {
      const arm = this.arms[side]; const k = side === 'L' ? 'l' : 'r';
      arm.shoulder.rotation.set(-ch[`${k}Swing`].value * DEG, 0, arm.sx * ch[`${k}Raise`].value * DEG);
      arm.elbow.rotation.set(-ch[`${k}ElbowX`].value * DEG, 0, arm.sx * ch[`${k}ElbowZ`].value * DEG);
      const reach = this.reach[k];
      if (reach && reach.w > 0.002) this.applyReach(k, reach); else this.setArmStretch(arm, 1);
    }
    // sprout: bend spread over three segments, leaves open with the mood
    const perk = ch.perk.value;
    const bendX = ch.sproutX.value * 0.5 + (perk < 0 ? -perk * 0.5 : 0.06);
    const bendZ = ch.sproutZ.value * 0.5 + 0.1;
    for (const seg of this.stemSegs) seg.rotation.set(bendX, 0, bendZ);
    for (const l of this.leaves) {
      const open = lerp(0.05, -0.62, smoothstep(-1, 1, perk)) + Math.sin(t * 2.1 + l.sx) * 0.03;
      l.leaf.rotation.x = open;
    }
    for (const tail of this.tails) {
      const b = tail.userData.base;
      tail.rotation.set(b.x + ch.tailX.value * (1 + b.x), 0, b.z + ch.tailZ.value);
    }

    this.updateLegs(P);
    this.updateFace(dt);
  }

  settleFeet(dt) {
    const k = 1 - Math.exp(-14 * dt);
    for (const side of ['L', 'R']) {
      const f = this.feet[side]; const sx = side === 'L' ? 1 : -1;
      f.x += (sx * FOOT_X - f.x) * k; f.z += (FOOT_Z - f.z) * k; f.y += (0 - f.y) * k; f.pitch += (0 - f.pitch) * k;
    }
  }

  updateWalk(dt, P) {
    const w = this.walk;
    const style = w.style;
    const speed = this.walkSpeed * this.scale * (style === 'angry' ? 1.45 : style === 'sad' ? 0.66 : style === 'happy' ? 1.12 : 1);
    const liftH = style === 'angry' ? 0.075 : style === 'sad' ? 0.022 : style === 'happy' ? 0.06 : 0.045;
    if (!w.closing) {
      const moved = this.advanceWalk(dt, speed);
      const s = w.s / this.scale;                     // rig units travelled
      const total = w.n * w.stride;
      const k = Math.min(w.n - 1, Math.floor(s / w.stride));
      if (k !== w.k) {
        if (w.swing) { w.along[w.swing.side] = w.swing.to; this.events.emit('footstep', { style, side: w.swing.side }); this.ch.squash.kick(-0.35); }
        w.k = k;
        const side = k % 2 === 0 ? 'R' : 'L';
        w.swing = { side, from: w.along[side], to: (k + 1) * w.stride + (k < w.n - 1 ? w.stride * 0.5 : 0) };
      }
      const u = clamp((s - k * w.stride) / w.stride, 0, 1);
      const sw = w.swing;
      // the swinging foot lands when the stride is used up: announce it at the speed of this moment
      const landsIn = ((k + 1) * w.stride - s) / Math.max(1e-4, moved / this.scale / dt);
      if (landsIn <= this.horizon && w.cued !== k) { w.cued = k; this.cue('footstep', { style, side: sw.side }, landsIn); }
      const e = ease.smoother(u);
      w.along[sw.side] = lerp(sw.from, sw.to, e);
      const lift = Math.sin(Math.PI * u) ** 0.85 * liftH;
      const pitch = Math.sin(Math.PI * 2 * u) * -0.42;
      // foot positions in the rig frame (rig faces the walking direction: +z is forward)
      for (const side of ['L', 'R']) {
        const f = this.feet[side]; const sx = side === 'L' ? 1 : -1;
        f.x = sx * FOOT_X * 0.9; f.z = w.along[side] - s + FOOT_Z;
        f.y = side === sw.side ? lift : 0; f.pitch = side === sw.side ? pitch : 0;
      }
      const ph = Math.PI * (s / w.stride);
      const stance = sw.side === 'L' ? -1 : 1;        // lean over the standing foot
      const bobAmp = style === 'happy' ? 0.03 : style === 'sad' ? 0.006 : 0.014;
      P.bodyY += Math.sin(Math.PI * u) * bobAmp - 0.004;
      P.roll += stance * Math.sin(Math.PI * u) * (style === 'angry' ? 5.5 : 3.6);
      P.twist += Math.cos(ph) * 7;
      P.lean += style === 'angry' ? 11 : style === 'sad' ? 8 : 4;
      const armA = style === 'angry' ? 40 : style === 'sad' ? 9 : 27;
      P.lSwing += -Math.cos(ph) * armA; P.rSwing += Math.cos(ph) * armA;
      P.lElbowX += 14 + Math.max(0, -Math.cos(ph)) * 16; P.rElbowX += 14 + Math.max(0, Math.cos(ph)) * 16;
      P.headPitch += style === 'sad' ? 12 : -1;
      P.headRoll += stance * Math.sin(Math.PI * u) * -2;
      if (s >= total - 1e-5) {
        w.along[sw.side] = sw.to;
        this.events.emit('footstep', { style, side: sw.side });
        const other = sw.side === 'L' ? 'R' : 'L';
        w.closing = { side: other, from: w.along[other], t: 0, d: 0.2 };
      }
    } else {
      // the trailing foot steps up beside the other one
      const c = w.closing;
      c.t += dt;
      if (c.d - c.t <= this.horizon && !c.cued) { c.cued = true; this.cue('footstep', { style, side: c.side }, c.d - c.t); }
      const u = clamp(c.t / c.d, 0, 1);
      const total = w.n * w.stride;
      const f = this.feet[c.side];
      f.z = lerp(c.from, total, ease.inOutCubic(u)) - total + FOOT_Z;
      f.y = Math.sin(Math.PI * u) * liftH * 0.8;
      f.x = (c.side === 'L' ? 1 : -1) * lerp(FOOT_X * 0.9, FOOT_X, u);
      const o = this.feet[c.side === 'L' ? 'R' : 'L'];
      o.z = FOOT_Z; o.y = 0; o.x = (c.side === 'L' ? -1 : 1) * lerp(FOOT_X * 0.9, FOOT_X, u);
      if (u >= 1) {
        this.events.emit('footstep', { style, side: c.side });
        this.ch.squash.kick(-0.5);
        this.resetFeet();
        this.finishWalk();
      }
    }
  }

  runAction(a, P) {
    const t = a.t; const rm = this.reducedMotion;
    const seg = (t0, t1) => clamp((t - t0) / (t1 - t0), 0, 1);
    const pulse = (t0, t1) => { const k = seg(t0, t1); return k <= 0 || k >= 1 ? 0 : Math.sin(Math.PI * k); };
    const hop = (t0, dur, h) => { const k = (t - t0) / dur; return k > 0 && k < 1 ? 4 * h * k * (1 - k) : 0; };
    a.feet = false;
    switch (a.name) {
      case 'greet': {
        const up = ease.outBack(seg(0.05, 0.42)) * (1 - seg(1.4, 1.7));
        P.rRaise = lerp(P.rRaise, 124 + Math.sin(t * 13.5) * 15, up);
        P.rElbowZ = lerp(0, 14 + Math.sin(t * 13.5 + 0.7) * 16, up);
        P.rElbowX = lerp(P.rElbowX, 0, up);
        P.headRoll += -7 * up; P.roll += -2.5 * up;
        P.jump += rm ? 0 : hop(0.02, 0.3, 0.035);
        P.squash += -pulse(0, 0.12) * 0.1 + pulse(0.3, 0.46) * -0.08;
        break;
      }
      case 'waveBye': {
        const up = ease.outBack(seg(0.0, 0.3)) * (1 - seg(0.95, 1.2));
        P.lRaise = lerp(P.lRaise, 120 + Math.sin(t * 14) * 14, up);
        P.lElbowZ = lerp(0, 12 + Math.sin(t * 14 + 0.7) * 15, up);
        P.headRoll += 6 * up;
        break;
      }
      case 'cheer': {
        // anticipation, a big spinning jump, a smaller hop, then arms up
        const crouch = pulse(0.0, 0.3);
        P.squash += -crouch * 0.24;
        P.lSwing += -crouch * 30; P.rSwing += -crouch * 30;
        const j1 = rm ? 0 : hop(0.2, 0.62, 0.3);
        const j2 = rm ? 0 : hop(0.98, 0.42, 0.13);
        const j3 = rm ? 0 : hop(1.52, 0.34, 0.07);
        P.jump += j1 + j2 + j3;
        if (!rm) P.spin = ease.inOutCubic(seg(0.24, 0.8)) * Math.PI * 2;
        const armsUp = smoothstep(0.16, 0.36, t) * (1 - smoothstep(2.15, 2.5, t));
        P.lRaise = lerp(P.lRaise, 136 + Math.sin(t * 16) * 10, armsUp);
        P.rRaise = lerp(P.rRaise, 136 - Math.sin(t * 16) * 10, armsUp);
        P.lElbowZ = lerp(0, 14, armsUp); P.rElbowZ = lerp(0, 14, armsUp);
        P.squash += (j1 > 0.02 ? 0.12 : 0) + pulse(0.82, 0.98) * -0.26 + pulse(1.4, 1.52) * -0.16 + pulse(1.86, 1.98) * -0.1;
        P.headPitch += -8 * armsUp;
        this.fire(a, 'apex', 0.5, 'apex');
        this.fire(a, 'land1', 0.82, 'land', { strength: 1 });
        this.fire(a, 'land2', 1.4, 'land', { strength: 0.6 });
        this.fire(a, 'land3', 1.86, 'land', { strength: 0.35 });
        break;
      }
      case 'pout': {
        // level 1, disappointed: droops, a slow shake of the head and a small sigh
        const k = smoothstep(0.05, 0.45, t) * (1 - smoothstep(1.9, 2.3, t));
        P.headPitch += 9 * k; P.lean += 4 * k; P.squash -= 0.05 * k; P.perk = lerp(P.perk, -1, k);
        P.headYaw += Math.sin(clamp((t - 0.5) * 6.5, 0, Math.PI * 3)) * 15 * k;
        P.lRaise = lerp(P.lRaise, 6, k); P.rRaise = lerp(P.rRaise, 6, k);
        this.fire(a, 'huff', 1.5, 'huff', { soft: true });
        break;
      }
      case 'sulk': {
        // level 2: arms stay crossed, turns away with a "hmph", one glance back over the shoulder
        const dir = -(this.pointDir || -1);
        const away = ease.inOutCubic(seg(0.05, 0.5)) * (1 - ease.inOutCubic(seg(2.3, 2.7)));
        const glance = pulse(1.3, 1.95);
        P.twist += 30 * away * dir;
        P.headYaw += (18 - 46 * glance) * away * dir;
        P.headPitch += -9 * away * (1 - glance);
        P.squash += pulse(0.3, 0.62) * 0.08;
        this.fire(a, 'huff', 0.42, 'huff');
        break;
      }
      case 'tap': {
        // level 3: hands on hips, an impatient foot tap, then points straight at you
        a.feet = true;
        let lift = 0;
        [0.3, 0.6, 0.9, 1.2, 1.5].forEach((t0, i) => {
          const k = (t - t0) / 0.26;
          if (k > 0 && k < 1) lift = Math.sin(Math.PI * k) * 0.05;
          this.fire(a, `tp${i}`, t0 + 0.24, 'footstep', { style: 'tap' });
        });
        this.settleFeet(1 / 60);
        this.feet.R.y = lift; this.feet.R.pitch = -lift * 7;
        const pointing = smoothstep(1.75, 2.0, t) * (1 - smoothstep(2.5, 2.8, t));
        P.rSwing = lerp(P.rSwing, 84 + Math.sin(t * 15) * 5, pointing); P.rRaise = lerp(P.rRaise, 8, pointing);
        P.rElbowX = lerp(P.rElbowX, 0, pointing); P.rElbowZ = lerp(P.rElbowZ, 0, pointing);
        P.lean += 7 * pointing; P.headPitch += 3 * pointing; P.headRoll += Math.sin(t * 6) * 2 * (1 - pointing);
        break;
      }
      case 'rage': {
        // level 5: leans right in with shaking fists and four fast stomps
        a.feet = true;
        const times = [0.5, 0.95, 1.4, 1.85];
        let lift = 0; let side = 'R';
        times.forEach((t0, i) => {
          const k = (t - t0) / 0.26;
          if (k > 0 && k < 1) {
            lift = k < 0.7 ? ease.outCubic(k / 0.7) * 0.12 : (1 - ease.inCubic((k - 0.7) / 0.3)) * 0.12;
            side = i % 2 ? 'L' : 'R';
          }
          if (this.fire(a, `rg${i}`, t0 + 0.26, 'stomp', { strength: 1.1, side: i % 2 ? 'L' : 'R' })) this.ch.squash.kick(-2.0);
        });
        this.settleFeet(1 / 60);
        this.feet[side].y = lift; this.feet[side].pitch = -lift * 2.2;
        const k = smoothstep(0.1, 0.3, t) * (1 - smoothstep(2.6, 3.0, t));
        const sh = rm ? 0 : Math.sin(t * 22);
        P.lRaise = lerp(P.lRaise, 62 + sh * 12, k); P.rRaise = lerp(P.rRaise, 62 - sh * 12, k);
        P.lElbowX = lerp(P.lElbowX, 74, k); P.rElbowX = lerp(P.rElbowX, 74, k);
        P.lSwing = lerp(P.lSwing, 28, k); P.rSwing = lerp(P.rSwing, 28, k);
        P.lean += 11 * k; P.headPitch += -5 * k; P.headYaw += (rm ? 0 : Math.sin(t * 17)) * 6 * k;
        P.roll += (side === 'R' ? 1 : -1) * (lift / 0.12) * 4;
        this.fire(a, 'steam1', 0.15, 'steam');
        this.fire(a, 'steam2', 1.6, 'steam');
        break;
      }
      case 'celebrate': {
        // streak milestone: two spinning jumps, two little hops, then a bow
        const crouch = pulse(0.0, 0.28);
        P.squash += -crouch * 0.24;
        const j1 = rm ? 0 : hop(0.2, 0.6, 0.3);
        const j2 = rm ? 0 : hop(1.0, 0.66, 0.36);
        const j3 = rm ? 0 : hop(1.9, 0.4, 0.12);
        const j4 = rm ? 0 : hop(2.42, 0.32, 0.07);
        P.jump += j1 + j2 + j3 + j4;
        if (!rm) P.spin = (ease.inOutCubic(seg(0.24, 0.78)) + ease.inOutCubic(seg(1.04, 1.64))) * Math.PI * 2;
        const armsUp = smoothstep(0.16, 0.36, t) * (1 - smoothstep(2.85, 3.15, t));
        P.lRaise = lerp(P.lRaise, 138 + Math.sin(t * 16) * 12, armsUp);
        P.rRaise = lerp(P.rRaise, 138 - Math.sin(t * 16) * 12, armsUp);
        P.lElbowZ = lerp(0, 14, armsUp); P.rElbowZ = lerp(0, 14, armsUp);
        P.squash += (j1 + j2 > 0.02 ? 0.12 : 0) + pulse(0.8, 0.96) * -0.24 + pulse(1.66, 1.84) * -0.28 + pulse(2.3, 2.42) * -0.14;
        P.headPitch += -8 * armsUp;
        const bow = pulse(3.0, 3.7);
        P.lean += 15 * bow; P.headPitch += 12 * bow;
        this.fire(a, 'apex', 0.5, 'apex');
        this.fire(a, 'land1', 0.8, 'land', { strength: 1 });
        this.fire(a, 'apex2', 1.33, 'apex');
        this.fire(a, 'land2', 1.66, 'land', { strength: 1 });
        this.fire(a, 'land3', 2.3, 'land', { strength: 0.5 });
        break;
      }
      case 'relief': {
        // the storm is over: a big breath in, a long breath out, shoulders melt
        const inhale = pulse(0.0, 0.7);
        const out = smoothstep(0.6, 1.0, t) * (1 - smoothstep(1.6, 2.0, t));
        P.squash += inhale * 0.12 - out * 0.1;
        P.lRaise += inhale * 14 - out * 6; P.rRaise += inhale * 14 - out * 6;
        P.headPitch += -6 * inhale + 9 * out; P.headRoll += 6 * out; P.lean += 4 * out;
        this.fire(a, 'huff', 0.7, 'huff', { soft: true });
        break;
      }
      case 'point': {
        // points at the speech bubble, looks at it, then back at you
        const k = ease.outBack(seg(0.05, 0.4)) * (1 - seg(1.3, 1.6));
        const d = this.pointDir || -1;
        const arm = d < 0 ? 'r' : 'l';
        P[`${arm}Raise`] = lerp(P[`${arm}Raise`], 80 + Math.sin(t * 10) * 5, k);
        P[`${arm}ElbowX`] = lerp(P[`${arm}ElbowX`], 0, k); P[`${arm}ElbowZ`] = lerp(P[`${arm}ElbowZ`], 0, k);
        P[`${arm}Swing`] = lerp(P[`${arm}Swing`], 8, k);
        P.headYaw += d * 24 * k * (t < 0.95 ? 1 : 0.15);
        P.roll += d * 3 * k;
        break;
      }
      case 'glare': {
        // leans in and stares
        const k = smoothstep(0, 0.4, t) * (1 - smoothstep(1.6, 2.0, t));
        P.lean += 14 * k; P.headPitch += -6 * k; P.squash -= 0.03 * k;
        if (!rm) P.roll += Math.sin(t * 34) * 0.5 * k;
        break;
      }
      case 'stomp': {
        a.feet = true;
        const times = [0.3, 0.86, 1.42];
        let lift = 0; let side = 'R';
        times.forEach((t0, i) => {
          const k = (t - t0) / 0.3;
          if (k > 0 && k < 1) {
            lift = k < 0.72 ? ease.outCubic(k / 0.72) * 0.115 : (1 - ease.inCubic((k - 0.72) / 0.28)) * 0.115;
            side = i % 2 ? 'L' : 'R';
          }
          if (this.fire(a, `st${i}`, t0 + 0.3, 'stomp', { strength: 0.7 + i * 0.15, side: i % 2 ? 'L' : 'R' })) this.ch.squash.kick(-1.6);
        });
        this.settleFeet(1 / 60);
        this.feet[side].y = lift;
        this.feet[side].pitch = -lift * 2.2;
        P.roll += (side === 'R' ? 1 : -1) * (lift / 0.115) * 4.5;
        P.lean += 4;
        P.headYaw += Math.sin(t * 15) * 5 * (1 - seg(1.9, 2.4));
        P.lRaise += 8; P.rRaise += 8; P.lSwing -= 6; P.rSwing -= 6;
        this.fire(a, 'steam1', 0.15, 'steam');
        this.fire(a, 'steam2', 1.5, 'steam');
        break;
      }
      case 'tantrum': {
        // jumps up and down with flailing arms, then one last big stomp
        const hops = [0.3, 0.66, 1.02, 1.38, 1.74];
        let j = 0;
        hops.forEach((t0, i) => {
          j += rm ? 0 : hop(t0, 0.3, 0.085 + (i % 2) * 0.02);
          if (this.fire(a, `ta${i}`, t0 + 0.3, 'stomp', { strength: 0.9, side: i % 2 ? 'L' : 'R' })) this.ch.squash.kick(-2.0);
        });
        const big = rm ? 0 : hop(2.2, 0.46, 0.2);
        if (this.fire(a, 'big', 2.66, 'stomp', { strength: 1.5, side: 'both' })) this.ch.squash.kick(-3.2);
        P.jump += j + big;
        const flail = smoothstep(0.2, 0.4, t) * (1 - smoothstep(2.0, 2.2, t));
        P.lRaise = lerp(P.lRaise, 95 + Math.sin(t * 17.5) * 62, flail);
        P.rRaise = lerp(P.rRaise, 95 - Math.sin(t * 17.5) * 62, flail);
        P.lElbowX = lerp(P.lElbowX, 20, flail); P.rElbowX = lerp(P.rElbowX, 20, flail);
        P.headPitch += -12 * flail + pulse(2.6, 3.1) * 12;
        P.headRoll += Math.sin(t * 21) * 5 * flail;
        const fin = smoothstep(2.2, 2.5, t) * (1 - smoothstep(3.0, 3.3, t));
        P.lRaise = lerp(P.lRaise, 60, fin); P.rRaise = lerp(P.rRaise, 60, fin);
        P.lean += fin * 12;
        this.fire(a, 'steam1', 0.2, 'steam');
        this.fire(a, 'steam2', 1.3, 'steam');
        this.fire(a, 'steam3', 2.7, 'steam');
        break;
      }
      case 'nod': {
        P.headPitch += Math.sin(clamp(t * 9.5, 0, Math.PI * 2 * 1.25)) * 12 * (1 - seg(0.6, 0.8));
        P.squash += pulse(0.0, 0.3) * -0.04;
        break;
      }
      case 'bow': {
        const k = pulse(0.0, 1.0);
        P.lean += 16 * k; P.headPitch += 14 * k;
        break;
      }
      case 'sigh': {
        P.squash += pulse(0.0, 0.7) * 0.1 - smoothstep(0.6, 1.1, t) * (1 - smoothstep(1.4, 1.7, t)) * 0.07;
        P.headPitch += smoothstep(0.6, 1.1, t) * 9;
        P.lRaise += pulse(0, 0.7) * 10; P.rRaise += pulse(0, 0.7) * 10;
        this.fire(a, 'huff', 0.75, 'huff', { soft: true });
        break;
      }
      case 'startle': {
        P.jump += rm ? 0 : hop(0.0, 0.3, 0.06);
        P.squash += pulse(0.0, 0.14) * 0.16;
        const k = pulse(0.0, 0.7);
        P.lRaise += 40 * k; P.rRaise += 40 * k;
        break;
      }
      default: break;
    }
  }

  updateLegs(P) {
    const hipL = Pip.v1; const tmp = Pip.v2; const mid = Pip.v3;
    const jump = this.jumpY;
    this.root.updateWorldMatrix(true, true);
    for (const side of ['L', 'R']) {
      const leg = this.legs[side]; const f = this.feet[side];
      const tuck = jump > 0.01 ? Math.min(0.035, jump * 0.35) : 0;
      const extra = side === 'L' ? P.footL : P.footR;
      const fz = f.z + (side === 'L' ? P.footLz : P.footRz);
      leg.foot.position.set(f.x, f.y + jump + tuck + extra, fz);
      leg.foot.rotation.set(f.pitch + (jump > 0.01 ? 0.35 * Math.min(1, jump * 8) : 0), 0, 0);
      // hip socket in rig space
      hipL.set(leg.sx * 0.084, -0.012, 0.0);
      this.squashNode.localToWorld(hipL);
      this.rig.worldToLocal(hipL);
      tmp.set(f.x, leg.foot.position.y + 0.07, fz - 0.008);
      mid.copy(hipL).add(tmp).multiplyScalar(0.5);
      leg.leg.position.copy(mid);
      const dir = tmp.sub(hipL);
      const len = Math.max(0.02, dir.length());
      leg.leg.scale.set(1, len, 1);
      leg.leg.quaternion.setFromUnitVectors(Pip.down, dir.normalize());
    }
  }

  updateFace(dt) {
    const target = faceTarget(this.mood);
    const f = this.face;
    const k = 1 - Math.exp(-13 * dt);
    for (const key of Object.keys(target)) f[key] += (target[key] - f[key]) * k;
    // blinking (not while the eyes are already closed or smiling shut)
    const b = this.blink;
    let lid = 1;
    if (b.t >= 0) {
      b.t += dt;
      const u = b.t / 0.13;
      lid = u < 0.5 ? 1 - u * 2 : (u - 0.5) * 2;
      if (u >= 1) { lid = 1; b.t = -1; if (b.double) { b.double = false; b.next = 0.09; } else b.next = rand(2.2, 5.5); }
    } else {
      b.next -= dt;
      if (b.next <= 0 && target.open > 0.5 && target.smile < 0.5) { b.t = 0; if (Math.random() < 0.18 && !b.double) b.double = true; }
    }
    const u = this.faceUniforms;
    const g = this.gesture;
    const shut = g ? clamp(g.eyes || 0, 0, 1) : 0;
    const say = g ? clamp(g.mouth || 0, 0, 1) : 0;
    this.gShut = damp(this.gShut || 0, shut, 12, dt);
    this.gSay = damp(this.gSay || 0, say, 16, dt);
    u.uEye.value.set(f.open * clamp(lid, 0.04, 1) * (1 - this.gShut * 0.94), f.smile, f.angry, f.sad);
    u.uEye2.value.set(f.wide, this.faceLook.x, this.faceLook.y, f.tint);
    u.uMouth.value.set(f.curve, Math.max(f.mouthOpen * (1 - this.gSay * 0.5), this.gSay), lerp(f.mouthW, 0.5, this.gSay * 0.6), Math.max(f.blush, g ? (g.blush || 0) : 0));
    // chest light follows the mood
    const angry = f.tint;
    this.chestMat.emissive.setRGB(lerp(1.0, 1.0, angry), lerp(0.85, 0.2, angry), lerp(0.62, 0.1, angry));
    this.chestMat.emissiveIntensity = 0.95 + Math.sin(this.breath) * 0.35 + angry * 0.8;
  }

  dispose() {
    super.dispose();
    disposeTree(this.rig);
  }
}
Pip.v1 = new THREE.Vector3();
Pip.v2 = new THREE.Vector3();
Pip.v3 = new THREE.Vector3();
Pip.v4 = new THREE.Vector3();
Pip.v5 = new THREE.Vector3();
Pip.q1 = new THREE.Quaternion();
Pip.q2 = new THREE.Quaternion();
Pip.q3 = new THREE.Quaternion();
Pip.up = new THREE.Vector3(0, 1, 0);
Pip.down = new THREE.Vector3(0, -1, 0);
