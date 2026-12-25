// Outfits a store entry can put on a base model. Each returns { update(dt), dispose() }.
//
// "hijab": a soft hood, an under-cap, a wrap around the neck, a drape over the shoulders and a long
// pleated skirt under the dress, made in code and fitted to the model it is put on: the head skin is measured (a radial map around the head
// centre) and the torso too (a map around the neck), so the cloth sits a few millimetres above whatever is
// there instead of relying on numbers that fit one model only. The hood rides on the head bone, the wrap
// and drape on the upper chest, and they overlap so a turn or tilt of the head opens no gap. The skirt
// rides on the hips and gives way to the legs every frame, so a step never comes through the cloth.
import * as THREE from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';

const PI = Math.PI; const DEG = PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const HAIR = /hair/i;

export const HIJAB_COLOURS = {
  lilac: { fabric: 0xc6b1ec, shade: 0x957bcf, fold: 0xd8c8f4, foldShade: 0xa992dc, skirt: 0xb49ce4, skirtShade: 0x856bc6, cap: 0x8f78cb, capShade: 0x6d56ab, pin: 0xf7cf73, pinShade: 0xd99a3c, line: 0x3a2a5c }
};

export function dressCharacter(character, name, options = {}) {
  if (name === 'hijab' || /^hijab-/.test(String(name))) {
    const colour = String(name).split('-')[1];
    return dressHijab(character, { ...options, colour: options.colour || colour || 'lilac' });
  }
  throw new Error(`unknown outfit "${name}"`);
}

// ---- measuring the model -----------------------------------------------------------------------

/** A map of the largest distance from a centre, per direction (longitude around up, latitude). */
class RadialMap {
  constructor(na, ne) { this.na = na; this.ne = ne; this.d = new Float32Array(na * ne); }
  add(s, u, f) {
    const r = Math.hypot(s, u, f); if (r < 1e-6) return;
    const ia = Math.floor(((Math.atan2(s, f) + PI) / (2 * PI)) * this.na) % this.na;
    const je = clamp(Math.floor(((Math.asin(clamp(u / r, -1, 1)) + PI / 2) / PI) * this.ne), 0, this.ne - 1);
    const k = je * this.na + ia; if (r > this.d[k]) this.d[k] = r;
  }
  /** Spreads every value to its neighbours (wider in longitude near the poles), then softens. */
  finish(blurs = 1) {
    const { na, ne } = this; let src = this.d; let out = new Float32Array(na * ne);
    for (let j = 0; j < ne; j++) {
      const el = ((j + 0.5) / ne) * PI - PI / 2; const w = Math.min(na >> 1, Math.ceil(1 / Math.max(0.05, Math.cos(el))));
      for (let i = 0; i < na; i++) {
        let m = 0;
        for (let dj = -1; dj <= 1; dj++) { const jj = j + dj; if (jj < 0 || jj >= ne) continue; for (let di = -w; di <= w; di++) { const v = src[jj * na + ((i + di + na) % na)]; if (v > m) m = v; } }
        out[j * na + i] = m;
      }
    }
    const peak = out;
    for (let b = 0; b < blurs; b++) { src = out; out = blur(src, na, ne, true); }
    for (let i = 0; i < out.length; i++) if (peak[i] * 0.985 > out[i]) out[i] = peak[i] * 0.985;
    this.d = out; return this;
  }
  at(i, j) { return this.d[clamp(j, 0, this.ne - 1) * this.na + ((i % this.na) + this.na) % this.na]; }
  /** Bilinear sample for a direction; 0 where nothing was measured. */
  sample(s, u, f) {
    const r = Math.hypot(s, u, f) || 1;
    const x = ((Math.atan2(s, f) + PI) / (2 * PI)) * this.na - 0.5; const y = ((Math.asin(clamp(u / r, -1, 1)) + PI / 2) / PI) * this.ne - 0.5;
    const i = Math.floor(x); const j = Math.floor(y); const tx = x - i; const ty = y - j;
    const a = this.at(i, j); const b = this.at(i + 1, j); const c = this.at(i, j + 1); const d = this.at(i + 1, j + 1);
    if (a > 0 && b > 0 && c > 0 && d > 0) return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
    let sum = 0; let n = 0;
    for (const [v, w] of [[a, (1 - tx) * (1 - ty)], [b, tx * (1 - ty)], [c, (1 - tx) * ty], [d, tx * ty]]) if (v > 0) { sum += v * w; n += w; }
    return n > 0.15 ? sum / n : 0;
  }
}

/** 3 by 3 average over the measured cells (longitude wraps when `wrap`). */
function blur(src, nx, ny, wrap) {
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = src[j * nx + i]; if (!(c > 0)) continue;
    let sum = 0; let n = 0;
    for (let dj = -1; dj <= 1; dj++) { const jj = j + dj; if (jj < 0 || jj >= ny) continue; for (let di = -1; di <= 1; di++) {
      let ii = i + di; if (wrap) ii = (ii + nx) % nx; else if (ii < 0 || ii >= nx) continue;
      const v = src[jj * nx + ii]; if (v > 0) { const w = di === 0 && dj === 0 ? 2 : 1; sum += v * w; n += w; }
    } }
    out[j * nx + i] = sum / n;
  }
  return out;
}

