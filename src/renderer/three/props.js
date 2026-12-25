// Procedural props for the activity animations: things a character holds or uses (glass, toothbrush,
// spoon ...) and the little consequence cartoons shown after a No (sad tooth, wilting plant ...).
// Everything is built in code: no model files, no network.
//
// Units: 1 = the head radius of the character that uses the prop; the player scales the group.
// Origin: the grip for hand-held props, centre-bottom for things that float or sit. +Y up, front +Z.
// group.userData: { length, level, tip (Object3D at the working end), setLevel(0..1), update(dt, t), dispose() }.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const PROP_NAMES = ['glass', 'toothbrush', 'towel', 'bottle', 'tube', 'capsule', 'tablet', 'bowl', 'spoon', 'dropper', 'moon', 'soap',
  'sun', 'toothSad', 'plant', 'cactus', 'eyeTired', 'plateEmpty', 'clock', 'knot', 'cloudGrey', 'germ', 'cream',
  'stream', 'droplets', 'bubbles', 'foam', 'papertowel'];

const C = {
  cream: 0xf1e6d6, white: 0xfffaf3, plum: 0x3a2a34, coral: 0xee6742, coralSoft: 0xf7a98f, leaf: 0x86c96f, leafDeep: 0x5fa456,
  pollen: 0xf7c04a, sky: 0x8cc4f2, water: 0x4aa6f0, mint: 0x9adbc5, lavender: 0xbba9ea, pink: 0xf7a8b8, terracotta: 0xd9825a,
  grey: 0xb4bac8, silver: 0xe1e5ec, wood: 0xc98f56
};
const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const _Z = new THREE.Vector3(0, 0, 1);
const _c1 = new THREE.Color(); const _c2 = new THREE.Color();

/** Small repeatable random source, so a prop looks the same every time it is made. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collects what one prop is made of, so dispose() can free exactly that. */
class Kit {
  constructor(name) {
    this.root = new THREE.Group();
    this.root.name = `prop-${name}`;
    this.res = new Set();
  }
  own(x) { this.res.add(x); return x; }
  mesh(geo, mat, parent = this.root, shadow = true) {
    this.res.add(geo); this.res.add(mat);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow;
    parent.add(m);
    return m;
  }
  group(parent = this.root) { const g = new THREE.Group(); parent.add(g); return g; }
  /** Glazed ceramic or shiny plastic. */
  glossy(color, o = {}) { return this.own(new THREE.MeshPhysicalMaterial({ color, roughness: 0.36, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.22, ...o })); }
  matte(color, o = {}) { return this.own(new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...o })); }
  /** Cloth, leaves, anything with a soft sheen. */
  soft(color, sheen = 0xffffff, o = {}) { return this.own(new THREE.MeshPhysicalMaterial({ color, roughness: 0.9, metalness: 0, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(sheen), ...o })); }
  metal(color = C.silver, o = {}) { return this.own(new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.26, ...o })); }
  /** Glass, water, bubbles. */
  clear(color, opacity, o = {}) { return this.own(new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, metalness: 0, transparent: true, opacity, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.05, ...o })); }
  ink() { return this._ink || (this._ink = this.own(new THREE.MeshPhysicalMaterial({ color: C.plum, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 }))); }
  white() { return this._white || (this._white = this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.3 }))); }
  blush(color = 0xff8fa3, opacity = 0.5) { return this.own(new THREE.MeshStandardMaterial({ color, roughness: 1, transparent: true, opacity, depthWrite: false })); }
  free() { for (const r of this.res) { try { r.dispose(); } catch { /* already gone */ } } this.res.clear(); }

  finish({ length, level = 0, tip = null, setLevel = null, update = null }) {
    const root = this.root;
    let tipObj = tip;
    if (!tipObj || !tipObj.isObject3D) {
      tipObj = new THREE.Object3D();
      if (Array.isArray(tip)) tipObj.position.set(tip[0], tip[1], tip[2]);
      root.add(tipObj);
    }
    tipObj.name = 'tip';
    const data = {
      length, level: 0, tip: tipObj,
      setLevel(v) { const x = clamp01(v); data.level = x; if (setLevel) setLevel(x); },
      update(dt = 0, t = 0) { if (update) update(dt, t); },
      dispose: () => this.free()
    };
    root.userData = data;
    data.setLevel(level);
    return root;
  }
}

/** Makes a see-through material denser toward its outline, the way glass and soap bubbles look. */
function rimAlpha(mat, strength = 0.5, power = 2.2) {
  const s = strength.toFixed(3); const p = power.toFixed(3);
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <premultiplied_alpha_fragment>',
      `gl_FragColor.a = clamp( gl_FragColor.a + ${s} * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), ${p} ), 0.0, 1.0 );\n#include <premultiplied_alpha_fragment>`);
  };
  mat.customProgramCacheKey = () => `prop-rim-${s}-${p}`;
  return mat;
}

// ---- shapes ----------------------------------------------------------------------------------

const sphere = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
const lathe = (points, seg = 24) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(Math.max(0, x), y)), seg);

function arcPts(cx, cy, r, a0, a1, n = 4) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}
/** Quarter of an ellipse from (x0, y0) going up and in to (x1, y1): a soft shoulder for bottles. */
function shoulder(x0, y0, x1, y1, n = 5) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; out.push([x1 + (x0 - x1) * Math.cos(a), y0 + (y1 - y0) * Math.sin(a)]); }
  return out;
}

/** Gives vertices that share a place one shared normal: hides the seam and the poles of a reshaped sphere. */
function weld(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position; const n = geo.attributes.normal; const sum = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  for (let i = 0; i < p.count; i++) { const id = key(i); const s = sum.get(id) || [0, 0, 0]; s[0] += n.getX(i); s[1] += n.getY(i); s[2] += n.getZ(i); sum.set(id, s); }
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)); const l = Math.hypot(s[0], s[1], s[2]) || 1; n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l); }
  return geo;
}

/** A water drop: round at the bottom (y = -r), drawn out to a point at the top (y = 2.1 r). */
function dropGeo(r = 0.1, seg = 10) {
  const pts = []; const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n; const a = t * Math.PI;
    pts.push([r * Math.sin(a) * (1 - 0.55 * t * t), -r * Math.cos(a) + r * 1.1 * t * t * t]);
  }
  pts[0][0] = 0; pts[n][0] = 0;
  return lathe(pts, seg);
}

function roundRect(w, h, r) {
  const s = new THREE.Shape(); const x = -w / 2; const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function starGeo(R = 0.12, depth = 0.05) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 2; const r = i % 2 ? R * 0.5 : R;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: R * 0.14, bevelThickness: R * 0.16, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** A unit sphere pushed toward a rounded box (p = 2 is a sphere, larger is boxier), then scaled. */
function superGeo(a, b, c, p = 3, w = 28, h = 18, reshape = null) {
  const g = new THREE.SphereGeometry(1, w, h);
  const pos = g.attributes.position; const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const f = Math.pow(Math.abs(v.x) ** p + Math.abs(v.y) ** p + Math.abs(v.z) ** p, -1 / p);
    v.set(v.x * f * a, v.y * f * b, v.z * f * c);
    if (reshape) reshape(v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return weld(g);
}
/** Front (z) of that shape at (x, y). */
const superZ = (x, y, a, b, c, p = 3) => c * Math.pow(Math.max(0, 1 - Math.abs(x / a) ** p - Math.abs(y / b) ** p), 1 / p);

function canvasTexture(k, w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return k.own(t);
}

/** Grey speckle used as a bump map for cloth. */
function noiseTexture(k, size = 64, seed = 11) {
  const t = canvasTexture(k, size, size, (g) => {
    const img = g.createImageData(size, size); const rnd = rng(seed);
    for (let i = 0; i < size * size; i++) { const v = 100 + Math.floor(rnd() * 140); img.data.set([v, v, v, 255], i * 4); }
    g.putImageData(img, 0, 0);
  });
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---- faces -----------------------------------------------------------------------------------
// Faces are small glossy shapes, not textures: they stay crisp at any size and catch the stage lights.

/** Turns an object so its +Z points away from (cx, cy, cz): features hug a round body. */
function outward(obj, cx = 0, cy = 0, cz = 0) {
  const d = new THREE.Vector3(obj.position.x - cx, obj.position.y - cy, obj.position.z - cz);
  if (d.lengthSq() > 1e-10) obj.quaternion.setFromUnitVectors(_Z, d.normalize());
  return obj;
}

function eye(k, parent, x, y, z, r = 0.07, { tall = 1.25, shine = true } = {}) {
  const g = k.group(parent);
  g.position.set(x, y, z);
  const ball = k.mesh(sphere(r, 12, 8), k.ink(), g, false);
  ball.scale.set(1, tall, 0.5);
  if (shine) k.mesh(sphere(r * 0.3, 6, 4), k.white(), g, false).position.set(-r * 0.3, r * tall * 0.36, r * 0.46);
  return g;
}

/** A curved line: bend > 0 smiles, bend < 0 frowns. Scale its y to change the mood smoothly. */
function mouth(k, parent, x, y, z, w = 0.2, bend = 0.06, thick = 0.018) {
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-w / 2, 0, 0), new THREE.Vector3(0, -bend * 2, 0), new THREE.Vector3(w / 2, 0, 0));
  const m = k.mesh(new THREE.TubeGeometry(curve, 10, thick, 5, false), k.ink(), parent, false);
  m.position.set(x, y, z);
  const cap = k.own(sphere(thick, 5, 3));
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(cap, k.ink()); e.position.x = sx * w / 2; m.add(e); }
  return m;
}

/** A short straight stroke (eyebrow, flat mouth, tick). angle turns it about Z. */
function stroke(k, parent, x, y, z, len = 0.12, angle = 0, thick = 0.016, mat = null) {
  const geo = new THREE.CapsuleGeometry(thick, len, 2, 5); geo.rotateZ(Math.PI / 2);
  const m = k.mesh(geo, mat || k.ink(), parent, false);
  m.position.set(x, y, z); m.rotation.z = angle;
  return m;
}

function cheek(k, parent, x, y, z, r = 0.06, mat = null) {
  const m = k.mesh(new THREE.CircleGeometry(r, 14), mat || k._blush || (k._blush = k.blush()), parent, false);
  m.position.set(x, y, z);
  return m;
}

/** A cluster of white foam blobs that swells with the level and breathes a little. */
function makeFoam(k, parent, spots) {
  const mat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.3, sheen: 0.5, sheenColor: new THREE.Color(0xd8efff) }));
  const geo = k.own(sphere(1, 10, 7));
  const blobs = spots.map(([x, y, z, r], i) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.position.set(x, y, z); parent.add(m);
    return { m, r, th: (i / spots.length) * 0.6, ph: i * 1.7 };
  });
  let level = 0;
  const apply = (t) => {
    for (const b of blobs) {
      const s = b.r * smooth(b.th, b.th + 0.36, level) * (0.62 + 0.38 * level) * (1 + 0.05 * Math.sin(t * 4.2 + b.ph));
      b.m.visible = s > b.r * 0.3; b.m.scale.setScalar(Math.max(s, 1e-4));   // a blob pops in at a third of its size, never as a speck
    }
  };
  return { set(v) { level = v; apply(0); }, wobble: apply };
}

// ---- things to hold --------------------------------------------------------------------------

function glass(k) {
  const H = 1.1; const RB = 0.25; const RT = 0.33; const BASE = 0.14; const WALL = 0.032;
  const body = k.group(); body.position.y = -0.5;                    // held a little below the middle
  const rOut = (y) => lerp(RB, RT, y / H);
  const wall = k.mesh(lathe([[RB - 0.03, 0.004], [RB - 0.006, 0.004], [RB, 0.03], [RT, H - 0.02], [RT - 0.008, H], [RT - WALL, H - 0.015], [rOut(BASE) - WALL, BASE]], 32),
    rimAlpha(k.clear(0xd3e8fa, 0.18, { side: THREE.DoubleSide, envMapIntensity: 1.6 }), 0.5, 2.2), body);
  wall.renderOrder = 3;
  const base = k.mesh(new THREE.CylinderGeometry(rOut(BASE) - WALL, RB - 0.01, BASE - 0.004, 28), k.clear(0xcfe6fa, 0.55), body);
  base.position.y = BASE / 2 + 0.002; base.renderOrder = 2;
  const lip = k.mesh(new THREE.TorusGeometry(RT - 0.014, 0.012, 5, 30), k.clear(0xffffff, 0.8), body, false);
  lip.rotation.x = Math.PI / 2; lip.position.y = H - 0.004; lip.renderOrder = 4;
  // cartoon gloss: two soft strips on the front left
  const gloss = k.own(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  for (const [a, w, y0, y1] of [[-0.82, 0.2, 0.3, 0.92], [-0.52, 0.07, 0.42, 0.8]]) {
    const g = k.mesh(new THREE.CylinderGeometry(rOut(y1) + 0.004, rOut(y0) + 0.004, y1 - y0, 4, 1, true, a, w), gloss, body, false);
    g.position.y = (y0 + y1) / 2; g.renderOrder = 5;
  }
  // water: a column whose top ring follows the taper of the glass
  const wGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1); wGeo.translate(0, 0.5, 0);
  const wp = wGeo.attributes.position; const unit = Float32Array.from(wp.array);
  const water = k.mesh(wGeo, k.clear(C.water, 0.7, { roughness: 0.15 }), body, false);
  water.position.y = BASE + 0.004; water.renderOrder = 1; water.frustumCulled = false;
  const top = k.mesh(new THREE.CircleGeometry(1, 28), k.clear(0xa9d9ff, 0.8), body, false);
  top.rotation.x = -Math.PI / 2; top.renderOrder = 2;
  const ring = k.mesh(new THREE.TorusGeometry(1, 0.03, 4, 28), k.clear(0xe6f5ff, 0.75), body, false);
  ring.rotation.x = Math.PI / 2; ring.renderOrder = 2;
  const FULL = H - BASE - 0.14;
  return k.finish({ length: H, level: 1, tip: [0, body.position.y + H, -(RT - 0.012)], setLevel(v) {
    const h = Math.max(0.002, FULL * v);
    for (let i = 0; i < wp.count; i++) {
      const y = unit[i * 3 + 1] * h; const r = rOut(BASE + y) - WALL - 0.006;
      wp.setXYZ(i, unit[i * 3] * r, y, unit[i * 3 + 2] * r);
    }
    wp.needsUpdate = true;
    water.visible = top.visible = ring.visible = v > 0.02;
    const r = rOut(BASE + h) - WALL - 0.006;
    top.position.y = BASE + 0.005 + h; top.scale.setScalar(r);
    ring.position.y = BASE + 0.004 + h; ring.scale.set(r - 0.02, r - 0.02, 0.3);
  } });
}

