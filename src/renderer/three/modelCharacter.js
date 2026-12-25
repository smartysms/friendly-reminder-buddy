// Any imported model (GLB, GLTF, VRM, FBX) as a stage character.
// Three tiers per emotion, best first: the model's own face shapes and clips, a built-in
// procedural motion for humanoid rigs (tuned per character style), and body language
// (lean, hop, squash, shake) for everything else. Effects and sound come from the director.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { CharacterBase, disposeTree } from './characterBase.js';
import { findHumanBones, facingYaw, HumanoidRig, H_CHANNELS } from './humanoid.js';
import { STYLES, ACTION_DURATION, basePose, walkPose, walkAngle, actionTargets, clipEvents } from './modelMotion.js';
import { autoMapping, mergeMapping, describeEmotion, MAPPED_EMOTIONS } from '../../shared/naming.js';
import { Spring, clamp, damp, lerp, DEG, rand } from '../common/util.js';
import { dressCharacter } from './outfits.js';

const ORIGIN = 'buddy://app/';
const HUMAN_HEIGHT = 1.42;
// which mapped emotion (clip slot) a one-shot may use; anything else is always built-in
const ACTION_CLIP = { greet: 'greet', waveBye: 'greet', cheer: 'happy', celebrate: 'happy', sulk: 'angry1', stomp: 'angry2', rage: 'angry3', tantrum: 'angry3', sigh: 'sad', startle: 'surprised', nod: 'nod' };
// mood -> face recipe as [mapped emotion, strength] pairs
const MOOD_FACE = {
  greet: [['greet', 1]], happy: [['happy', 1]], content: [['happy', 0.35]], relief: [['happy', 0.55]],
  angry1: [['sad', 0.55], ['angry1', 0.35]], angry2: [['angry1', 1]], angry3: [['angry2', 0.85]], angry4: [['angry2', 1]],
  angry5: [['angry3', 0.88]], angry6: [['angry3', 1]], sad: [['sad', 1]], surprised: [['surprised', 1]]
};
const MOOD_TIER = { angry1: 'angry1', angry2: 'angry1', angry3: 'angry2', angry4: 'angry2', angry5: 'angry3', angry6: 'angry3', happy: 'happy', relief: 'happy', greet: 'greet', sad: 'sad', surprised: 'surprised' };
const B_CHANNELS = ['y', 'lean', 'pitch', 'yaw', 'squash', 'shake'];
const MOUTH_MORPH = /^(jawopen|mouthopen|mouth_open|mouth_a|aa|a|vrc\.v_aa|fcl_mth_a)$/i;

const friendly = (text, cause) => Object.assign(new Error(text), { friendly: text, cause });

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Loads the file behind a descriptor. Only buddy://app, data: and blob: URLs can be fetched. */
export async function loadModelAsset(descriptor, { renderer = null, timeoutMs = 25000 } = {}) {
  const url = String(descriptor.url || '');
  if (!url.startsWith(ORIGIN)) throw friendly('This character has no file to load.');
  const blocked = [];
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((u) => {
    if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith(ORIGIN)) return u;
    blocked.push(u);
    return `${ORIGIN}__blocked__`;
  });
  manager.addHandler(/\.tga$/i, new TGALoader(manager));
  const format = String(descriptor.format || '').toLowerCase();
  let scene; let clips = []; let vrm = null; let draco = null; let ktx2 = null;
  try {
    if (format === 'fbx') {
      const group = await withTimeout(new FBXLoader(manager).loadAsync(url), timeoutMs);
      scene = group; clips = group.animations || [];
    } else {
      const loader = new GLTFLoader(manager);
      draco = new DRACOLoader(manager).setDecoderPath(`${ORIGIN}libs/draco/`);
      loader.setDRACOLoader(draco);
      if (renderer) { ktx2 = new KTX2Loader(manager).setTranscoderPath(`${ORIGIN}libs/basis/`).detectSupport(renderer); loader.setKTX2Loader(ktx2); }
      loader.setMeshoptDecoder(MeshoptDecoder);
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await withTimeout(loader.loadAsync(url), timeoutMs);
      vrm = (gltf.userData && gltf.userData.vrm) || null;
      scene = vrm ? vrm.scene : (gltf.scene || (gltf.scenes && gltf.scenes[0]));
      clips = gltf.animations || [];
      if (vrm) {
        try { VRMUtils.removeUnnecessaryVertices(scene); } catch { /* optional optimisation */ }
        try { if (VRMUtils.combineSkeletons) VRMUtils.combineSkeletons(scene); } catch { /* optional optimisation */ }
        VRMUtils.rotateVRM0(vrm);
      }
    }
  } finally {
    if (draco) draco.dispose();
    if (ktx2) ktx2.dispose();
  }
  if (!scene) throw friendly('This file has no visible 3D model in it.');
  let meshes = 0; let triangles = 0;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    meshes += 1;
    const g = o.geometry;
    if (g) triangles += Math.floor(((g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0))) / 3);
    o.castShadow = true;
    o.frustumCulled = false;       // skinned bounds go stale when a clip moves the mesh
  });
  if (!meshes) { disposeTree(scene); throw friendly('This file has no visible 3D model in it.'); }
  return { scene, clips, vrm, format: vrm ? 'vrm' : format, blocked, triangles, meshes };
}