/** The largest horizontal distance from a vertical axis, per angle around it and height. */
class ColumnMap {
  constructor(na, u0, u1, step) { this.na = na; this.u0 = u0; this.step = step; this.nh = Math.max(2, Math.ceil((u1 - u0) / step)); this.d = new Float32Array(na * this.nh); }
  add(s, u, f) {
    const j = Math.floor((u - this.u0) / this.step); if (j < 0 || j >= this.nh) return;
    const r = Math.hypot(s, f); const i = Math.floor(((Math.atan2(s, f) + PI) / (2 * PI)) * this.na) % this.na;
    const k = j * this.na + i; if (r > this.d[k]) this.d[k] = r;
  }
  finish() {
    const { na, nh } = this; const src = this.d; const out = new Float32Array(na * nh);
    for (let j = 0; j < nh; j++) for (let i = 0; i < na; i++) {
      let m = 0;
      for (let dj = -1; dj <= 1; dj++) { const jj = j + dj; if (jj < 0 || jj >= nh) continue; for (let di = -1; di <= 1; di++) { const v = src[jj * na + ((i + di + na) % na)]; if (v > m) m = v; } }
      out[j * na + i] = m;
    }
    this.d = blur(blur(out, na, nh, true), na, nh, true); return this;
  }
  at(i, j) { return this.d[clamp(j, 0, this.nh - 1) * this.na + ((i % this.na) + this.na) % this.na]; }
  /** Radius at an angle (0 = straight ahead) and height. */
  sample(theta, u) {
    const x = ((theta + PI) / (2 * PI)) * this.na - 0.5; const y = (u - this.u0) / this.step - 0.5;
    const i = Math.floor(x); const j = Math.floor(y); const tx = x - i; const ty = clamp(y - j, 0, 1);
    const a = this.at(i, j); const b = this.at(i + 1, j); const c = this.at(i, j + 1); const d = this.at(i + 1, j + 1);
    return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
  }
}

const _v = new THREE.Vector3(); const _a = new THREE.Vector3(); const _b = new THREE.Vector3(); const _c = new THREE.Vector3();

/** Reads the model in its bind pose: where the head and torso surfaces are, which meshes are hair. */
function measure(character) {
  const vrm = character.vrm;
  if (!vrm || !vrm.humanoid) throw new Error('the hijab needs a VRM humanoid');
  const raw = (n) => vrm.humanoid.getRawBoneNode(n);
  const head = raw('head'); const torso = raw('upperChest') || raw('chest') || raw('spine');
  if (!head || !torso) throw new Error('the hijab needs head and chest bones');
  const inTree = (root) => { const set = new Set(); if (root) root.traverse((o) => set.add(o)); return set; };
  const headTree = inTree(head); const armTree = new Set([...inTree(raw('leftUpperArm')), ...inTree(raw('rightUpperArm'))]);
  // only the leg bones themselves: a dress's own spring bones hang under the thighs and are not leg
  const legTree = new Set(['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'].map(raw).filter(Boolean));
  const meshes = []; character.scene.traverse((o) => { if (o.isSkinnedMesh && o.geometry && o.geometry.attributes.skinIndex) meshes.push(o); });
  if (!meshes.length) throw new Error('the hijab needs a skinned model');
  let skeleton = null; for (const o of meshes) if (o.skeleton.bones.includes(head) && o.skeleton.bones.includes(torso)) { skeleton = o.skeleton; break; }
  if (!skeleton) throw new Error('head and chest are not in one skeleton');
  const bind = (node, out) => { const i = skeleton.bones.indexOf(node); if (i < 0) return null; const m = new THREE.Matrix4().copy(skeleton.boneInverses[i]).invert(); return out.setFromMatrixPosition(m); };

  // axes of the model in its bind pose: up, forward (from the eyes or the face) and side
  const up = new THREE.Vector3(0, 1, 0);
  const headPos = bind(head, new THREE.Vector3());
  const eyeL = raw('leftEye') && bind(raw('leftEye'), new THREE.Vector3()); const eyeR = raw('rightEye') && bind(raw('rightEye'), new THREE.Vector3());
  const hair = []; const hairBones = new Set(); const otherBones = new Set();
  const headTris = []; const bodyTris = []; const legTris = [];
  let ref = null;
  for (const o of meshes) {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const isHair = HAIR.test(o.name) || mats.some((m) => m && HAIR.test(m.name));
    const bones = o.skeleton.bones; const cls = bones.map((b) => (headTree.has(b) ? 1 : armTree.has(b) ? 2 : legTree.has(b) ? 3 : 0));
    const pos = o.geometry.attributes.position; const si = o.geometry.attributes.skinIndex; const sw = o.geometry.attributes.skinWeight;
    const used = isHair ? hairBones : otherBones;
    for (let i = 0; i < pos.count; i++) for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > 0.05) used.add(bones[si.getComponent(i, k)]);
    if (isHair) { hair.push(o); continue; }
    if (!ref) { const m = mats.find((x) => x && x.isMToonMaterial && !x.isOutline && /cloth/i.test(x.name)); if (m) ref = m; }
    if (!o.visible) continue;
    const P = new Float32Array(pos.count * 3); const wh = new Float32Array(pos.count); const wa = new Float32Array(pos.count); const wl = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(o.bindMatrix); P[i * 3] = _v.x; P[i * 3 + 1] = _v.y; P[i * 3 + 2] = _v.z;
      for (let k = 0; k < 4; k++) { const c = cls[si.getComponent(i, k)]; const w = sw.getComponent(i, k); if (c === 1) wh[i] += w; else if (c === 2) wa[i] += w; else if (c === 3) wl[i] += w; }
    }
    const index = o.geometry.index; const n = index ? index.count : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const i0 = index ? index.getX(t) : t; const i1 = index ? index.getX(t + 1) : t + 1; const i2 = index ? index.getX(t + 2) : t + 2;
      const h = (wh[i0] > 0.5) + (wh[i1] > 0.5) + (wh[i2] > 0.5);
      const leg = (wl[i0] > 0.5) + (wl[i1] > 0.5) + (wl[i2] > 0.5);
      const list = h === 3 ? headTris : leg === 3 ? legTris : (h === 0 && leg === 0 && wa[i0] < 0.5 && wa[i1] < 0.5 && wa[i2] < 0.5 ? bodyTris : null);
      if (list) for (const i of [i0, i1, i2]) list.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    }
  }
  if (!ref) for (const o of meshes) { const m = (Array.isArray(o.material) ? o.material : [o.material]).find((x) => x && x.isMToonMaterial && !x.isOutline); if (m) { ref = m; break; } }
  if (headTris.length < 90) throw new Error('could not find the head surface');
  let fwd = new THREE.Vector3();
  if (eyeL && eyeR) fwd.copy(eyeL).add(eyeR).multiplyScalar(0.5).sub(headPos);
  else { for (let i = 0; i < headTris.length; i += 3) fwd.add(_v.set(headTris[i], headTris[i + 1], headTris[i + 2]).sub(headPos)); }
  fwd.addScaledVector(up, -fwd.dot(up));
  if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
  fwd.normalize();
  const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
  for (const b of otherBones) hairBones.delete(b);
  return { vrm, head, torso, skeleton, bind, up, fwd, side, headPos, eyeL, eyeR, hair, hairBones, headTris, bodyTris, legTris, ref, raw };
}

