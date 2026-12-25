// Choreography of one visit: walk in, ask, react to the answer, walk off.
// It only uses the CharacterBase interface, so every character plays the same story.
import * as THREE from 'three';
import { Stage } from '../three/stage.js';
import { Effects } from '../three/effects.js';
import { loadCharacter } from '../three/loadCharacter.js';
import { Bubble } from './bubble.js';
import { Sound } from './audio.js';
import { SOFT, stayPlan, GUIDE_SOUNDS } from './soundbank.js';
import { Performer } from '../three/performer.js';
import { ActivityPlayer } from '../three/activityPlayer.js';
import { activityFor, activityYesLine, activityNoLine, quenches } from '../../shared/activities.js';
import { Sequencer, Cancelled, clamp, damp, rand } from '../common/util.js';
import { guideFor, breakSeconds, stepAt } from '../../shared/guides.js';
import { SLOW_DOWN, LIMIT_TEXT } from '../../shared/water.js';
import { yesLine, noLines, snoozeLine, dismissLine, timeoutLine, breakCopy, stayLine, stayAgainLine, reliefLine, milestoneLines, lastConfirmedText, notedLine } from '../../shared/copy.js';

const PX_PER_UNIT = 300;
const GROUND_PX = 76;
const EDGE_PX = 218;            // how far from the screen edge the character stands

export function sproutStageFor(streak) {
  if (streak >= 7) return 3;
  if (streak >= 4) return 2;
  if (streak >= 2) return 1;
  return 0;
}

export class Director {
  constructor({ canvas, ui, api }) {
    this.api = api;
    this.canvas = canvas;
    this.stage = new Stage(canvas);
    this.effects = new Effects(this.stage);
    this.sound = new Sound();
    this.seq = new Sequencer();
    this.bubble = new Bubble(ui, { onHover: () => {} });
    this.character = null;
    this.characterKey = '';
    this.config = null;
    this.visit = null;
    this.running = false;
    this.clocks = new Set();
    this.cursor = { x: -9999, y: -9999, inside: false };
    this.interactive = false;
    this.lookPoint = new THREE.Vector3();
    this.side = 'right';
    this.size = { w: canvas.clientWidth || 940, h: canvas.clientHeight || 700 };
    this.pixelRatio = Math.min(3, Math.max(2, (window.devicePixelRatio || 1) * 1.25));
    this.perf = { acc: 0, n: 0 };
    this.frame = this.frame.bind(this);
    this.last = 0;
    this.offs = [];
    this.asking = false;
    this.loadToken = 0;
    this.compact = false;
    this.baseScale = 1; this.zoom = 1; this.zoomTarget = 1;
    this.edgeEl = document.createElement('div');
    this.edgeEl.id = 'edge';
    canvas.parentNode.insertBefore(this.edgeEl, canvas);
    this.performer = new Performer({
      stage: this.stage, effects: this.effects, sound: this.sound, seq: this.seq, bubble: this.bubble,
      character: () => this.character, side: () => this.side,
      onEdge: (level) => { this.edgeEl.dataset.level = this.compact ? '0' : String(level); },
      onZoom: (k) => { this.zoomTarget = this.compact ? 1 : k; }
    });
    this.activity = new ActivityPlayer({ stage: this.stage, effects: this.effects, sound: this.sound });
    this.pendingKey = null;
    this.resize(this.size.w, this.size.h);

    canvas.addEventListener('click', (e) => this.onCanvasClick(e));
  }

  // ---- configuration -----------------------------------------------------------------------

  resize(w, h) {
    this.size = { w, h };
    this.stage.setSize(w, h, this.pixelRatio);
    this.applyView();
  }

  applyView() {
    const { w } = this.size;
    const edge = this.compact ? Math.min(EDGE_PX, Math.round(w * 0.2)) : EDGE_PX;     // the small game view keeps the bubble clear of the head
    const anchorPx = this.side === 'left' ? edge : w - edge;
    this.anchorPx = anchorPx;
    this.stage.setView({ pxPerUnit: PX_PER_UNIT, anchorX: anchorPx / w, groundPx: GROUND_PX });
  }