/** Copy of a clip with the net travel of its position tracks removed, so the walk stays in place. */
function inPlace(clip) {
  const out = clip.clone();
  for (const track of out.tracks) {
    if (!track.name.endsWith('.position') || track.times.length < 2) continue;
    const v = track.values; const n = track.times.length;
    const d = [v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 1] - v[1], v[(n - 1) * 3 + 2] - v[2]];
    let span = 0;
    for (let i = 0; i < n * 3; i++) span = Math.max(span, Math.abs(v[i] - v[i % 3]));
    if (Math.hypot(d[0], d[1], d[2]) < Math.max(1e-5, span * 0.2)) continue;      // already loops in place
    const t0 = track.times[0]; const T = track.times[n - 1] - t0;
    for (let i = 0; i < n; i++) {
      const f = (track.times[i] - t0) / T;
      v[i * 3] -= d[0] * f; v[i * 3 + 1] -= d[1] * f; v[i * 3 + 2] -= d[2] * f;
    }
  }
  return out;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _vals = {};

export class ModelCharacter extends CharacterBase {
  constructor(asset, descriptor = {}) {
    super();
    this.kind = 'model';
    this.asset = asset;
    this.vrm = asset.vrm;
    this.scene = asset.scene;
    this.descriptor = descriptor;
    this.hintStyle = STYLES[descriptor.style] ? descriptor.style : null;
    this.fit = new THREE.Group();
    this.motion = new THREE.Group();
    this.holder = new THREE.Group();
    this.root.add(this.fit); this.fit.add(this.motion); this.motion.add(this.holder); this.holder.add(this.scene);
    this.sizeScale = 1;
    this.pointDir = -1;                // world x direction of the speech bubble, set by the director
    this.spin = 0;

    this.normalize();

    this.clipMap = new Map();
    for (const c of asset.clips) if (c && c.name && c.duration > 0.05 && !this.clipMap.has(c.name)) this.clipMap.set(c.name, c);
    this.morphs = new Map();           // morph name -> [[mesh, index]]
    this.scene.traverse((o) => {
      if (!o.isMesh || !o.morphTargetDictionary || !o.morphTargetInfluences) return;
      for (const [name, index] of Object.entries(o.morphTargetDictionary)) {
        if (!this.morphs.has(name)) this.morphs.set(name, []);
        this.morphs.get(name).push([o, index]);
      }
    });
    const vrmExpressions = [];
    if (this.vrm && this.vrm.expressionManager) {
      const presets = this.vrm.expressionManager.presetExpressionMap || {};
      const presetOf = new Map(Object.entries(presets).map(([preset, ex]) => [ex.expressionName, preset]));
      for (const ex of this.vrm.expressionManager.expressions) vrmExpressions.push({ name: ex.expressionName, preset: presetOf.get(ex.expressionName) || null });
    }
    this.info = {
      format: asset.format, vrm: !!this.vrm, humanoid: !!this.rig,
      clips: [...this.clipMap.values()].map((c) => ({ name: c.name, duration: Math.round(c.duration * 100) / 100 })),
      morphs: this.vrm ? [] : [...this.morphs.keys()],
      vrmExpressions, triangles: asset.triangles, meshes: asset.meshes
    };
    // the mouth, for eating, drinking and yawning
    this.mouthKey = null;
    if (this.vrm && this.vrm.expressionManager && this.vrm.expressionManager.getExpression('aa')) this.mouthKey = 'vrm:aa';
    else if (!this.vrm) { const m = [...this.morphs.keys()].find((k) => MOUTH_MORPH.test(k)); if (m) this.mouthKey = m; }

    this.mixer = this.clipMap.size ? new THREE.AnimationMixer(this.scene) : null;
    this.actions = new Map();
    this.cur = null; this.curName = null; this.fading = [];
    this.procW = this.rig ? 1 : 0;

    this.H = {}; this.Ht = {};
    for (const k of H_CHANNELS) { this.H[k] = new Spring(0, 150, 19); this.Ht[k] = 0; }
    this.B = {}; this.Bt = {};
    for (const k of B_CHANNELS) { this.B[k] = new Spring(0, 190, 17); this.Bt[k] = 0; }
    this.B.y.stiffness = 420; this.B.y.damping = 30;
    this.face = new Map();             // face key -> { value, target }
    this.blink = { next: rand(1.5, 4), t: -1, hold: 0 };
    this.mouthV = 0;
    this.walkPhase = 0; this.lastStepIndex = 0;
    this.lookObj = new THREE.Object3D();
    this.lookYaw = 0; this.lookPitch = 0;

    this.autoMapping = autoMapping(this.info);
    this.mapping = this.autoMapping;
    this.S = STYLES.human; this.style = 'human';
    this.setMapping(descriptor.mapping || null);
    if (this.rig) { this.computeTargets(); for (const k of H_CHANNELS) this.H[k].set(this.Ht[k]); }
    this.startIdle(0);
    this.update(0);
    this.measureArms();
  }