function toothbrush(k) {
  const handleMat = k.glossy(C.mint);
  k.mesh(lathe([[0, -0.5], [0.07, -0.49], [0.115, -0.42], [0.125, -0.22], [0.11, 0.04], [0.072, 0.38], [0.056, 0.64], [0.062, 0.78]], 16), handleMat).scale.z = 0.6;
  const gripMat = k.soft(C.white, 0xffffff, { roughness: 0.7 });
  for (const [y, r] of [[-0.38, 0.122], [-0.28, 0.127], [-0.18, 0.126]]) {
    const ring = k.mesh(new THREE.TorusGeometry(r, 0.017, 4, 14), gripMat);
    ring.rotation.x = Math.PI / 2; ring.scale.y = 0.6; ring.position.y = y;
  }
  const HY = 1.0;                                                     // middle of the head
  k.mesh(new RoundedBoxGeometry(0.27, 0.5, 0.1, 2, 0.05), handleMat).position.y = HY;
  // bristles: three columns of tufts, the middle one blue
  const TL = 0.14; const TZ = 0.045;
  const tuftGeo = new THREE.CylinderGeometry(0.03, 0.034, TL, 5); tuftGeo.rotateX(Math.PI / 2); tuftGeo.translate(0, 0, TL / 2);
  const tufts = k.own(new THREE.InstancedMesh(k.own(tuftGeo), k.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })), 18));
  tufts.castShadow = true;
  const m4 = new THREE.Matrix4(); const col = new THREE.Color(); let n = 0;
  for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
    tufts.setMatrixAt(n, m4.makeTranslation((c - 1) * 0.076, HY - 0.18 + r * 0.072, TZ));
    tufts.setColorAt(n, col.set(c === 1 ? C.sky : 0xffffff));
    n += 1;
  }
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  k.root.add(tufts);
  // a wavy stripe of toothpaste on top of the bristles
  const pasteZ = TZ + TL + 0.024; const pts = [];
  for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3((i % 2 ? 0.05 : -0.05) * (i === 0 || i === 6 ? 0.3 : 1), HY - 0.165 + i * 0.055, pasteZ));
  const pasteMat = k.glossy(0x7fdcc8, { roughness: 0.28, clearcoat: 1 });
  k.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.036, 6, false), pasteMat);
  for (const p of [pts[0], pts[6]]) k.mesh(sphere(0.036, 6, 4), pasteMat).position.copy(p);
  const foamG = k.group(); foamG.position.set(0, HY, TZ + TL - 0.02);
  const foam = makeFoam(k, foamG, [[-0.2, -0.17, 0.02, 0.13], [0.2, -0.12, 0.02, 0.14], [-0.19, 0.15, 0.02, 0.12], [0.2, 0.17, 0.02, 0.13], [0, -0.29, 0.02, 0.11], [0.01, 0.29, 0.02, 0.11],
    [-0.08, -0.05, 0.1, 0.14], [0.09, 0.05, 0.1, 0.13], [-0.32, 0, 0, 0.09], [0.33, 0.02, 0, 0.09], [0, 0.12, 0.17, 0.11], [0.02, -0.15, 0.16, 0.1]]);
  return k.finish({ length: 1.75, level: 0, tip: [0, HY, TZ + TL], setLevel: (v) => foam.set(v), update: (_dt, t) => foam.wobble(t) });
}

function towel(k) {
  // One cloth folded in two: a soft-cornered section swept along the bottom, round the fold and back along the top.
  const A = 0.125; const B = 0.35; const T = 0.132; const RC = 0.075;  // half thickness, half depth, half the step between the layers, corner radius
  const XR = 0.47; const XL = -0.31; const KC = 3; const M = 4 * (KC + 1) + 1;
  const rings = [];                                                   // { x, y, nx, ny, cap, flat }: middle of the cloth, which way is out, how far round an end
  const end = (x, y, ny, order) => order.forEach(([cap, flat]) => rings.push({ x: x + RC * Math.sin(cap), y, nx: 0, ny, cap, flat }));
  end(XR, -T, -1, [[Math.PI / 2, true], [Math.PI / 2, false], [Math.PI / 4, false]]);
  rings.push({ x: XR, y: -T, nx: 0, ny: -1, cap: 0 }, { x: XL, y: -T, nx: 0, ny: -1, cap: 0 });
  for (let i = 1; i < 10; i++) { const s = (i / 10) * Math.PI; rings.push({ x: XL - T * Math.sin(s), y: -T * Math.cos(s), nx: -Math.sin(s), ny: -Math.cos(s), cap: 0 }); }
  rings.push({ x: XL, y: T, nx: 0, ny: 1, cap: 0 }, { x: XR - 0.035, y: T, nx: 0, ny: 1, cap: 0 });
  end(XR - 0.035, T, 1, [[Math.PI / 4, false], [Math.PI / 2, false], [Math.PI / 2, true]]);
  const pos = []; const uv = []; const idx = []; let dist = 0; const dists = [];
  rings.forEach((r, j) => { if (j) dist += Math.hypot(r.x - rings[j - 1].x, r.y - rings[j - 1].y); dists.push(dist); });
  rings.forEach((r, j) => {
    const c = Math.cos(r.cap); const a = A - RC * (1 - c); const b = B - RC * (1 - c); const rc = RC * c;
    for (let i = 0; i < M; i++) {
      const q = i % (M - 1); const corner = Math.floor(q / (KC + 1)); const f = (corner + (q % (KC + 1)) / KC) * Math.PI / 2;
      const n = r.flat ? 0 : (corner === 0 || corner === 3 ? 1 : -1) * (a - rc) + rc * Math.cos(f);
      const z = (corner < 2 ? 1 : -1) * (b - rc) + rc * Math.sin(f);
      pos.push(r.x + r.nx * n, r.y + r.ny * n, z); uv.push(dists[j] / dist, i / (M - 1));
    }
    if (j < rings.length - 1) for (let i = 0; i < M - 1; i++) { const p = j * M + i; idx.push(p, p + 1, p + M, p + 1, p + M + 1, p + M); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const map = canvasTexture(k, 512, 8, (c, w, h) => {                 // two coral bands near each end of the cloth
    c.fillStyle = '#fdf4ea'; c.fillRect(0, 0, w, h); c.fillStyle = '#ee6742';
    for (const [u0, u1] of [[0.075, 0.125], [0.145, 0.16]]) { c.fillRect(u0 * w, 0, (u1 - u0) * w, h); c.fillRect((1 - u1) * w, 0, (u1 - u0) * w, h); }
  });
  const bump = noiseTexture(k); bump.repeat.set(15, 11);
  k.mesh(weld(geo), k.soft(0xffffff, 0xffffff, { map, bumpMap: bump, bumpScale: 1.1 }));
  return k.finish({ length: 1.16, level: 0, tip: [0, 0, B] });
}

function bottle(k) {
  const shell = k.glossy(0xfbf3e8);
  k.mesh(lathe([[0, -0.62], [0.26, -0.62], ...arcPts(0.26, -0.58, 0.04, -Math.PI / 2, 0, 3).slice(1), ...shoulder(0.3, 0.14, 0.125, 0.39, 6), [0.12, 0.41]], 28), shell);
  const tex = canvasTexture(k, 512, 128, (g, w, h) => {
    g.fillStyle = '#f6b199'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fbe0d2'; g.fillRect(0, 0, w, 9); g.fillRect(0, h - 9, w, 9);
    g.fillStyle = '#fff8f0';                                           // a drop, at the front
    g.beginPath(); g.moveTo(w / 2, h / 2 - 36); g.bezierCurveTo(w / 2 + 30, h / 2 - 2, w / 2 + 25, h / 2 + 30, w / 2, h / 2 + 30);
    g.bezierCurveTo(w / 2 - 25, h / 2 + 30, w / 2 - 30, h / 2 - 2, w / 2, h / 2 - 36); g.fill();
    g.fillRect(w / 2 - 92, h / 2 - 3, 46, 6); g.fillRect(w / 2 + 46, h / 2 - 3, 46, 6);
  });
  const sleeveGeo = new THREE.CylinderGeometry(0.303, 0.303, 0.5, 28, 1, true); sleeveGeo.rotateY(Math.PI);
  k.mesh(sleeveGeo, k.glossy(0xffffff, { map: tex }), k.root, false).position.y = -0.24;
  const trim = k.metal(0xe9c6a4, { roughness: 0.32 });
  k.mesh(new THREE.CylinderGeometry(0.125, 0.135, 0.1, 18), trim).position.y = 0.44;
  const pump = k.group(); pump.position.y = 0.49;
  k.mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 8), shell, pump).position.y = 0.1;
  k.mesh(new RoundedBoxGeometry(0.2, 0.1, 0.2, 2, 0.04), trim, pump).position.y = 0.27;
  k.mesh(new RoundedBoxGeometry(0.3, 0.07, 0.1, 2, 0.03), trim, pump).position.set(0.2, 0.28, 0);
  k.mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.08, 8), trim, pump).position.set(0.33, 0.235, 0);
  const dollop = k.group(pump); dollop.position.set(0.33, 0.195, 0);
  const cream = k.glossy(0xfff6e6, { roughness: 0.25, clearcoat: 1 });
  const blob = k.mesh(sphere(0.08, 10, 8), cream, dollop); blob.scale.set(1, 0.85, 1); blob.position.y = -0.065;
  k.mesh(sphere(0.042, 8, 6), cream, dollop).position.y = -0.005;
  const tip = new THREE.Object3D(); tip.position.set(0.33, 0.195, 0); pump.add(tip);
  return k.finish({ length: 1.55, level: 0, tip, setLevel(v) {
    pump.position.y = 0.49 - 0.14 * v;
    const s = smooth(0.05, 0.9, v); dollop.visible = s > 0.01; dollop.scale.setScalar(Math.max(s, 1e-4));
  } });
}

/** Lotion itself, radius 1: a soft peaked dollop, or with variant 'smear' a flat stroke of it. */
function cream(k, o) {
  const skin = k.glossy(0xfffaf0, { roughness: 0.22, clearcoat: 1, emissive: 0xfff0d8, emissiveIntensity: 0.24 });
  const ball = (r) => k.mesh(sphere(r, 16, 12), skin, k.root, false);
  if (o.variant === 'smear') ball(1).scale.set(1, 1, 0.45);
  else {
    ball(1).scale.set(1, 0.72, 0.9);
    const mid = ball(0.64); mid.position.set(0.08, 0.55, 0); mid.scale.y = 0.8;
    ball(0.3).position.set(-0.1, 1.02, 0);
  }
  return k.finish({ length: 2, tip: [0, 1, 0] });
}

function tube(k) {
  const tex = canvasTexture(k, 352, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, '#ffd966'); grad.addColorStop(1, '#ffbe3b');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff6e2'; g.fillRect(0, 0, w, 16);                  // band at the cap end
    g.beginPath(); g.moveTo(0, h * 0.8);                               // a wave near the crimp
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * 0.8 + Math.sin((x / w) * TAU * 3) * 7);
    g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
    const cx = w / 2; const cy = h * 0.4;                              // sun badge at the front
    g.beginPath(); g.arc(cx, cy, 46, 0, TAU); g.fill();
    g.fillStyle = '#f28a1e'; g.beginPath(); g.arc(cx, cy, 17, 0, TAU); g.fill();
    g.strokeStyle = '#f28a1e'; g.lineWidth = 6; g.lineCap = 'round';
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * 25, cy + Math.sin(a) * 25); g.lineTo(cx + Math.cos(a) * 36, cy + Math.sin(a) * 36); g.stroke(); }
  });
  // round at the cap end, squeezed flat at the crimp
  const geo = new THREE.CylinderGeometry(0.21, 0.21, 0.95, 24, 8, true); geo.rotateY(Math.PI);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const s = smooth(0, 0.72, (pos.getY(i) + 0.475) / 0.95);
    pos.setX(i, pos.getX(i) * lerp(1.32, 1, s)); pos.setZ(i, pos.getZ(i) * lerp(0.1, 1, s));
  }
  geo.computeVertexNormals();
  k.mesh(geo, k.glossy(0xffffff, { map: tex, side: THREE.DoubleSide })).position.y = -0.075;
  const pale = k.glossy(0xfff6e2);
  k.mesh(new RoundedBoxGeometry(0.585, 0.09, 0.036, 1, 0.016), pale).position.y = -0.585;
  k.mesh(lathe([[0.21, 0.4], [0.2, 0.44], [0.12, 0.5], [0.1, 0.52], [0, 0.52]], 24), pale);
  const capMat = k.glossy(C.coral);
  k.mesh(new THREE.CylinderGeometry(0.125, 0.13, 0.09, 20), capMat).position.y = 0.545;
  k.mesh(new THREE.CylinderGeometry(0.034, 0.05, 0.08, 10), pale).position.y = 0.625;
  const lid = k.group(); lid.position.set(-0.135, 0.59, 0); lid.rotation.z = 2.0;      // flip-top, open
  k.mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.07, 20), capMat, lid).position.set(0.13, 0.035, 0);
  const dollop = k.group(); dollop.position.y = 0.66;
  const cream = k.glossy(0xfffdf6, { roughness: 0.25, clearcoat: 1 });
  [[0.085, 0.045], [0.065, 0.115], [0.042, 0.17]].forEach(([r, y]) => { const b = k.mesh(sphere(r, 12, 8), cream, dollop); b.scale.y = 0.72; b.position.y = y; });
  k.mesh(new THREE.ConeGeometry(0.03, 0.07, 8), cream, dollop).position.y = 0.225;
  return k.finish({ length: 1.3, level: 0, tip: [0, 0.665, 0], setLevel(v) {
    const s = smooth(0.05, 0.9, v); dollop.visible = s > 0.01; dollop.scale.setScalar(Math.max(s, 1e-4));
  } });
}