  reducedMotion() {
    const c = this.config;
    if (!c) return false;
    if (c.reducedMotion === 'on') return true;
    if (c.reducedMotion === 'off') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  async applyConfig(config) {
    this.config = config;
    this.sound.configure(config.sound || {});
    this.sound.warm();                    // every visit has a fresh page: open the audio device while the model loads
    this.bubble.setTheme(config.theme === 'dark' ? 'dark' : 'light');
    document.documentElement.dataset.theme = config.theme === 'dark' ? 'dark' : 'light';
    const rm = this.reducedMotion();
    document.body.classList.toggle('reduced-motion', rm);
    this.effects.reduced = rm;
    if (!this.visit) await this.ensureCharacter(config.character);
    if (this.character) this.character.setReducedMotion(rm);
  }

  async ensureCharacter(descriptor) {
    const key = JSON.stringify([descriptor.id, descriptor.url, descriptor.mapping]);
    if (this.character && key === this.characterKey) return;
    const token = ++this.loadToken;
    const { character, fallback, error } = await loadCharacter(descriptor, { renderer: this.stage.renderer });
    if (token !== this.loadToken) { character.dispose(); return; }
    if (this.character) { this.unbindCharacter(); this.character.dispose(); }
    this.character = character;
    this.activity.setCharacter(character);
    this.characterKey = key;
    this.sound.setCharacter(fallback ? null : descriptor, character.style);
    this.stage.scene.add(character.root);
    character.root.visible = false;
    this.bindCharacter();
    if (fallback) this.api.characterFailed({ id: descriptor.id, message: error });
  }

  bindCharacter() {
    const ch = this.character; const fx = this.effects; const snd = this.sound;
    const v = new THREE.Vector3();
    this.offs = [
      ch.events.on('cue', (e) => { if (!this.visit || !this.visit.prayer) snd.body(e); }),          // everything audible, a moment before its pose
      ch.events.on('footstep', (e) => { if (e && e.style === 'angry') fx.dust(v.set(ch.root.position.x, 0, 0), 2); }),
      ch.events.on('stomp', (e) => {
        const s = (e && e.strength) || 1;
        fx.shockwave(v.set(ch.root.position.x, 0, 0.05), s);
        if (!this.reducedMotion()) this.stage.shake(0.012 * s);
        if (s > 1.2) this.bubble.shake(true);
      }),
      ch.events.on('apex', () => { fx.confetti(ch.topPosition(v), { count: 120 }); fx.sparkles(ch.topPosition(v), 6); }),
      ch.events.on('land', () => { fx.dust(v.set(ch.root.position.x, 0, 0), 3); }),
      ch.events.on('huff', (e) => {
        ch.headPosition(v);
        fx.huff(v, this.side === 'left' ? -1 : 1, !!(e && e.soft));
      }),
      ch.events.on('steam', () => { fx.steam(ch.headPosition(v), (ch.headRadius || 0.3) * 0.95); })
    ];
  }
  unbindCharacter() { for (const off of this.offs) off(); this.offs = []; }

  // ---- loop --------------------------------------------------------------------------------

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }
  stop() { this.running = false; }

  frame(now) {
    if (!this.running) return;
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = clamp(raw, 0.001, 0.05);
    try {
      this.seq.update(dt);
      for (const fn of [...this.clocks]) fn(dt);
      const ch = this.character;
      if (ch) {
        if (Math.abs(this.zoom - this.zoomTarget) > 0.002) {       // levels 5 and 6 come a little closer
          this.zoom = damp(this.zoom, this.zoomTarget, 3.5, dt);
          if (ch.setScale) ch.setScale(this.baseScale * this.zoom);
          if (this.bubble.open) this.placeBubble();
        }
        ch.lead = this.sound.lead();
        this.updateLook();
        this.stage.rimResponse = ch.lightResponse || 1;
        this.activity.update(dt);
        ch.update(dt);
        this.stage.setFocus(ch.root.position.x);
      }
      this.effects.update(dt);
      this.stage.update(dt);
      this.stage.render();
    } catch (err) {
      console.error(err);
      this.api.log('error', `frame: ${err && err.stack ? err.stack : err}`);
    }
    // adaptive resolution: drop the supersampling if frames get slow
    this.perf.acc += raw; this.perf.n += 1;
    if (this.perf.n >= 45) {
      const avg = this.perf.acc / this.perf.n;
      this.perf.acc = 0; this.perf.n = 0;
      if (avg > 0.021 && this.pixelRatio > 1) {
        this.pixelRatio = Math.max(1, this.pixelRatio - 0.5);
        this.stage.setSize(this.size.w, this.size.h, this.pixelRatio);
      }
    }
    requestAnimationFrame(this.frame);
  }

  clock(fn) { this.clocks.add(fn); return () => this.clocks.delete(fn); }

  // ---- pointer -----------------------------------------------------------------------------