/** Calls fn(x, y, z) for points spread over every triangle, about `step` apart. */
function sampleTriangles(tris, step, fn) {
  for (let t = 0; t < tris.length; t += 9) {
    _a.set(tris[t], tris[t + 1], tris[t + 2]); _b.set(tris[t + 3], tris[t + 4], tris[t + 5]); _c.set(tris[t + 6], tris[t + 7], tris[t + 8]);
    const edge = Math.max(_a.distanceTo(_b), _b.distanceTo(_c), _c.distanceTo(_a));
    const n = clamp(Math.ceil(edge / step), 1, 14);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const wa = i / n; const wb = j / n; const wc = 1 - wa - wb;
      fn(_a.x * wa + _b.x * wb + _c.x * wc, _a.y * wa + _b.y * wb + _c.y * wc, _a.z * wa + _b.z * wb + _c.z * wc);
    }
  }
}

// ---- building the cloth ------------------------------------------------------------------------

/** A grid of rows (each `cols` points, closed around) plus optional single end points, as an indexed mesh. */
function gridGeometry(rows, cols, { pole = null, centre = null, outward = true, closed = true } = {}) {
  const nr = rows.length; const pos = new Float32Array((nr * cols + (pole ? 1 : 0)) * 3);
  for (let j = 0; j < nr; j++) pos.set(rows[j], j * cols * 3);
  if (pole) pos.set(pole, nr * cols * 3);
  const idx = [];
  for (let j = 0; j + 1 < nr; j++) for (let i = 0; i < (closed ? cols : cols - 1); i++) {
    const a = j * cols + i; const b = j * cols + ((i + 1) % cols); const c = a + cols; const d = b + cols;
    idx.push(a, c, b, b, c, d);
  }
  if (pole) { const p = nr * cols; const j = nr - 1; for (let i = 0; i < cols; i++) idx.push(j * cols + i, p, j * cols + ((i + 1) % cols)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (centre) {            // make the faces look away from the centre (or toward it), so the outline shell works
    const nrm = g.attributes.normal; let dot = 0;
    for (let i = 0; i < nrm.count; i += 7) dot += (pos[i * 3] - centre.x) * nrm.getX(i) + (pos[i * 3 + 1] - centre.y) * nrm.getY(i) + (pos[i * 3 + 2] - centre.z) * nrm.getZ(i);
    if ((dot < 0) === outward) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  }
  g.clearGroups(); g.addGroup(0, idx.length, 0); g.addGroup(0, idx.length, 1);
  return g;
}

/** Toon cloth that shades like the model's own clothes, with its outline twin. */
function clothMaterials(ref, colour, shade, line) {
  let m;
  if (ref && ref.isMToonMaterial) {
    m = ref.clone();
    for (const k of ['map', 'shadeMultiplyTexture', 'normalMap', 'emissiveMap', 'matcapTexture', 'rimMultiplyTexture', 'outlineWidthMultiplyTexture', 'shadingShiftTexture', 'uvAnimationMaskTexture']) { try { m[k] = null; } catch { /* not on this version */ } }
  } else m = new MToonMaterial({});
  m.name = 'Outfit cloth';
  m.color.set(colour); m.shadeColorFactor.set(shade);
  if (m.matcapFactor) m.matcapFactor.set(0x000000);
  if (m.emissive) m.emissive.set(0x000000);
  if (m.parametricRimColorFactor) m.parametricRimColorFactor.set(0x000000);
  m.shadingToonyFactor = 0.35; m.shadingShiftFactor = -0.12;
  m.alphaTest = 0; m.transparent = false; m.depthWrite = true; m.side = THREE.DoubleSide;
  m.outlineWidthMode = 'worldCoordinates'; m.outlineWidthFactor = (ref && ref.outlineWidthFactor) || 0.00075;
  m.outlineColorFactor.set(line); m.outlineLightingMixFactor = 0;
  m.needsUpdate = true;
  const o = m.clone(); o.name = 'Outfit cloth (Outline)'; o.isOutline = true; o.side = THREE.BackSide; o.needsUpdate = true;
  return [m, o];
}

/**
 * A long pleated skirt that comes out from under the model's own dress and ends above the shoes.
 * It is a ring of cloth around the hips whose every point moves outward when a leg comes near.
 */
function buildSkirt(M, { S, U, F, toModel, mm }, fabric) {
  const hips = M.raw('hips');
  const legs = ['left', 'right'].map((n) => ({ up: M.raw(`${n}UpperLeg`), lo: M.raw(`${n}LowerLeg`), foot: M.raw(`${n}Foot`), toes: M.raw(`${n}Toes`) }));
  if (!hips || legs.some((l) => !l.up || !l.lo || !l.foot) || M.legTris.length < 90) return null;
  const hipsPos = M.bind(hips, new THREE.Vector3()); const hipsU = U(hipsPos);
  let floor = Infinity; sampleTriangles(M.legTris, 0.03, (x, y, z) => { const u = U(_v.set(x, y, z)); if (u < floor) floor = u; });
  let dressHem = Infinity; sampleTriangles(M.bodyTris, 0.03, (x, y, z) => { const u = U(_v.set(x, y, z)); if (u < dressHem) dressHem = u; });
  const legLen = hipsU - floor; if (!(legLen > 0.2)) return null;
  if (!(dressHem < hipsU - 0.05 * legLen)) dressHem = hipsU - 0.12 * legLen;
  const L = (x) => x * legLen;                              // lengths as parts of the leg length
  const uTop = Math.min(hipsU - L(0.03), dressHem + L(0.16)); const uBot = floor + L(0.105);
  if (uTop - uBot < L(0.2)) return null;                    // the model's own skirt is long already
  const axis = { s: S(hipsPos), f: F(hipsPos) + L(0.012) };
  const dress = new ColumnMap(48, uBot - L(0.05), hipsU + L(0.05), L(0.012)); const legMap = new ColumnMap(48, uBot - L(0.05), hipsU + L(0.05), L(0.012));
  sampleTriangles(M.bodyTris, L(0.006), (x, y, z) => { _v.set(x, y, z); dress.add(S(_v) - axis.s, U(_v), F(_v) - axis.f); });
  sampleTriangles(M.legTris, L(0.006), (x, y, z) => { _v.set(x, y, z); legMap.add(S(_v) - axis.s, U(_v), F(_v) - axis.f); });
  dress.finish(); legMap.finish();
  const NC = 64; const NR = 18; const hemR = L(0.225);
  const base = new Float32Array(NR * NC); const cur = new Float32Array(NR * NC); const sin = new Float32Array(NC); const cos = new Float32Array(NC);
  for (let i = 0; i < NC; i++) { const th = (i / NC) * 2 * PI - PI; sin[i] = Math.sin(th); cos[i] = Math.cos(th); }
  for (let j = 0; j < NR; j++) {
    const q = j / (NR - 1); const u = lerp(uTop, uBot, q);
    for (let i = 0; i < NC; i++) {
      const th = (i / NC) * 2 * PI - PI;
      // inside the model's own dress it stays close to the legs, below the dress it opens into a soft A-line
      const uu = Math.max(u, dressHem);
      const as = Math.max(legMap.sample(PI / 2, uu), legMap.sample(-PI / 2, uu)) + L(0.02); const af = Math.max(legMap.sample(0, uu), legMap.sample(PI, uu)) + L(0.022);
      const close = 1 / Math.sqrt((sin[i] / as) ** 2 + (cos[i] / af) ** 2);
      const hem = hemR * (1 - 0.12 * cos[i] * cos[i]);
      const below = clamp((dressHem - u) / (dressHem - uBot), 0, 1);
      let r = lerp(close, Math.max(hem, close * 1.05), Math.pow(below, 0.92));
      r *= 1 + 0.05 * smooth(0.0, 0.55, below) * Math.sin(14 * th + 0.4);
      base[j * NC + i] = r; cur[j * NC + i] = r;
    }
  }
  const rows = []; for (let j = 0; j < NR; j++) rows.push(new Float32Array(NC * 3));
  const write = (shift) => {
    for (let j = 0; j < NR; j++) {
      const q = j / (NR - 1); const u = lerp(uTop, uBot + shift, q) + (j === NR - 1 ? 0 : 0);
      for (let i = 0; i < NC; i++) { const r = cur[j * NC + i]; toModel(axis.s + r * sin[i], u, axis.f + r * cos[i], _a); rows[j][i * 3] = _a.x; rows[j][i * 3 + 1] = _a.y; rows[j][i * 3 + 2] = _a.z; }
    }
  };
  write(0);
  const geometry = gridGeometry(rows, NC, { centre: toModel(axis.s, (uTop + uBot) / 2, axis.f, new THREE.Vector3()) });
  const posAttr = geometry.attributes.position; posAttr.setUsage(THREE.DynamicDrawUsage);

  // the legs as a few balls each, found every frame in the space the skirt lives in (the hips' bind space)
  const bindHips = new THREE.Matrix4().copy(M.skeleton.boneInverses[M.skeleton.bones.indexOf(hips)]).invert();
  const m1 = new THREE.Matrix4(); const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const inHips = (node, out) => {                           // a bone's position in the hips' bind space
    m1.identity(); let o = node; let guard = 0;
    while (o && o !== hips && guard++ < 12) { o.updateMatrix(); m1.premultiply(o.matrix); o = o.parent; }
    return out.setFromMatrixPosition(m1).applyMatrix4(bindHips);
  };
  const footBind = legs.map((l) => U(M.bind(l.foot, new THREE.Vector3())));
  const footBindU = Math.min(footBind[0], footBind[1]);
  const balls = [];                                          // s, u, f, radius
  const addBalls = (a, b, n, ra, rb) => { for (let i = 0; i <= n; i++) { const t = i / n; balls.push(lerp(S(a), S(b), t) - axis.s, lerp(U(a), U(b), t), lerp(F(a), F(b), t) - axis.f, lerp(ra, rb, t)); } };
  let shift = 0; let first = true;
  const update = (dt) => {
    balls.length = 0; let low = Infinity;
    for (const l of legs) {
      inHips(l.up, p[0]); inHips(l.lo, p[1]); inHips(l.foot, p[2]);
      if (l.toes) inHips(l.toes, p[3]); else p[3].copy(p[2]).addScaledVector(M.fwd, L(0.11)).addScaledVector(M.up, -L(0.05));
      addBalls(p[0], p[1], 6, L(0.078), L(0.064)); addBalls(p[1], p[2], 7, L(0.064), L(0.05)); addBalls(p[2], p[3], 2, L(0.052), L(0.045));
      low = Math.min(low, U(p[2]));
    }
    // when the hips sink (a crouch) the hem stays above the floor instead of going through it
    const want = clamp(low - footBindU, 0, (uTop - uBot) * 0.6);
    shift += (want - shift) * (first ? 1 : 1 - Math.exp(-14 * dt));
    const reach = L(0.04); const margin = L(0.02); let moved = first;
    for (let j = 0; j < NR; j++) {
      const u = lerp(uTop, uBot + shift, j / (NR - 1));
      for (let i = 0; i < NC; i++) {
        let need = base[j * NC + i];
        for (let b = 0; b < balls.length; b += 4) {
          const du = Math.abs(balls[b + 1] - u); const fall = du > reach ? (du - reach) * 0.9 : 0;
          const r = balls[b] * sin[i] + balls[b + 2] * cos[i] + balls[b + 3] + margin - fall;
          if (r > need) need = r;
        }
        const c = cur[j * NC + i];
        const next = first || need > c ? need : c + (need - c) * (1 - Math.exp(-6 * dt));
        if (Math.abs(next - c) > 1e-5) { cur[j * NC + i] = next; moved = true; }
      }
    }
    first = false;
    if (!moved && Math.abs(want - shift) < 1e-5) return;
    write(shift);
    for (let j = 0; j < NR; j++) posAttr.array.set(rows[j], j * NC * 3);
    posAttr.needsUpdate = true; geometry.computeVertexNormals();
  };
  return { hips, geometry, update, info: { uTop, uBot, dressHem, floor, hemR } };
}

function dressHijab(character, options) {
  const M = measure(character);
  const pal = HIJAB_COLOURS[options.colour] || HIJAB_COLOURS.lilac;
  const { up, fwd, side } = M;
  // frame coordinates: s to the side, u up, f forward
  const S = (p) => p.dot(side); const U = (p) => p.dot(up); const F = (p) => p.dot(fwd);

  // -- head landmarks
  let top = -Infinity; let back = Infinity; let front = -Infinity; let wide = 0;
  const s0 = S(M.headPos);
  sampleTriangles(M.headTris, 0.02, (x, y, z) => { _v.set(x, y, z); const u = U(_v); const f = F(_v); const s = Math.abs(S(_v) - s0); if (u > top) top = u; if (f < back) back = f; if (f > front) front = f; if (s > wide) wide = s; });
  let chin = Infinity; let chinF = 0;
  sampleTriangles(M.headTris, 0.02, (x, y, z) => { _v.set(x, y, z); const f = F(_v); if (f > back + 0.72 * (front - back) && Math.abs(S(_v) - s0) < wide * 0.2) { const u = U(_v); if (u < chin) { chin = u; chinF = f; } } });
  if (!Number.isFinite(chin)) chin = U(M.headPos);
  const hh = top - chin;                                   // head height: every length below scales with it
  const k = hh / 0.247; const mm = (x) => x * 0.001 * k;
  const eyeU = M.eyeL && M.eyeR ? (U(M.eyeL) + U(M.eyeR)) / 2 : chin + 0.39 * hh;
  const O = { s: s0, u: (top + chin) / 2 + 0.03 * hh, f: (front + back) / 2 - 0.04 * (front - back) };
  const toModel = (s, u, f, out) => out.set(0, 0, 0).addScaledVector(side, s).addScaledVector(up, u).addScaledVector(fwd, f);

  // -- the head surface, as distances from the head centre
  const skin = new RadialMap(96, 48);
  sampleTriangles(M.headTris, mm(3.5), (x, y, z) => { _v.set(x, y, z); skin.add(S(_v) - O.s, U(_v) - O.u, F(_v) - O.f); });
  skin.finish(1);

  // -- the shell the hood fills out to away from the face: an egg around the skull, never inside the skin
  const ax = { a: wide + mm(15), bu: top - O.u + mm(22), bd: O.u - chin + mm(12), cf: front - O.f - mm(10), cb: O.f - back + mm(30) };
  const egg = (s, u, f) => 1 / Math.sqrt((s / ax.a) ** 2 + (u / (u > 0 ? ax.bu : ax.bd)) ** 2 + (f / (f > 0 ? ax.cf : ax.cb)) ** 2);
  // below its widest line the hood does not close in again at the sides and back: it hangs straight to
  // just under the jaw, like cloth does, and only the part under the chin stays snug
  const hang = (az) => smooth(40 * DEG, 78 * DEG, Math.abs(az));
  const wallR = (az) => 1 / Math.sqrt((Math.sin(az) / ax.a) ** 2 + (Math.cos(az) / (Math.cos(az) > 0 ? ax.cf : ax.cb)) ** 2);
  const wallBottom = (az) => chin - lerp(mm(12), mm(28), hang(az));
  const shell = new RadialMap(96, 48);
  for (let j = 0; j < 48; j++) for (let i = 0; i < 96; i++) {
    const az = ((i + 0.5) / 96) * 2 * PI - PI; const el = ((j + 0.5) / 48) * PI - PI / 2;
    const s = Math.cos(el) * Math.sin(az); const u = Math.sin(el); const f = Math.cos(el) * Math.cos(az);
    const sk = skin.d[j * 96 + i];
    let v = Math.max(egg(s, u, f), sk > 0 ? sk + mm(9) : 0);
    if (el < 0) { const w = hang(az); if (w > 0) v = lerp(v, Math.max(v, Math.min(wallR(az) / Math.cos(el), (O.u - wallBottom(az)) / Math.sin(-el))), w); }
    shell.d[j * 96 + i] = v;
  }
  shell.d = blur(blur(shell.d, 96, 48, true), 96, 48, true);
  const FIT = mm(6);                                        // how far the cloth stands off the skin at the face
  const skinR = (s, u, f) => { const r = skin.sample(s, u, f); return r > 0 ? r : shell.sample(s, u, f) - mm(9); };

  // -- the edge around the face: a closed curve of directions, set by heights on this face
  const dir = (az, el, out) => out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));   // (s, u, f)
  const elFor = (az, uTarget) => {             // the latitude at which the skin, seen at this longitude, is at that height
    let lo = -85 * DEG; let hi = 85 * DEG;
    for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; dir(az, mid, _v); const r = skinR(_v.x, _v.y, _v.z) + FIT; if (r * Math.sin(mid) < uTarget - O.u) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const elChin = Math.atan2(chin - O.u, chinF - O.f);
  const browU = eyeU + 0.60 * (top - eyeU); const drop = eyeU - chin;
  const half = [
    [0, elFor(0, browU)],
    [30 * DEG, elFor(30 * DEG, browU - 0.02 * hh)],
    [52 * DEG, elFor(52 * DEG, eyeU + 0.36 * (top - eyeU))],
    [61 * DEG, elFor(61 * DEG, eyeU + 0.08 * (top - eyeU))],
    [63 * DEG, elFor(63 * DEG, eyeU - 0.16 * drop)],
    [61 * DEG, elFor(61 * DEG, eyeU - 0.42 * drop)],
    [54 * DEG, elFor(54 * DEG, eyeU - 0.68 * drop)],
    [38 * DEG, elChin - 8 * DEG],
    [0, elChin - 11 * DEG]
  ];
  const keys = [];
  for (let i = 0; i < half.length; i++) keys.push(dir(half[i][0], half[i][1], new THREE.Vector3()));
  for (let i = half.length - 2; i > 0; i--) keys.push(dir(-half[i][0], half[i][1], new THREE.Vector3()));
  const NA = 72;
  const rim = new THREE.CatmullRomCurve3(keys, true, 'centripetal').getSpacedPoints(NA).slice(0, NA).map((p) => p.normalize());
  const faceMid = dir(0, Math.asin(clamp((eyeU - 0.25 * drop - O.u) / (front - O.f), -0.9, 0.9)), new THREE.Vector3());
  const backPole = dir(PI, -8 * DEG, new THREE.Vector3());
  const slerp = (a, b, t, out) => {
    const th = Math.acos(clamp(a.dot(b), -1, 1)); if (th < 1e-5) return out.copy(a);
    const sn = Math.sin(th); return out.copy(a).multiplyScalar(Math.sin((1 - t) * th) / sn).addScaledVector(b, Math.sin(t * th) / sn);
  };
  const put = (row, i, d, r) => { toModel(O.s + d.x * r, O.u + d.y * r, O.f + d.z * r, _a); row[i * 3] = _a.x; row[i * 3 + 1] = _a.y; row[i * 3 + 2] = _a.z; };
  const d1 = new THREE.Vector3();

  // -- hood: a rolled lip at the face, then back over the skull to a point behind the head
  const NT = 24; const hoodRows = [];
  for (const [toward, lift] of [[mm(4.5), -mm(2.5)], [mm(3.2), FIT * 0.72], [mm(1.2), FIT * 1.02]]) {
    const row = new Float32Array(NA * 3);
    for (let i = 0; i < NA; i++) {
      const r0 = skinR(rim[i].x, rim[i].y, rim[i].z); const th = Math.acos(clamp(rim[i].dot(faceMid), -1, 1));
      slerp(rim[i], faceMid, toward / (r0 * th), d1);
      put(row, i, d1, skinR(d1.x, d1.y, d1.z) + lift);
    }
    hoodRows.push(row);
  }
  for (let j = 0; j < NT; j++) {
    const t = j / NT; const row = new Float32Array(NA * 3);
    for (let i = 0; i < NA; i++) {
      const th = Math.acos(clamp(rim[i].dot(backPole), -1, 1));
      slerp(rim[i], backPole, t, d1);
      const sk = skin.sample(d1.x, d1.y, d1.z); const out = shell.sample(d1.x, d1.y, d1.z);
      const hug = smooth(2 * DEG, 44 * DEG, t * th);
      put(row, i, d1, sk > 0 ? lerp(sk + FIT, Math.max(out, sk + FIT), hug) : out);
    }
    hoodRows.push(row);
  }
  const pole = new Float32Array(3); put(pole, 0, backPole, shell.sample(backPole.x, backPole.y, backPole.z));
  const centre = toModel(O.s, O.u, O.f, new THREE.Vector3());
  const hoodGeo = gridGeometry(hoodRows, NA, { pole, centre });
  const pinAt = new THREE.Vector3();
  { const dp = dir(56 * DEG, elFor(56 * DEG, eyeU - 0.78 * drop), new THREE.Vector3()); slerp(dp, backPole, 0.075, d1);
    const sk = skinR(d1.x, d1.y, d1.z); const out = shell.sample(d1.x, d1.y, d1.z); const th = Math.acos(clamp(dp.dot(backPole), -1, 1));
    const r = lerp(sk + FIT, Math.max(out, sk + FIT), smooth(2 * DEG, 44 * DEG, 0.075 * th)) + mm(3.5);
    toModel(O.s + d1.x * r, O.u + d1.y * r, O.f + d1.z * r, pinAt); }
  const pinGeo = new THREE.IcosahedronGeometry(mm(8), 2); pinGeo.translate(pinAt.x, pinAt.y, pinAt.z);
  pinGeo.clearGroups(); pinGeo.addGroup(0, pinGeo.attributes.position.count, 0); pinGeo.addGroup(0, pinGeo.attributes.position.count, 1);

  // -- under-cap: a band that shows between the hood and the forehead, and a fine inner line elsewhere
  const capRows = [];
  for (const [extra, lift, backward] of [[mm(3.4), -mm(2), 0], [mm(1.4), mm(3.2), 0], [0, mm(3.6), mm(9)]]) {
    const row = new Float32Array(NA * 3);
    for (let i = 0; i < NA; i++) {
      const r0 = skinR(rim[i].x, rim[i].y, rim[i].z); const th = Math.acos(clamp(rim[i].dot(faceMid), -1, 1));
      const uRim = O.u + rim[i].y * r0;
      const band = mm(24) * smooth(eyeU - 0.10 * (top - eyeU), eyeU + 0.46 * (top - eyeU), uRim) + mm(2.2);
      if (backward) slerp(rim[i], backPole, backward / (r0 * Math.acos(clamp(rim[i].dot(backPole), -1, 1))), d1);
      else slerp(rim[i], faceMid, (band + extra) / (r0 * th), d1);
      put(row, i, d1, skinR(d1.x, d1.y, d1.z) + lift);
    }
    capRows.push(row);
  }
  const capGeo = gridGeometry(capRows, NA, { centre });

  // -- torso: the neck and shoulders as distances from the neck's axis
  const neckPos = M.raw('neck') ? M.bind(M.raw('neck'), new THREE.Vector3()) : null;
  const axis = { s: s0, f: neckPos ? (F(neckPos) + F(M.headPos)) / 2 : F(M.headPos) };
  const body = new ColumnMap(72, chin - 0.36 * k, chin + 0.05 * k, mm(6));
  sampleTriangles(M.bodyTris, mm(4), (x, y, z) => { _v.set(x, y, z); body.add(S(_v) - axis.s, U(_v), F(_v) - axis.f); });
  body.finish();
  const armL = M.raw('leftUpperArm') && M.bind(M.raw('leftUpperArm'), new THREE.Vector3()); const armR = M.raw('rightUpperArm') && M.bind(M.raw('rightUpperArm'), new THREE.Vector3());
  const shU = armL && armR ? (U(armL) + U(armR)) / 2 : chin - 0.087 * k;
  const NB = 72; const wrapRows = [];
  const hemF = shU - mm(100); const hemS = shU + mm(22); const hemB = shU - mm(60);
  const hA = ((hemF + hemB) / 2 + hemS) / 2; const hB = (hemF - hemB) / 2; const hC = ((hemF + hemB) / 2 - hemS) / 2;
  const ringR = []; const ringU = [];
  const ring = (fn) => { const row = new Float32Array(NB * 3); const rs = new Float32Array(NB); const us = new Float32Array(NB); ringR.push(rs); ringU.push(us); for (let i = 0; i < NB; i++) { const th = (i / NB) * 2 * PI - PI; const [r, u] = fn(th, (1 + Math.cos(th)) / 2); rs[i] = r; us[i] = u; toModel(axis.s + r * Math.sin(th), u, axis.f + r * Math.cos(th), _a); row[i * 3] = _a.x; row[i * 3 + 1] = _a.y; row[i * 3 + 2] = _a.z; } return row; };
  // under the chin the scarf is a soft roll around the neck; at the sides and back it is a curtain that
  // starts inside the hood's straight wall and hangs from there, so no neck shows however the head moves
  const neckR = (th, u) => Math.max(body.sample(th, u), mm(30));
  const cF = chin - mm(30);
  const cS = (th) => chin + lerp(mm(6), mm(16), (1 - Math.cos(th)) / 2);
  const curtain = (th) => wallR(th) + (O.f - axis.f) * Math.cos(th) - mm(8);
  const mixRow = (front, sideFn) => ring((th) => { const w = hang(th); const a = front(th); const b = sideFn(th); return [lerp(a[0], b[0], w), lerp(a[1], b[1], w)]; });
  const n9 = (th) => neckR(th, cS(th)) + mm(9);
  wrapRows.push(ring((th) => [neckR(th, chin + mm(10)) + mm(11), chin + mm(24)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF + mm(18)) + mm(9), cF + mm(18)], (th) => [n9(th), cS(th) + mm(5)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF + mm(8)) + mm(9), cF + mm(8)], (th) => [lerp(n9(th), curtain(th), 0.3), cS(th) + mm(4)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF) + mm(10), cF], (th) => [lerp(n9(th), curtain(th), 0.65), cS(th) + mm(3)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF - mm(8)) + mm(12), cF - mm(8)], (th) => [curtain(th) - mm(3), cS(th) + mm(1)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF - mm(15)) + mm(15), cF - mm(15)], (th) => [curtain(th), cS(th) - mm(9)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF - mm(22)) + mm(19), cF - mm(22)], (th) => [curtain(th), cS(th) - mm(20)]));
  wrapRows.push(mixRow((th) => [neckR(th, cF - mm(29)) + mm(23), cF - mm(29)], (th) => [curtain(th), cS(th) - mm(31)]));
  // the drape: hangs from the roll over whatever the torso is there, never falling back inward, in soft folds
  const ND = 12; const last = new Float32Array(NB); for (let i = 0; i < NB; i++) { const th = (i / NB) * 2 * PI - PI; last[i] = lerp(neckR(th, cF - mm(29)) + mm(23), curtain(th), hang(th)); }
  const fold = (th) => 0.55 * Math.sin(7 * th + 0.6) + 0.45 * Math.sin(11 * th + 2.3);
  for (let j = 1; j <= ND; j++) {
    const row = new Float32Array(NB * 3); const q = j / ND; const rs = new Float32Array(NB); const us = new Float32Array(NB); ringR.push(rs); ringU.push(us);
    for (let i = 0; i < NB; i++) {
      const th = (i / NB) * 2 * PI - PI; const cf = (1 + Math.cos(th)) / 2;
      const hem = hA + hB * Math.cos(th) + hC * Math.cos(2 * th) - mm(14) * Math.pow(cf, 6) + mm(4) * fold(th + 0.4);
      const u0 = lerp(cF - mm(29), cS(th) - mm(31), hang(th)); const u = lerp(u0, Math.min(hem, u0 - mm(6)), q);
      const r = Math.max(body.sample(th, u) + mm(8) + mm(7) * q * q, last[i] - mm(2.5));
      last[i] = r;
      const rr = r + mm(6.5) * q * q * fold(th);
      rs[i] = rr; us[i] = u;
      toModel(axis.s + rr * Math.sin(th), u, axis.f + rr * Math.cos(th), _a); row[i * 3] = _a.x; row[i * 3 + 1] = _a.y; row[i * 3 + 2] = _a.z;
    }
    wrapRows.push(row);
  }
  // the end of the scarf: a second layer that comes from one side of the chin and crosses the chest,
  // so its edge draws the diagonal fold a wrapped scarf has
  const NF = 16; const flapRows = []; const j0 = 3; const jn = ringR.length - 3;
  for (let j = j0; j <= jn; j++) {
    const along = (j - j0) / (jn - j0); const row = new Float32Array((NF + 1) * 3);
    const thA = -80 * DEG; const thB = lerp(34 * DEG, -36 * DEG, Math.pow(along, 0.85));
    for (let c = 0; c <= NF; c++) {
      const th = lerp(thA, thB, c / NF); const x = ((th + PI) / (2 * PI)) * NB; const i0 = Math.floor(x); const tx = x - i0;
      const r = lerp(ringR[j][i0 % NB], ringR[j][(i0 + 1) % NB], tx) + mm(1.2) + mm(5) * smooth(0, 0.3, c / NF) * smooth(0, 0.12, along);
      const u = lerp(ringU[j][i0 % NB], ringU[j][(i0 + 1) % NB], tx) + (j === jn ? mm(3) * (c / NF) : 0);
      toModel(axis.s + r * Math.sin(th), u, axis.f + r * Math.cos(th), _a); row[c * 3] = _a.x; row[c * 3 + 1] = _a.y; row[c * 3 + 2] = _a.z;
    }
    flapRows.push(row);
  }
  const flapGeo = gridGeometry(flapRows, NF + 1, { centre: toModel(axis.s, chin - mm(60), axis.f, new THREE.Vector3()), closed: false });
  const wrapGeo = gridGeometry(wrapRows, NB, { centre: toModel(axis.s, chin - mm(40), axis.f, new THREE.Vector3()) });

  // -- put it on
  const fabric = clothMaterials(M.ref, pal.fabric, pal.shade, pal.line);
  const capMat = clothMaterials(M.ref, pal.cap, pal.capShade, pal.line);
  const attach = (bone, geos) => {
    const g = new THREE.Group(); g.name = 'Outfit';
    g.matrixAutoUpdate = false; g.matrix.copy(M.skeleton.boneInverses[M.skeleton.bones.indexOf(bone)]);
    for (const [geo, mats] of geos) { const mesh = new THREE.Mesh(geo, mats); mesh.castShadow = true; mesh.frustumCulled = false; g.add(mesh); }
    bone.add(g); return g;
  };
  const pinMat = clothMaterials(M.ref, pal.pin || 0xf7cf73, pal.pinShade || 0xd99a3c, pal.line);
  const foldMat = clothMaterials(M.ref, pal.fold || pal.fabric, pal.foldShade || pal.shade, pal.line);
  const groups = [attach(M.head, [[hoodGeo, fabric], [capGeo, capMat], [pinGeo, pinMat]]), attach(M.torso, [[wrapGeo, fabric], [flapGeo, foldMat]])];
  let skirt = null;
  const skirtMat = clothMaterials(M.ref, pal.skirt || pal.fabric, pal.skirtShade || pal.shade, pal.line);
  if (options.skirt !== false) { try { skirt = buildSkirt(M, { S, U, F, toModel, mm, k }, skirtMat); } catch (err) { console.warn(`long skirt: ${err && err.message}`); } }
  if (skirt) { const g = attach(skirt.hips, [[skirt.geometry, skirtMat]]); groups.push(g); }
  for (const o of M.hair) o.visible = false;
  // hair that is not drawn needs no spring simulation
  const sb = M.vrm.springBoneManager; let dropped = 0;
  if (sb && sb.joints && sb.deleteJoint) for (const j of [...sb.joints]) if (j.bone && M.hairBones.has(j.bone)) { sb.deleteJoint(j); dropped += 1; }

  return {
    name: 'hijab',
    info: { headHeight: hh, top, chin, eyeU, wide, front, back, hairMeshes: M.hair.length, springJointsDropped: dropped, shoulderU: shU, skirt: skirt ? skirt.info : null },
    update(dt) { if (skirt) skirt.update(dt); },
    dispose() {
      for (const g of groups) { g.removeFromParent(); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      for (const m of [...fabric, ...capMat, ...skirtMat, ...pinMat, ...foldMat]) m.dispose();
      for (const o of M.hair) o.visible = true;
    }
  };
}