function capsule(k) {
  const g = k.group(); g.rotation.z = Math.PI / 2;                    // long axis along X
  const L = 0.95; const half = (r, len) => lathe([[0, -len], ...arcPts(0, -len + r, r, -Math.PI / 2, 0, 7).slice(1), [r, 0]], 22);
  k.mesh(half(0.19, L / 2), k.glossy(0xfff6ea, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 }), g);
  const capMat = k.glossy(C.coral, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });
  const cap = k.mesh(half(0.2, L / 2 + 0.03), capMat, g); cap.rotation.x = Math.PI; cap.position.y = -0.03;
  const rim = k.mesh(new THREE.TorusGeometry(0.198, 0.009, 5, 24), capMat, g, false); rim.rotation.x = Math.PI / 2; rim.position.y = -0.03;
  return k.finish({ length: L, level: 0, tip: [0, 0, 0] });
}

function tablet(k) {
  // a round vitamin, both faces gently domed, with a score line to break it by
  const R = 0.36; const E = 0.06; const DOME = 0.065; const RI = R - 0.025;
  const face = (x) => E + DOME * (1 - (x / RI) ** 2);
  const top = []; for (let i = 0; i <= 6; i++) { const x = RI * (1 - i / 6); top.push([x, face(x)]); }
  const profile = [...top.map(([x, y]) => [x, -y]).reverse(), ...arcPts(RI, -E + 0.025, 0.025, -Math.PI / 2, 0, 2).slice(1), ...arcPts(RI, E - 0.025, 0.025, 0, Math.PI / 2, 2), ...top.slice(1)];
  const geo = lathe(profile, 32); geo.rotateX(Math.PI / 2);          // faces +Z
  k.mesh(geo, k.own(new THREE.MeshPhysicalMaterial({ color: 0xffbf5e, roughness: 0.5, sheen: 0.7, sheenColor: new THREE.Color(0xfff0c8), sheenRoughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.45 })));
  const pts = []; for (let i = 0; i <= 8; i++) { const x = lerp(-0.27, 0.27, i / 8); pts.push(new THREE.Vector3(x, 0, face(x) + 0.002)); }
  const groove = k.matte(0xd9922f, { roughness: 0.7 });
  k.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.017, 5, false), groove, k.root, false);
  for (const p of [pts[0], pts[8]]) k.mesh(sphere(0.017, 5, 3), groove, k.root, false).position.copy(p);
  return k.finish({ length: 0.72, level: 0, tip: [0, 0, 0] });
}

const BOWL_LOOK = {
  breakfast: { glaze: 0x9cc9ee, rim: 0xfffaf3, food: 0xf3e2c0 },
  lunch: { glaze: 0xfbf3e6, rim: C.coral, food: 0xfffcf5 },
  dinner: { glaze: 0x3f7f86, rim: 0xf1e6d6, food: 0xf6dd95 },
  snack: { glaze: C.mint, rim: 0xfffaf3, food: 0xf8ecdc }
};

/** What is in the bowl. Each builder fills `food`, authored for a surface of radius R with y = 0 at its edge. */
const FOOD = {
  breakfast(k, food, R, kit) {
    k.mesh(kit.dome(0.16), k.soft(0xf3e2c0, 0xfff6de, { roughness: 0.8 }), food);
    const berry = k.own(sphere(0.08, 7, 5)); const blue = k.glossy(0x4b5fae, { roughness: 0.45, clearcoat: 0.35 });
    for (const [x, z] of [[-0.32, 0.2], [-0.2, 0.36], [-0.42, 0.38], [-0.05, 0.46], [-0.3, 0]]) kit.sit(new THREE.Mesh(berry, blue), x, z, 0.05);
    kit.strawberry(0.26, 0.3, 0.4); kit.strawberry(0.42, 0.04, -0.5);
    for (const [x, z] of [[0.02, 0.14], [0.17, -0.1], [-0.1, -0.14]]) kit.banana(x, z);
    const pts = [];                                                    // a drizzle of honey
    for (let i = 0; i <= 22; i++) { const a = i * 0.48; const r = 0.08 + i * 0.015; const x = Math.cos(a) * r; const z = Math.sin(a) * r; pts.push(new THREE.Vector3(x, kit.top(x, z) + 0.012, z)); }
    k.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.014, 3, false), k.glossy(0xf2a92f, { roughness: 0.15, clearcoat: 1 }), food, false);
  },
  lunch(k, food, R, kit) {
    k.mesh(kit.dome(0.17), k.soft(0xfffcf5, 0xffffff, { roughness: 0.75 }), food);
    const COUNT = 30;
    const grains = k.own(new THREE.InstancedMesh(k.own(new THREE.OctahedronGeometry(1, 0)), k.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })), COUNT));
    const rnd = rng(5); const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const e = new THREE.Euler(); const p = new THREE.Vector3(); const s = new THREE.Vector3(0.022, 0.022, 0.055);
    for (let i = 0; i < COUNT; i++) {
      const a = rnd() * TAU; const r = Math.sqrt(rnd()) * R * 0.9;
      p.set(Math.cos(a) * r, 0, Math.sin(a) * r); p.y = kit.top(p.x, p.z) + 0.012;
      grains.setMatrixAt(i, m4.compose(p, q.setFromEuler(e.set((rnd() - 0.5) * 0.6, rnd() * TAU, 0, 'YXZ')), s));
    }
    grains.instanceMatrix.needsUpdate = true; grains.castShadow = true; food.add(grains);
    const green = k.soft(0x4f9a4a, 0xbfe8a8, { roughness: 0.85 }); const stalk = k.matte(0xa9d38a); const floret = k.own(sphere(0.078, 6, 4));
    for (const [x, z, s2] of [[-0.3, 0.16, 1], [-0.1, 0.38, 0.85]]) {
      const b = k.group(food); b.scale.setScalar(s2);
      k.mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.12, 6), stalk, b).position.y = 0.04;
      for (const [fx, fy, fz] of [[0, 0.17, 0], [-0.075, 0.13, 0.02], [0.075, 0.13, 0.02], [0, 0.13, 0.075], [0, 0.13, -0.07]]) { const f = new THREE.Mesh(floret, green); f.castShadow = true; f.position.set(fx, fy, fz); b.add(f); }
      kit.sit(b, x, z, 0);
    }
    const carrot = k.glossy(0xf08a35, { roughness: 0.5, clearcoat: 0.3 }); const core = k.matte(0xf8b05e);
    for (const [x, z] of [[0.26, 0.32], [0.43, 0.12], [0.1, 0.47], [0.4, -0.12]]) {
      const c = k.group(food);
      k.mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.04, 10), carrot, c);
      k.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.044, 6), core, c, false);
      kit.sit(c, x, z, 0.03);
    }
    const pea = k.own(sphere(0.042, 6, 4)); const peaMat = k.glossy(0x8fd05c, { roughness: 0.4 });
    for (const [x, z] of [[-0.48, 0.3], [-0.38, 0.42], [0.28, 0.1], [-0.2, -0.1], [0.5, 0.3], [-0.02, 0.24], [0.15, -0.25]]) kit.sit(new THREE.Mesh(pea, peaMat), x, z, 0.03);
    kit.egg(0.04, 0.02);
  },
  dinner(k, food, R, kit) {
    k.mesh(kit.dome(0.06), k.glossy(0xd98b3e, { roughness: 0.15, clearcoat: 1 }), food);
    const noodle = k.glossy(0xf6dd95, { roughness: 0.45, clearcoat: 0.4 });
    [[0, 0, 0.44, 0.03, 0.4], [-0.12, 0.08, 0.31, 0.09, 1.7], [0.14, -0.05, 0.25, 0.14, 3.1], [0, 0.1, 0.16, 0.19, 4.4]].forEach(([cx, cz, r0, lift, ph]) => {
      const pts = [];
      for (let j = 0; j < 9; j++) { const a = (j / 9) * TAU; const rad = r0 * (1 + 0.22 * Math.sin(3 * a + ph)); pts.push(new THREE.Vector3(cx + Math.cos(a) * rad, lift + 0.03 * Math.sin(2 * a + ph), cz + Math.sin(a) * rad)); }
      k.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 22, 0.03, 4, true), noodle, food);
    });
    kit.egg(0.25, 0.3, 0.17);
    const ring = k.own(new THREE.TorusGeometry(0.032, 0.013, 4, 8)); const onion = k.glossy(0x79c267, { roughness: 0.5 });
    for (const [x, z, y] of [[-0.3, 0.3, 0.1], [-0.18, 0.42, 0.08], [-0.4, 0.14, 0.1], [0.05, 0.2, 0.22], [0.3, -0.1, 0.14], [0.42, 0.1, 0.08]]) {
      const o = new THREE.Mesh(ring, onion); o.rotation.x = Math.PI / 2 + 0.3; o.position.set(x, y, z); food.add(o);
    }
  },
  snack(k, food, R, kit) {
    k.mesh(kit.dome(0.15), k.glossy(0xf8ecdc, { roughness: 0.4, clearcoat: 0.4 }), food);
    const grape = k.own(sphere(0.085, 7, 5)); const purple = k.glossy(0x7a4fb5, { roughness: 0.3, clearcoat: 0.8 });
    for (const [x, z, y] of [[-0.36, 0.22, 0.04], [-0.24, 0.34, 0.04], [-0.44, 0.38, 0.03], [-0.3, 0.1, 0.05], [-0.33, 0.26, 0.15], [-0.2, 0.2, 0.13], [-0.12, 0.42, 0.03]]) kit.sit(new THREE.Mesh(grape, purple), x, z, y + 0.02);
    kit.strawberry(0.3, 0.3, 0.4); kit.strawberry(0.44, 0.02, -0.6); kit.strawberry(0.12, 0.44, 0.1);
    for (const [x, z] of [[0.02, 0.1], [0.2, -0.12], [-0.08, -0.18]]) kit.banana(x, z);
    const berry = k.own(sphere(0.07, 6, 4)); const blue = k.glossy(0x4b5fae, { roughness: 0.45, clearcoat: 0.35 });
    for (const [x, z] of [[0.05, 0.3], [-0.05, 0.5], [0.3, 0.08], [0.42, 0.28]]) kit.sit(new THREE.Mesh(berry, blue), x, z, 0.045);
    const leaf = k.mesh(sphere(1, 8, 4), k.soft(C.leaf, 0xd9ffc4, { roughness: 0.6 }), food); leaf.scale.set(0.1, 0.012, 0.05); leaf.rotation.set(0.3, 0.6, 0.5); leaf.position.set(0.02, 0.27, 0.08);
  }
};

function bowl(k, opts) {
  const variant = BOWL_LOOK[opts.variant] ? opts.variant : 'breakfast';
  const look = BOWL_LOOK[variant];
  // The stage camera sees a bowl almost from the side, so the bowl leans a little toward the viewer: the food shows.
  const TILT = 0.27;
  const tilt = k.group(); tilt.rotation.x = TILT; tilt.position.y = 0.34 * Math.sin(TILT);
  const N = 6; const outer = []; const inner = [];
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; outer.push([0.36 + 0.39 * Math.sin(a), 0.06 + 0.64 * (1 - Math.cos(a))]); }
  for (let i = N; i >= 0; i--) { const a = (i / N) * Math.PI / 2; inner.push([0.315 + 0.39 * Math.sin(a), 0.105 + 0.6 * (1 - Math.cos(a))]); }
  k.mesh(lathe([[0.26, 0.03], [0.28, 0], [0.34, 0], ...outer, [0.73, 0.722], ...inner, [0, 0.1]], 32), k.glossy(look.glaze, { side: THREE.DoubleSide }), tilt);
  const rim = k.mesh(new THREE.TorusGeometry(0.728, 0.032, 5, 32), k.glossy(look.rim), tilt, false); rim.rotation.x = Math.PI / 2; rim.position.y = 0.712;
  const innerR = (y) => 0.315 + 0.39 * Math.sin(Math.acos(Math.min(1, Math.max(-1, 1 - (y - 0.105) / 0.6))));
  const FULL_Y = 0.64; const R = innerR(FULL_Y) - 0.012;             // heaped a little above the rim
  const food = k.group(tilt);
  let H = 0.16;
  const kit = {
    top: (x, z, h = H) => h * (1 - (x * x + z * z) / (R * R)),
    dome(h) { H = h; return lathe([[R, -0.03], [R * 0.95, h * 0.08], [R * 0.72, h * 0.5], [R * 0.38, h * 0.9], [0, h]], 24); },
    /** Puts something on the heap at (x, z), standing along the surface. */
    sit(obj, x, z, lift = 0) {
      obj.castShadow = true;
      obj.position.set(x, kit.top(x, z) + lift, z);
      const n = new THREE.Vector3((2 * H * x) / (R * R), 1, (2 * H * z) / (R * R)).normalize();
      const own = new THREE.Quaternion().setFromEuler(obj.rotation);       // read before the next line overwrites it
      obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(own);
      food.add(obj);
      return obj;
    },
    strawberry(x, z, turn = 0) {
      const s = k.group(food);
      const green = kit.green || (kit.green = k.soft(C.leafDeep, 0xbfe8a8, { roughness: 0.7 }));
      k.mesh(lathe([[0, -0.1], [0.05, -0.085], [0.095, -0.02], [0.105, 0.05], [0.075, 0.1], [0, 0.115]], 10), kit.red || (kit.red = k.glossy(0xe8414a, { roughness: 0.35, clearcoat: 0.6 })), s);
      k.mesh(new THREE.ConeGeometry(0.088, 0.045, 5), green, s, false).position.y = 0.118;      // leafy cap
      s.rotation.set(0.5, turn, 0.3 * Math.sign(x || 1));
      return kit.sit(s, x, z, 0.085);
    },
    banana(x, z) {
      const b = k.group(food);
      k.mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12), kit.yellow || (kit.yellow = k.soft(0xf9e7a8, 0xffffff, { roughness: 0.7 })), b);
      k.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.044, 6), kit.seed || (kit.seed = k.matte(0xe9cf80)), b, false);
      return kit.sit(b, x, z, 0.025);
    },
    egg(x, z, lift = 0.02) {
      const e = k.group(food);
      const white = k.mesh(sphere(1, 10, 6), k.glossy(0xfffdf8, { roughness: 0.3 }), e); white.scale.set(0.17, 0.07, 0.13);
      const yolk = k.mesh(sphere(1, 8, 5), k.glossy(0xf7b733, { roughness: 0.3 }), e); yolk.scale.set(0.08, 0.05, 0.075); yolk.position.y = 0.045;
      return kit.sit(e, x, z, lift);
    }
  };
  FOOD[variant](k, food, R, kit);
  if (variant === 'dinner') {                                          // chopsticks resting on the rim
    const wood = k.matte(C.wood, { roughness: 0.6 });
    for (const [dz, lean] of [[-0.07, -1.41], [0.05, -1.37]]) {
      const stick = k.mesh(new THREE.CylinderGeometry(0.02, 0.014, 1.05, 6), wood, tilt);
      stick.position.set(0.62, 0.77, dz); stick.rotation.z = lean;
    }
  }
  const tip = new THREE.Object3D(); tip.position.set(0, 0.72, 0); tilt.add(tip);
  return k.finish({ length: 1.52, level: 1, tip, setLevel(v) {
    const y = lerp(0.22, FULL_Y, v); const s = (innerR(y) - 0.012) / R;
    food.position.y = y; food.scale.set(s, lerp(0.5, 1, v), s); food.visible = v > 0.03;
  } });
}