  setCursor(c) {
    this.cursor = c;
    this.updateInteractive();
  }

  characterHit(x, y, margin = 0) {
    const ch = this.character;
    if (!ch || !ch.root.visible) return false;
    const b = ch.bounds();
    const c = this.stage.toScreen(new THREE.Vector3(b.x, b.y, 0));
    const rx = b.halfW * PX_PER_UNIT + margin; const ry = b.halfH * PX_PER_UNIT + margin;
    const dx = (x - c.x) / rx; const dy = (y - c.y) / ry;
    return dx * dx + dy * dy <= 1;
  }

  updateInteractive() {
    const { x, y, inside } = this.cursor;
    let over = false;
    if (inside && this.visit) {
      const margin = this.interactive ? 14 : 4;      // hysteresis, so buttons do not flicker at the edge
      const r = this.bubble.rect();
      if (r && x >= r.left - margin && x <= r.right + margin && y >= r.top - margin && y <= r.bottom + margin) over = true;
      if (!over && this.characterHit(x, y, margin)) over = true;
    }
    if (over !== this.interactive) {
      this.interactive = over;
      this.api.setInteractive(over);
    }
  }

  updateLook() {
    const ch = this.character;
    if (!ch) return;
    if (!this.config || this.config.followCursor === false || this.cursor.x < -9000) { ch.setLook(null); return; }
    this.stage.fromScreen(this.cursor.x, this.cursor.y, 1.7, this.lookPoint);
    this.lookPoint.x = clamp(this.lookPoint.x, ch.root.position.x - 6, ch.root.position.x + 6);
    this.lookPoint.y = clamp(this.lookPoint.y, -1, 4);
    ch.setLook(this.lookPoint);
  }

  onCanvasClick(e) {
    if (!this.asking || !this.character || (this.visit && this.visit.prayer)) return;
    if (!this.characterHit(e.clientX, e.clientY)) return;
    const ch = this.character;
    const v = ch.topPosition(new THREE.Vector3());
    this.effects.sparkles(v, 4);
    this.sound.click();
    if (!ch.action) ch.act('startle');
  }

  // ---- the visit ---------------------------------------------------------------------------

  placeBubble() {
    const ch = this.character;
    const head = this.stage.toScreen(ch.headPosition(new THREE.Vector3()));
    // a character without a human build (a fox, a toy) keeps the bubble clear of its whole body, not just a head
    const wide = ch.activityTier === 'floating' ? ch.bounds().halfW : 0;
    this.bubble.place({
      headX: head.x, headY: head.y, headHalfW: Math.max(ch.headRadius || 0.3, wide) * PX_PER_UNIT,
      side: this.side, stageW: this.size.w, stageH: this.size.h
    });
  }

