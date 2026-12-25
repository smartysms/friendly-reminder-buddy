// Common contract for every character on the stage (Pip and imported models).
// The director only talks to this interface, so any character can play any reminder.
import * as THREE from 'three';
import { makeEmitter, clamp, ease, DEG } from '../common/util.js';

export const EMOTIONS = ['idle', 'greet', 'happy', 'angry1', 'angry2', 'angry3', 'sad', 'surprised'];

/** Which one-shot body action goes with each emotion. */
export const EMOTION_ACTION = {
  greet: 'greet', happy: 'cheer', angry1: 'pout', angry2: 'stomp', angry3: 'tantrum', sad: 'sigh', surprised: 'startle'
};

export class CharacterBase {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'character-root';
    this.events = makeEmitter();       // footstep, stomp, apex, land, huff, steam; and 'cue', see cue()
    this.lead = 0;                     // seconds a sound has to be known before the pose it belongs to
    this.horizon = 0.03;               // the same plus the length of a frame; set every update
    this.height = 1;                   // standing height in world units
    this.mood = 'neutral';
    this.lookTarget = null;            // world-space point the character looks at, or null
    this.reducedMotion = false;
    this.walkSpeed = 0.62;             // world units per second
    this.walk = null;
    this.turn = null;
    this.action = null;
    this.time = 0;
    this.kind = 'base';
    this.labels = {};                  // per emotion: how it is shown (native face, built-in motion, ...)
    this.pointDir = -1;                // world x direction of the speech bubble
    this.gesture = null;               // per-frame overlay while an activity plays (head, lean, eyes, mouth)
    this.reach = { l: null, r: null }; // per-frame hand targets { pos: Vector3 (world), w } while an activity plays
    this.standTurn = 0;          // radians turned toward the speech bubble while standing (three-quarter view)
    this.lightResponse = 1;      // how much of a mood's rim-light colour this character should receive
    this.headRadius = 0.3;
    this.disposed = false;
  }

  /** Puts the character somewhere at once (no animation). */
  place(x, yaw = 0) {
    this.root.position.set(x, 0, 0);
    this.root.rotation.set(0, yaw, 0);
    this.walk = null; this.turn = null;
    this.onPlaced();
  }
  onPlaced() {}

  setMood(mood) { this.mood = mood; }
  setLook(target) { this.lookTarget = target; }
  setReducedMotion(flag) { this.reducedMotion = !!flag; }

  /** Walks along x to `targetX`. Resolves on arrival. `style`: normal | happy | angry | sad. */
  walkTo(targetX, style = 'normal') {
    return new Promise((resolve) => {
      const from = this.root.position.x;
      const dist = Math.abs(targetX - from);
      if (dist < 0.01) { resolve(); return; }
      if (this.walk && this.walk.resolve) this.walk.resolve();
      this.walk = { from, to: targetX, dir: Math.sign(targetX - from), dist, s: 0, style, resolve, t: 0 };
      this.root.rotation.y = this.walk.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.onWalkStart(this.walk);
    });
  }
  onWalkStart() {}
  onWalkEnd() {}

  /** Speed profile with an eased start and stop. Returns the distance moved this frame. */
  advanceWalk(dt, speed) {
    const w = this.walk;
    const acc = Math.min(0.28, w.dist * 0.3);
    const up = clamp(w.s / acc, 0, 1);
    const down = clamp((w.dist - w.s) / acc, 0, 1);
    const k = Math.min(0.22 + 0.78 * ease.outQuad(up), 0.16 + 0.84 * ease.outQuad(down));
    const step = Math.min(w.dist - w.s, speed * k * dt);
    w.s += step;
    w.t += dt;
    this.root.position.x = w.from + w.dir * w.s;
    return step;
  }

  finishWalk() {
    const w = this.walk;
    if (!w) return;
    this.root.position.x = w.to;
    this.walk = null;
    this.onWalkEnd(w);
    w.resolve();
  }

  /** Turns to a yaw (0 faces the viewer). */
  turnTo(yaw, duration = 0.42) {
    return new Promise((resolve) => {
      let from = this.root.rotation.y;
      let delta = yaw - from;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      if (Math.abs(delta) < 1 * DEG) { this.root.rotation.y = yaw; resolve(); return; }
      if (this.turn && this.turn.resolve) this.turn.resolve();
      this.turn = { from, delta, t: 0, d: this.reducedMotion ? 0.01 : duration, resolve };
    });
  }

  advanceTurn(dt) {
    const tr = this.turn;
    if (!tr) return 0;
    tr.t += dt;
    const k = clamp(tr.t / tr.d, 0, 1);
    this.root.rotation.y = tr.from + tr.delta * ease.inOutCubic(k);
    if (k >= 1) { this.turn = null; tr.resolve(); }
    return Math.sin(Math.PI * k);     // 0..1..0, handy for a little hop
  }

  // ---- sound, on the clock of the animation ------------------------------------------------------
  // The speakers are later than the screen. So everything audible is announced by a 'cue' event shortly before
  // its pose is drawn ({ name, in: seconds from this frame, ... }), read off the animation itself; the plain
  // event of the same name still fires at the pose, for dust, shock waves and the like.

  setHorizon(dt) { this.horizon = this.lead + dt * 1.5; }
  cue(name, payload, wait = 0) { this.events.emit('cue', { ...payload, name, in: Math.max(0, wait) }); }

  /** The words that go with the current action, timed on its clock. Interrupting the action ends them. */
  speak(voices) {
    const list = [...voices].sort((a, b) => a.at - b.at);
    const a = this.action;
    // with reduced motion the action is cut short: there is no movement to follow, so it is simply spoken
    if (!a || this.reducedMotion) { for (const v of list) this.cue('voice', { voice: v }, v.at); return; }
    a.voices = list; a.said = 0;
  }
  /** Call after the action's clock moved. `all` when it ends by itself and its last words are still to come. */
  stepVoices(a, all = false) {
    while (a.voices && a.said < a.voices.length && (all || a.voices[a.said].at - a.t <= this.horizon)) {
      const v = a.voices[a.said]; a.said += 1;
      this.cue('voice', { voice: v }, v.at - a.t);
    }
  }

  /** One-shot body action. Resolves when it is over. */
  act(name) { return Promise.resolve(name); }
  /** Stops the current one-shot at once. */
  stopAction() {
    const a = this.action;
    this.action = null;
    if (a && a.resolve) a.resolve();
  }

  headPosition(out = new THREE.Vector3()) {
    return out.set(this.root.position.x, this.height * 0.78, 0);
  }
  topPosition(out = new THREE.Vector3()) {
    return out.set(this.root.position.x, this.height, 0);
  }
  // ---- activities: where things are on the body, and hands that can reach ----------------------

  /** 'body': has a neck, arms and legs that can take a pose. 'simple': the whole figure tips, bobs and squashes. */
  get poseTier() { return 'simple'; }
  /** While a routine runs, poses replace the model's own idle clip. */
  setPosing(_on) {}

  /** 'hands': arms reach for props. 'floating': props float beside the character. */
  get activityTier() { return 'floating'; }

  /**
   * Head centre and radius, facing, chest, mouth (world), a size unit for props and how far in front of
   * the hand joint a held prop sits. `right` is the character's own right-hand side.
   */
  anchors(out = {}) {
    const yaw = this.root.rotation.y;
    out.fwd = (out.fwd || new THREE.Vector3()).set(Math.sin(yaw), 0, Math.cos(yaw));
    out.right = (out.right || new THREE.Vector3()).set(-Math.cos(yaw), 0, Math.sin(yaw));
    out.head = this.headPosition(out.head || new THREE.Vector3());
    out.r = this.headRadius;
    out.chest = (out.chest || new THREE.Vector3()).set(this.root.position.x, this.height * 0.45, this.root.position.z);
    out.mouth = (out.mouth || new THREE.Vector3()).copy(out.head).addScaledVector(out.fwd, out.r * 0.9);
    out.mouth.y -= out.r * 0.3;
    out.hands = this.activityTier === 'hands';
    out.unit = clamp(this.headRadius * 0.62, this.height * 0.09, this.height * 0.17);
    out.grip = out.unit * 0.2;
    out.height = this.height;
    return out;
  }
  /** Nearest point to `target` (world) the hand of that side ('l' | 'r') can get to. */
  clampReach(_side, target, out = new THREE.Vector3()) { return out.copy(target); }
  handPosition(_side, _out) { return null; }
  /** Puts the palm centre and elbow of one hand (world) in `palm` and `elbow`; returns how thick the hand is, 0 without hands. */
  handPoints(_side, _palm, _elbow) { return 0; }

  /** Rough silhouette for hit testing, in world units around the root. */
  bounds() {
    return { x: this.root.position.x, y: this.height * 0.5, halfW: this.height * 0.3, halfH: this.height * 0.55 };
  }

  update(dt) { this.time += dt; }

  dispose() {
    this.disposed = true;
    this.events.clear();
    if (this.walk && this.walk.resolve) this.walk.resolve();
    if (this.turn && this.turn.resolve) this.turn.resolve();
    if (this.action && this.action.resolve) this.action.resolve();
    this.walk = null; this.turn = null; this.action = null;
    this.root.removeFromParent();
  }
}

/** Frees geometries, materials and textures under an object. */
export function disposeTree(object) {
  object.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) {
      for (const key of Object.keys(m)) {
        const v = m[key];
        if (v && v.isTexture) v.dispose();
      }
      if (m.uniforms) for (const u of Object.values(m.uniforms)) { if (u && u.value && u.value.isTexture) u.value.dispose(); }
      m.dispose();
    }
    if (o.skeleton && o.skeleton.boneTexture) o.skeleton.boneTexture.dispose();
  });
}