function spoon(k, opts) {
  const steel = k.metal(0xf6f7fa, { metalness: 0.7, roughness: 0.28, envMapIntensity: 1.2, side: THREE.DoubleSide });
  k.mesh(lathe([[0, -0.45], [0.06, -0.445], [0.098, -0.39], [0.09, -0.2], [0.052, 0.2], [0.044, 0.5], [0.052, 0.62]], 12), steel).scale.z = 0.36;
  // the bowl of the spoon: a shallow cup that opens toward +Z
  const CY = 0.86;
  const cupGeo = new THREE.SphereGeometry(1, 20, 6, 0, TAU, Math.PI / 2, Math.PI / 2); cupGeo.rotateX(Math.PI / 2);
  const cup = k.mesh(cupGeo, steel); cup.scale.set(0.24, 0.3, 0.1); cup.position.y = CY;
  const edge = k.mesh(new THREE.TorusGeometry(1, 0.045, 5, 24), steel, k.root, false); edge.scale.set(0.24, 0.3, 0.22); edge.position.y = CY;
  const look = BOWL_LOOK[opts.variant] || BOWL_LOOK.breakfast;
  const biteGeo = new THREE.SphereGeometry(1, 14, 6, 0, TAU, 0, Math.PI / 2); biteGeo.rotateX(Math.PI / 2);
  const bite = k.mesh(biteGeo, k.soft(Number.isFinite(opts.color) ? opts.color : look.food, 0xffffff, { roughness: 0.7 }));
  bite.position.set(0, CY, -0.02);
  return k.finish({ length: 1.62, level: 1, tip: [0, CY, 0.05], setLevel(v) {
    bite.visible = v > 0.03; bite.scale.set(0.2 * lerp(0.6, 1, v), 0.26 * lerp(0.6, 1, v), Math.max(0.001, 0.11 * v));
  } });
}

function dropper(k) {
  const shell = k.glossy(0xf6fbff, { roughness: 0.28 });
  k.mesh(lathe([[0, -0.45], [0.2, -0.45], ...arcPts(0.2, -0.41, 0.04, -Math.PI / 2, 0, 3).slice(1), ...shoulder(0.24, 0.08, 0.105, 0.29, 6), [0.1, 0.31]], 26), shell);
  const tex = canvasTexture(k, 512, 112, (g, w, h) => {
    g.fillStyle = '#8cc4f2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e8f4ff'; g.fillRect(0, 0, w, 8); g.fillRect(0, h - 8, w, 8);
    const cx = w / 2; const cy = h / 2;                                // an eye, at the front
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(cx - 50, cy); g.quadraticCurveTo(cx, cy - 46, cx + 50, cy); g.quadraticCurveTo(cx, cy + 46, cx - 50, cy); g.fill();
    g.fillStyle = '#3f8fd0'; g.beginPath(); g.arc(cx, cy, 17, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx - 6, cy - 6, 5, 0, TAU); g.fill();
  });
  const sleeve = new THREE.CylinderGeometry(0.243, 0.243, 0.34, 26, 1, true); sleeve.rotateY(Math.PI);
  k.mesh(sleeve, k.glossy(0xffffff, { map: tex }), k.root, false).position.y = -0.16;
  k.mesh(new THREE.CylinderGeometry(0.1, 0.112, 0.06, 16), k.glossy(C.sky)).position.y = 0.32;
  k.mesh(lathe([[0.088, 0.34], [0.062, 0.42], [0.032, 0.56], [0.024, 0.62], [0, 0.625]], 14), shell);
  const drip = k.group(); drip.position.y = 0.62;                      // grows away from the tip, so it hangs when the bottle is turned over
  const drop = k.mesh(dropGeo(0.06), k.clear(C.water, 0.88, { roughness: 0.05 }), drip, false); drop.rotation.z = Math.PI; drop.position.y = 0.118;
  return k.finish({ length: 1.1, level: 0, tip: [0, 0.625, 0], setLevel(v) {
    const s = smooth(0.05, 1, v); drip.visible = s > 0.01; drip.scale.setScalar(Math.max(s, 1e-4));
  } });
}

function moon(k) {
  const g = k.group(); g.position.y = 0.82;
  // a crescent: one disc with another bitten out of it, and the two horns rounded off
  const R = 0.7; const r = 0.6; const dx = 0.36; const dy = 0.1; const rt = 0.045;
  const D = Math.hypot(dx, dy); const Ro = R - rt; const Ri = r + rt;
  const a = (Ro * Ro - Ri * Ri + D * D) / (2 * D); const h = Math.sqrt(Ro * Ro - a * a);
  const px = (a * dx) / D; const py = (a * dy) / D;
  const horn = ([cx, cy]) => {                                        // centre of the round end, and where it meets each circle
    const lo = Math.hypot(cx, cy); const li = Math.hypot(cx - dx, cy - dy);
    return { cx, cy, out: [(cx / lo) * R, (cy / lo) * R], inn: [dx + ((cx - dx) / li) * r, dy + ((cy - dy) / li) * r] };
  };
  const up = horn([px - (h * dy) / D, py + (h * dx) / D]); const low = horn([px + (h * dy) / D, py - (h * dx) / D]);
  const ang = (p, cx = 0, cy = 0) => Math.atan2(p[1] - cy, p[0] - cx);
  const s = new THREE.Shape();
  s.absarc(0, 0, R, ang(up.out), ang(low.out), false);
  s.absarc(low.cx, low.cy, rt, ang(low.out, low.cx, low.cy), ang(low.inn, low.cx, low.cy), false);
  s.absarc(dx, dy, r, ang(low.inn, dx, dy), ang(up.inn, dx, dy), true);
  s.absarc(up.cx, up.cy, rt, ang(up.inn, up.cx, up.cy), ang(up.out, up.cx, up.cy), false);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.075, bevelSegments: 2, curveSegments: 18 });
  geo.translate(0, 0, -0.1);
  const glowMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xffe7a0, emissive: 0xffc860, emissiveIntensity: 0.35, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
  k.mesh(geo, glowMat, g);
  const Z = 0.18;
  mouth(k, g, -0.56, 0.12, Z, 0.13, 0.035, 0.014); mouth(k, g, -0.33, 0.09, Z, 0.13, 0.035, 0.014);      // closed, sleepy eyes
  mouth(k, g, -0.44, -0.12, Z, 0.12, 0.03, 0.013);
  cheek(k, g, -0.63, -0.04, Z + 0.002, 0.05); cheek(k, g, -0.26, -0.07, Z + 0.002, 0.05);
  const starMat = k.own(new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffdc82, emissiveIntensity: 0.6, roughness: 0.4 }));
  const stars = [[0.3, 0.1, 0.06, 0.15], [0.64, 0.44, 0, 0.09], [0.55, -0.16, 0.02, 0.105]].map(([x, y, z, sr], i) => {
    const m = k.mesh(starGeo(sr, sr * 0.4), starMat, g); m.position.set(x, y, z); m.rotation.z = i * 0.4;
    return m;
  });
  const haloTex = canvasTexture(k, 128, 128, (c, w) => {
    const grad = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,226,150,0.6)'); grad.addColorStop(0.5, 'rgba(255,220,140,0.2)'); grad.addColorStop(1, 'rgba(255,220,140,0)');
    c.fillStyle = grad; c.fillRect(0, 0, w, w);
  });
  const haloMat = k.own(new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.5, depthWrite: false }));
  const halo = k.mesh(new THREE.PlaneGeometry(2.7, 2.7), haloMat, g, false); halo.position.set(0.05, 0, -0.3); halo.renderOrder = -1;
  let level = 0.5;
  return k.finish({ length: 1.6, level: 0.5, tip: [0, 0.82, 0.2],
    setLevel(v) { level = v; glowMat.emissiveIntensity = lerp(0.2, 0.5, v); haloMat.opacity = lerp(0.3, 0.6, v); },
    update(_dt, t) {
      stars.forEach((m, i) => { m.scale.setScalar(1 + 0.16 * Math.sin(t * 1.7 + i * 2.4)); m.rotation.z = i * 0.4 + 0.18 * Math.sin(t * 0.9 + i); });
      haloMat.opacity = lerp(0.3, 0.6, level) * (1 + 0.08 * Math.sin(t * 1.1));
    } });
}

function soap(k) {
  const bar = k.glossy(0xc9b6f2, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 });
  k.mesh(new RoundedBoxGeometry(1.0, 0.42, 0.66, 3, 0.2), bar);
  const stamp = k.mesh(new THREE.TorusGeometry(0.13, 0.016, 5, 20), bar, k.root, false); stamp.scale.x = 1.7; stamp.position.z = 0.322;      // pressed-in oval
  const foamG = k.group(); foamG.position.y = 0.2;
  const foam = makeFoam(k, foamG, [[-0.22, 0.05, 0.1, 0.14], [0.1, 0.07, 0.12, 0.16], [0.32, 0.03, 0.02, 0.12], [-0.38, 0.02, -0.02, 0.1], [-0.02, 0.17, 0.02, 0.13],
    [0.22, 0.18, 0.08, 0.1], [-0.2, 0.16, -0.06, 0.1], [0.44, 0.02, 0.15, 0.08], [0.05, 0.02, 0.26, 0.09], [-0.32, 0.0, 0.22, 0.08]]);
  // soap bubbles: nearly clear in the middle, a bright film at the edge
  const film = rimAlpha(k.own(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transparent: true, opacity: 0.1, depthWrite: false, clearcoat: 1,
    iridescence: 1, iridescenceIOR: 1.3, envMapIntensity: 1.8 })), 0.62, 2.0);
  const ball = k.own(sphere(1, 10, 7));
  const bubbles = [[-0.44, 0.52, 0.1, 0.12], [0.38, 0.64, 0.05, 0.15], [0, 0.8, 0.1, 0.1], [-0.2, 0.98, 0, 0.075], [0.52, 0.38, 0.16, 0.075], [0.2, 1.0, 0.04, 0.06], [-0.54, 0.3, 0.14, 0.065], [0.1, 0.54, 0.2, 0.065]]
    .map(([x, y, z, r], i) => {
      const m = new THREE.Mesh(ball, film); m.position.set(x, y, z); m.renderOrder = 2; k.root.add(m);
      return { m, x, y, r, th: 0.12 + (i / 8) * 0.6, ph: i * 2.3 };
    });
  let level = 0.5;
  const place = (t) => {
    for (const b of bubbles) {
      const s = b.r * smooth(b.th, b.th + 0.25, level) * (1 + 0.06 * Math.sin(t * 2.6 + b.ph));
      b.m.visible = s > 0.002; b.m.scale.setScalar(Math.max(s, 1e-4));
      b.m.position.x = b.x + 0.025 * Math.sin(t * 0.9 + b.ph); b.m.position.y = b.y + 0.035 * Math.sin(t * 1.3 + b.ph * 1.3);
    }
  };
  return k.finish({ length: 1.05, level: 0.5, tip: [0, 0.21, 0],
    setLevel(v) { level = v; foam.set(v); place(0); },
    update(_dt, t) { foam.wobble(t); place(t); } });
}

// ---- washing hands -------------------------------------------------------------------------------
// Water, foam, bubbles and the paper towel. All but the foam are placed in world units: their group stays at the
// origin and whoever uses them says every frame where they come from.

const _p = new THREE.Vector3(); const _q = new THREE.Quaternion(); const _s = new THREE.Vector3(); const _m4 = new THREE.Matrix4();
const _t1 = new THREE.Vector3(); const _n1 = new THREE.Vector3(); const _b1 = new THREE.Vector3(); const _up = new THREE.Vector3(0, 1, 0);

function instances(k, geo, mat, n, shadow = false) {
  const mesh = k.own(new THREE.InstancedMesh(k.own(geo), k.own(mat), n));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = shadow; mesh.count = 0;
  k.root.add(mesh);
  return mesh;
}

/** Things that are given off at a steady rate from places that move. `emit` is asked for again every frame. */
function emitter(max, born) {
  const parts = []; const slots = new Map();
  return {
    parts,
    emit(slot, at, rate, o = {}) {
      let s = slots.get(slot);
      if (!s) slots.set(slot, s = { at: new THREE.Vector3(), due: Math.random() });
      s.at.copy(at); s.rate = rate; s.o = o; s.on = true;
    },
    step(dt) {
      for (const s of slots.values()) {
        if (s.on) for (s.due += dt * s.rate; s.due >= 1; s.due -= 1) if (parts.length < max) parts.push(born(s.at, s.o));
        s.on = false;
      }
    }
  };
}
const spread = (w) => (Math.random() - 0.5) * 2 * w;