  async runVisit(v) {
    if (this.visit) this.cancel('replaced');
    this.visit = v;
    const seq = this.seq;
    try {
      this.side = v.stage.side === 'left' ? 'left' : 'right';
      this.compact = !!(v.game && v.game.compact);
      v.act = activityFor(v.reminder);
      this.soft = this.compact || (v.gentle != null ? !!v.gentle : !!(v.act && v.act.gentle));
      this.pendingKey = null;
      document.body.classList.toggle('is-compact', this.compact);
      this.edgeEl.dataset.side = this.side;
      if (v.stage.width !== this.size.w || v.stage.height !== this.size.h) this.resize(v.stage.width, v.stage.height);
      else this.applyView();
      await this.applyConfigForVisit(v.config);
      const ch = this.character;
      const rm = this.reducedMotion();
      this.baseScale = v.config.scale || 1;
      this.zoom = 1; this.zoomTarget = 1;
      if (ch.setScale) ch.setScale(this.baseScale);
      if (ch.setSprout) ch.setSprout(sproutStageFor(v.progress.streak));
      ch.setReducedMotion(rm);
      ch.pointDir = this.side === 'left' ? 1 : -1;
      this.loud();

      const edge = (this.side === 'left' ? this.anchorPx : this.size.w - this.anchorPx) / PX_PER_UNIT;
      const off = edge + Math.max(0.45, ch.height * 0.5) + 0.12;
      const startX = this.side === 'left' ? -off : off;
      this.effects.clear();
      await this.firstFrame(v.act);
      if (this.visit !== v) return;
      ch.place(startX, startX > 0 ? -Math.PI / 2 : Math.PI / 2);
      ch.root.visible = true;
      this.start();

      if (v.prayer) { await this.prayerVisit(v); return; }

      const level = clamp(v.level || 0, 0, 6);
      const mood = level ? `angry${level}` : 'neutral';
      ch.setMood(mood);
      this.stage.setMood(mood);
      await seq.wait(0.15);
      await ch.walkTo(0, level >= 3 ? 'angry' : 'normal');
      await ch.turnTo((ch.standTurn || 0) * ch.pointDir);      // side-eyed animals stand in three-quarter view
      await seq.wait(0.12);

      if (v.stay && level >= 6) {
        // comes back at the top of the ladder: straight to "I am not leaving"
        this.performer.onEdge(6);
        this.performer.onZoom(1.2);
        if (this.performer.fxOn('angry6')) this.performer.storm(true);
        await this.stayLoop(v);
        return;
      }

      ch.setMood(level ? mood : 'greet');
      ch.act(level >= 2 ? 'nod' : 'greet').then(() => { if (this.asking && this.visit === v) ch.setMood(level ? mood : 'neutral'); });
      const out = await this.ask(v, level);
      if (!out) return;
      const { kind, res } = out;
      if (kind === 'yes') await this.reactYes(v, res, out);
      else if (kind === 'no') {
        await this.reactNo(v, res);
        if (this.visit !== v) return;
        if (res.stay) await this.stayLoop(v);
        else { await this.leave('angry'); this.stage.setMood('neutral'); }
      } else if (kind === 'snooze') await this.reactSnooze(v, res, out.snoozeMin || v.config.snoozeMin);
      else if (kind === 'timeout') await this.reactTimeout(v, res);
      else if (kind === 'gameTimeout') await this.reactQuiet();
      else await this.reactDismiss(v, res);
    } catch (err) {
      if (!(err instanceof Cancelled)) {
        console.error(err);
        this.api.log('error', `visit: ${err && err.stack ? err.stack : err}`);
      }
    } finally {
      if (this.visit === v) this.finish();
    }
  }

