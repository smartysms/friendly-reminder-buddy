// Designed effects that carry emotion for every character, with or without a face:
// confetti, hearts, sparkles, steam, anger mark, stomp shockwave and dust, storm cloud, tear, exclamation mark.
import * as THREE from 'three';
import { LAYER_FX } from './stage.js';
import { rand, clamp, ease, lerp, TAU } from '../common/util.js';

const PALETTE = [0xee6742, 0xf7c04a, 0x86c96f, 0x6fb7e8, 0xf29bb5, 0xfff4ea, 0xb18cf0];

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTextures() {
  const soft = canvasTexture(128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  });
  const heart = canvasTexture(128, (g, s) => {
    g.translate(s / 2, s / 2 + 6); g.scale(s / 26, s / 26);
    g.beginPath();
    g.moveTo(0, 8.5);
    g.bezierCurveTo(-11, 1.5, -10, -9, -4.6, -9);
    g.bezierCurveTo(-1.6, -9, 0, -6.6, 0, -5.2);
    g.bezierCurveTo(0, -6.6, 1.6, -9, 4.6, -9);
    g.bezierCurveTo(10, -9, 11, 1.5, 0, 8.5);
    g.closePath();
    const grad = g.createLinearGradient(0, -9, 0, 9);
    grad.addColorStop(0, '#ff8aa0'); grad.addColorStop(1, '#f0506e');
    g.fillStyle = grad; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.ellipse(-4.4, -5.2, 2.1, 1.3, -0.6, 0, TAU); g.fill();
  });
  const star = canvasTexture(128, (g, s) => {
    g.translate(s / 2, s / 2);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, s / 2);
    grad.addColorStop(0, 'rgba(255,250,225,1)'); grad.addColorStop(0.5, 'rgba(255,225,140,0.9)'); grad.addColorStop(1, 'rgba(255,210,110,0)');
    g.fillStyle = grad;
    g.beginPath();
    const R = s * 0.48; const r = s * 0.085;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU - Math.PI / 2; const rad = i % 2 ? r : R;
      g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
    }
    g.closePath(); g.fill();
  });
  const anger = canvasTexture(160, (g, s) => {
    // the classic "cross vein" mark: four hooked strokes around a gap
    g.translate(s / 2, s / 2);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const drawArm = () => {
      g.beginPath();
      g.moveTo(11, 44); g.quadraticCurveTo(12, 14, 44, 11);
      g.stroke();
    };
    for (const pass of [{ w: 22, c: '#7d150c' }, { w: 13, c: '#ff4a2e' }]) {
      g.lineWidth = pass.w; g.strokeStyle = pass.c;
      for (let i = 0; i < 4; i++) { g.save(); g.rotate((i * Math.PI) / 2); drawArm(); g.restore(); }
    }
  });
  const drop = canvasTexture(96, (g, s) => {
    g.translate(s / 2, s / 2);
    g.beginPath();
    g.moveTo(0, -34);
    g.bezierCurveTo(16, -10, 24, 4, 24, 14);
    g.arc(0, 14, 24, 0, Math.PI, false);
    g.bezierCurveTo(-24, 4, -16, -10, 0, -34);
    g.closePath();
    const grad = g.createLinearGradient(0, -34, 0, 38);
    grad.addColorStop(0, '#c7ecff'); grad.addColorStop(1, '#5fb4f2');
    g.fillStyle = grad; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.beginPath(); g.ellipse(-8, 10, 4.5, 8, 0.4, 0, TAU); g.fill();
  });
  const exclaim = canvasTexture(128, (g, s) => {
    g.translate(s / 2, s / 2);
    g.fillStyle = '#ffcf4a'; g.strokeStyle = '#8a5a00'; g.lineWidth = 7; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-13, -50); g.lineTo(13, -50); g.lineTo(7, 14); g.lineTo(-7, 14); g.closePath();
    g.stroke(); g.fill();
    g.beginPath(); g.arc(0, 38, 11, 0, TAU); g.stroke(); g.fill();
  });
  const bolt = canvasTexture(128, (g, s) => {
    g.translate(s / 2, s / 2);
    g.fillStyle = '#ffe36b'; g.strokeStyle = '#fff8d0'; g.lineWidth = 4; g.lineJoin = 'round';
    g.shadowColor = 'rgba(255,230,120,0.9)'; g.shadowBlur = 14;
    g.beginPath();
    g.moveTo(10, -54); g.lineTo(-22, 6); g.lineTo(-2, 6); g.lineTo(-12, 54); g.lineTo(24, -10); g.lineTo(4, -10); g.closePath();
    g.fill(); g.stroke();
  });
  const ring = canvasTexture(256, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s * 0.5);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.72, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.86, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
  });
  return { soft, heart, star, anger, drop, exclaim, bolt, ring };
}