/** Water that comes out of the air: a hovering blob, and a stream from it that falls in a curve. See userData.pour. */
function stream(k) {
  const RINGS = 34; const SEG = 12;
  const water = () => rimAlpha(k.own(new THREE.MeshPhysicalMaterial({ color: 0x7cc8ff, emissive: 0x2f8fe0, emissiveIntensity: 0.28, roughness: 0.04, transparent: true, opacity: 0.42,
    depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.5 })), 0.5, 1.7);
  const geo = new THREE.BufferGeometry(); const pos = new Float32Array((RINGS + 1) * (SEG + 1) * 3); const uv = []; const idx = [];
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SEG; j++) {
    uv.push(j / SEG, i / RINGS);
    if (i < RINGS && j < SEG) { const a = i * (SEG + 1) + j; idx.push(a, a + 1, a + SEG + 1, a + 1, a + SEG + 2, a + SEG + 1); }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  const tube = k.mesh(geo, water(), k.root, false); tube.frustumCulled = false; tube.renderOrder = 3;
  // light running down the water
  const map = canvasTexture(k, 128, 128, (g, w, h) => {
    const r = rng(5); g.clearRect(0, 0, w, h);
    for (let i = 0; i < 15; i++) {
      const x = r() * w; const y = r() * h; const l = 24 + r() * 52; const a = 0.35 + r() * 0.6;
      for (const dy of [0, -h]) { const gr = g.createLinearGradient(0, y + dy, 0, y + dy + l); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y + dy + l / 2, 2 + r() * 3, l / 2, 0, 0, TAU); g.fill(); }
    }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1, 1.4);
  const glints = k.mesh(geo, new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }), k.root, false);
  glints.frustumCulled = false; glints.renderOrder = 4;
  const blobGeo = sphere(1, 24, 18); const rest = blobGeo.attributes.position.array.slice();
  const blob = k.mesh(blobGeo, water(), k.root, false); blob.renderOrder = 4;
  const shine = k.mesh(sphere(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false }), blob, false);
  shine.scale.set(0.2, 0.13, 0.08); shine.position.set(-0.36, 0.42, 0.82); shine.renderOrder = 5;
  const S = { from: new THREE.Vector3(), to: new THREE.Vector3(), r: 0, head: 0, tail: 0, thin: 0.72, blob: 0, bend: 2 };
  let time = 0;
  const at = (s, out) => { out.lerpVectors(S.from, S.to, s); out.y = lerp(S.from.y, S.to.y, s ** S.bend); return out; };
  const shape = () => {
    tube.visible = glints.visible = S.head - S.tail > 0.02 && S.r > 1e-5;
    if (tube.visible) {
      const nor = geo.attributes.normal.array;
      for (let i = 0; i <= RINGS; i++) {
        const u = i / RINGS; const s = lerp(S.tail, S.head, u);
        at(s, _p); at(s + 0.02, _t1).sub(_p).normalize();
        _n1.set(_t1.y, -_t1.x, 0).normalize(); if (_n1.lengthSq() < 0.5) _n1.set(1, 0, 0);
        _b1.crossVectors(_t1, _n1);
        const end = Math.sqrt(Math.max(0, 1 - Math.abs(u * 2 - 1) ** 14));
        const r = S.r * lerp(1, S.thin, s) * end * (1 + 0.1 * Math.sin(s * 13 - time * 17) + 0.06 * Math.sin(s * 29 - time * 27));
        for (let j = 0; j <= SEG; j++) {
          const a = (j / SEG) * TAU; const w = r * (1 + 0.1 * Math.sin(a * 3 + s * 9 - time * 6)); const c = Math.cos(a); const d = Math.sin(a); const o = (i * (SEG + 1) + j) * 3;
          const nx = _n1.x * c + _b1.x * d; const ny = _n1.y * c + _b1.y * d; const nz = _n1.z * c + _b1.z * d;
          pos[o] = _p.x + nx * w; pos[o + 1] = _p.y + ny * w; pos[o + 2] = _p.z + nz * w; nor[o] = nx; nor[o + 1] = ny; nor[o + 2] = nz;
        }
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    }
    blob.visible = S.blob > 0.01;
    if (blob.visible) {
      const a = blobGeo.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) {
        const x = rest[i]; const y = rest[i + 1]; const z = rest[i + 2];
        const w = 1 + 0.07 * Math.sin(x * 3 + time * 5.1) + 0.07 * Math.sin(y * 3.6 - time * 4.3) + 0.05 * Math.sin(z * 4 + time * 6.2);
        a[i] = x * w; a[i + 1] = y * w; a[i + 2] = z * w;
      }
      blobGeo.attributes.position.needsUpdate = true; blobGeo.computeVertexNormals();
      blob.position.copy(S.from); blob.position.y += S.r * 0.3; blob.scale.setScalar(S.blob);
    }
  };
  const root = k.finish({ length: 1, tip: [0, 0, 0], update(dt) { time += dt; map.offset.y += dt * 2.1; shape(); } });
  /** from, to: world points; r: radius; head, tail 0..1: how much of the way is filled; blob: radius of the hovering water. */
  root.userData.pour = (o) => { S.from.copy(o.from); S.to.copy(o.to); for (const key of ['r', 'head', 'tail', 'thin', 'blob', 'bend']) if (key in o) S[key] = o[key]; };
  return root;
}

/** Drops that fly, fall and are gone at the ground. emit(slot, at, perSecond, { size, vx, up, foam }), foam 0..1: how many are flecks of it. */
function droplets(k) {
  const MAX = 110; const G = 2.6;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0x4a90c8, emissiveIntensity: 0.25, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.86, envMapIntensity: 1.6 });
  const mesh = instances(k, sphere(1, 9, 7), mat, MAX);
  mesh.setColorAt(0, new THREE.Color());                                // from the start, so the shader is made only once
  const blue = new THREE.Color(0x8fd2ff); const white = new THREE.Color(0xffffff);
  const e = emitter(MAX, (at, o) => ({ p: at.clone().add(_p.set(spread(o.wide || 0), spread((o.wide || 0) * 0.3), spread((o.wide || 0) * 0.6))),
    v: new THREE.Vector3(spread(o.vx || 0.1), (o.up || 0) * (0.5 + Math.random() * 0.8), spread((o.vx || 0.1) * 0.6)), r: (o.size || 0.01) * (0.55 + Math.random() * 0.75), foam: Math.random() < (o.foam || 0), t: 0 }));
  const root = k.finish({ length: 1, update(dt) {
    e.step(dt);
    let n = 0;
    for (let i = e.parts.length - 1; i >= 0; i--) {
      const d = e.parts[i]; d.t += dt; d.v.y -= G * (d.foam ? 0.35 : 1) * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < 0.004 || d.t > 2.4) e.parts.splice(i, 1);
    }
    for (const d of e.parts) {
      const speed = d.v.length(); const long = d.foam ? 1 : 1 + Math.min(1.3, speed * 0.75);
      _q.setFromUnitVectors(_up, _t1.copy(d.v).multiplyScalar(-1 / Math.max(speed, 1e-5)));
      const r = d.r * Math.min(1, d.t / 0.06) * clamp01(d.p.y / 0.05) * (d.foam ? 1.25 : 1);
      mesh.setMatrixAt(n, _m4.compose(d.p, _q, _s.set(r, r * long, r))); mesh.setColorAt(n, d.foam ? white : blue); n += 1;
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  } });
  root.userData.emit = e.emit;
  return root;
}

/** Soap bubbles that swell where they are made, drift up and burst. emit(slot, at, perSecond, { size, wide, rise }). */
function bubbles(k) {
  const MAX = 26;
  const film = rimAlpha(new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0xa9d2ff, emissiveIntensity: 0.55, roughness: 0.03, transparent: true, opacity: 0.1, depthWrite: false, clearcoat: 1,
    iridescence: 1, iridescenceIOR: 1.3, envMapIntensity: 1.8 }), 0.85, 2.4);
  const mesh = instances(k, sphere(1, 18, 14), film, MAX); mesh.renderOrder = 6;
  const e = emitter(MAX, (at, o) => ({ x: at.x + spread(o.wide || 0), y: at.y + spread((o.wide || 0) * 0.4), z: at.z + Math.random() * (o.wide || 0) * 0.5, r: o.size * (0.4 + Math.random() ** 2 * 1.1),
    life: 1.1 + Math.random() * 1.3, rise: (o.rise || 0.2) * (0.6 + Math.random() * 0.7), drift: spread((o.rise || 0.2) * 0.45), ph: Math.random() * TAU, t: 0 }));
  const root = k.finish({ length: 1, update(dt) {
    e.step(dt);
    let n = 0;
    for (let i = e.parts.length - 1; i >= 0; i--) { const b = e.parts[i]; b.t += dt; if (b.t > b.life) e.parts.splice(i, 1); }
    for (const b of e.parts) {
      const grow = 1 - (1 - clamp01(b.t / 0.35)) ** 3; const burst = smooth(b.life - 0.07, b.life, b.t);
      const r = b.r * grow * (1 + 0.35 * burst) * (burst > 0.8 ? 0.01 : 1); const wob = 0.05 * Math.sin(b.t * 7 + b.ph);
      _p.set(b.x + b.drift * b.t + b.r * 0.7 * Math.sin(b.t * 2.2 + b.ph), b.y + b.rise * b.t * smooth(-0.1, 0.5, b.t), b.z);
      mesh.setMatrixAt(n, _m4.compose(_p, _q.identity(), _s.set(r * (1 + wob), r * (1 - wob), r))); n += 1;
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
  } });
  root.userData.emit = e.emit;
  return root;
}

/** Lather around a hand of radius 1, longer along y. Level 0..1: it builds up blob by blob. */
function foam(k) {
  const N = 58; const r = rng(23);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, emissive: 0xdcebff, emissiveIntensity: 0.3, roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color(0xd8efff) });
  const mesh = instances(k, sphere(1, 12, 9), mat, N, true);
  const blobs = Array.from({ length: N }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / N; const a = i * 2.39996; const w = Math.sqrt(1 - y * y); const big = r();
    // lather: broad mounds that run into each other, with a few small ones riding on top
    return { x: Math.cos(a) * w, y: y * 1.08, z: Math.sin(a) * w, r: i % 4 ? 0.34 + 0.2 * big : 0.15 + 0.09 * big, th: r() * 0.68, ph: r() * TAU, out: i % 4 ? 0.74 + r() * 0.12 : 1.1 };
  });
  let level = 0;
  const place = (t) => {
    let n = 0;
    for (const b of blobs) {
      const s = b.r * smooth(b.th, b.th + 0.3, level) * (0.75 + 0.35 * level) * (1 + 0.07 * Math.sin(t * 4.6 + b.ph));
      if (s < 0.02) continue;
      const slide = Math.sin(t * 1.7 + b.ph) * 0.03;
      mesh.setMatrixAt(n, _m4.compose(_p.set(b.x * b.out, b.y * b.out + slide, b.z * b.out), _q.setFromUnitVectors(_up, _t1.set(b.x, b.y, b.z).normalize()), _s.set(s * 1.12, s * 0.86, s * 1.12))); n += 1;
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
  };
  return k.finish({ length: 2, tip: [0, 1, 0], setLevel(v) { level = v; }, update(_dt, t) { place(t); } });
}

/**
 * A fresh paper towel, in hand radii, middle at the origin. settle(0) floats flat and flutters, settle(1) hangs over
 * a hand; `pull` -1..1 drags the hanging part sideways, as when it is rubbed.
 */
function papertowel(k) {
  const NX = 26; const NZ = 30; const W = 2.35; const L = 3.1; const R = 1.32; const TURN = 1.42;
  const geo = new THREE.PlaneGeometry(1, 1, NX, NZ); const pos = geo.attributes.position;
  const quilt = canvasTexture(k, 128, 128, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = (i + (j % 2 ? 0.5 : 0)) * 32 + 8; const y = j * 32 + 16; const gr = g.createRadialGradient(x, y, 1, x, y, 13);
      gr.addColorStop(0, '#fff'); gr.addColorStop(0.7, '#a0a0a0'); gr.addColorStop(1, 'rgba(128,128,128,0)'); g.fillStyle = gr; g.fillRect(x - 14, y - 14, 28, 28);
    }
  });
  quilt.wrapS = quilt.wrapT = THREE.RepeatWrapping; quilt.repeat.set(5, 6.5);
  // a pale blue print along the edges, so it stands out from a white character
  const print = canvasTexture(k, 512, 640, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8cc4f2'; g.lineWidth = 16; g.strokeRect(30, 30, w - 60, h - 60); g.lineWidth = 5; g.strokeRect(54, 54, w - 108, h - 108);
    g.fillStyle = '#c3e1f8';
    for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) { const cx = 112 + x * 72; const cy = 104 + y * 72; g.beginPath(); g.moveTo(cx, cy - 13); g.bezierCurveTo(cx + 12, cy, cx + 9, cy + 12, cx, cy + 12); g.bezierCurveTo(cx - 9, cy + 12, cx - 12, cy, cx, cy - 13); g.fill(); }
  });
  k.mesh(geo, k.matte(0xffffff, { map: print, side: THREE.DoubleSide, roughness: 0.95, bumpMap: quilt, bumpScale: 1.6, emissive: 0xfff4e6, emissiveIntensity: 0.08 })).frustumCulled = false;
  const S = { settle: 0, pull: 0, press: 0 };
  const root = k.finish({ length: L * 2, tip: [0, 0, 0], update(_dt, t) {
    for (let j = 0, i = 0; j <= NZ; j++) for (let c = 0; c <= NX; c++, i++) {
      const u = (c / NX) * 2 - 1; const v = 1 - (j / NZ) * 2;                                  // v > 0 hangs on the far side
      const a = Math.abs(v) * L; const side = v > 0 ? -1 : 1; const bow = R * TURN; const h = Math.max(0, a - bow * 0.6) / (L - bow * 0.6);
      let y; let z;
      if (a < bow) { const q = a / R; z = side * R * Math.sin(q); y = R * (Math.cos(q) - 1); } else { z = side * (R * Math.sin(TURN) + (a - bow) * Math.cos(TURN)); y = R * (Math.cos(TURN) - 1) - (a - bow) * Math.sin(TURN); }
      // folds deepen toward the hem, and the cloth gathers a little there
      const fold = Math.sin(u * 5.2 + side * 0.9) * 0.2 + Math.sin(u * 9.1 + 1.3 + side) * 0.08 + Math.sin(t * 2.4 + u * 3) * 0.04;
      z += side * h * fold * 1.25; y += h * 0.1 * Math.sin(u * 4 + side);
      let x = u * W * (1 - 0.17 * h) * (1 - 0.1 * S.press) + S.pull * (0.25 + h) * 0.42;
      x += 0.06 * Math.sin(v * 7) * h;
      // the droop of the two corners past the hand
      y -= 0.42 * Math.max(0, Math.abs(u) - 0.42) ** 2 * 3 * (1 - h);
      const fy = 0.2 * Math.sin(v * 3.1 + t * 4.6) + 0.16 * Math.sin(u * 3.4 - t * 3.7); const m = S.settle;
      pos.setXYZ(i, lerp(u * W, x, m), lerp(fy, y, m), lerp(-v * L * 0.9, z, m));
    }
    pos.needsUpdate = true; geo.computeVertexNormals();
  } });
  root.userData.drape = (settle, pull = 0, press = 0) => { S.settle = clamp01(settle); S.pull = pull; S.press = press; };
  return root;
}

// ---- consequence cartoons ----------------------------------------------------------------------
// Small characters that show, kindly, what a "no" leads to. Level 0..1 turns the feeling up.

