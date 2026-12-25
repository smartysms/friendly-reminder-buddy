// A live 3D preview inside the settings window: one stage, one character, the same reactions the
// overlay plays (Performer, ActivityPlayer, effects, sound). Used by the Store and by the studio.
// Nothing here talks to the main process: it can never change reminders, points or streaks.
import * as THREE from 'three';
import { Stage } from '../../three/stage.js';
import { Effects } from '../../three/effects.js';
import { loadCharacter } from '../../three/loadCharacter.js';
import { Performer } from '../../three/performer.js';
import { ActivityPlayer } from '../../three/activityPlayer.js';
import { Sound } from '../../overlay/audio.js';
import { Sequencer, Cancelled, clamp, damp, lerp } from '../../common/util.js';
import { h, icon } from '../ui.js';
import { measureCharacter, portraitView, isLongBody } from './frame.js';

const ZOOM_MIN = 0.6; const ZOOM_MAX = 2.6;

export class PreviewStage {
  /**
   * @param {HTMLElement} host
   * @param {{ sound?: { enabled?: boolean, volume?: number }, reducedMotion?: boolean, hint?: boolean, caption?: boolean,
   *   captionHint?: string, fill?: number, ground?: number, log?: (m: string) => void }} [opts]
   *   fill: how much of the height the character takes at zoom 1; ground: where its feet are, from the bottom
   */
  constructor(host, { sound = {}, reducedMotion = false, hint = true, caption = false, captionHint = '', fill = 0.62, ground = 0.12, log = () => {} } = {}) {
    this.log = log;
    this.fill = fill; this.groundK = ground;
    this.reducedMotion = !!reducedMotion;
    this.disposed = false;
    this.character = null;
    this.loadToken = 0;
    this.runToken = 0;
    this.busy = false;
    this.onBusy = () => {};
    this.restMood = 'neutral';
    this.zoom = 1; this.zoomTarget = 1;
    this.theta = 0; this.thetaTarget = 0;
    this.anchorX = 0.5;
    this.pull = 1;                             // below 1 while a storm cloud needs headroom
    this.pullW = 1; this.baseDepth = 0; this.P0 = 1;   // below 1 while a long body is side-on
    this.scale = 1; this.baseScale = 1; this.angerZoom = 1;
    this.baseHeight = 1; this.baseWidth = 0.8;
    this.pointer = { x: 0, y: 0, inside: false };
    this.lookPoint = new THREE.Vector3();
    this.size = { w: 300, h: 300 };
    this.pixelRatio = Math.min(2.5, Math.max(1.5, (window.devicePixelRatio || 1) * 1.25));
    this.perf = { acc: 0, n: 0 };
    this.offs = [];
    this.muted = false;

    this.canvas = h('canvas', { class: 'pv-canvas' });
    this.edgeEl = h('div', { class: 'pv-edge', dataset: { level: '0' } });
    this.captionHint = captionHint;
    this.captionEl = h('div', { class: 'pv-caption', 'aria-live': 'polite' });
    this.loadingEl = h('div', { class: 'pv-loading', hidden: true }, h('span', { class: 'pv-spin' }), h('span', { class: 'pv-loading-text', text: 'Loading' }));
    this.errorEl = h('div', { class: 'pv-error', hidden: true });
    this.soundBtn = h('button', { class: 'pv-tool', type: 'button', title: 'Sound on or off', 'aria-label': 'Preview sound', 'aria-pressed': 'true', html: icon('volume', 16, 1.9) });
    const zoomOut = h('button', { class: 'pv-tool', type: 'button', title: 'Zoom out', 'aria-label': 'Zoom out', html: icon('minus', 16, 2) });
    const zoomIn = h('button', { class: 'pv-tool', type: 'button', title: 'Zoom in', 'aria-label': 'Zoom in', html: icon('plus', 16, 2) });
    const reset = h('button', { class: 'pv-tool', type: 'button', title: 'Reset view', 'aria-label': 'Reset view', html: icon('refresh', 15, 1.9) });
    this.hintEl = hint ? h('div', { class: 'pv-hint', text: 'Drag to turn, scroll to zoom' }) : null;
    this.view = h('div', { class: 'pv-view' },
      h('div', { class: 'pv-floor' }), h('div', { class: 'pv-dim' }), this.edgeEl, this.canvas, this.loadingEl, this.errorEl, this.hintEl,
      h('div', { class: 'pv-tools' }, this.soundBtn, zoomOut, zoomIn, reset));
    this.el = h('div', { class: 'pv' }, this.view, caption ? this.captionEl : null);
    host.appendChild(this.el);
    this.setCaption(null);

    this.stage = new Stage(this.canvas);
    this.effects = new Effects(this.stage);
    this.effects.reduced = this.reducedMotion;
    this.sound = new Sound();
    this.soundSettings = { enabled: sound.enabled !== false, volume: Number(sound.volume ?? 0.6) };
    this.applySound();
    this.seq = new Sequencer();
    this.performer = new Performer({
      stage: this.stage, effects: this.effects, sound: this.sound, seq: this.seq, bubble: { shake: (hard) => this.shakeCaption(hard) },
      character: () => this.character, side: () => 'right',
      onEdge: (level) => { this.edgeEl.dataset.level = String(level); },
      onZoom: (k) => { this.angerZoom = k; }
    });
    this.activity = new ActivityPlayer({ stage: this.stage, effects: this.effects, sound: this.sound, seq: this.seq, character: null });

    // pointer: drag turns the view, wheel zooms, the character watches the cursor
    let drag = null;
    this.listen(this.canvas, 'pointerdown', (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, theta: this.thetaTarget };
      this.canvas.setPointerCapture(e.pointerId);
      this.el.classList.add('is-dragging');
      if (this.hintEl) this.hintEl.classList.add('is-gone');
    });
    this.listen(this.canvas, 'pointermove', (e) => {
      const r = this.canvas.getBoundingClientRect();
      this.pointer.x = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
      this.pointer.y = clamp(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1);
      this.pointer.inside = true;
      if (drag) this.thetaTarget = drag.theta - (e.clientX - drag.x) * 0.011;
    });
    const endDrag = (e) => {
      if (!drag) return;
      drag = null;
      this.el.classList.remove('is-dragging');
      try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    };
    this.listen(this.canvas, 'pointerup', endDrag);
    this.listen(this.canvas, 'pointercancel', endDrag);
    this.listen(this.canvas, 'pointerleave', () => { this.pointer.inside = false; });
    this.listen(this.canvas, 'dblclick', () => this.resetView());
    this.listen(this.canvas, 'wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0014));
      if (this.hintEl) this.hintEl.classList.add('is-gone');
    }, { passive: false });
    this.listen(zoomOut, 'click', () => this.zoomBy(1 / 1.25));
    this.listen(zoomIn, 'click', () => this.zoomBy(1.25));
    this.listen(reset, 'click', () => this.resetView());
    this.listen(this.soundBtn, 'click', () => { this.muted = !this.muted; this.applySound(); });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.view);
    this.resize();
    this.frame = this.frame.bind(this);
    this.running = false;
    this.last = 0;
  }

  listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this.offs.push(() => target.removeEventListener(type, fn, opts));
  }

  applySound() {
    const on = this.soundSettings.enabled && !this.muted;
    this.sound.configure({ enabled: on, volume: Math.min(0.7, this.soundSettings.volume) });
    this.soundBtn.setAttribute('aria-pressed', String(on));
    this.soundBtn.classList.toggle('is-off', !on);
  }

  // ---- view --------------------------------------------------------------------------------

  resize() {
    const r = this.view.getBoundingClientRect();
    const w = Math.max(80, Math.round(r.width)); const hh = Math.max(80, Math.round(r.height));
    if (w === this.size.w && hh === this.size.h && this.sized) return;
    this.sized = true;
    this.size = { w, h: hh };
    this.stage.setSize(w, hh, this.pixelRatio);
    this.fit();
  }

  /** Frames the character: whole body at zoom 1, towards the head when zoomed in. */
  fit() {
    const { w, h: hh } = this.size;
    const h0 = Math.max(0.5, this.baseHeight); const w0 = Math.max(0.4, this.baseWidth);
    const P0 = Math.min((hh * this.fill) / h0, (w * 0.64) / w0);
    const z = this.zoom;
    this.P0 = P0;
    const P = P0 * z * this.pull * this.pullW;
    const t = clamp((z - 1) / 1.2, 0, 1);
    const ground = lerp(hh * this.groundK, hh * 0.5 - h0 * 0.8 * P, t);
    this.P = P;
    this.stage.setView({ pxPerUnit: P, anchorX: this.anchorX, groundPx: ground });
  }

  zoomBy(f) { this.zoomTarget = clamp(this.zoomTarget * f, ZOOM_MIN, ZOOM_MAX); this.start(); }
  resetView() { this.zoomTarget = 1; this.thetaTarget = 0; this.start(); }

  /** Where the character has to stand to be just out of the picture. */
  offstage(side = 1) {
    const room = side > 0 ? 1 - this.anchorX : this.anchorX;
    return side * ((this.size.w * room) / Math.max(1, this.P) + Math.max(0.5, this.baseWidth * 0.7));
  }

  // ---- caption (what the speech bubble would say) ------------------------------------------

  /** @param {{ kicker?: string, line?: string, follow?: string, tone?: string, chips?: Array<{ text: string, kind?: string }>, keys?: string[] }|null} c */
  setCaption(c) {
    const el = this.captionEl;
    el.textContent = '';
    el.classList.remove('is-shake', 'is-shake-hard');
    if (!c || (!c.line && !c.kicker)) {
      el.dataset.tone = 'idle';
      if (this.captionHint) el.appendChild(h('span', { class: 'pv-follow', text: this.captionHint }));
      return;
    }
    el.dataset.tone = c.tone || 'calm';
    if (c.kicker) el.appendChild(h('span', { class: 'pv-kicker', text: c.kicker }));
    if (c.line) el.appendChild(h('strong', { class: 'pv-line', text: c.line }));
    if (c.follow) el.appendChild(h('span', { class: 'pv-follow', text: c.follow }));
    const extra = [...(c.chips || []).map((x) => h('span', { class: `pv-chip${x.kind ? ` is-${x.kind}` : ''}`, text: x.text })),
      ...(c.keys || []).map((k) => h('kbd', { class: 'pv-key', text: k }))];
    if (extra.length) el.appendChild(h('span', { class: 'pv-chips' }, extra));
    el.classList.toggle('has-chips', extra.length > 0);
    el.classList.remove('is-in');
    void el.offsetWidth;
    el.classList.add('is-in');
  }

  shakeCaption(hard) {
    const el = this.captionEl;
    if (el.dataset.tone === 'idle' || this.reducedMotion) return;
    el.classList.remove('is-shake', 'is-shake-hard');
    void el.offsetWidth;
    el.classList.add(hard ? 'is-shake-hard' : 'is-shake');
  }

  // ---- character ---------------------------------------------------------------------------

  setLoading(on, text) {
    this.loadingEl.hidden = !on;
    if (text) this.loadingEl.querySelector('.pv-loading-text').textContent = text;
  }

  /** Darkens the backdrop, the way the screen dims during a timed break. */
  setDim(on) { this.view.classList.toggle('is-dim', !!on); }

  showError(text) {
    this.errorEl.textContent = '';
    this.errorEl.hidden = !text;
    if (text) this.errorEl.append(h('span', { html: icon('warning', 18, 1.9) }), h('span', { text }));
  }

  bindCharacter() {
    const ch = this.character; const fx = this.effects; const snd = this.sound;
    const v = new THREE.Vector3();
    this.unbind = [
      ch.events.on('footstep', (e) => { snd.footstep(e && e.style); if (e && e.style === 'angry') fx.dust(v.set(ch.root.position.x, 0, 0), 2); }),
      ch.events.on('stomp', (e) => {
        const s = (e && e.strength) || 1;
        fx.shockwave(v.set(ch.root.position.x, 0, 0.05), s);
        if (!this.reducedMotion) this.stage.shake(0.012 * s);
        snd.stomp(s);
        if (s > 1.2) this.shakeCaption(true);
      }),
      ch.events.on('apex', () => { fx.confetti(ch.topPosition(v), { count: 120 }); fx.sparkles(ch.topPosition(v), 6); snd.whoosh(); }),
      ch.events.on('land', (e) => { snd.land((e && e.strength) || 1); fx.dust(v.set(ch.root.position.x, 0, 0), 3); }),
      ch.events.on('huff', (e) => { ch.headPosition(v); fx.huff(v, 1, !!(e && e.soft)); snd.huff(!!(e && e.soft)); }),
      ch.events.on('steam', () => { fx.steam(ch.headPosition(v), (ch.headRadius || 0.3) * 0.95); snd.steam(); })
    ];
  }

  dropCharacter() {
    const ch = this.character;
    if (!ch) return;
    for (const off of this.unbind || []) off();
    this.unbind = [];
    try { if (this.activity.setCharacter) this.activity.setCharacter(null); else this.activity.stop(); } catch { /* nothing playing */ }
    this.character = null;
    try { ch.dispose(); } catch (err) { this.log(`preview dispose: ${err}`); }
  }

  /**
   * Loads a character descriptor ({ id, kind, format, url, style, mapping }). Never throws.
   * @returns {Promise<{ ok: boolean, character?: object, error?: string, stale?: boolean }>}
   */
  async load(descriptor, { label = 'Loading' } = {}) {
    const token = ++this.loadToken;
    this.runToken += 1;
    this.seq.cancel();
    this.showError('');
    this.setCaption(null);
    this.setDim(false);
    this.setLoading(true, label);
    try {
      const { character } = await loadCharacter(descriptor, { renderer: this.stage.renderer, noFallback: true });
      if (token !== this.loadToken || this.disposed) { character.dispose(); return { ok: false, stale: true }; }
      this.performer.calm();
      this.effects.clear();
      this.dropCharacter();
      this.character = character;
      this.stage.scene.add(character.root);
      character.setReducedMotion(this.reducedMotion);
      character.pointDir = -1;
      character.place(0, (character.standTurn || 0) * character.pointDir);
      character.setMood('neutral');
      this.stage.setMood('neutral');
      this.restMood = 'neutral';
      this.baseScale = 1; this.scale = 1; this.angerZoom = 1;
      this.baseHeight = character.height;
      character.update(0.016);
      const box = measureCharacter(character);
      this.baseWidth = clamp(box.max.x - box.min.x, 0.3, Math.max(0.6, character.height * 1.6));
      // a long body (a fox) is far wider seen from the side: the view steps back while it is turned that way
      const depth = box.max.z - box.min.z;
      this.baseDepth = depth > this.baseWidth * 1.35 ? depth : 0;
      this.pullW = 1;
      this.zoom = 1; this.zoomTarget = 1; this.theta = 0; this.thetaTarget = 0;
      this.fit();
      this.bindCharacter();
      if (this.activity.setCharacter) this.activity.setCharacter(character); else this.activity.character = character;
      this.setLoading(false);
      this.start();
      return { ok: true, character };
    } catch (err) {
      if (token !== this.loadToken || this.disposed) return { ok: false, stale: true };
      this.setLoading(false);
      const message = String((err && err.message) || 'This model could not be loaded.').slice(0, 300);
      this.showError(message);
      return { ok: false, error: message };
    }
  }

  // ---- choreography ------------------------------------------------------------------------

  /** Stops whatever is playing and puts the character back at its mark. */
  async settle({ keepAnger = false, keepPlace = false } = {}) {
    const ch = this.character;
    this.seq.cancel();
    if (ch) ch.stopAction();
    try { this.activity.stop(); } catch { /* nothing playing */ }
    await null; await null; await null;        // interrupted reactions run their last line now, not on top of the next one
    this.seq.cancel();
    if (!keepAnger) { this.performer.calm(); this.effects.clear(); this.edgeEl.dataset.level = '0'; this.angerZoom = 1; }
    this.baseScale = 1;
    this.setDim(false);
    if (ch) {
      ch.gesture = null; ch.reach.l = null; ch.reach.r = null;
      if (!keepPlace) ch.place(0, (ch.standTurn || 0) * ch.pointDir);
      ch.root.visible = true;
      ch.pointDir = -1;
      if (!keepAnger) { ch.setMood('neutral'); this.stage.setMood('neutral'); }
    }
  }

  /**
   * Runs one piece of choreography; starting another one cancels it cleanly.
   * `fn` gets { ch, step, wait }: wrap every awaited reaction in step() so a cancelled run stops there.
   * @returns {Promise<boolean>} true when it ran to the end
   */
  async run(fn, opts = {}) {
    if (!this.character || this.disposed) return false;
    const token = ++this.runToken;
    await this.settle(opts);
    if (token !== this.runToken || !this.character) return false;
    const alive = () => token === this.runToken && !this.disposed;
    const step = async (p) => { const r = await p; if (!alive()) throw new Cancelled(); return r; };
    const wait = (s) => step(this.seq.wait(s));
    this.busy = true; this.onBusy(true);
    this.start();
    try {
      await fn({ ch: this.character, step, wait, alive });
      if (alive()) this.idle();
      return alive();
    } catch (err) {
      if (!(err instanceof Cancelled)) this.log(`preview: ${err && err.stack ? err.stack : err}`);
      return false;
    } finally {
      if (token === this.runToken) { this.busy = false; this.onBusy(false); }
    }
  }

  /** Stops whatever is playing and goes back to waiting, without a caption. */
  async rest() {
    this.runToken += 1;
    await this.settle();
    this.busy = false; this.onBusy(false);
    this.idle();
    this.setCaption(null);
  }

  /** Back to waiting, in the mood the caller left it in. */
  idle() {
    const ch = this.character;
    if (!ch) return;
    ch.setMood(this.restMood);
    this.stage.setMood(this.restMood === 'rest' ? 'calm' : this.restMood);
  }

  // ---- loop --------------------------------------------------------------------------------

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  updateLook() {
    const ch = this.character;
    const s = Math.sin(this.theta); const c = Math.cos(this.theta);
    const px = this.pointer.inside ? this.pointer.x : 0; const py = this.pointer.inside ? this.pointer.y : 0;
    const eye = ch.height * 0.8;
    // a point in front of the camera side of the character, nudged by the cursor
    this.lookPoint.set(s * 1.8 + c * px * 1.3, eye - py * 0.9 + 0.1, c * 1.8 - s * px * 1.3);
    ch.setLook(this.lookPoint);
  }

  applyOrbit() {
    const st = this.stage; const v = st.view; const cam = st.camera;
    const s = Math.sin(this.theta); const c = Math.cos(this.theta);
    if (Math.abs(this.theta) > 1e-4 || this.orbited) {
      this.orbited = Math.abs(this.theta) > 1e-4;
      cam.position.set(s * v.camDist, v.camHeight, c * v.camDist);
      cam.rotation.set(0, this.theta, 0);
      cam.updateMatrixWorld(true);
      st.lightRig.rotation.y = this.theta;
      st.glow.position.set(st.focusX - s * 0.6, 0.55, -c * 0.6);
      st.glow.rotation.y = this.theta;
    }
  }

  frame(now) {
    if (!this.running || this.disposed) { this.running = false; return; }
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = clamp(raw, 0.001, 0.05);
    try {
      this.seq.update(dt);
      const ch = this.character;
      if (Math.abs(this.zoom - this.zoomTarget) > 0.001) { this.zoom = damp(this.zoom, this.zoomTarget, 9, dt); this.fit(); }
      if (Math.abs(this.theta - this.thetaTarget) > 0.0005) this.theta = damp(this.theta, this.thetaTarget, 12, dt);
      // a consequence cartoon stands beside the character: slide the view over so both are in the picture
      const aside = this.activity.aside;
      const wantAnchor = aside && aside.kind === 'consequence' && this.zoom < 1.3 ? 0.62 : 0.5;
      if (Math.abs(this.anchorX - wantAnchor) > 0.001) { this.anchorX = damp(this.anchorX, wantAnchor, 6, dt); this.fit(); }
      // the level 6 storm cloud sits above the head: step back a little so it is inside the picture
      const wantPull = this.performer.endStorm && this.zoom < 1.3 ? 0.84 : 1;
      if (Math.abs(this.pull - wantPull) > 0.001) { this.pull = damp(this.pull, wantPull, 5, dt); this.fit(); }
      if (this.baseDepth && ch) {
        const yaw = ch.root.rotation.y - this.theta;
        const across = Math.abs(Math.cos(yaw)) * this.baseWidth + Math.abs(Math.sin(yaw)) * this.baseDepth;
        const wantW = this.zoom < 1.3 ? clamp((this.size.w * 0.8) / Math.max(1, across * this.P0 * this.zoom * this.scale), 0.35, 1) : 1;
        if (Math.abs(this.pullW - wantW) > 0.002) { this.pullW = damp(this.pullW, wantW, 4.5, dt); this.fit(); }
      }
      if (ch) {
        const want = this.baseScale * this.angerZoom;
        if (Math.abs(this.scale - want) > 0.002) {
          this.scale = damp(this.scale, want, 4, dt);
          if (ch.setScale) ch.setScale(this.scale);
        }
        this.updateLook();
        this.stage.rimResponse = ch.lightResponse || 1;
        this.activity.update(dt);
        ch.update(dt);
        this.stage.setFocus(ch.root.position.x);
      }
      this.effects.update(dt);
      this.stage.update(dt);
      this.applyOrbit();
      if (!document.hidden) this.stage.render();
    } catch (err) {
      this.log(`preview frame: ${err && err.stack ? err.stack : err}`);
    }
    this.perf.acc += raw; this.perf.n += 1;
    if (this.perf.n >= 45) {
      const avg = this.perf.acc / this.perf.n;
      this.perf.acc = 0; this.perf.n = 0;
      if (avg > 0.022 && this.pixelRatio > 1) {
        this.pixelRatio = Math.max(1, this.pixelRatio - 0.5);
        this.stage.setSize(this.size.w, this.size.h, this.pixelRatio);
        this.fit();
      }
    }
    requestAnimationFrame(this.frame);
  }

  /** A square portrait (PNG data URL) of the character as it is set up now, for the library card. */
  snapshot(size = 512) {
    const ch = this.character;
    if (!ch || this.disposed) return null;
    try {
      this.runToken += 1;
      this.seq.cancel();
      ch.stopAction();
      this.performer.calm();
      this.effects.clear();
      this.setDim(false);
      this.edgeEl.dataset.level = '0';
      this.angerZoom = 1; this.baseScale = 1; this.scale = 1;
      if (ch.setScale) ch.setScale(1);
      ch.gesture = null; ch.reach.l = null; ch.reach.r = null;
      ch.place(0, 0.32);
      if (isLongBody(ch)) ch.place(0, 0.95);
      ch.setLook(null);
      ch.setMood('happy');
      this.stage.setMood('neutral');
      this.stage.setFocus(0);
      for (let i = 0; i < 45; i++) { ch.update(1 / 30); this.stage.update(1 / 30); }
      this.stage.lightRig.rotation.y = 0;
      this.stage.setSize(size, size, 2);
      this.stage.setView(portraitView(ch, size));
      this.stage.update(1 / 60);
      this.stage.render();
      const out = document.createElement('canvas');
      out.width = size; out.height = size;
      const g = out.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(this.canvas, 0, 0, size, size);
      const url = out.toDataURL('image/png');
      this.stage.setSize(this.size.w, this.size.h, this.pixelRatio);
      ch.place(0, (ch.standTurn || 0) * ch.pointDir);
      ch.setMood(this.restMood);
      this.orbited = true;
      this.fit();
      this.busy = false; this.onBusy(false);
      return url;
    } catch (err) {
      this.log(`snapshot: ${err && err.stack ? err.stack : err}`);
      try { this.stage.setSize(this.size.w, this.size.h, this.pixelRatio); this.fit(); } catch { /* stage is gone */ }
      return null;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    this.loadToken += 1; this.runToken += 1;
    try { this.ro.disconnect(); } catch { /* not observing */ }
    for (const off of this.offs) off();
    this.offs = [];
    this.seq.cancel();
    try { if (this.activity.dispose) this.activity.dispose(); } catch { /* nothing playing */ }
    try { this.performer.calm(); this.effects.clear(); } catch { /* scene is going away */ }
    this.dropCharacter();
    try { this.stage.dispose(); } catch (err) { this.log(`stage dispose: ${err}`); }
    try { if (this.sound.ctx) this.sound.ctx.close(); } catch { /* audio never started */ }
    this.el.remove();
  }
}