/** Frees what one effect owns. Textures and the geometry of sprites are shared, so they stay. */
function release(obj) {
  obj.traverse((o) => {
    if (o.isSprite) { o.material.dispose(); return; }
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
}

export class Effects {
  constructor(stage) {
    this.stage = stage;
    this.group = new THREE.Group();
    this.group.name = 'effects';
    stage.scene.add(this.group);
    this.tex = makeTextures();
    this.items = [];              // { obj, update(dt) -> boolean (alive) }
    this.reduced = false;
    this.initConfetti();
  }

  add(obj, update) {
    obj.traverse((o) => o.layers.set(LAYER_FX));
    this.group.add(obj);
    this.items.push({ obj, update });
    return obj;
  }

  sprite(tex, { color = 0xffffff, opacity = 1, depthTest = false, order = 20 } = {}) {
    const mat = new THREE.SpriteMaterial({ map: tex, color, opacity, transparent: true, depthWrite: false, depthTest, toneMapped: false });
    const s = new THREE.Sprite(mat);
    s.renderOrder = order;
    return s;
  }

  // ---- confetti: instanced, tumbling, with gravity and drag -------------------------------
  initConfetti() {
    const MAX = 220;
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, transparent: true, depthWrite: false });
    const mesh = new THREE.InstancedMesh(geo, mat, MAX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 15;
    mesh.layers.set(LAYER_FX);
    this.group.add(mesh);
    this.conf = { mesh, parts: [], MAX, dummy: new THREE.Object3D(), color: new THREE.Color() };
  }

  confetti(origin, { count = 110, power = 1 } = {}) {
    if (this.reduced) count = Math.round(count * 0.35);
    const c = this.conf;
    for (let i = 0; i < count && c.parts.length < c.MAX; i++) {
      const a = rand(0, TAU); const up = rand(1.6, 3.6) * power; const out = rand(0.3, 1.5) * power;
      c.parts.push({
        p: new THREE.Vector3(origin.x + rand(-0.05, 0.05), origin.y + rand(-0.03, 0.05), origin.z + rand(0.05, 0.2)),
        v: new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out * 0.35),
        r: new THREE.Euler(rand(0, TAU), rand(0, TAU), rand(0, TAU)),
        w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)),
        size: rand(0.022, 0.04), aspect: rand(0.45, 1), color: PALETTE[Math.floor(rand(0, PALETTE.length))],
        life: 0, max: rand(2.0, 3.2), sway: rand(0, TAU)
      });
    }
  }

  updateConfetti(dt) {
    const c = this.conf;
    const g = -5.2;
    let n = 0;
    for (let i = c.parts.length - 1; i >= 0; i--) {
      const p = c.parts[i];
      p.life += dt;
      if (p.life > p.max || p.p.y < -0.05) { c.parts.splice(i, 1); continue; }
      const drag = Math.exp(-2.2 * dt);
      p.v.x *= drag; p.v.z *= drag;
      p.v.y = p.v.y * Math.exp(-1.5 * dt) + g * dt;
      if (p.v.y < -0.9) p.v.y = -0.9 + (p.v.y + 0.9) * 0.6;          // paper flutters, it does not plummet
      p.sway += dt * 6;
      p.p.x += (p.v.x + Math.sin(p.sway) * 0.16) * dt;
      p.p.y += p.v.y * dt; p.p.z += p.v.z * dt;
      p.r.x += p.w.x * dt; p.r.y += p.w.y * dt; p.r.z += p.w.z * dt;
    }
    for (const p of c.parts) {
      const fade = clamp((p.max - p.life) / 0.5, 0, 1);
      c.dummy.position.copy(p.p);
      c.dummy.rotation.copy(p.r);
      c.dummy.scale.set(p.size * fade, p.size * p.aspect * fade, 1);
      c.dummy.updateMatrix();
      c.mesh.setMatrixAt(n, c.dummy.matrix);
      const shade = 0.72 + 0.28 * Math.abs(Math.cos(p.r.x) * Math.cos(p.r.y));
      c.mesh.setColorAt(n, c.color.setHex(p.color).multiplyScalar(shade));
      n++;
    }
    c.mesh.count = n;
    c.mesh.instanceMatrix.needsUpdate = true;
    if (c.mesh.instanceColor) c.mesh.instanceColor.needsUpdate = true;
  }

  // ---- floating sprites --------------------------------------------------------------------
  floaters(tex, origin, n, { spread = 0.3, rise = 0.5, size = 0.1, life = 1.5, color = 0xffffff, spin = 0.5 } = {}) {
    if (this.reduced) n = Math.max(1, Math.round(n * 0.5));
    for (let i = 0; i < n; i++) {
      const s = this.sprite(tex, { color });
      const delay = i * rand(0.04, 0.12);
      const start = new THREE.Vector3(origin.x + rand(-spread, spread), origin.y + rand(-0.05, 0.12), origin.z + rand(0.12, 0.3));
      const vx = rand(-0.14, 0.14); const sz = size * rand(0.7, 1.2); const max = life * rand(0.8, 1.15);
      const rot = rand(-spin, spin);
      let t = -delay;
      s.visible = false;
      s.position.copy(start);
      this.add(s, (dt) => {
        t += dt;
        if (t < 0) return true;
        s.visible = true;
        const k = t / max;
        if (k >= 1) return false;
        s.position.set(start.x + vx * t + Math.sin(t * 3 + i) * 0.025, start.y + rise * ease.outCubic(k), start.z);
        const pop = ease.outBack(clamp(k / 0.22, 0, 1));
        s.scale.setScalar(sz * pop);
        s.material.opacity = clamp((1 - k) / 0.35, 0, 1);
        s.material.rotation = rot * t;
        return true;
      });
    }
  }

  hearts(origin, n = 5) { this.floaters(this.tex.heart, origin, n, { spread: 0.3, rise: 0.48, size: 0.1, life: 1.6, spin: 0.25 }); }
  sparkles(origin, n = 7) { this.floaters(this.tex.star, origin, n, { spread: 0.42, rise: 0.3, size: 0.1, life: 1.1, spin: 1.6 }); }

  /** Two bursts of steam from the sides of the head. */
  steam(origin, width = 0.3) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < (this.reduced ? 2 : 5); i++) {
        const s = this.sprite(this.tex.soft, { color: 0xffffff, depthTest: true, order: 12 });
        const start = new THREE.Vector3(origin.x + side * width, origin.y - 0.02, origin.z + 0.02);
        const vx = side * rand(0.35, 0.7); const vy = rand(0.25, 0.5); const max = rand(0.55, 0.9); const delay = i * 0.045;
        let t = -delay;
        s.visible = false;
        this.add(s, (dt) => {
          t += dt;
          if (t < 0) return true;
          s.visible = true;
          const k = t / max;
          if (k >= 1) return false;
          const e = ease.outCubic(k);
          s.position.set(start.x + vx * e * 0.42, start.y + vy * e * 0.5, start.z);
          s.scale.setScalar(lerp(0.05, 0.19, e));
          s.material.opacity = 0.85 * (1 - k) ** 1.3;
          return true;
        });
      }
    }
  }

  /** Steam rolling off something hot that is cooling: soft puffs that rise, widen and thin out. `anchor(out)` is followed. */
  vapour(anchor, width = 0.3, { seconds = 1.6, amount = 1 } = {}) {
    const n = Math.max(3, Math.round((this.reduced ? 9 : 40) * amount));
    const at = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const s = this.sprite(this.tex.soft, { color: 0xf4f8ff, order: i % 3 ? 12 : 23 });     // some behind, some in front
      const x = rand(-1, 1); const max = rand(1.0, 1.7); const sway = rand(0.02, 0.06); const phase = rand(0, 6.3);
      const big = rand(0.7, 1.15); const rise = rand(0.6, 1.15); const peak = rand(0.13, 0.24);
      const ox = x * width; const oy = Math.sqrt(1 - x * x * 0.8) * width * 0.72;            // follows the round of the head
      let t = -(i / n) * seconds;
      s.visible = false;
      this.add(s, (dt) => {
        t += dt;
        if (t < 0) return true;
        const k = t / max;
        if (k >= 1) return false;
        if (!s.visible) { s.visible = true; anchor(at); s.userData.from = at.clone(); }
        const from = s.userData.from; const e = ease.outCubic(k);
        s.position.set(from.x + ox * (1 + e * 0.45) + Math.sin(phase + t * 2.6) * sway * e, from.y + oy + e * rise * width * 1.5, from.z + 0.12);
        const w = width * big * lerp(0.5, 1.5, e);
        s.scale.set(w, w * 1.35, 1);
        s.material.opacity = peak * Math.min(1, k / 0.18) * (1 - k) ** 1.2;
        return true;
      });
    }
  }

  /** One small puff, for a "hmph" or a sigh. */
  huff(origin, dirX = 1, soft = false) {
    for (let i = 0; i < 3; i++) {
      const s = this.sprite(this.tex.soft, { color: soft ? 0xdfe9ff : 0xffffff, depthTest: false, order: 22 });
      const max = soft ? 1.1 : 0.7; const delay = i * 0.07;
      let t = -delay;
      s.visible = false;
      this.add(s, (dt) => {
        t += dt;
        if (t < 0) return true;
        s.visible = true;
        const k = t / max;
        if (k >= 1) return false;
        const e = ease.outCubic(k);
        s.position.set(origin.x + dirX * (0.05 + e * 0.2), origin.y + (soft ? -e * 0.07 : e * 0.05) + i * 0.012, origin.z + 0.3);
        s.scale.setScalar(lerp(0.035, 0.11, e));
        s.material.opacity = 0.8 * (1 - k);
        return true;
      });
    }
  }

  /** Pulsing anger mark that follows `anchor()`. */
  angerMark(anchor, { duration = 2.2, scale = 1, offset = new THREE.Vector3(0.24, 0.05, 0.3) } = {}) {
    const s = this.sprite(this.tex.anger, { order: 30 });
    let t = 0;
    const pos = new THREE.Vector3();
    this.add(s, (dt) => {
      t += dt;
      if (t >= duration) return false;
      anchor(pos);
      s.position.set(pos.x + offset.x, pos.y + offset.y, pos.z + offset.z);
      const inK = ease.outBack(clamp(t / 0.22, 0, 1));
      const outK = clamp((duration - t) / 0.25, 0, 1);
      const pulse = 1 + Math.sin(t * 13) * 0.11;
      s.scale.setScalar(0.15 * scale * inK * pulse * (0.5 + 0.5 * outK));
      s.material.opacity = outK;
      s.material.rotation = Math.sin(t * 9) * 0.08 - 0.2;
      return true;
    });
  }

  /** Ring on the ground plus dust. */
  shockwave(pos, strength = 1) {
    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.tex.ring, transparent: true, depthWrite: false, toneMapped: false, color: 0xffffff })
    );
    ring.position.set(pos.x, 0.004, pos.z);
    ring.renderOrder = 2;
    let t = 0; const max = 0.5;
    this.add(ring, (dt) => {
      t += dt;
      const k = t / max;
      if (k >= 1) return false;
      const e = ease.outCubic(k);
      ring.scale.setScalar(lerp(0.12, 0.85 * strength, e));
      ring.material.opacity = 0.75 * (1 - k) ** 1.5;
      return true;
    });
    this.dust(pos, Math.round(6 * strength));
  }

  dust(pos, n = 5) {
    if (this.reduced) n = Math.min(n, 2);
    for (let i = 0; i < n; i++) {
      const s = this.sprite(this.tex.soft, { color: 0xf2e9dc, depthTest: true, order: 6 });
      const a = rand(0, TAU); const dist = rand(0.12, 0.3); const max = rand(0.45, 0.75);
      let t = 0;
      this.add(s, (dt) => {
        t += dt;
        const k = t / max;
        if (k >= 1) return false;
        const e = ease.outCubic(k);
        s.position.set(pos.x + Math.cos(a) * dist * e, 0.03 + e * 0.06, pos.z + Math.sin(a) * dist * e * 0.5 + 0.05);
        s.scale.setScalar(lerp(0.04, 0.13, e));
        s.material.opacity = 0.6 * (1 - k);
        return true;
      });
    }
  }

  /** Small storm cloud over the head, with flashes and rain. Returns a function that ends it early. */
  cloud(anchor, { duration = 3.2, onFlash, flashEvery = [1.0, 1.5] } = {}) {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a4658, roughness: 1, metalness: 0, emissive: 0x000000 });
    const blobs = [[0, 0, 0, 0.1], [0.11, -0.012, 0.01, 0.082], [-0.115, -0.014, 0, 0.078], [0.05, 0.05, -0.01, 0.078], [-0.055, 0.045, 0.01, 0.07],
      [0.185, -0.03, 0, 0.055], [-0.19, -0.032, 0, 0.052]];
    for (const [x, y, z, r] of blobs) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), mat);
      m.position.set(x, y, z);
      m.scale.y = 0.86;
      group.add(m);
    }
    const bolt = this.sprite(this.tex.bolt, { order: 26, opacity: 0 });
    bolt.scale.set(0.11, 0.11, 1);
    bolt.position.set(0.03, -0.12, 0.1);
    group.add(bolt);
    const drops = [];
    for (let i = 0; i < (this.reduced ? 3 : 8); i++) {
      const d = this.sprite(this.tex.drop, { order: 24, opacity: 0, color: 0xcfe8ff });
      d.scale.set(0.02, 0.03, 1);
      d.userData = { x: rand(-0.17, 0.17), t: rand(0, 0.6), speed: rand(0.5, 0.75) };
      group.add(d);
      drops.push(d);
    }
    let t = 0; let ended = false; let nextFlash = 0.55; let flash = 0;
    const pos = new THREE.Vector3();
    this.add(group, (dt) => {
      t += dt;
      const life = ended ? Math.min(t, duration) : t;
      if (t >= duration) return false;
      anchor(pos);
      const inK = ease.outBack(clamp(life / 0.4, 0, 1));
      const outK = clamp((duration - t) / 0.35, 0, 1);
      group.position.set(pos.x, pos.y + 0.24 + Math.sin(t * 2.2) * 0.012, pos.z + 0.05);
      group.scale.setScalar(inK * (0.3 + 0.7 * outK) * (pos.scale || 1));
      nextFlash -= dt;
      if (nextFlash <= 0 && outK >= 1) { nextFlash = rand(flashEvery[0], flashEvery[1]); flash = 1; if (onFlash) onFlash(); }
      flash = Math.max(0, flash - dt * 3.2);
      bolt.material.opacity = flash > 0.05 ? 1 : 0;
      bolt.material.rotation = 0.12;
      mat.emissive.setRGB(flash * 0.9, flash * 0.85, flash * 0.5);
      for (const d of drops) {
        d.userData.t += dt * d.userData.speed * 1.6;
        const k = d.userData.t % 1;
        d.position.set(d.userData.x, -0.08 - k * 0.2, 0.06);
        d.material.opacity = outK * clamp(k * 6, 0, 1) * (1 - k);
      }
      return true;
    });
    return () => { if (!ended) { ended = true; t = Math.max(t, duration - 0.35); } };
  }

  /** A single tear that wells up and falls. */
  tear(anchor, offset = new THREE.Vector3(0.11, -0.02, 0.3)) {
    const s = this.sprite(this.tex.drop, { order: 28 });
    let t = 0; const max = 1.5;
    const pos = new THREE.Vector3();
    this.add(s, (dt) => {
      t += dt;
      const k = t / max;
      if (k >= 1) return false;
      anchor(pos);
      const fall = k > 0.45 ? ((k - 0.45) / 0.55) ** 2 * 0.3 : 0;
      s.position.set(pos.x + offset.x, pos.y + offset.y - fall, pos.z + offset.z);
      const grow = ease.outCubic(clamp(k / 0.4, 0, 1));
      s.scale.set(0.045 * grow, 0.06 * grow, 1);
      s.material.opacity = clamp((1 - k) / 0.2, 0, 1);
      return true;
    });
  }

  exclaim(anchor, offset = new THREE.Vector3(0.0, 0.2, 0.3)) {
    const s = this.sprite(this.tex.exclaim, { order: 30 });
    let t = 0; const max = 1.1;
    const pos = new THREE.Vector3();
    this.add(s, (dt) => {
      t += dt;
      const k = t / max;
      if (k >= 1) return false;
      anchor(pos);
      s.position.set(pos.x + offset.x, pos.y + offset.y, pos.z + offset.z);
      s.scale.setScalar(0.16 * ease.outBack(clamp(k / 0.2, 0, 1)));
      s.material.opacity = clamp((1 - k) / 0.25, 0, 1);
      return true;
    });
  }

  /**
   * One of everything, to be drawn once while nobody can see it: the graphics card then has every shader and
   * texture ready, and the first stomp does not freeze the picture while its sound plays on. The set is kept,
   * because a shader is thrown away with the last thing that uses it.
   */
  warm(on) {
    if (on && !this.warmSet) {
      const g = this.warmSet = new THREE.Group();
      for (const tex of Object.values(this.tex)) g.add(this.sprite(tex, { opacity: 0.01 }));
      const flat = new THREE.PlaneGeometry(1, 1);
      g.add(new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ map: this.tex.ring, transparent: true, depthWrite: false, toneMapped: false })));
      g.add(new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ color: 0x4a4658, roughness: 1, metalness: 0, emissive: 0x000000 })));
      g.traverse((o) => { o.layers.set(LAYER_FX); o.frustumCulled = false; });
      g.position.y = 0.3; g.scale.setScalar(0.01);
      this.group.add(g);
    }
    if (this.warmSet) this.warmSet.visible = on;
    const c = this.conf;
    if (on && !c.parts.length) {
      c.dummy.position.set(0, 0.3, 0); c.dummy.scale.setScalar(0.001); c.dummy.updateMatrix();
      c.mesh.setMatrixAt(0, c.dummy.matrix); c.mesh.setColorAt(0, c.color.setHex(0xffffff));
      c.mesh.count = 1; c.mesh.instanceMatrix.needsUpdate = true;
    } else if (!on && !c.parts.length) c.mesh.count = 0;
  }

  get busy() { return this.items.length > 0 || this.conf.parts.length > 0; }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      let alive = false;
      try { alive = it.update(dt); } catch (err) { console.error(err); }
      if (!alive) {
        this.group.remove(it.obj);
        release(it.obj);
        this.items.splice(i, 1);
      }
    }
    this.updateConfetti(dt);
  }

  clear() {
    for (const it of this.items) { this.group.remove(it.obj); release(it.obj); }
    this.items.length = 0;
    this.conf.parts.length = 0;
    this.conf.mesh.count = 0;
  }
}