function toothSad(k) {
  const g = k.group();
  const enamel = k.glossy(0xfffdf7, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12, sheen: 0.3, sheenColor: new THREE.Color(0xdcecff) });
  const A = 0.6; const B = 0.5; const D = 0.46; const P = 3.2; const CY = 1.02;
  // two soft cusps: press a dip into the top of the crown
  const crown = superGeo(A, B, D, P, 28, 18, (v) => { if (v.y > 0) v.y -= 0.12 * Math.exp(-(v.x * v.x) / 0.03) * smooth(0.1, 0.45, v.y); });
  k.mesh(crown, enamel, g).position.y = CY;
  const rootGeo = lathe([[0, -0.52], [0.04, -0.51], [0.075, -0.47], [0.12, -0.34], [0.17, -0.16], [0.21, -0.02], [0.215, 0.08], [0.16, 0.15], [0, 0.17]], 14);
  for (const sx of [-1, 1]) { const r = k.mesh(rootGeo, enamel, g); r.position.set(sx * 0.27, 0.6, 0); r.rotation.z = sx * 0.1; r.scale.z = 0.85; }
  const fz = (x, y) => superZ(x, y - CY, A, B, D, P) + 0.004;
  for (const sx of [-1, 1]) eye(k, g, sx * 0.2, 1.08, fz(0.2, 1.08), 0.075);
  const brows = [-1, 1].map((sx) => stroke(k, g, sx * 0.21, 1.25, fz(0.21, 1.25) + 0.01, 0.12, 0, 0.018));
  const frown = mouth(k, g, 0, 0.83, fz(0, 0.83) + 0.004, 0.22, -0.05, 0.02);
  for (const sx of [-1, 1]) cheek(k, g, sx * 0.38, 0.93, fz(0.38, 0.93) + 0.004, 0.065);
  const tearMat = k.clear(C.water, 0.88, { roughness: 0.05 }); const tearGeo = dropGeo(0.05, 10);
  const tears = [-0.21, 0.21].map((x, i) => ({ m: k.mesh(tearGeo, tearMat, g, false), x, ph: i * 0.47 }));
  let level = 0.5;
  const run = (t) => tears.forEach((tr, i) => {
    const p = (t * 0.45 + tr.ph) % 1; const y = lerp(0.98, 0.62, p * p);
    tr.m.position.set(tr.x + Math.sign(tr.x) * 0.03 * p, y, fz(tr.x, y) + 0.04);
    tr.m.scale.setScalar(Math.max(1e-4, Math.sqrt(Math.sin(Math.PI * Math.min(1, p * 1.15))) * lerp(0.75, 1.2, level)));
    tr.m.visible = i === 0 || level > 0.5;
  });
  return k.finish({ length: 1.55, level: 0.5, tip: [0, CY, D],
    setLevel(v) {
      level = v;
      brows[0].rotation.z = lerp(0.16, 0.52, v); brows[1].rotation.z = -lerp(0.16, 0.52, v);
      frown.scale.y = lerp(0.5, 1.5, v);
      run(0.6);
    },
    update(_dt, t) { run(t); g.rotation.z = 0.018 * Math.sin(t * 9) * level; } });
}

function plant(k) {
  k.mesh(lathe([[0, 0], [0.3, 0], [0.33, 0.03], [0.42, 0.5], [0.47, 0.5], [0.48, 0.62], [0.42, 0.62], [0.4, 0.56], [0, 0.56]], 24), k.glossy(C.terracotta, { roughness: 0.6, clearcoat: 0.25 }));
  k.mesh(new THREE.CylinderGeometry(0.405, 0.405, 0.02, 20), k.matte(0x5a3d2e)).position.y = 0.57;
  const pr = (y) => 0.33 + 0.09 * ((y - 0.03) / 0.47);
  const pz = (x, y) => Math.sqrt(Math.max(0, pr(y) ** 2 - x * x)) + 0.004;
  for (const sx of [-1, 1]) outward(eye(k, k.root, sx * 0.13, 0.34, pz(0.13, 0.34), 0.048), 0, 0.34, 0);
  const lips = mouth(k, k.root, 0, 0.22, pz(0, 0.22), 0.14, 0.035, 0.015);

  const fresh = new THREE.Color(C.leaf); const wilted = new THREE.Color(0xb7b068);
  const leafMat = k.own(new THREE.MeshPhysicalMaterial({ color: C.leaf, roughness: 0.55, sheen: 0.7, sheenColor: new THREE.Color(0xd9ffc4), sheenRoughness: 0.4, clearcoat: 0.2, clearcoatRoughness: 0.4, side: THREE.DoubleSide }));
  const stemMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0x6aa658, roughness: 0.55 }));
  // a leaf: base at the origin, tip along +X, folded a little along the midrib
  const leafGeo = k.own(new THREE.PlaneGeometry(1, 1, 8, 4));
  { const p = leafGeo.attributes.position; const LEN = 0.36; const HALF = 0.14;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5; const across = p.getY(i) * 2;         // along 0..1, across -1..1
      const z = across * HALF * Math.pow(Math.sin(Math.PI * (0.04 + 0.96 * u)), 0.7) * (1 - 0.3 * u);
      p.setXYZ(i, LEN * u, 0.32 * Math.abs(z) - 0.4 * (LEN * u) ** 2, z);
    }
    leafGeo.computeVertexNormals(); }
  const joints = []; const leaves = [];
  const grow = (parent, n, len, r0, r1, bend, droop, leafAt) => {
    let at = parent;
    for (let i = 0; i < n; i++) {
      const j = k.group(at); if (i > 0) j.position.y = len;
      const ra = lerp(r0, r1, i / n); const rb = lerp(r0, r1, (i + 1) / n);
      const seg = new THREE.CylinderGeometry(rb, ra, len, 6, 1, true); seg.translate(0, len / 2, 0);
      k.mesh(seg, stemMat, j);
      k.mesh(sphere(ra, 6, 4), stemMat, j, false);
      joints.push({ j, bend: bend[i], droop: droop[i], ph: joints.length * 0.6 });
      for (const [side, size] of leafAt[i] || []) {
        const yaw = k.group(j); yaw.position.y = len * 0.55; yaw.rotation.y = side > 0 ? -0.4 : Math.PI + 0.4;
        const lean = k.group(yaw); const m = new THREE.Mesh(leafGeo, leafMat); m.castShadow = true; m.scale.setScalar(size); lean.add(m);
        leaves.push({ lean, up: 0.5 + 0.12 * (leaves.length % 3) });
      }
      at = j;
    }
    const end = k.group(at); end.position.y = len;
    k.mesh(sphere(r1, 6, 4), stemMat, end, false);
    return end;
  };
  const main = k.group(); main.position.set(0.03, 0.57, 0);
  const top = grow(main, 7, 0.145, 0.046, 0.028, [0.03, -0.05, 0.04, 0.05, -0.03, 0.04, 0.03], [0.04, 0.1, 0.22, 0.38, 0.5, 0.6, 0.66],
    { 1: [[1, 1.1]], 2: [[-1, 1.15]], 4: [[1, 1]], 5: [[-1, 0.85]] });
  const side = k.group(); side.position.set(-0.13, 0.57, 0.05); side.rotation.y = Math.PI - 0.5;
  grow(side, 4, 0.115, 0.034, 0.024, [0.18, 0.1, 0.05, 0.03], [0.2, 0.4, 0.6, 0.7], { 1: [[-1, 0.8]], 3: [[1, 0.95], [-1, 0.7]] });
  // a small flower that hangs its head with the stem
  const flower = k.group(top); flower.rotation.x = -0.5;
  const petalMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xfff4ea, roughness: 0.55, sheen: 0.8, sheenColor: new THREE.Color(0xffd0c0) }));
  const petalFresh = new THREE.Color(0xfff4ea); const petalDry = new THREE.Color(0xd9c7a2);
  const petalGeo = k.own(sphere(1, 8, 5)); const ring = k.group(flower);
  for (let i = 0; i < 7; i++) {
    const spoke = k.group(ring); spoke.rotation.z = (i / 7) * TAU;
    const m = new THREE.Mesh(petalGeo, petalMat); m.castShadow = true; m.scale.set(0.11, 0.05, 0.022); m.position.x = 0.14; spoke.add(m);
  }
  k.mesh(sphere(0.075, 8, 6), k.matte(C.pollen, { roughness: 0.7 }), flower).position.z = 0.02;
  let level = 0;
  const pose = (t) => {
    for (const q of joints) q.j.rotation.z = -(q.bend + q.droop * level + 0.015 * Math.sin(t * 1.2 + q.ph) * (1 - 0.5 * level));
    for (const l of leaves) l.lean.rotation.z = lerp(l.up, -1.15, level) + 0.03 * Math.sin(t * 1.5 + l.up * 9);
  };
  return k.finish({ length: 1.75, level: 0, tip: [0, 0.62, 0.4],
    setLevel(v) {
      level = v;
      leafMat.color.lerpColors(fresh, wilted, v); stemMat.color.lerpColors(_c1.set(0x6aa658), _c2.set(0x9a9a5a), v);
      petalMat.color.lerpColors(petalFresh, petalDry, v); ring.scale.setScalar(lerp(1, 0.72, v));
      lips.scale.y = lerp(1, -1.1, v);
      pose(0);
    },
    update(_dt, t) { pose(t); } });
}

function cactus(k) {
  k.mesh(lathe([[0, 0], [0.26, 0], [0.29, 0.03], [0.36, 0.42], [0.4, 0.42], [0.41, 0.52], [0.36, 0.52], [0.34, 0.47], [0, 0.47]], 22), k.glossy(C.cream));
  const band = k.mesh(new THREE.TorusGeometry(0.404, 0.02, 5, 24), k.glossy(C.coral), k.root, false); band.rotation.x = Math.PI / 2; band.position.y = 0.47;
  k.mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.02, 18), k.matte(0xd9c7a6)).position.y = 0.48;
  const skin = k.glossy(0x6fbf73, { roughness: 0.55, clearcoat: 0.25 });
  const RIBS = 8; const BR = 0.27; const AMP = 0.05;
  const rr = (th) => BR * (1 + AMP * Math.cos(RIBS * (th - Math.PI / 2)));
  const bodyGeo = new THREE.CapsuleGeometry(BR, 0.5, 6, 24);
  { const p = bodyGeo.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); const z = p.getZ(i); const f = 1 + AMP * Math.cos(RIBS * (Math.atan2(z, x) - Math.PI / 2)); p.setX(i, x * f); p.setZ(i, z * f); }
    weld(bodyGeo); }
  const sway = k.group(); sway.position.y = 0.42;                     // the body grows out of the soil
  k.mesh(bodyGeo, skin, sway).position.y = 0.5;
  for (const [sx, y, up] of [[-1, 0.42, 0.16], [1, 0.6, 0.18]]) {      // two arms, at different heights
    const stub = new THREE.CapsuleGeometry(0.085, 0.14, 3, 10); stub.rotateZ(Math.PI / 2);
    k.mesh(stub, skin, sway).position.set(sx * 0.34, y, 0);
    k.mesh(new THREE.CapsuleGeometry(0.085, up, 3, 10), skin, sway).position.set(sx * 0.44, y + up / 2 + 0.04, 0);
  }
  // spines along the ribs; the front rib carries the face
  const spineGeo = new THREE.ConeGeometry(0.009, 0.055, 3); spineGeo.translate(0, 0.0275, 0);
  const spines = k.own(new THREE.InstancedMesh(k.own(spineGeo), k.matte(0xfffaf0), RIBS * 5));
  const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const p3 = new THREE.Vector3(); const one = new THREE.Vector3(1, 1, 1); const up3 = new THREE.Vector3(0, 1, 0); const d3 = new THREE.Vector3();
  let n = 0;
  for (let j = 0; j < RIBS; j++) for (let h = 0; h < 5; h++) {
    if (j === 0 && h >= 1 && h <= 3) continue;
    const th = Math.PI / 2 + (j / RIBS) * TAU; const r = rr(th) - 0.004;
    d3.set(Math.cos(th), 0.25, Math.sin(th)).normalize();
    p3.set(Math.cos(th) * r, 0.28 + h * 0.11, Math.sin(th) * r);
    spines.setMatrixAt(n++, m4.compose(p3, q.setFromUnitVectors(up3, d3), one));
  }
  spines.count = n; spines.instanceMatrix.needsUpdate = true; sway.add(spines);
  const flower = k.group(sway); flower.position.set(0.07, 1.03, 0.06); flower.rotation.set(0.5, 0, -0.25);
  const petal = k.own(sphere(1, 6, 4)); const pink = k.soft(C.pink, 0xffffff, { roughness: 0.6 });
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; const m = new THREE.Mesh(petal, pink); m.scale.set(0.055, 0.022, 0.038); m.position.set(Math.cos(a) * 0.055, 0, Math.sin(a) * 0.055); m.rotation.y = -a; flower.add(m); }
  k.mesh(sphere(0.03, 6, 4), k.matte(C.pollen), flower, false).position.y = 0.016;
  const fz = (x) => { const th = Math.atan2(Math.sqrt(Math.max(0, BR * BR - x * x)), x); return Math.sqrt(Math.max(0, rr(th) ** 2 - x * x)) + 0.004; };
  for (const sx of [-1, 1]) eye(k, sway, sx * 0.1, 0.62, fz(0.1), 0.042);
  const brows = [-1, 1].map((sx) => stroke(k, sway, sx * 0.105, 0.705, fz(0.105) + 0.012, 0.085, 0, 0.016));
  const frown = mouth(k, sway, 0, 0.5, fz(0) + 0.004, 0.12, -0.026, 0.013);
  return k.finish({ length: 1.5, level: 0.5, tip: [0, 1.0, 0.3],
    setLevel(v) { brows[0].rotation.z = -lerp(0.22, 0.6, v); brows[1].rotation.z = lerp(0.22, 0.6, v); frown.scale.y = lerp(0.6, 1.5, v); },
    update(_dt, t) { sway.rotation.z = 0.025 * Math.sin(t * 1.4); } });
}