  /**
   * Draws the character once where it will stand, on a hidden canvas, and waits for the audio device. The first
   * drawing compiles shaders and uploads textures; without this the walk-in would stutter just as it comes into view.
   */
  async firstFrame(act) {
    const ch = this.character;
    this.canvas.style.opacity = '0';
    try {
      ch.place(0, 0);
      ch.root.visible = true;
      ch.update(0.001);
      this.effects.warm(true); this.activity.warm(act, true);
      this.stage.render();
      const frame = () => new Promise((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
      for (const view of ['reply', 'ask']) { this.bubble.warm(view); await frame(); await frame(); }
      this.stage.render();
      await Promise.all([frame().then(frame), this.sound.ready()]);
    } finally {
      this.bubble.warm(null);
      this.effects.warm(false); this.activity.warm(act, false);
      ch.root.visible = false;
      this.stage.render();
      this.canvas.style.opacity = '';
    }
  }

  /** Shows the question and waits for the answer. Returns null when the visit ended meanwhile. */
  async ask(v, level, { stay = false, quiet = false } = {}) {
    const ch = this.character;
    this.asking = true;
    this.placeBubble();
    const act = v.act;
    if (!quiet) {
      this.sound.pop();
      if (level < 2) this.sound.hello({ at: 0.1 });
      this.sound.arrive(act && act.id, { at: level < 2 ? 0.55 : 0.14 });
    }
    const keys = v.game && v.game.hotkeys ? v.game.hotkeys : null;
    const answerP = this.bubble.ask({
      reminder: v.reminder, level, snoozeMin: v.config.snoozeMin, stay, hotkeys: keys, water: v.water,
      kicker: v.breakOwed ? 'Your break is waiting' : (v.gentle || (act && act.gentle) ? lastConfirmedText(v.lastYesAt != null ? v.lastYesAt : v.reminder.lastYesAt) : (keys && keys.failed && keys.failed.length ? 'Some answer keys are taken' : ''))
    });
    this.placeBubble();
    this.updateInteractive();
    // while the question waits the character acts the activity out now and then (not in the small game view)
    const stopDemo = !stay && !this.compact ? this.demo(v, level >= 2 ? 1.2 : 2.1) : () => {};
    // a hotkey pressed during the walk-in answers as soon as the question is up
    if (this.pendingKey) { const k = this.pendingKey; this.pendingKey = null; this.seq.after(0.45, () => { if (this.asking && this.visit === v) this.hotkey(k); }); }
    let timedOut = false;
    const sec = this.compact ? Math.max(15, v.config.gameAnswerSec || 40) : Math.max(10, v.config.noAnswerSec || 60);
    // a character that stays until Yes never gives up on its own
    const stopNoAnswer = stay ? () => {} : this.seq.after(sec, () => { timedOut = true; this.bubble.settle('timeout'); });
    const ans = await answerP;
    stopNoAnswer();                 // otherwise it keeps counting and answers a later question on its own
    stopDemo();
    this.asking = false;
    if (this.visit !== v) return null;
    ch.stopAction();
    if (stay) this.loud();               // it may have gone quiet while it waited
    this.sound.click();
    const kind = timedOut ? (this.compact ? 'gameTimeout' : 'timeout') : ans.kind;
    const breakSec = breakSeconds(v.reminder);
    // Yes to a timed break with the dimmed screen: the app answers the scheduler once the break is over
    if (kind === 'yes' && breakSec > 0 && !this.compact && v.rest && v.rest.blackout && this.api.takeBreak) return { kind, res: null, blackout: true };
    const extra = { snoozeMin: ans.snoozeMin };
    if (kind === 'yes' && breakSec > 0 && this.compact) extra.breakLater = true;
    const res = (await this.api.answer(kind, extra)) || { kind, level, againInMin: null, pointsAwarded: 0, streak: v.progress.streak };
    if (this.visit !== v) return null;
    return { kind, res, snoozeMin: ans.snoozeMin };
  }

  /** While the question waits: act the activity out, then again every so often. Returns a stop function. */
  demo(v, first) {
    if (!v.act) return () => {};
    let on = true;
    (async () => {
      let wait = first; let turn = 0;
      while (on && this.visit === v) {
        await this.seq.wait(wait);
        if (!on || this.visit !== v || !this.asking) break;
        this.character.stopAction();
        await this.activity.perform(v.act, { loud: [1, 0.5][turn++] || 0 });       // heard twice, then only seen
        wait = rand(9, 14);
      }
    })().catch(() => {});
    return () => { on = false; this.activity.stopPerform(); };
  }

  /** During a countdown in the bubble the character goes on doing it, with short rests. */
  keepActing(v, act) {
    let on = true;
    (async () => {
      let round = 0;
      while (on && this.visit === v) {
        await this.activity.perform(act, { loud: [0.7, 0.4][round++] || 0 });
        if (on) await this.seq.wait(act.id === 'walk' ? 0.6 : 3);
      }
    })().catch(() => {});
    return () => { on = false; this.activity.stopPerform(); };
  }

  /** Global hotkeys (game mode) answer the open question. */
  hotkey(kind) {
    if (!this.asking) { if (this.visit && ['yes', 'no', 'snooze'].includes(kind)) this.pendingKey = kind; return; }
    if (kind === 'snooze') this.bubble.choose('snooze', { snoozeMin: (this.config && this.config.snoozeMin) || 10 });
    else if (kind === 'yes' || kind === 'no') this.bubble.choose(kind);
  }

  /** A sound without a visit (a reminder held back during a game): a chime, then what it is about. */
  playSound({ name, activity, volume } = {}) {
    if (name !== 'chime') return;
    if (volume != null && !this.visit) { this.sound.configure({ enabled: true, volume }); this.sound.duck(1); }
    this.sound.chime();
    if (activity) this.sound.arrive(activity, { at: 0.95, k: SOFT });
  }

  /** Full level for this visit: softer for medicine and the like, and in the small game view. */
  loud(k = 1) { this.sound.duck(k * (this.soft ? SOFT : 1)); }

  async applyConfigForVisit(config) {
    this.config = config;
    this.sound.configure(config.sound || {});
    this.bubble.setTheme(config.theme === 'dark' ? 'dark' : 'light');
    document.documentElement.dataset.theme = config.theme === 'dark' ? 'dark' : 'light';
    const rm = this.reducedMotion();
    document.body.classList.toggle('reduced-motion', rm);
    this.effects.reduced = rm;
    await this.ensureCharacter(config.character);
  }

  exitX() {
    const edge = (this.side === 'left' ? this.anchorPx : this.size.w - this.anchorPx) / PX_PER_UNIT;
    const off = edge + Math.max(0.45, this.character.height * 0.5) + 0.2;
    return this.side === 'left' ? -off : off;
  }

  async leave(style) {
    const ch = this.character;
    this.bubble.hide();
    this.updateInteractive();
    this.performer.calm();
    const x = this.exitX();
    await ch.turnTo(x > 0 ? Math.PI / 2 : -Math.PI / 2, style === 'angry' ? 0.28 : 0.4);
    await ch.walkTo(x, style);
  }

  /**
   * A prayer reminder: the character comes in quietly, greets, points at the card and leaves. The card is plain text,
   * not its speech. No voice, steps, effects, acting or reaction to the answer; one soft chime at most.
   */
  async prayerVisit(v) {
    const ch = this.character; const seq = this.seq;
    const alone = v.prayer.card;                              // card only, without the character
    this.bubble.el.classList.toggle('no-tail', alone);
    ch.setMood('neutral');
    this.stage.setMood('neutral');
    if (alone) { ch.root.visible = false; ch.place(0, 0); }
    else {
      await seq.wait(0.15);
      await ch.walkTo(0, 'normal');
      await ch.turnTo((ch.standTurn || 0) * ch.pointDir);
      await ch.act('greet');
    }
    if (this.visit !== v) return;
    const keys = (v.game && v.game.hotkeys) || null;
    const answerP = this.bubble.prayer({ title: v.reminder.title, sub: v.reminder.message, hadith: v.prayer.hadith, hotkeys: keys });
    this.placeBubble();
    this.updateInteractive();
    if (v.prayer.chime) this.sound.chime();
    if (!alone) seq.after(0.4, () => { if (this.visit === v) ch.act('point'); });
    this.asking = true;
    if (this.pendingKey) { const k = this.pendingKey; this.pendingKey = null; seq.after(0.45, () => { if (this.asking && this.visit === v) this.hotkey(k); }); }
    const stop = seq.after(Math.max(120, v.config.noAnswerSec || 0), () => this.bubble.settle('timeout'));
    const { kind } = await answerP;
    stop();
    this.asking = false;
    if (this.visit !== v) return;
    ch.stopAction();
    await this.api.answer(kind, {});
    if (this.visit !== v) return;
    if (alone) { this.bubble.hide(); this.updateInteractive(); await seq.wait(0.25); }
    else await this.leave('normal');
  }

  async reactYes(v, res, out = {}) {
    const ch = this.character; const seq = this.seq;
    const breakSec = breakSeconds(v.reminder);
    const act = v.act; const guide = guideFor(v.reminder);
    this.loud();
    this.activity.cheerUp();          // a consequence cartoon that was waiting recovers
    let skipped = false;
    if (out.blackout) {
      // rest first, reward afterwards
      this.performer.calm();
      ch.setMood('calm');
      this.stage.setMood('calm');
      this.bubble.reply({ tone: 'calm', line: guide && !guide.calm ? 'Lovely. Let us do it together.' : 'Lovely. Dimming the screen for you.', follow: 'Esc or Skip ends it at any time.' });
      this.placeBubble();
      await seq.wait(1.2);
      this.bubble.hide();
      this.updateInteractive();
      ch.setMood('rest');
      let r = null;
      try { r = await this.api.takeBreak(); } catch (err) { this.api.log('error', `break: ${err}`); }
      if (this.visit !== v) return;
      if (!r || r.unavailable) {
        // the dimmed break could not run (a game came up, or it was switched off meanwhile): a plain Yes instead
        out.blackout = false;
        try { res = await this.api.answer('yes'); } catch (err) { this.api.log('error', `answer: ${err}`); }
        if (this.visit !== v) return;
        res = res || { kind: 'yes', pointsAwarded: 0, streak: v.progress.streak, prevLevel: v.level || 0 };
        ch.setMood('neutral');
        this.stage.setMood('neutral');
      } else {
        res = r.result || { kind: 'yes', pointsAwarded: 0, streak: v.progress.streak, prevLevel: v.level || 0 };
        skipped = !r.completed;
      }
    }
    const prev = res.prevLevel != null ? res.prevLevel : (v.level || 0);
    if (!this.compact && quenches(act, prev)) {
      this.bubble.reply({ tone: 'calm', line: 'Tssss...', follow: 'Cooling down.' });
      this.placeBubble();
      await this.performer.quench(this.activity, prev);
      if (this.visit !== v) return;
    }
    if (prev >= 2) {
      this.bubble.reply({ tone: 'good', line: reliefLine() });
      this.placeBubble();
      await this.performer.relief();
      if (this.visit !== v) return;
    }
    const ms = res.milestone || 0;
    let line = act ? activityYesLine(act) : yesLine(v.reminder.icon); let follow = v.gentle || (act && act.gentle) ? notedLine() : '';
    if (ms) ({ line, follow } = milestoneLines(ms));
    else if (out.blackout) line = skipped ? 'Cut short, but it still counts.' : (guide ? guide.done : breakCopy(v.reminder.icon, breakSec).done);
    const water = res.water || null;
    if (water && !ms) {
      if (water.reachedNow) { line = 'You reached your water goal today!'; follow = 'No more water reminders until tomorrow.'; }
      else follow = water.fast ? SLOW_DOWN : water.restricted ? LIMIT_TEXT : '';
    }
    this.bubble.reply({
      tone: 'good', line, follow, points: res.pointsAwarded || 0, streak: res.streak || 0, streakGrew: !!res.streakGrew,
      badge: ms ? `${ms} in a row` : '', water, onTick: () => this.sound.point()
    });
    this.placeBubble();
    if (act && !this.compact) this.activity.reward(act).catch(() => {});
    await this.performer.cheer({ milestone: ms || (water && water.reachedNow && !this.compact ? 1 : 0), activity: act });
    if (this.visit !== v) return;
    if (ch.setSprout) ch.setSprout(sproutStageFor(res.streak || 0));
    if (breakSec > 0 && this.compact) {
      this.bubble.reply({ tone: 'calm', line: 'Enjoy the game.', follow: 'I will offer the break when you are done.' });
      this.placeBubble();
      await seq.wait(1.5);
    } else if (breakSec > 0 && !out.blackout) {
      await seq.wait(0.5);
      const copy = breakCopy(v.reminder.icon, breakSec);
      ch.setMood('calm');
      this.stage.setMood('calm');
      const steps = guide ? guide.steps : null;
      const stopActing = steps ? this.keepActing(v, act) : () => {};
      const counting = this.bubble.breakCountdown({
        seconds: breakSec, title: steps ? steps[0].name : copy.title, text: steps ? steps[0].text : copy.text, clock: (fn) => this.clock(fn),
        onSecond: (left) => {
          const s = steps && steps[stepAt(steps, breakSec - left)];
          if (s && left > 0 && this.bubble.breakStep(s)) { if (!guide.rhythm) this.sound.play(GUIDE_SOUNDS.step); this.placeBubble(); }
        }
      });
      this.placeBubble();
      const completed = await counting;
      stopActing();
      this.placeBubble();
      if (this.visit !== v) return;
      if (completed) {
        this.sound.chime();
        ch.setMood('happy');
        this.stage.setMood('happy');
        this.effects.sparkles(ch.topPosition(new THREE.Vector3()), 6);
        this.bubble.reply({ tone: 'good', line: guide ? guide.done : copy.done, streak: res.streak || 0 });
        this.placeBubble();
        await seq.wait(1.6);
      }
    } else if (guide && guide.kind === 'card' && !this.compact) {
      await seq.wait(ms ? 1.7 : 0.9);
      ch.setMood('content');
      const shown = this.bubble.card({ ...guide, icon: v.reminder.icon });
      this.placeBubble();
      this.updateInteractive();
      const stopCard = seq.after(this.cursor.inside ? 24 : 15, () => this.bubble.settle('done'));
      const pick = await shown;
      stopCard();
      if (this.visit !== v) return;
      if (pick.kind === 'follow-up' && this.api.followUp) {
        const ok = await this.api.followUp();
        if (this.visit !== v) return;
        if (ok) { this.bubble.reply({ tone: 'calm', line: 'Okay. I will be back in 2 hours.' }); this.placeBubble(); await seq.wait(1.4); }
      }
    } else {
      await seq.wait(ms ? 1.7 : water ? 1.8 : 1.1);
    }
    this.bubble.hide();
    this.updateInteractive();
    this.stage.setMood('neutral');
    ch.setMood('content');
    await ch.act('waveBye');
    await this.leave('happy');
  }

  /** One refusal: the reaction for the new level (1..6). The caller decides whether the character leaves. */
  async reactNo(v, res) {
    const level = clamp(res.level || 1, 1, 6);
    const act = v.act; const gentle = v.gentle != null ? !!v.gentle : !!(act && act.gentle);
    let { line, follow } = noLines(level, res.stay ? 0 : res.againInMin);
    // the first two refusals get the activity's own line (for medicine and the like that is its gentle,
    // non-medical wording, in the small game view too); from level 3 the ladder speaks for every reminder
    if (act && level <= 2 && (gentle || !this.compact)) line = activityNoLine(act);
    // from here on only Yes ends the visit: no close button on the reply either
    this.bubble.el.classList.toggle('is-stay', !!res.stay);
    this.bubble.reply({ tone: gentle && level <= 2 ? 'calm' : 'grump', line, follow: res.stay ? stayLine() : follow, level });
    this.placeBubble();
    if (act && !this.compact) this.activity.consequence(act, level, { hold: !!res.stay }).catch(() => {});
    await this.performer.anger(level, { stay: !!res.stay });
    if (this.visit === v) this.placeBubble();
  }

  /**
   * Top of the ladder with "stay until I say Yes": the character does not leave. Only Yes and No exist,
   * No keeps it at 6, and it moves now and then so it never looks frozen. Pause, Do Not Disturb and Quit
   * end the visit from the main process at once.
   */
  async stayLoop(v) {
    const ch = this.character; const seq = this.seq;
    let round = 0; let idles = 0;
    while (this.visit === v) {
      ch.setMood('angry6');
      this.stage.setMood('angry6');
      let waiting = true;
      (async () => {
        while (waiting && this.visit === v) {
          await seq.wait(idles < 4 ? rand(5, 8) : rand(13, 21));
          if (!waiting || this.visit !== v) break;
          const plan = stayPlan(idles);                                // it stays, but it does not stay loud
          this.loud(plan.duck);
          await this.performer.maxIdle(idles, { quiet: !plan.nudge });
          idles += 1;
          if (waiting && this.visit === v) this.placeBubble();
        }
      })().catch(() => {});
      const out = await this.ask(v, 6, { stay: true, quiet: round > 0 });
      waiting = false;
      if (!out || this.visit !== v) return;
      if (out.kind === 'yes') { await this.reactYes(v, out.res, out); return; }
      if (out.kind !== 'no') continue;
      round += 1;
      this.bubble.reply({ tone: 'grump', line: stayAgainLine(), level: 6 });
      this.placeBubble();
      await this.performer.maxIdle(round + 3);
      if (this.visit !== v) return;
      await seq.wait(0.5);
    }
  }

  async reactSnooze(v, res, minutes) {
    this.bubble.reply({ tone: 'calm', line: snoozeLine(res.againInMin || minutes) });
    this.placeBubble();
    await this.performer.snooze();
    await this.seq.wait(1.0);
    await this.leave('normal');
  }

  async reactDismiss() {
    this.bubble.reply({ tone: 'neutral', line: dismissLine() });
    this.placeBubble();
    await this.performer.snooze();
    await this.seq.wait(0.6);
    await this.leave('normal');
  }

  async reactTimeout(v, res) {
    this.bubble.reply({ tone: 'sad', line: timeoutLine(res.againInMin) });
    this.placeBubble();
    await this.performer.sad();
    await this.seq.wait(1.1);
    await this.leave('sad');
    this.stage.setMood('neutral');
  }

  /** Nobody answered during a game: no anger, no sadness, just a nod and off it goes. */
  async reactQuiet() {
    this.character.setMood('neutral');
    this.bubble.hide();
    this.updateInteractive();
    await this.character.act('nod');
    await this.leave('normal');
  }

  finish() {
    this.visit = null;
    this.asking = false;
    this.pendingKey = null;
    this.activity.stop();
    this.performer.calm();
    this.sound.duck(1);
    this.bubble.hide();
    if (this.interactive) { this.interactive = false; this.api.setInteractive(false); }
    if (this.character) this.character.root.visible = false;
    this.effects.clear();
    this.stage.render();
    this.stop();
    this.api.visitDone({});
    // a character change that arrived during the visit is applied now
    if (this.config) this.ensureCharacter(this.config.character).catch(() => {});
  }

  /** Main asked us to stop (reminder deleted, watchdog). */
  cancel(reason) {
    const v = this.visit;
    if (!v) return;
    this.visit = null;
    this.asking = false;
    this.seq.cancel();
    this.clocks.clear();
    this.pendingKey = null;
    this.activity.stop();
    this.performer.calm();
    this.sound.stopAll();
    this.sound.duck(1);
    if (this.bubble.cancelBreak) this.bubble.cancelBreak();
    this.bubble.settle('dismiss');
    this.bubble.hide();
    if (this.character) { this.character.stopAction(); this.character.root.visible = false; }
    this.effects.clear();
    if (this.interactive) { this.interactive = false; this.api.setInteractive(false); }
    this.stage.render();
    this.stop();
    if (reason !== 'replaced') this.api.log('info', `visit cancelled: ${reason}`);
  }
}