  /** Arms too short to bring a hand near the mouth (a huge head on a small body): props float instead. */
  measureArms() {
    this.shortArms = false;
    if (!this.rig) return;
    this.root.updateMatrixWorld(true);
    const A = this.anchors({});
    const p = new THREE.Vector3();
    let gap = 0;
    for (const side of ['l', 'r']) gap = Math.max(gap, this.rig.clampReach(side, A.mouth, p).distanceTo(A.mouth));
    this.shortArms = gap > this.headRadius * 0.6;
  }

  // ---- fit ---------------------------------------------------------------------------------

  normalize() {
    const scene = this.scene;
    scene.updateMatrixWorld(true);
    const bones = findHumanBones(scene, this.vrm);
    this.setupHeld(bones);               // before measuring: spare weapon variants must not count toward the size
    let yaw = bones ? facingYaw(bones) : 0;
    if (Math.abs(yaw) < 3 * DEG) yaw = 0;
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    scene.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      try {
        if (o.isSkinnedMesh) { o.computeBoundingBox(); tmp.copy(o.boundingBox); } else {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          tmp.copy(o.geometry.boundingBox);
        }
        if (tmp.isEmpty()) return;
        tmp.applyMatrix4(o.matrixWorld);
        if (Number.isFinite(tmp.min.x + tmp.max.x + tmp.min.y + tmp.max.y + tmp.min.z + tmp.max.z)) box.union(tmp);
      } catch { /* a mesh without usable bounds is skipped */ }
    });
    if (box.isEmpty()) throw friendly('This file has no visible 3D model in it.');
    const size = box.getSize(new THREE.Vector3());
    if (!(size.y > 1e-6) && !(size.x > 1e-6)) throw friendly('This model has no size, so it cannot be shown.');
    const swap = Math.abs(Math.sin(yaw)) > 0.7;
    const sx = swap ? size.z : size.x; const sz = swap ? size.x : size.z;
    const wide = Math.max(sx, sz * 0.6, 1e-6);
    const norm = bones ? HUMAN_HEIGHT / Math.max(size.y, 1e-6) : Math.min(1.15 / Math.max(size.y, 1e-6), 1.25 / wide);
    const c = box.getCenter(new THREE.Vector3());
    let headR = 0;
    if (bones) {
      const hp = bones.hips.getWorldPosition(new THREE.Vector3()); c.x = hp.x; c.z = hp.z;
      const head = bones.head.getWorldPosition(new THREE.Vector3());
      headR = clamp((box.max.y - head.y) * 0.5, size.y * 0.06, size.y * 0.3) * norm;
    }
    c.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.holder.rotation.y = yaw;
    this.holder.scale.setScalar(norm);
    this.holder.position.set(-c.x * norm, -box.min.y * norm, -c.z * norm);
    this.baseHeight = Math.max(0.2, size.y * norm);
    this.baseWidth = bones ? this.baseHeight * 0.4 : Math.max(0.2, sx * norm);
    this.baseDepth = bones ? this.baseHeight * 0.25 : Math.max(0.2, sz * norm);
    this.baseHeadR = bones ? headR : Math.min(this.baseWidth * 0.5, this.baseHeight * 0.34);
    // 0 for realistic proportions, 1 for a chibi head: raised arms then go out and forward instead of through the head
    this.bigHead = bones ? clamp((headR / this.baseHeight - 0.1) / 0.09, 0, 1) : 0;
    // toon (MToon) and unlit materials take a coloured rim light over the whole body
    let toon = 0; let lit = 0;
    this.scene.traverse((o) => {
      for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])) {
        if (m.isMToonMaterial || m.isMeshBasicMaterial || m.isShaderMaterial) toon += 1; else lit += 1;
      }
    });
    this.lightResponse = toon > lit ? 0.3 : 1;
    // Animals whose eyes sit on the sides of the head read better in three-quarter view: the store says so per
    // character, and a four-legged model without a human skeleton gets it by default.
    this.standTurn = 0;
    this.root.updateMatrixWorld(true);
    this.rig = bones ? new HumanoidRig(bones, this.motion) : null;
    if (this.vrm && this.vrm.humanoid) this.vrm.humanoid.autoUpdateHumanBones = false;
  }

  /**
   * Rigid things carried in a hand (a sword, a shield, a staff, a book). Game-ready packs ship every variant on
   * the same hand slot, so only one per hand stays; and whatever a hand carries is tucked away while that hand
   * performs an activity, so it never covers the face or the prop.
   */
  setupHeld(bones) {
    this.held = { l: [], r: [] };
    if (!bones) return;
    const box = new THREE.Box3(); const ext = new THREE.Vector3();
    const modelHeight = Math.max(1e-6, box.setFromObject(this.scene).getSize(ext).y);
    for (const side of ['l', 'r']) {
      const hand = bones[side === 'l' ? 'leftHand' : 'rightHand'];
      if (!hand) continue;
      const items = [];
      hand.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh) return;
        for (let p = o.parent; p && p !== hand; p = p.parent) if (p.isMesh && !p.isSkinnedMesh) return;   // part of a larger item
        let label = ''; for (let p = o; p && p !== hand; p = p.parent) label += ` ${p.name || ''}`;
        box.setFromObject(o).getSize(ext);
        const big = Math.max(ext.x, ext.y, ext.z) > modelHeight * 0.2;
        if (!big && !/slot|weapon|item|prop|held|staff|wand|sword|shield|book|axe|bow|dagger|hammer|spear|tool|1h_|2h_/i.test(label)) return;   // a rigid hand part
        items.push({ o, s: o.scale.clone(), k: 1, name: o.name || '' });
      });
      if (items.length > 1) {
        const keep = items.find((it) => !/off.?hand|open|2h/i.test(it.name)) || items[0];
        for (const it of items) if (it !== keep) it.o.visible = false;
        this.held[side].push(keep);
      } else if (items.length) this.held[side].push(items[0]);
    }
  }

  /** Called every frame: what a reaching hand carries shrinks away and comes back afterwards. */
  updateHeld(dt) {
    for (const side of ['l', 'r']) {
      const list = this.held[side];
      if (!list.length) continue;
      const r = this.reach && this.reach[side];
      const want = r && r.w > 0.03 ? 0 : 1;
      for (const it of list) {
        if (Math.abs(it.k - want) < 0.001) continue;
        it.k = Math.abs(it.k - want) < 0.01 ? want : damp(it.k, want, 14, dt);
        it.o.visible = it.k > 0.02;
        it.o.scale.copy(it.s).multiplyScalar(Math.max(0.001, it.k));
      }
    }
  }

  applyFit() {
    const f = this.mapping.fit;
    const s = f.scale * this.sizeScale;
    this.fit.scale.setScalar(s);
    this.fit.rotation.y = f.yaw * DEG;
    this.fit.position.y = f.lift * this.baseHeight;
    this.height = this.baseHeight * s;
    this.width = this.baseWidth * s;
    this.depth = this.baseDepth * s;
    this.headRadius = this.baseHeadR * s;
    this.walkSpeed = this.computeWalkSpeed();
  }

  setScale(s) { if (s !== this.sizeScale) { this.sizeScale = s; this.applyFit(); } }

  // ---- mapping -----------------------------------------------------------------------------

  setMapping(saved) {
    this.mapping = mergeMapping(this.autoMapping, saved, this.info);
    const wanted = saved && STYLES[saved.style] ? saved.style : this.hintStyle;
    this.style = wanted || (this.vrm ? 'anime' : this.rig ? 'human' : this.clipMap.size ? 'animal' : 'toy');
    // four-legged models without a human skeleton stand in three-quarter view unless the store says otherwise
    const turn = Number(this.descriptor && this.descriptor.turn);
    this.standTurn = clamp(Number.isFinite(turn) && turn !== 0 ? turn : (this.style === 'animal' && !this.rig ? 34 : 0), -60, 60) * DEG;
    this.mapping.style = this.style;
    this.S = STYLES[this.style];
    for (const k of H_CHANNELS) { this.H[k].stiffness = this.S.stiff[0]; this.H[k].damping = this.S.stiff[1]; }
    this.useBuiltin = !!this.rig && this.mapping.motion !== 'language';
    this.labels = {};
    for (const e of MAPPED_EMOTIONS) this.labels[e] = describeEmotion(this.mapping.emotions[e], { humanoid: !!this.rig, motion: this.mapping.motion });
    const keys = new Set(this.mapping.blink);
    for (const e of MAPPED_EMOTIONS) for (const k of Object.keys(this.mapping.emotions[e].face)) keys.add(k);
    for (const k of [...this.face.keys()]) if (!keys.has(k)) { this.writeFace(k, 0); this.face.delete(k); }
    for (const k of keys) if (!this.face.has(k)) this.face.set(k, { value: 0, target: 0 });
    this.walkMeasured = null;
    this.applyFit();
    this.setMood(this.mood);
    if (!this.action && !this.walk) this.startIdle(0.2);
  }

  effectsEnabled(mood) {
    const e = this.mapping.emotions[MOOD_TIER[mood] || mood];
    return !e || e.effects !== false;
  }

  /** How activities are played on this character: hands that reach, or props that float beside it. */
  get activityTier() { return this.rig && this.useBuiltin && !this.shortArms ? 'hands' : 'floating'; }

  /** What the settings screen and the import summary show about this character. */
  describe() {
    return {
      format: this.info.format, vrm: this.info.vrm, humanoid: this.info.humanoid, style: this.style,
      clips: this.info.clips.length, morphs: this.morphs.size, expressions: this.info.vrmExpressions.length,
      clipNames: this.info.clips.map((c) => c.name), morphNames: this.info.morphs, expressionNames: this.info.vrmExpressions.map((x) => x.name),
      triangles: this.info.triangles, labels: Object.fromEntries(MAPPED_EMOTIONS.map((e) => [e, this.labels[e].text])),
      activityTier: this.activityTier,
      capabilities: {
        face: MAPPED_EMOTIONS.some((e) => this.labels[e].face === 'native'),
        animation: this.info.clips.length > 0,
        rig: this.info.humanoid
      }
    };
  }

  // ---- clips -------------------------------------------------------------------------------

  clipAction(name) {
    if (!this.mixer || !name) return null;
    let a = this.actions.get(name);
    if (!a) {
      let clip = this.clipMap.get(name);
      if (!clip) return null;
      if (name === this.mapping.walk.clip) clip = inPlace(clip);
      a = this.mixer.clipAction(clip);
      this.actions.set(name, a);
    }
    return a;
  }

  play(name, { loop = true, reps = 1, fade = 0.22, timeScale = 1 } = {}) {
    const a = this.clipAction(name);
    if (!a) return null;
    const prev = this.cur;
    this.fading = this.fading.filter((f) => f.a !== a);
    a.reset();
    a.enabled = true;
    a.setEffectiveTimeScale(timeScale);
    a.setEffectiveWeight(1);
    if (loop) a.setLoop(THREE.LoopRepeat, Infinity); else { a.setLoop(reps > 1 ? THREE.LoopRepeat : THREE.LoopOnce, reps); a.clampWhenFinished = true; }
    a.play();
    if (prev && prev !== a) { a.crossFadeFrom(prev, fade, false); this.fading.push({ a: prev, t: fade + 0.05 }); } else if (!prev && fade > 0) a.fadeIn(fade);
    this.cur = a; this.curName = name;
    return a;
  }

  stopClips(fade = 0.22) {
    if (!this.cur) return;
    this.cur.fadeOut(fade);
    this.fading.push({ a: this.cur, t: fade + 0.05 });
    this.cur = null; this.curName = null;
  }

  /** A mapped clip that may play now. "Built-in" motion on a model with a human skeleton ignores the model's own clips. */
  clipFor(name) {
    if (!name || !this.clipMap.has(name)) return null;
    if (this.rig && this.mapping && this.mapping.motion === 'builtin') return null;
    return name;
  }

  startIdle(fade = 0.25) {
    const idle = this.clipFor(this.mapping.idle.clip);
    if (idle) { if (this.curName !== idle) this.play(idle, { loop: true, fade }); } else this.stopClips(fade);
  }

  computeWalkSpeed() {
    const name = this.mapping && this.clipFor(this.mapping.walk.clip);
    this.walkTimeScale = 1;
    if (!name || !this.mixer) {
      if (this.rig && this.useBuiltin) return clamp(this.stride(this.S.stride) / 1.05, 0.3, 1.15);
      return clamp(0.6 * Math.max(this.height, this.width * 0.7), 0.4, 0.95);
    }
    if (this.walkMeasured === null) this.walkMeasured = this.measureWalk(name);
    const s = this.fit.scale.x;
    const speed = this.walkMeasured > 0 ? this.walkMeasured * s : clamp(0.6 * Math.max(this.height, this.width * 0.7), 0.45, 1.0);
    const want = clamp(speed, 0.5, 1.05);
    this.walkTimeScale = clamp(want / speed, 0.55, 1.8);
    return speed * this.walkTimeScale;
  }

  /** Ground speed of a walk clip from how far the feet travel while planted (unscaled units per second). */
  measureWalk(name) {
    if (!this.rig) return 0;
    const feet = ['leftFoot', 'rightFoot'].map((k) => this.rig.bones[k]).filter(Boolean);
    const a = this.clipAction(name);
    if (!a || feet.length < 2) return 0;
    const T = a.getClip().duration;
    const hadClip = !!this.cur;
    const v = new THREE.Vector3();
    const range = feet.map(() => [Infinity, -Infinity]);
    try {
      this.mixer.stopAllAction();
      a.reset(); a.setEffectiveWeight(1); a.play();
      const N = 24;
      for (let i = 0; i < N; i++) {
        a.time = (T * i) / N;
        this.mixer.update(0);
        this.motion.updateMatrixWorld(true);
        feet.forEach((f, j) => {
          const z = this.motion.worldToLocal(f.getWorldPosition(v)).z;
          range[j][0] = Math.min(range[j][0], z); range[j][1] = Math.max(range[j][1], z);
        });
      }
    } catch { return 0; } finally {
      this.mixer.stopAllAction();
      this.cur = null; this.curName = null; this.fading = [];
      if (hadClip) this.startIdle(0);
    }
    const travel = (range[0][1] - range[0][0] + range[1][1] - range[1][0]) / 2;
    return travel > 0.02 ? travel / (0.6 * T) : 0;
  }

  stride(angle) { return 4 * this.rig.legLength * Math.sin(angle * DEG) * this.fit.scale.x; }

  // ---- director interface ------------------------------------------------------------------

  onPlaced() {
    this.walkPhase = 0; this.spin = 0;
    for (const k of B_CHANNELS) this.B[k].set(0);
    if (this.vrm && this.vrm.springBoneManager) { this.root.updateMatrixWorld(true); this.vrm.springBoneManager.reset(); }
  }

  setMood(mood) {
    this.mood = mood;
    const want = new Map();
    for (const [emotion, k] of (MOOD_FACE[mood] || [])) {
      const recipe = this.mapping.emotions[emotion].face;
      for (const [key, w] of Object.entries(recipe)) want.set(key, Math.max(want.get(key) || 0, w * k));
    }
    for (const [key, f] of this.face) f.target = want.get(key) || 0;
  }

  onWalkStart(w) {
    this.walkPhase = 0; this.lastStepIndex = 0;
    const clip = this.clipFor(this.mapping.walk.clip);
    if (clip && !this.reducedMotion) {
      const mult = w.style === 'angry' ? 1.22 : w.style === 'sad' ? 0.82 : 1;
      w.clip = true;
      this.play(clip, { loop: true, fade: 0.18, timeScale: this.walkTimeScale * mult });
    }
  }
  onWalkEnd() { if (!this.action) this.startIdle(0.25); }

  act(name) {
    this.stopAction();
    return new Promise((resolve) => {
      const slot = ACTION_CLIP[name] || null;
      const clipName = this.clipFor(slot === 'nod' ? this.mapping.nod.clip : (slot ? this.mapping.emotions[slot].clip : null));
      const a = { name, t: 0, d: ACTION_DURATION[name] || 1, resolve, fired: new Set(), clip: null };
      if (this.reducedMotion) a.d = Math.min(a.d, 0.7);
      else if (clipName) {
        const len = this.clipMap.get(clipName).duration;
        const fast = name === 'rage' ? 1.15 : name === 'tantrum' ? 1.3 : 1;
        const reps = name === 'tantrum' || name === 'celebrate' ? 2 : (len < 1.15 && (name === 'sulk' || name === 'stomp' || name === 'rage' || name === 'greet') ? 2 : 1);
        a.clip = clipName;
        a.d = clamp((len * reps) / fast, 0.5, 4.8);
        this.play(clipName, { loop: false, reps, fade: 0.18, timeScale: fast });
      } else if (!this.walk) this.stopClips(0.18);
      this.action = a;
    });
  }

  stopAction() {
    const a = this.action;
    if (!a) return;
    this.action = null; this.spin = 0;
    if (!this.walk) this.startIdle(0.25);
    a.resolve();
  }

  /** Centre of the head (world). */
  headPosition(out = new THREE.Vector3()) {
    if (this.rig) {
      this.rig.bones.head.getWorldPosition(out);
      out.y += this.headRadius * 0.85;
      return out;
    }
    out.set(this.root.position.x, this.height * 0.74 + this.motion.position.y * this.fit.scale.x, this.root.position.z);
    // a long four-legged body carries its head at the front end, not over the middle
    if (this.depth > this.width * 1.3) {
      const yaw = this.root.rotation.y + this.fit.rotation.y + this.motion.rotation.y;
      const d = Math.max(0, this.depth * 0.5 - this.headRadius * 0.9);
      out.x += Math.sin(yaw) * d; out.z += Math.cos(yaw) * d;
    }
    return out;
  }
  topPosition(out = new THREE.Vector3()) {
    this.headPosition(out);
    out.y = this.rig ? out.y + this.headRadius * 1.1 : this.height + this.motion.position.y * this.fit.scale.x + 0.02;
    return out;
  }
  bounds() {
    // a long body turned to three-quarter view is wider on screen than it is from the front
    const yaw = this.root.rotation.y;
    const across = this.width * Math.abs(Math.cos(yaw)) + this.depth * Math.abs(Math.sin(yaw));
    return { x: this.root.position.x, y: this.height * 0.5, halfW: Math.max(0.15, this.rig ? this.height * 0.2 : across * 0.5), halfH: this.height * 0.53 };
  }

  /** Where things happen on the body, for props and effects: head centre and radius, facing, chest. */
  anchors(out = {}) {
    const yaw = this.root.rotation.y + this.fit.rotation.y + this.motion.rotation.y;
    out.fwd = (out.fwd || new THREE.Vector3()).set(Math.sin(yaw), 0, Math.cos(yaw));
    out.right = (out.right || new THREE.Vector3()).set(-Math.cos(yaw), 0, Math.sin(yaw));     // the character's own right hand side
    out.head = this.headPosition(out.head || new THREE.Vector3());
    out.r = this.headRadius;
    out.chest = out.chest || new THREE.Vector3();
    if (this.rig) {
      const b = this.rig.bones.chest || this.rig.bones.spine || this.rig.bones.hips;
      b.getWorldPosition(out.chest);
      if (!this.rig.bones.chest) out.chest.y = (out.chest.y + out.head.y) * 0.5;
    } else out.chest.set(this.root.position.x, this.height * 0.45, this.root.position.z);
    out.hands = this.activityTier === 'hands';
    out.unit = out.hands ? clamp(this.headRadius, this.height * 0.075, this.height * 0.125) : clamp(this.headRadius * 0.8, this.height * 0.13, this.height * 0.2);
    out.r = this.rig ? this.headRadius : Math.min(this.headRadius, this.height * 0.3);
    // floating props stay clear of a round body: further out in front than a hand would hold them
    out.mouth = (out.mouth || new THREE.Vector3()).copy(out.head).addScaledVector(out.fwd, out.r * (out.hands ? 0.92 : this.rig ? 1.35 : 1.0));
    out.mouth.y -= out.r * (out.hands ? 0.42 : 0.25);
    out.grip = this.rig ? this.height * 0.03 : out.unit * 0.2;
    out.height = this.height;
    return out;
  }

  /** Nearest point to `target` that the hand of that side can reach (world). */
  clampReach(side, target, out = new THREE.Vector3()) {
    if (this.activityTier !== 'hands') return out.copy(target);
    return this.rig.clampReach(side, target, out);
  }
  handPosition(side, out = new THREE.Vector3()) {
    if (!this.rig) return null;
    const b = this.rig.bones[side === 'l' ? 'leftHand' : 'rightHand'];
    return b ? b.getWorldPosition(out) : null;
  }

  // ---- animation ---------------------------------------------------------------------------

  emit(name, payload) {
    if ((name === 'steam' || name === 'huff') && !this.effectsEnabled(this.mood)) return;
    this.events.emit(name, payload);
  }

  /** Fills Ht / Bt (targets) for this frame from mood, walk, action and the activity overlay. */
  computeTargets() {
    const H = this.Ht; const B = this.Bt;
    for (const k of H_CHANNELS) H[k] = 0;
    for (const k of B_CHANNELS) B[k] = 0;
    basePose(this, H, B);
    if (this.mood !== 'rest') { H.headY += this.lookYaw; H.headX += this.lookPitch; if (!this.rig) B.yaw += this.lookYaw * 0.3; }
    if (this.walk) walkPose(this, H, B);
    if (this.turn && !this.rig && !this.reducedMotion) B.y += Math.sin(Math.PI * clamp(this.turn.t / this.turn.d, 0, 1)) * 0.035 * this.baseHeight;
    if (this.action && !this.action.clip) actionTargets(this, this.action, H, B);
    if (this.action && this.action.clip) clipEvents(this, this.action);
    const g = this.gesture;
    if (g) {
      H.headX += g.headX || 0; H.headY += g.headY || 0; H.headZ += g.headZ || 0; H.spineX += g.spineX || 0; H.spineZ += g.spineZ || 0;
      B.pitch += g.pitch || 0; B.lean += g.lean || 0; B.y += (g.y || 0) * this.baseHeight; B.squash += g.squash || 0; B.yaw += g.yaw || 0;
      if (this.rig && this.useBuiltin) { H.hipsPitch += (g.pitch || 0) * 0.5; H.spineX += (g.pitch || 0) * 0.5; H.spineZ += (g.lean || 0) * 0.8; }
      if (g.armsUp) {
        const k = g.armsUp; const top = this.S.raise === 0 ? 20 : lerp(-72, -30, this.bigHead);
        for (const p of ['l', 'r']) { H[`${p}Down`] = lerp(H[`${p}Down`], top, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], -90, k); H[`${p}Elbow`] = lerp(H[`${p}Elbow`], this.S.raise === 0 ? 70 : 8, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 0, k); H[`${p}Fwd`] = lerp(H[`${p}Fwd`], 24 * this.bigHead, k); }
      }
      if (g.march) {
        const s = Math.sin(g.marchPhase || 0); const m = g.march * (this.S.lift ? 1 : 0.35);
        H.lLeg += Math.max(0, s) * 34 * m; H.lKnee += Math.max(0, s) * 58 * m; H.rLeg += Math.max(0, -s) * 34 * m; H.rKnee += Math.max(0, -s) * 58 * m;
        H.lSwing += -s * 22 * g.march; H.rSwing += s * 22 * g.march; B.y += Math.abs(s) * 0.012 * this.baseHeight * g.march;
        if (!(this.rig && this.useBuiltin)) { B.lean += s * 5 * g.march; B.y += Math.abs(s) * 0.03 * this.baseHeight * g.march; }
      }
    }
    if (this.rig && this.useBuiltin && H.crouch) B.y -= this.rig.crouchDrop(H.crouch);
  }

  updateLook(dt) {
    let yaw = 0; let pitch = 0;
    const tgt = this.lookTarget;
    if (tgt && !this.walk && !this.gesture) {
      const head = this.headPosition(_v1);
      const dx = tgt.x - head.x; const dy = tgt.y - head.y; const dz = Math.max(0.4, tgt.z - head.z);
      let rel = Math.atan2(dx, dz) - (this.root.rotation.y + this.fit.rotation.y);     // relative to where the body faces
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      if (Math.abs(rel) < 1.9) {
        yaw = clamp((rel / DEG) * (this.standTurn ? 0.25 : 0.6), -32, 32);
        pitch = clamp((-Math.atan2(dy, Math.hypot(dx, dz)) / DEG) * 0.55, -16, 18);
      }
    }
    this.lookYaw = damp(this.lookYaw, yaw, 6, dt);
    this.lookPitch = damp(this.lookPitch, pitch, 6, dt);
    if (this.vrm && this.vrm.lookAt) {
      if (tgt && this.mood !== 'rest' && !this.gesture) { this.lookObj.position.copy(tgt); this.lookObj.updateMatrixWorld(true); this.vrm.lookAt.target = this.lookObj; } else this.vrm.lookAt.target = null;
    }
  }

  writeFace(key, value) {
    if (key.startsWith('vrm:')) {
      if (this.vrm && this.vrm.expressionManager) this.vrm.expressionManager.setValue(key.slice(4), value);
      return;
    }
    const list = this.morphs.get(key);
    if (list) for (const [mesh, index] of list) mesh.morphTargetInfluences[index] = value;
  }

  updateFace(dt) {
    const bl = this.blink; const g = this.gesture;
    let blinkV = 0;
    const closed = this.mood === 'rest' ? 1 : (g && g.eyes) || 0;
    bl.hold = damp(bl.hold, closed, 5, dt);
    if (this.mapping.blink.length) {
      if (bl.hold > 0.02) blinkV = bl.hold; else if (bl.t < 0) { bl.next -= dt; if (bl.next <= 0) { bl.t = 0; bl.next = rand(2.2, 5.5); } } else {
        bl.t += dt;
        blinkV = Math.sin(Math.PI * clamp(bl.t / 0.16, 0, 1));
        if (bl.t >= 0.16) bl.t = -1;
      }
    }
    let strongest = 0;
    for (const [key, f] of this.face) {
      if (this.mapping.blink.includes(key)) continue;
      f.value = damp(f.value, f.target, 11, dt);
      if (Math.abs(f.value - f.target) < 0.002) f.value = f.target;
      strongest = Math.max(strongest, f.value);
      this.writeFace(key, f.value);
    }
    for (const key of this.mapping.blink) {
      const f = this.face.get(key);
      this.writeFace(key, Math.max(blinkV * (1 - strongest * 0.7 * (1 - bl.hold)), f ? f.target : 0));
    }
    if (this.mouthKey) {
      const want = (g && g.mouth) || 0;
      if (want > 0.001 || this.mouthV > 0.001) {
        this.mouthV = damp(this.mouthV, want, 16, dt);
        if (!this.face.has(this.mouthKey) || this.face.get(this.mouthKey).value < this.mouthV) this.writeFace(this.mouthKey, this.mouthV);
      }
    }
  }

  update(dt) {
    if (this.disposed) return;
    this.time += dt;
    if (this.walk) {
      const w = this.walk;
      const mult = w.style === 'angry' ? 1.22 : w.style === 'sad' ? 0.82 : 1;
      const speed = this.walkSpeed * mult * (this.reducedMotion ? 2.2 : 1);
      const moved = this.advanceWalk(dt, speed);
      if (this.rig && this.useBuiltin && !w.clip) this.walkPhase += (moved / Math.max(0.05, this.stride(walkAngle(this, w.style)))) * Math.PI * 2;
      else this.walkPhase += (moved / Math.max(0.1, 0.3 * this.height)) * Math.PI;
      if (w.s >= w.dist - 1e-4) this.finishWalk();
    }
    this.advanceTurn(dt);
    if (this.action) {
      this.action.t += dt;
      if (this.action.t >= this.action.d) { this.computeTargets(); this.stopAction(); }
    }
    this.updateLook(dt);
    this.computeTargets();
    for (const k of H_CHANNELS) { const s = this.H[k]; s.target = this.Ht[k]; s.update(dt); }
    for (const k of B_CHANNELS) { const s = this.B[k]; s.target = this.Bt[k]; s.update(dt); }

    // clips first, then the procedural layer on top wherever no clip is playing
    if (this.mixer) {
      this.mixer.update(dt);
      if (this.fading.length) {
        for (const f of this.fading) { f.t -= dt; if (f.t <= 0) f.a.stop(); }
        this.fading = this.fading.filter((f) => f.t > 0);
      }
    }
    // body language on the whole model
    const B = this.B;
    const toy = !(this.rig && this.useBuiltin);
    const k = this.cur && this.action && this.action.clip ? 0.3 : 1;
    this.motion.position.set(Math.sin(this.time * 58) * B.shake.value, Math.max(-0.4, B.y.value), 0);
    if (toy) {
      this.motion.rotation.set(B.pitch.value * DEG * k, B.yaw.value * DEG + this.spin, B.lean.value * DEG * k);
      const sq = clamp(B.squash.value * k, -0.28, 0.2);
      this.motion.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    } else {
      this.motion.rotation.set(0, B.yaw.value * DEG + this.spin, 0);
      this.motion.scale.setScalar(1);
    }
    if (this.rig && this.useBuiltin) {
      this.procW = damp(this.procW, this.cur ? 0 : 1, 12, dt);
      if (!this.cur && this.procW > 0.995) this.procW = 1;
      if (this.procW > 0.003) {
        for (const key of H_CHANNELS) _vals[key] = this.H[key].value;
        this.rig.apply(_vals, this.procW);
      }
      // hands that reach for a prop, the mouth or the face
      for (const side of ['l', 'r']) {
        const r = this.reach[side];
        if (!r || r.w <= 0.002) continue;
        const a = this.anchors(this._anch || (this._anch = {}));
        const pole = _v2.set(0, -1, 0).addScaledVector(a.right, side === 'r' ? 0.55 : -0.55).addScaledVector(a.fwd, -0.25);
        this.rig.reach(side, r.pos, r.w, pole);
      }
    }
    this.updateHeld(dt);
    this.updateFace(dt);
    if (this.vrm) this.vrm.update(dt);
    if (this.outfit) this.outfit.update(dt);
  }

  dispose() {
    if (this.outfit) { try { this.outfit.dispose(); } catch { /* already gone */ } this.outfit = null; }
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.scene); }
    try { if (this.vrm) VRMUtils.deepDispose(this.scene); else disposeTree(this.scene); } catch { /* already gone */ }
    super.dispose();
  }
}

export async function loadModelCharacter(descriptor, opts = {}) {
  const asset = await loadModelAsset(descriptor, opts);
  try {
    const character = new ModelCharacter(asset, descriptor);
    // a store entry can dress a base model (the hijab); a failure here leaves the plain model
    if (descriptor.outfit) {
      try { character.outfit = dressCharacter(character, descriptor.outfit); } catch (err) { console.warn(`outfit ${descriptor.outfit}: ${err && err.message}`); }
    }
    return character;
  } catch (err) {
    try { disposeTree(asset.scene); } catch { /* ignore */ }
    throw err;
  }
}