function eyeTired(k) {
  const g = k.group(); g.position.y = 0.6;                            // centre of the eye
  const ball = k.group(g); ball.scale.set(1, 0.92, 0.9);
  k.mesh(sphere(0.55, 24, 16), k.glossy(0xfffdf8, { roughness: 0.2, clearcoat: 1 }), ball);
  const look = k.group(ball); look.rotation.x = 0.22;                 // the gaze has sunk a little
  const irisGeo = new THREE.SphereGeometry(0.556, 20, 4, 0, TAU, 0, 0.5); irisGeo.rotateX(Math.PI / 2);
  k.mesh(irisGeo, k.glossy(0x62b0d6, { roughness: 0.25, clearcoat: 1 }), look, false);
  const pupilGeo = new THREE.SphereGeometry(0.562, 14, 3, 0, TAU, 0, 0.24); pupilGeo.rotateX(Math.PI / 2);
  k.mesh(pupilGeo, k.ink(), look, false);
  k.mesh(sphere(0.04, 6, 4), k.white(), look, false).position.set(-0.11, 0.13, 0.515);
  // heavy upper lid that comes down with the level, and a lower lid that has already crept up
  const lidMat = k.soft(C.lavender, 0xffffff, { roughness: 0.6, side: THREE.DoubleSide });
  const lid = k.group(ball);
  k.mesh(new THREE.SphereGeometry(0.585, 24, 8, 0, TAU, 0, Math.PI / 2), lidMat, lid);
  const lash = k.mesh(new THREE.TorusGeometry(0.585, 0.024, 5, 20, Math.PI), k.ink(), lid, false); lash.rotation.x = Math.PI / 2;
  const lashGeo = k.own(new THREE.CapsuleGeometry(0.014, 0.07, 2, 5)); const upY = new THREE.Vector3(0, 1, 0);
  for (const a of [-0.55, 0, 0.55]) {
    const d = new THREE.Vector3(Math.sin(a), -0.45, Math.cos(a)).normalize();
    const m = new THREE.Mesh(lashGeo, k.ink()); m.position.set(Math.sin(a) * 0.59, -0.01, Math.cos(a) * 0.59).addScaledVector(d, 0.04); m.quaternion.setFromUnitVectors(upY, d); lid.add(m);
  }
  const under = k.mesh(new THREE.SphereGeometry(0.574, 24, 4, 0, TAU, Math.PI * 0.78, Math.PI * 0.22), k.soft(0xa695df, 0xffffff, { roughness: 0.6, side: THREE.DoubleSide }), ball);
  under.rotation.x = -0.3;
  const brow = stroke(k, g, 0, 0.66, 0.34, 0.42, 0, 0.036);
  const zMat = k.glossy(C.sky, { roughness: 0.3 });
  const zs = [[0.52, 0.6, 0.15], [0.72, 0.84, 0.2], [0.98, 1.12, 0.26]].map(([x, y, s]) => {
    const z = k.group(g); z.position.set(x, y, 0.1);
    stroke(k, z, 0, s * 0.4, 0, s * 0.78, 0, s * 0.11, zMat); stroke(k, z, 0, -s * 0.4, 0, s * 0.78, 0, s * 0.11, zMat);
    stroke(k, z, 0, 0, 0, s * 1.0, 0.675, s * 0.11, zMat);
    return { z, y };
  });
  let level = 0.6;
  const drift = (t) => zs.forEach((o, i) => {
    const p = (t * 0.3 + i * 0.33) % 1;
    o.z.visible = level >= [0.15, 0.4, 0.7][i]; o.z.position.y = o.y + 0.1 * p; o.z.rotation.z = 0.12 * Math.sin(t * 1.1 + i);
    o.z.scale.setScalar(Math.max(1e-4, 0.6 + 0.4 * Math.sin(Math.PI * p)));
  });
  return k.finish({ length: 1.75, level: 0.6, tip: [0, 0.6, 0.5],
    setLevel(v) { level = v; lid.rotation.x = lerp(-0.62, 0.42, v); brow.rotation.z = -lerp(0.04, 0.2, v); brow.position.y = lerp(0.7, 0.63, v); drift(0.4); },
    update(_dt, t) { drift(t); lid.rotation.x = lerp(-0.62, 0.42, level) + 0.05 * Math.max(0, Math.sin(t * 0.8)) * (1 - level); } });
}

function plateEmpty(k) {
  // tipped toward the viewer, so the empty plate shows its face
  const tilt = k.group(); tilt.rotation.x = 1.08; tilt.scale.setScalar(0.82); tilt.position.y = 0.57;
  k.mesh(lathe([[0, 0], [0.32, 0], [0.5, 0.02], [0.74, 0.105], [0.735, 0.125], [0.7, 0.12], [0.5, 0.06], [0.42, 0.035], [0, 0.035]], 32), k.glossy(0xfffaf3, { side: THREE.DoubleSide }), tilt);
  const line = k.mesh(new THREE.TorusGeometry(0.655, 0.012, 4, 32), k.glossy(C.coral), tilt, false); line.rotation.x = Math.PI / 2; line.position.y = 0.112;
  const face = k.group(tilt); face.rotation.x = -Math.PI / 2; face.position.y = 0.04;     // x right, y up the plate, z out of it
  for (const sx of [-1, 1]) eye(k, face, sx * 0.13, 0.08, 0, 0.05);
  const brows = [-1, 1].map((sx) => stroke(k, face, sx * 0.14, 0.2, 0.006, 0.09, 0, 0.015));
  const frown = mouth(k, face, 0, -0.1, 0.004, 0.2, -0.045, 0.018);
  const crumbMat = k.matte(0xd9b382); const rnd = rng(3); const crumbGeo = k.own(sphere(0.03, 5, 3));
  const crumbs = [[-0.3, 0.12], [0.33, -0.04], [0.24, 0.24], [-0.2, 0.28], [0.06, 0.34], [-0.34, -0.14], [0.36, 0.14]].map(([x, z]) => {
    const m = new THREE.Mesh(crumbGeo, crumbMat); m.castShadow = true; m.position.set(x, 0.05, z); m.scale.set(0.7 + rnd() * 0.7, 0.5 + rnd() * 0.4, 0.7 + rnd() * 0.7); tilt.add(m);
    return m;
  });
  // fork on the left, knife on the right, lying in the plane of the plate
  const steel = k.metal(0xf6f7fa, { metalness: 0.7, roughness: 0.28, envMapIntensity: 1.2 });
  const flat = k.group(tilt); flat.rotation.x = -Math.PI / 2; flat.position.y = 0.03;
  const part = (w, h, d, x, y, r) => { k.mesh(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), steel, flat).position.set(x, y, 0); };
  part(0.08, 0.62, 0.035, -0.95, -0.28, 0.03); part(0.045, 0.2, 0.03, -0.95, 0.1, 0); part(0.19, 0.13, 0.03, -0.95, 0.24, 0.014);
  for (const dx of [-0.078, -0.026, 0.026, 0.078]) part(0.032, 0.26, 0.024, -0.95 + dx, 0.42, 0);
  part(0.085, 0.56, 0.04, 0.95, -0.31, 0.034);
  const blade = new THREE.Shape(); blade.moveTo(0.055, 0); blade.lineTo(-0.045, 0); blade.lineTo(-0.06, 0.46); blade.quadraticCurveTo(-0.05, 0.66, 0.055, 0.7); blade.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 0.016, bevelEnabled: false, curveSegments: 6 }); bladeGeo.translate(0, 0, -0.008);
  k.mesh(bladeGeo, steel, flat).position.set(0.95, -0.03, 0);
  return k.finish({ length: 1.75, level: 0.5, tip: [0, 0.57, 0.1], setLevel(v) {
    brows[0].rotation.z = lerp(0.15, 0.5, v); brows[1].rotation.z = -lerp(0.15, 0.5, v);
    frown.scale.y = lerp(0.5, 1.5, v);
    crumbs.forEach((m, i) => { m.visible = v <= 1.05 - i / 7; });
  } });
}

function sun(k) {
  const g = k.group(); g.position.y = 0.86;
  const bodyMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xffcf4a, emissive: 0xff9a1f, emissiveIntensity: 0.3, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
  const rayMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xffa62b, emissive: 0xff7a1a, emissiveIntensity: 0.3, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }));
  k.mesh(sphere(0.5, 24, 16), bodyMat, g).scale.z = 0.7;
  const rays = k.group(g); rays.position.z = -0.03;
  const rayGeo = k.own(lathe([[0, 0], [0.09, 0], [0.118, 0.03], [0.105, 0.08], [0.04, 0.24], [0.014, 0.275], [0, 0.28]], 8));
  const spokes = [];
  for (let i = 0; i < 12; i++) {
    const spoke = k.group(rays); spoke.rotation.z = (i / 12) * TAU;
    const m = new THREE.Mesh(rayGeo, rayMat); m.castShadow = true; m.position.y = 0.57; spoke.add(m);
    spokes.push({ m, len: i % 2 ? 0.72 : 1.15 });
  }
  const fz = (x, y) => 0.7 * Math.sqrt(Math.max(0, 0.25 - x * x - y * y)) + 0.004;
  eye(k, g, -0.17, 0.06, fz(0.17, 0.06), 0.062);
  const wink = mouth(k, g, 0.17, 0.075, fz(0.17, 0.075) + 0.012, 0.13, -0.03, 0.017);          // the other eye winks
  stroke(k, g, -0.18, 0.21, fz(0.18, 0.21) + 0.012, 0.11, 0.3, 0.017);                          // one brow up
  stroke(k, g, 0.18, 0.18, fz(0.18, 0.18) + 0.012, 0.11, 0.12, 0.017);
  const grin = mouth(k, g, 0.03, -0.14, fz(0.03, 0.14) + 0.008, 0.24, 0.07, 0.02); grin.rotation.z = 0.16;
  for (const sx of [-1, 1]) cheek(k, g, sx * 0.3, -0.06, fz(0.3, 0.06) + 0.006, 0.062);
  const haloTex = canvasTexture(k, 128, 128, (c, w) => {
    const grad = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,190,90,0.6)'); grad.addColorStop(0.55, 'rgba(255,170,70,0.18)'); grad.addColorStop(1, 'rgba(255,170,70,0)');
    c.fillStyle = grad; c.fillRect(0, 0, w, w);
  });
  const haloMat = k.own(new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.4, depthWrite: false }));
  const halo = k.mesh(new THREE.PlaneGeometry(2.6, 2.6), haloMat, g, false); halo.position.z = -0.3; halo.renderOrder = -1;
  const mild = new THREE.Color(0xffd257); const hot = new THREE.Color(0xffa832);
  let level = 0.5;
  const pulse = (t) => spokes.forEach((s, i) => { s.m.scale.set(1, s.len * lerp(0.85, 1.2, level) * (1 + 0.07 * Math.sin(t * 2.6 + i * 1.05)), 0.6); });
  return k.finish({ length: 1.72, level: 0.5, tip: [0, 0.86, 0.36],
    setLevel(v) {
      level = v;
      bodyMat.color.lerpColors(mild, hot, v); bodyMat.emissiveIntensity = lerp(0.18, 0.55, v); rayMat.emissiveIntensity = lerp(0.18, 0.6, v);
      haloMat.opacity = lerp(0.2, 0.6, v); wink.scale.y = lerp(0.7, 1.2, v);
      pulse(0);
    },
    update(_dt, t) { rays.rotation.z = t * 0.28; pulse(t); haloMat.opacity = lerp(0.2, 0.6, level) * (1 + 0.1 * Math.sin(t * 1.7)); } });
}

function clock(k) {
  const g = k.group(); g.position.y = 0.72;
  const R = 0.58; const shell = k.glossy(C.mint);
  const bodyGeo = lathe([[0, -0.17], [R - 0.06, -0.17], ...arcPts(R - 0.06, -0.11, 0.06, -Math.PI / 2, 0, 3).slice(1), ...arcPts(R - 0.06, 0.11, 0.06, 0, Math.PI / 2, 3), [0, 0.17]], 32);
  bodyGeo.rotateX(Math.PI / 2);                                       // a thick disc that faces +Z
  k.mesh(bodyGeo, shell, g);
  const dial = k.mesh(new THREE.CylinderGeometry(R - 0.09, R - 0.09, 0.02, 32), k.glossy(0xfffaf0, { roughness: 0.5, clearcoat: 0.3 }), g, false);
  dial.rotation.x = Math.PI / 2; dial.position.z = 0.166;
  const bezel = k.mesh(new THREE.TorusGeometry(R - 0.085, 0.022, 5, 32), k.glossy(0xfffaf3), g, false); bezel.position.z = 0.17;
  const Z = 0.178;
  const dot = k.own(sphere(0.014, 5, 3));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU; const x = Math.sin(a) * 0.4; const y = Math.cos(a) * 0.4;
    if (i % 3 === 0) stroke(k, g, x, y, Z, 0.045, Math.PI / 2 - a, 0.014);
    else { const m = new THREE.Mesh(dot, k.ink()); m.position.set(x, y, Z); m.scale.z = 0.5; g.add(m); }
  }
  for (const sx of [-1, 1]) eye(k, g, sx * 0.2, -0.03, Z, 0.05);
  mouth(k, g, 0, -0.2, Z, 0.16, 0.04, 0.016);
  for (const sx of [-1, 1]) cheek(k, g, sx * 0.31, -0.13, Z + 0.002, 0.05);
  const hour = k.group(g); hour.position.z = Z + 0.012;
  k.mesh(new RoundedBoxGeometry(0.05, 0.24, 0.02, 1, 0.01), k.ink(), hour, false).position.y = 0.095;
  const minute = k.group(g); minute.position.z = Z + 0.03;
  k.mesh(new RoundedBoxGeometry(0.034, 0.36, 0.018, 1, 0.009), k.ink(), minute, false).position.y = 0.15;
  k.mesh(sphere(0.04, 8, 5), k.glossy(C.coral), g, false).position.z = Z + 0.04;
  // two bells, a little hammer, two feet
  const brass = k.metal(0xf2cf7a, { roughness: 0.3 });
  const bellGeo = k.own(new THREE.SphereGeometry(0.2, 14, 5, 0, TAU, 0, Math.PI / 2)); const knob = k.own(sphere(0.04, 6, 4));
  for (const sx of [-1, 1]) {
    const arm = k.group(g); arm.rotation.z = -sx * 0.6;
    const bell = new THREE.Mesh(bellGeo, brass); bell.castShadow = true; bell.position.y = R + 0.01; bell.scale.y = 0.8; arm.add(bell);
    const top = new THREE.Mesh(knob, brass); top.position.y = R + 0.185; arm.add(top);
    const leg = k.group(g); leg.rotation.z = Math.PI + sx * 0.5;
    k.mesh(new THREE.CapsuleGeometry(0.05, 0.2, 3, 8), shell, leg).position.y = R + 0.08;
  }
  k.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 6), brass, g).position.y = R + 0.07;
  k.mesh(sphere(0.055, 8, 5), brass, g).position.y = R + 0.17;
  let level = 0;
  const hands = (t) => {
    const mins = 10 + level * 120 + t * 2.5;                           // minutes past ten o'clock
    minute.rotation.z = -(mins / 60) * TAU; hour.rotation.z = -((10 + mins / 60) / 12) * TAU;
  };
  return k.finish({ length: 1.5, level: 0, tip: [0, 0.72, 0.2],
    setLevel(v) { level = v; hands(0); },
    update(_dt, t) { hands(t); g.rotation.z = 0.02 * Math.sin(t * 2.1); } });
}

function knot(k) {
  const g = k.group(); g.position.y = 0.79;
  // one strand per tile, running diagonally: dark in the groove, light on the crown
  const strand = (paint) => (c, w, h) => {
    const img = c.createImageData(w, h); const rnd = rng(7);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const across = ((((x - y) / w) % 1) + 1) % 1;
      const fibre = 0.5 + 0.5 * Math.sin(((x + y) / w) * TAU * 6);       // fine yarns lying across each strand
      const v = Math.pow(Math.sin(Math.PI * across), 0.42) * (0.8 + 0.14 * fibre + 0.06 * rnd());
      img.data.set(paint(v), (y * w + x) * 4);
    }
    c.putImageData(img, 0, 0);
  };
  const map = canvasTexture(k, 128, 128, strand((v) => [lerp(112, 233, v), lerp(74, 196, v), lerp(40, 132, v), 255]));
  const bump = canvasTexture(k, 128, 128, strand((v) => [255 * v, 255 * v, 255 * v, 255])); bump.colorSpace = THREE.NoColorSpace;
  for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(22, 3); }
  const rope = k.soft(0xffffff, 0xfff2d6, { map, bumpMap: bump, bumpScale: 3, roughness: 0.85 });
  const turn = k.group(g); turn.rotation.z = -0.12;                    // brings the front strand level, for the face
  k.mesh(new THREE.TorusKnotGeometry(0.42, 0.15, 100, 9, 2, 3), rope, turn);
  const face = k.group(turn); face.position.set(0.21, 0.364, 0.21); face.rotation.z = 0.12;
  const fz = (y) => Math.sqrt(Math.max(0, 0.0225 - y * y)) + 0.004;
  for (const sx of [-1, 1]) eye(k, face, sx * 0.075, 0.02, fz(0.02), 0.034);
  const brows = [-1, 1].map((sx) => stroke(k, face, sx * 0.082, 0.09, fz(0.09) + 0.012, 0.06, 0, 0.012));
  const frown = mouth(k, face, 0, -0.065, fz(0.065) + 0.004, 0.08, -0.02, 0.011);
  let level = 0.5;
  return k.finish({ length: 1.58, level: 0.5, tip: [0.2, 1.15, 0.36],
    setLevel(v) { level = v; brows[0].rotation.z = lerp(0.2, 0.6, v); brows[1].rotation.z = -lerp(0.2, 0.6, v); frown.scale.y = lerp(0.6, 1.5, v); },
    update(_dt, t) { const s = 1 + 0.015 * Math.sin(t * 3.2) * (0.5 + level); g.scale.set(s, 2 - s, s); g.rotation.z = 0.03 * Math.sin(t * 1.3); } });
}

function cloudGrey(k) {
  const light = new THREE.Color(0xbcc3d1); const heavy = new THREE.Color(0x858da1);
  const cloudMat = k.own(new THREE.MeshPhysicalMaterial({ color: 0xcdd3df, roughness: 0.85, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff) }));
  const cloud = k.group();
  const puffs = [[-0.44, 1.2, 0, 0.27], [-0.16, 1.4, -0.03, 0.34], [0.22, 1.35, -0.03, 0.31], [0.48, 1.18, 0, 0.25], [0.02, 1.2, 0.1, 0.36]];
  const ball = k.own(sphere(1, 16, 10));
  for (const [x, y, z, r] of puffs) { const m = new THREE.Mesh(ball, cloudMat); m.castShadow = true; m.position.set(x, y, z); m.scale.setScalar(r); cloud.add(m); }
  const belly = new THREE.CapsuleGeometry(0.22, 0.74, 4, 10); belly.rotateZ(Math.PI / 2);
  k.mesh(belly, cloudMat, cloud).position.set(0.02, 1.09, 0);
  const fz = (x, y) => Math.max(...puffs.map(([px, py, pz, r]) => pz + Math.sqrt(Math.max(0, r * r - (x - px) ** 2 - (y - py) ** 2)))) + 0.004;
  // half-shut eyes under flat lids, and a flat mouth
  const half = k.own(new THREE.SphereGeometry(0.058, 10, 4, 0, TAU, Math.PI / 2, Math.PI / 2));
  for (const sx of [-1, 1]) {
    const x = 0.02 + sx * 0.14; const z = fz(x, 1.24);
    const e = new THREE.Mesh(half, k.ink()); e.position.set(x, 1.25, z); e.scale.z = 0.5; cloud.add(e);
    stroke(k, cloud, x, 1.25, z + 0.006, 0.12, -sx * 0.1, 0.018);
  }
  stroke(k, cloud, 0.03, 1.1, fz(0.03, 1.1) + 0.004, 0.1, 0.06, 0.016);
  const rainMat = k.clear(C.water, 0.85, { roughness: 0.05 }); const rainGeo = k.own(dropGeo(0.045, 8));
  const drops = [[-0.36, 0], [0.3, 0.35], [-0.04, 0.6], [0.46, 0.8], [-0.2, 0.2], [0.14, 0.9]].map(([x, ph], i) => {
    const m = new THREE.Mesh(rainGeo, rainMat); m.position.x = x; m.position.z = 0.05 * (i % 2 ? 1 : -1); k.root.add(m);
    return { m, ph, speed: 0.55 + 0.07 * (i % 3) };
  });
  let level = 0.5;
  const rain = (t) => drops.forEach((d, i) => {
    const p = (t * d.speed + d.ph) % 1;
    d.m.visible = i < 2 + Math.round(4 * level);
    d.m.position.y = lerp(0.82, 0.08, p * (0.4 + 0.6 * p));
    d.m.scale.setScalar(Math.max(1e-4, smooth(0, 0.15, p) * (1 - smooth(0.85, 1, p))));
  });
  return k.finish({ length: 1.55, level: 0.5, tip: [0, 1.2, 0.46],
    setLevel(v) { level = v; cloudMat.color.lerpColors(light, heavy, v); rain(0.3); },
    update(_dt, t) { rain(t); cloud.position.y = 0.02 * Math.sin(t * 1.2); } });
}

function germ(k) {
  const g = k.group(); g.position.y = 0.64;
  const skin = k.glossy(0x8fd45e, { roughness: 0.3, clearcoat: 0.9 });
  const deep = k.glossy(0x6cb548, { roughness: 0.4 });
  k.mesh(sphere(0.5, 24, 16), skin, g);
  const nub = k.own(sphere(1, 8, 5));
  for (const [x, y, z, r] of [[-0.72, 0.6, 0, 0.11], [0.92, 0.3, 0.1, 0.1], [-0.95, -0.25, 0.1, 0.09], [0.85, -0.5, 0.05, 0.1], [-0.6, -0.78, 0.15, 0.09], [0.2, 0.75, -0.6, 0.1], [-0.3, 0.5, -0.8, 0.1]]) {
    const d = new THREE.Vector3(x, y, z).normalize().multiplyScalar(0.49);
    const m = new THREE.Mesh(nub, skin); m.castShadow = true; m.position.copy(d); m.scale.setScalar(r); g.add(m);
  }
  const spot = k.own(new THREE.CircleGeometry(1, 12));
  for (const [x, y, r] of [[-0.3, 0.3, 0.05], [0.34, -0.2, 0.06], [-0.36, -0.3, 0.035]]) {
    const m = new THREE.Mesh(spot, deep); m.position.set(x, y, Math.sqrt(0.25 - x * x - y * y) + 0.003); m.scale.setScalar(r); outward(m); g.add(m);
  }
  const foot = k.own(sphere(1, 8, 5));
  for (const sx of [-1, 1]) { const m = new THREE.Mesh(foot, deep); m.castShadow = true; m.position.set(sx * 0.2, -0.52, 0.06); m.scale.set(0.13, 0.08, 0.17); g.add(m); }
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.16, 3, 8); armGeo.rotateZ(Math.PI / 2); armGeo.translate(0.1, 0, 0); k.own(armGeo);
  const arms = [-1, 1].map((sx) => {
    const a = k.group(g); a.position.set(sx * 0.45, 0.0, 0.05); if (sx < 0) a.scale.x = -1;
    const m = new THREE.Mesh(armGeo, skin); m.castShadow = true; a.add(m);
    return a;
  });
  // big eyes and an open grin
  const whiteMat = k.glossy(0xffffff, { roughness: 0.2 }); const whiteGeo = k.own(sphere(0.125, 12, 8)); const pupil = k.own(sphere(0.062, 10, 6)); const glint = k.own(sphere(0.02, 6, 4));
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(whiteGeo, whiteMat); w.position.set(sx * 0.17, 0.12, 0.41); w.scale.z = 0.6; g.add(w);
    const p = new THREE.Mesh(pupil, k.ink()); p.position.set(sx * 0.155, 0.125, 0.475); p.scale.z = 0.5; g.add(p);
    const s = new THREE.Mesh(glint, k.white()); s.position.set(sx * 0.155 - 0.022, 0.15, 0.505); g.add(s);
  }
  const grin = k.mesh(new THREE.SphereGeometry(1, 14, 5, 0, TAU, Math.PI / 2, Math.PI / 2), k.ink(), g, false);
  grin.position.set(0, -0.1, 0.465); grin.scale.set(0.15, 0.13, 0.04);
  stroke(k, g, 0, -0.1, 0.478, 0.27, 0, 0.016);
  const tongue = k.mesh(sphere(1, 8, 5), k.glossy(0xf58aa0, { roughness: 0.4 }), g, false); tongue.position.set(0, -0.185, 0.487); tongue.scale.set(0.07, 0.04, 0.03);
  const rosy = k.blush(0xffa3b8, 0.9);
  for (const sx of [-1, 1]) { const c = cheek(k, g, sx * 0.31, -0.06, 0, 0.055, rosy); c.position.z = Math.sqrt(0.25 - 0.31 * 0.31 - 0.0036) + 0.004; outward(c); }
  // party hat
  const hatTex = canvasTexture(k, 128, 128, (c, w, h) => {
    c.fillStyle = '#fff3e4'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ee6742'; c.lineWidth = 22;
    for (let x0 = -w; x0 <= w; x0 += w / 2) { c.beginPath(); c.moveTo(x0 - 10, -10); c.lineTo(x0 + w + 10, h + 10); c.stroke(); }
  });
  hatTex.wrapS = THREE.RepeatWrapping; hatTex.repeat.set(2, 1);
  const hat = k.group(g); hat.position.set(0.13, 0.44, 0); hat.rotation.z = -0.32;
  const cone = new THREE.ConeGeometry(0.2, 0.44, 22, 1, true); cone.translate(0, 0.22, 0);
  k.mesh(cone, k.glossy(0xffffff, { map: hatTex, roughness: 0.5, clearcoat: 0.3, side: THREE.DoubleSide }), hat);
  const brim = k.mesh(new THREE.TorusGeometry(0.2, 0.028, 5, 18), k.soft(0xffffff), hat, false); brim.rotation.x = Math.PI / 2;
  k.mesh(sphere(0.065, 8, 6), k.soft(C.pollen, 0xffffff, { roughness: 0.7 }), hat).position.y = 0.46;
  // confetti that drifts round
  const bitGeo = k.own(new THREE.BoxGeometry(0.085, 0.085, 0.014));
  const bitMats = [C.coral, C.sky, C.pollen, C.pink, C.lavender].map((c) => k.matte(c, { roughness: 0.6 }));
  const bits = [];
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(bitGeo, bitMats[i % 5]); g.add(m); bits.push({ m, a: (i / 10) * TAU, r: 0.72 + 0.1 * ((i * 7) % 4) / 3, y: 0.1 + 0.42 * Math.sin(i * 2.4), ph: i * 1.3 }); }
  let level = 0.5;
  const party = (t) => {
    bits.forEach((b, i) => {
      const a = b.a + t * 0.5; b.m.visible = i < Math.round(lerp(4, 10, level));
      b.m.position.set(Math.cos(a) * b.r, b.y + 0.06 * Math.sin(t * 1.8 + b.ph), Math.sin(a) * b.r * 0.45);
      b.m.rotation.set(t * 1.6 + b.ph, t * 1.1 + b.ph, b.ph);
    });
    const wave = lerp(0.15, 0.4, level);
    arms[0].rotation.z = -(0.5 + wave * Math.sin(t * 5)); arms[1].rotation.z = 0.2 + wave * 0.6 * Math.sin(t * 5 + 1.2);
    const hop = Math.abs(Math.sin(t * 2.6)) * 0.035 * (0.5 + level);
    g.position.y = 0.64 + hop; g.scale.set(1 - hop * 0.6, 1 + hop * 0.9, 1 - hop * 0.6);
  };
  return k.finish({ length: 1.5, level: 0.5, tip: [0, 0.64, 0.5],
    setLevel(v) { level = v; party(0.35); },
    update(_dt, t) { party(t); } });
}

// ---- registry ----------------------------------------------------------------------------------

const BUILD = { glass, toothbrush, towel, bottle, tube, capsule, tablet, bowl, spoon, dropper, moon, soap,
  sun, toothSad, plant, cactus, eyeTired, plateEmpty, clock, knot, cloudGrey, germ, cream, stream, droplets, bubbles, foam, papertowel };

function placeholder(name) {
  const k = new Kit(name);
  k.mesh(sphere(0.3, 16, 12), k.glossy(C.cream)).position.y = 0.3;
  return k.finish({ length: 0.6, level: 0, tip: [0, 0.3, 0.3] });
}

/**
 * Makes one prop. opts: { variant } for the bowl ('breakfast' | 'lunch' | 'dinner' | 'snack') and the spoon,
 * { level } to start at another level than the prop's own default. Never throws: an unknown name gives a plain ball.
 */
export function makeProp(name, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  let root = null;
  if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(BUILD, name)) {
    const k = new Kit(name);
    try { root = BUILD[name](k, o); } catch (err) { k.free(); root = null; console.warn(`[props] ${name} could not be built:`, err); }
  }
  if (!root) root = placeholder(String(name));
  if (Number.isFinite(o.level)) root.userData.setLevel(o.level);
  return root;
}
