// Glue between the pure scheduler, the OS signals, the overlay stage and the rest-break blackout.
//
// Game mode in one paragraph: when a game or another fullscreen app is in front, a due reminder is
// either shown in the compact, click-through corner view (answered with global hotkeys that exist
// only while it waits), announced with one soft chime, or held silently, depending on settings.
// Under exclusive fullscreen or presentation mode no window is ever shown. Nothing here focuses,
// resizes or minimises anything, and nothing touches another process.
import { powerMonitor, nativeTheme, globalShortcut } from 'electron';
import path from 'node:path';
import { Scheduler, MAX_LEVEL } from '../shared/scheduler.js';
import { sanitizeSettings, sanitizeReminders, defaultAppSettings, SIZES, hotkeyLabel, SETTINGS_VERSION, checkTiming, tooFrequent, slotMinutes, intervalMessage, TIMING_LIMITS, spreadWater } from '../shared/defaults.js';
import { readJsonSafe, writeJsonAtomic } from '../shared/jsonfile.js';
import { breakCopy, restTip, REST_UI } from '../shared/copy.js';
import { activityFor } from '../shared/activities.js';
import { guideFor, dimsScreen, breakSeconds } from '../shared/guides.js';
import { prayerCard } from '../shared/prayer.js';
import { PrayerDesk } from './prayer.js';

import { queryAttention, emptyAttention, isMac } from './platform.js';

const TICK_MS = 5000;
const VISIT_POLL_MS = 1000;        // while a visit is on screen, look for a game starting or ending
const AFTER_ANSWER_SEC = 90;       // room for the reaction and the walk off
const STAY_BEAT_LIMIT_MS = 15000;  // a staying character whose page stopped responding is removed
const SWITCH_GAP_MS = 250;         // between taking a view down and putting the other one up
const PRAYER_QUIET_MS = 60000;     // no prayer reminder pops up while its settings are being changed
const OWED_BREAK_DELAY_MS = 10000; // a break owed from a game waits this long after the game

export class Engine {
  constructor({ userDir, overlay, characters, blackout, onStatus }) {
    this.userDir = userDir;
    this.overlay = overlay;
    this.characters = characters;
    this.blackout = blackout || null;
    this.onStatus = onStatus || (() => {});
    this.settingsFile = path.join(userDir, 'settings.json');
    this.stateFile = path.join(userDir, 'state.json');
    this.settings = defaultAppSettings();
    this.scheduler = null;
    this.locked = false;
    // { seq, visitId, reminderId, show, answered, stay, present, compact, owed, breaking, startedAt }
    this.visit = null;
    this.visitSeq = 0;          // one per scheduler visit
    this.presentSeq = 0;        // one per time a visit is put on screen (the visitId the overlay sees)
    this.watchdog = null;
    this.timer = null;
    this.pollTimer = null;
    this.lastSave = 0;
    this.notices = [];          // things settings should tell the user (corrupt file replaced, ...)
    this.lastAttention = emptyAttention();
    this.lastGame = { active: false, hard: false, listed: false, fullscreen: false, exe: '' };
    this.lastHold = null;
    this.fakeAttention = null;  // development and tests only
    this.blackoutDev = null;    // development and tests only
    this.hotkeysOn = [];        // accelerators registered right now
    this.heldChimes = new Set();
    this.owedBreaks = new Set();
    this.gameOffSince = 0;
    this.lastEvent = null;      // last notable thing, for tests
    this.prayer = new PrayerDesk(userDir);
  }

  schedSettings() {
    return { ...this.settings.scheduler, stayAtMax: this.settings.behaviour.stayAtMax, water: this.settings.water };
  }

  load() {
    const s = readJsonSafe(this.settingsFile);
    if (s.corrupt) this.notices.push('Your settings file was damaged. It was backed up and replaced with defaults.');
    this.settings = sanitizeSettings(s.data);
    // a list saved by an older version gains the newer built-in reminders (switched off)
    const saved = s.data && Array.isArray(s.data.reminders) ? s.data.reminders.length : null;
    const upgraded = saved !== null && saved !== this.settings.reminders.length;
    if (!this.characters.has(this.settings.character.activeId)) this.settings.character.activeId = 'pip';
    const st = readJsonSafe(this.stateFile);
    if (st.corrupt) this.notices.push('Your progress file was damaged. It was backed up and a fresh one was started.');
    this.scheduler = new Scheduler({
      reminders: this.settings.reminders, settings: this.schedSettings(), state: st.data, now: Date.now()
    });
    this.prayer.load();
    const older = !!s.data && s.data.schemaVersion !== SETTINGS_VERSION;
    if (!s.existed || upgraded || older) this.saveSettings();
  }

  start() {
    powerMonitor.on('lock-screen', () => { this.locked = true; });
    powerMonitor.on('unlock-screen', () => { this.locked = false; });
    powerMonitor.on('suspend', () => { this.locked = true; });
    powerMonitor.on('resume', () => { this.locked = false; });
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  /** Quit: whatever is on screen goes at once; an unanswered reminder stays due for next time. */
  stop() {
    clearInterval(this.timer);
    clearInterval(this.pollTimer);
    clearTimeout(this.watchdog);
    this.releaseHotkeys();
    const v = this.visit;
    if (v) {
      if (v.breaking) this.cutBreakShort(v);
      this.overlay.send('visit:cancel', { reason: 'quit' });
      this.scheduler.visitEnded({ now: Date.now(), hold: true });
      this.visit = null;
    }
    if (this.blackout) this.blackout.cancel('quit');
    this.saveState();
  }

  saveSettings() { writeJsonAtomic(this.settingsFile, this.settings); }
  saveState() {
    try { writeJsonAtomic(this.stateFile, this.scheduler.getState()); this.lastSave = Date.now(); }
    catch (err) { console.error('[engine] could not save state', err); }
  }

  // ---- what is in front of the user -------------------------------------------------------

  attention() {
    // Our own dim windows cover the screen during a break; they are not a game.
    if (this.blackout && this.blackout.active) return emptyAttention();
    if (this.fakeAttention) return { ...emptyAttention(), ...this.fakeAttention };
    return queryAttention();
  }

  /** A game is active when the foreground program is on the user's list or a fullscreen app is in front. */
  gameState(att) {
    const g = this.settings.game;
    const exe = String(att.exe || '').toLowerCase();
    const listed = !!exe && g.apps.includes(exe);
    const hard = !!(att.exclusive || att.presentation);   // never show any window
    const active = hard || !!att.fullscreen || listed;
    return { active, hard, listed, fullscreen: !!att.fullscreen || hard, exe };
  }

  /** How a visit may be on screen right now: 'full', 'compact' (corner view) or 'hidden'. */
  wantedPresentation(game) {
    if (!game.active) return 'full';
    if (game.hard) return 'hidden';
    return this.settings.game.mode === 'small' ? 'compact' : 'hidden';
  }

  observe() {
    const att = this.attention();
    const game = this.gameState(att);
    if (this.lastGame.active && !game.active) this.gameOffSince = Date.now();
    this.lastAttention = att;
    this.lastGame = game;
    return { att, game };
  }

  tick() {
    const now = Date.now();
    let idleMs = 0;
    try { idleMs = powerMonitor.getSystemIdleTime() * 1000; } catch { idleMs = 0; }
    const { att, game } = this.observe();
    // During a game the scheduler is only let through when the compact view may show.
    const blocked = game.active && this.wantedPresentation(game) !== 'compact';
    const locked = this.locked || att.away;
    const praying = this.tickPrayer({ now, idleMs, locked, game });   // the other reminders stay due and wait
    const res = this.scheduler.tick({ now, idleMs, locked, blocked: blocked || praying });
    this.lastHold = praying && res.hold === 'fullscreen' && !blocked ? 'gap' : res.hold;
    if (praying) return;
    if (res.show) {
      this.beginVisit(res.show, game);
    } else {
      if (res.hold === 'fullscreen' && res.held) this.heldChime(res.held, game);
      if (!game.active) {
        this.heldChimes.clear();
        if (res.hold === null || res.hold === 'gap') this.deliverOwedBreak(game);
      }
    }
    if (now - this.lastSave > 60000) this.saveState();
  }

  // ---- prayer -----------------------------------------------------------------------------
  // Beside the scheduler, never through it: no levels, points or streaks, and no second call once it was answered.

  /** Shows a prayer reminder when one is due right now. True while the other reminders should wait. */
  tickPrayer({ now, idleMs, locked, game }) {
    if (this.visit && this.visit.prayer) return true;
    const holding = now < this.prayer.holdUntil;
    const st = this.scheduler.getState();
    if (locked || st.dnd || (st.pausedUntil != null && now < st.pausedUntil)) return holding;
    if (idleMs >= this.settings.scheduler.awayAfterMin * 60000 || (this.blackout && this.blackout.active)) return holding;
    const plan = this.prayer.due(this.settings.prayer, now);
    if (!plan) return holding;
    if (this.wantedPresentation(game) === 'hidden') { this.prayerChime(plan, game); return holding; }
    const v = this.visit;
    if (v) {
      if (!v.stay || v.answered || v.breaking) return holding;       // a moment later, when it has left
      this.forceEnd(v.seq, 'prayer', { hold: true });                // one that stays until Yes makes room and is still due
    }
    this.beginPrayer(plan, game);
    return true;
  }

  beginPrayer(plan, game) {
    const card = prayerCard(plan, Date.now());
    this.beginVisit({ reminderId: 'prayer', level: 0,
      reminder: { id: 'prayer', type: 'prayer', title: card.title, message: card.sub, icon: 'clock', breakSec: 0, activity: 'none' } }, game, { prayer: plan });
  }

  /** A game that allows sound but no window: one soft chime for this prayer. */
  prayerChime(plan, game) {
    const g = this.settings.game;
    if (!this.settings.prayer.chime || !(g.mode === 'sound' || (g.mode === 'small' && game.hard && g.chime))) return;
    if (this.heldChimes.has(plan.key)) return;
    this.heldChimes.add(plan.key);
    this.playSound('chime');
  }

  answerPrayer(v, kind) {
    const k = { yes: 'going', no: 'no', snooze: 'later', already: 'already' }[kind] || 'no';
    this.prayer.answer(v.prayer, k, Date.now());
    v.answered = true;
    this.releaseHotkeys();
    this.armWatchdog();
    this.onStatus();
    return { kind, level: 0 };
  }

  // ---- sound without a visit --------------------------------------------------------------

  /** The overlay page owns audio. Its window is created hidden if need be and is never shown here. */
  playSound(name, activity = null) {
    if (!this.settings.sound.enabled) return false;
    this.overlay.ensureHidden()
      .then((ok) => { if (ok) this.overlay.send('sound:play', { name, activity, volume: this.settings.sound.volume }); })
      .catch((err) => console.error('[engine] sound', err));
    this.lastEvent = { type: 'sound', name, at: Date.now() };
    return true;
  }

  /** One soft chime per held reminder: 'sound' mode always, 'small' mode when no window may be shown. */
  heldChime(reminderId, game) {
    const g = this.settings.game;
    const wants = g.mode === 'sound' || (g.mode === 'small' && game.hard && g.chime);
    if (!wants) return;
    const e = this.scheduler.getState().reminders[reminderId];
    const key = `${reminderId}:${e ? e.nextDue : ''}`;
    if (this.heldChimes.has(key)) return;
    this.heldChimes.add(key);
    const act = activityFor(this.settings.reminders.find((r) => r.id === reminderId));
    this.playSound('chime', act && act.id);
  }

  // ---- global hotkeys: registered only while a compact visit waits for an answer -------------

  registerHotkeys(v) {
    this.releaseHotkeys();
    const kinds = v.stay ? ['yes', 'no'] : ['yes', 'no', 'snooze'];
    const out = {};
    const failed = [];
    for (const kind of kinds) {
      const accel = this.settings.game.hotkeys[kind];
      let ok = false;
      try { ok = globalShortcut.register(accel, () => this.hotkey(kind)); } catch { ok = false; }
      if (ok) { this.hotkeysOn.push(accel); out[kind] = hotkeyLabel(accel, isMac); }
      else { out[kind] = null; failed.push(kind); }      // taken by another program
    }
    if (failed.length) out.failed = failed;
    return out;
  }

  releaseHotkeys() {
    for (const accel of this.hotkeysOn) {
      try { globalShortcut.unregister(accel); } catch { /* already gone */ }
    }
    this.hotkeysOn = [];
  }

  /** A hotkey was pressed (the real key and the test command both land here). */
  hotkey(kind) {
    const v = this.visit;
    if (!v || !v.compact || v.answered || v.breaking || v.present !== 'compact') return false;
    if (v.stay && kind === 'snooze') return false;
    this.lastEvent = { type: 'hotkey', kind, at: Date.now() };
    this.overlay.send('visit:hotkey', { kind, visitId: v.visitId });
    return true;
  }

  // ---- visits ----------------------------------------------------------------------------

  overlayConfig() {
    const s = this.settings;
    const reduced = s.behaviour.reducedMotion === 'on' ||
      (s.behaviour.reducedMotion === 'auto' && nativeTheme.prefersReducedTransparency === true && false);
    return {
      side: s.appearance.side,
      scale: SIZES[s.appearance.size] || 1,
      theme: s.appearance.theme === 'auto' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : s.appearance.theme,
      sound: { ...s.sound },
      reducedMotion: s.behaviour.reducedMotion,   // 'auto' is resolved in the renderer with the media query
      reducedForced: reduced,
      snoozeMin: s.behaviour.snoozeMin,
      followCursor: s.behaviour.followCursor,
      noAnswerSec: s.scheduler.noAnswerSec,
      stayAtMax: s.behaviour.stayAtMax,
      maxLevel: MAX_LEVEL,
      character: this.characters.descriptor(s.character.activeId)
    };
  }

  beginVisit(show, game, opts = {}) {
    const v = {
      seq: ++this.visitSeq, visitId: 0, reminderId: show.reminderId, show,
      answered: false, stay: !!show.stay, present: null, compact: false,
      owed: !!opts.owed, prayer: opts.prayer || null, breaking: false, startedAt: Date.now()
    };
    this.visit = v;
    if (!v.owed) this.owedBreaks.delete(v.reminderId);    // this visit brings its own break
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.pollVisit(), VISIT_POLL_MS);
    this.onStatus();
    return this.present(this.wantedPresentation(game), game, false);
  }

  /** Puts the current visit on screen in the given shape (or hides it). */
  async present(mode, game, resumed) {
    const v = this.visit;
    if (!v) return;
    const visitId = ++this.presentSeq;
    v.visitId = visitId;
    v.present = mode;
    v.compact = mode === 'compact';
    this.releaseHotkeys();
    if (mode === 'hidden') {
      // Only a staying character waits out of sight; it comes back when the game is over.
      clearTimeout(this.watchdog);
      this.overlay.hide();
      this.heldChime(v.reminderId, game);
      return;
    }
    this.armWatchdog();
    try {
      await this.overlay.ensure();
      if (this.visit !== v || v.visitId !== visitId) return;      // ended or switched while the page loaded
      const st = this.scheduler.status(Date.now());
      const g = this.settings.game;
      const r = v.show.reminder;
      const item = st.items.find((i) => i.id === r.id);
      const view = v.compact ? { compact: true, corner: g.corner, fullscreen: game.fullscreen } : null;
      const bounds = this.overlay.computeBounds(view);
      const ps = this.settings.prayer;
      // the small game view has no room for a whole hadith, and it is never shortened
      if (v.prayer && !v.compact && ps.showHadith && !v.hadith) v.hadith = this.prayer.nextHadith();
      const config = this.overlayConfig();
      config.scale *= bounds.fit;                                  // the character fits the window it gets (0.55 in the corner view)
      if (v.compact) config.side = bounds.side;
      const payload = {
        visitId,
        // activity: which animation acts it out (an id from shared/activities.js, 'none', or absent for automatic)
        reminder: { id: r.id, title: r.title, message: r.message, icon: r.icon, breakSec: breakSeconds(r), type: r.type,
          intervalMin: r.intervalMin, times: r.times || [], activity: r.activity },
        level: item ? item.refusals : (v.show.level || 0),
        maxLevel: item ? item.maxLevel : MAX_LEVEL,
        gentle: item ? item.gentle : !!v.show.gentle,    // medicine, vitamins, eye drops: gentle wording and "last confirmed"; same ladder
        lastYesAt: item ? item.lastYesAt : (v.show.lastYesAt || null),   // ms of the last Yes to this reminder, or null
        stay: v.stay,
        forced: !!v.show.forced,
        resumed: !!resumed,            // the same visit, put up again after a game started or ended
        water: activityFor(r)?.id === 'water' ? st.water : null,      // today's glasses, see shared/water.js
        prayer: v.prayer ? { hadith: v.compact ? null : v.hadith || null, chime: ps.chime, card: ps.style === 'card' } : null,
        breakOwed: v.owed,             // only here to deliver a break promised during a game
        progress: { points: st.points, streak: st.streak, bestStreak: st.bestStreak, totalYes: st.totalYes,
          combo: st.combo, bestCombo: st.bestCombo, nextMilestone: st.nextMilestone },
        game: v.compact
          ? { compact: true, corner: g.corner, hotkeys: this.registerHotkeys(v), chime: g.chime, retryMin: g.retryMin }
          : null,
        rest: { blackout: !v.compact && this.settings.rest.blackout && dimsScreen(v.show.reminder), tips: this.settings.rest.tips },
        config
      };
      const shown = await this.overlay.show(payload, view);
      if (!shown) this.forceEnd(v.seq, 'overlay-unavailable');
    } catch (err) {
      console.error('[engine] could not show the visit', err);
      this.forceEnd(v.seq, 'overlay-error');
    }
  }

  /** Whatever happens in the page, a visit ends. A staying character has no time limit until it hears Yes. */
  armWatchdog(extraSec = 0) {
    clearTimeout(this.watchdog);
    const v = this.visit;
    if (!v) return;
    if (v.stay && !v.answered) return;
    const breakSec = breakSeconds(v.show.reminder);
    const wait = v.prayer ? Math.max(120, this.settings.scheduler.noAnswerSec) : this.settings.scheduler.noAnswerSec;
    const sec = v.answered
      ? AFTER_ANSWER_SEC + breakSec + extraSec
      : wait + breakSec + AFTER_ANSWER_SEC + extraSec;
    const seq = v.seq;
    this.watchdog = setTimeout(() => this.forceEnd(seq, 'watchdog'), sec * 1000);
  }

  /** Once a second while a visit exists: did a game start or end, and is a staying character still alive. */
  pollVisit() {
    const v = this.visit;
    if (!v) { clearInterval(this.pollTimer); this.pollTimer = null; return; }
    if (v.breaking) return;
    const { game } = this.observe();
    if (v.prayer && !v.answered && Date.now() > v.prayer.deadline) { this.forceEnd(v.seq, 'prayer-over'); return; }
    this.syncPresentation(game);
    if (this.visit === v && v.stay && !v.answered && v.present !== 'hidden' && !v.switching &&
        this.overlay.visible && Date.now() - this.overlay.lastBeat > STAY_BEAT_LIMIT_MS) {
      console.warn('[engine] the staying character stopped responding; removing it');
      this.overlay.destroy();
      this.overlayCrashed('unresponsive');
    }
  }

  syncPresentation(game) {
    const v = this.visit;
    if (!v || v.breaking || v.switching || v.present === null) return;
    if (v.answered) {
      // the reaction is playing; it only has to go when no window may be shown at all
      if (game.hard) this.forceEnd(v.seq, 'game');
      return;
    }
    const want = this.wantedPresentation(game);
    if (want === v.present) { v.wantMode = null; return; }
    // Exclusive fullscreen: the window goes at once. Anything else must hold for two polls in a row,
    // so a quick alt-tab does not make the character jump around.
    const urgent = want === 'hidden' && game.hard;
    if (!urgent) {
      if (v.wantMode !== want) { v.wantMode = want; v.wantCount = 1; return; }
      v.wantCount += 1;
      if (v.wantCount < 2) return;
    }
    v.wantMode = null;
    this.switchPresentation(want, game);
  }

  switchPresentation(want, game) {
    const v = this.visit;
    if (!v) return;
    if (want === 'hidden' && !v.stay) {
      // An ordinary visit cannot wait on screen: it goes back to being due and returns after the game.
      this.forceEnd(v.seq, 'game', { hold: true });
      return;
    }
    this.lastEvent = { type: 'switch', from: v.present, to: want, at: Date.now() };
    this.overlay.send('visit:cancel', { reason: 'game' });
    v.ignoreDoneUntil = Date.now() + 1500;                 // a "done" for the view just taken down is not the visit ending
    if (want === 'hidden') { this.present('hidden', game, true); return; }
    this.releaseHotkeys();
    v.switching = true;
    setTimeout(() => {
      v.switching = false;
      if (this.visit !== v || v.answered || v.breaking) return;
      const now = this.observe().game;
      const mode = this.wantedPresentation(now);
      if (mode === 'hidden' && !v.stay) { this.forceEnd(v.seq, 'game', { hold: true }); return; }
      this.present(mode, now, true);
    }, SWITCH_GAP_MS);
  }

  /** Called by the renderer when the user chooses, or when nobody answered. */
  answer(kind, extra) {
    const v = this.visit;
    if (!v || v.answered || v.breaking) return null;
    if (v.prayer) return this.answerPrayer(v, kind);
    if (!['yes', 'no', 'snooze', 'dismiss', 'timeout', 'gameTimeout'].includes(kind)) return null;
    const x = extra && typeof extra === 'object' ? extra : {};
    const now = Date.now();
    let res;
    if (v.owed) {
      // This visit only delivers a break that was already earned: whatever is chosen, nothing changes.
      res = this.scheduler.answer('done', { now });
    } else if (kind === 'gameTimeout') {
      // nobody answered the compact view: come back quietly (a staying character never times out)
      res = this.scheduler.answer('defer', { now, retryMin: this.settings.game.retryMin });
    } else {
      const snoozeMin = [5, 10, 15].includes(Number(x.snoozeMin)) ? Number(x.snoozeMin) : this.settings.behaviour.snoozeMin;
      const rewardFactor = Number(x.rewardFactor) > 0 && Number(x.rewardFactor) < 1 ? Math.max(0.5, Number(x.rewardFactor)) : 1;
      res = this.scheduler.answer(kind, { now, snoozeMin, rewardFactor, stay: this.settings.behaviour.stayAtMax });
    }
    if (!res) return null;
    if (res.stay) {
      // Level 6 and staying: the visit goes on, and only Yes and No mean anything from here.
      v.stay = true;
      clearTimeout(this.watchdog);
      if (v.compact && v.present === 'compact') this.registerHotkeys(v);
    } else {
      v.answered = true;
      v.stay = false;
      this.releaseHotkeys();
      this.armWatchdog();
      // Yes during a game on a reminder with a timed break: the break is owed for after the game.
      if (kind === 'yes' && !v.owed && x.breakLater === true && v.compact && (v.show.reminder.breakSec || 0) > 0) {
        this.owedBreaks.add(v.reminderId);
      }
    }
    this.saveState();
    this.onStatus();
    return res;
  }

  /** When no game is active and nothing else is showing, a break promised during a game is offered once. */
  deliverOwedBreak(game) {
    if (!this.owedBreaks.size || this.visit || (this.blackout && this.blackout.active)) return false;
    if (Date.now() - this.gameOffSince < OWED_BREAK_DELAY_MS) return false;
    const id = this.owedBreaks.values().next().value;
    this.owedBreaks.delete(id);
    const def = this.settings.reminders.find((r) => r.id === id && r.enabled && r.breakSec > 0);
    if (!def) return false;
    const show = this.scheduler.triggerNow(id, { now: Date.now() });
    if (!show) return false;
    this.beginVisit(show, game, { owed: true });
    return true;
  }

  /**
   * Timed break with the screen dimmed (overlay preload: takeBreak()).
   * The scheduler is answered only when the break is over: full reward when it ran to the end,
   * half when it was skipped or could not run.
   */
  async takeBreak() {
    const v = this.visit;
    if (!v || v.answered || v.breaking) return null;
    if (v.prayer) return { unavailable: 'none' };
    const def = v.show.reminder;
    const seconds = breakSeconds(def);
    if (seconds <= 0) return { unavailable: 'none' };
    if (!this.blackout || !this.settings.rest.blackout || !dimsScreen(def)) return { unavailable: 'off' };
    if (v.compact || this.observe().game.active) return { unavailable: 'game' };   // never black out a game
    v.breaking = true;
    clearTimeout(this.watchdog);                                                   // the blackout has its own
    this.releaseHotkeys();
    const copy = breakCopy(def.icon, seconds);
    const guide = guideFor(def);
    const b = this.overlay.bounds;
    let out;
    try {
      out = await this.blackout.run({
        seconds, icon: def.icon, title: guide.title, text: copy.text, done: guide.done, guide,
        tip: this.settings.rest.tips ? restTip(def.icon) : '',
        sound: { ...this.settings.sound },
        ui: REST_UI,
        reducedMotion: this.settings.behaviour.reducedMotion,
        character: this.characters.descriptor(this.settings.character.activeId),
        near: b ? { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } : null
      }, this.blackoutDev || {});
    } catch (err) {
      console.error('[engine] break failed', err);
      out = { completed: false, skipped: true, reason: 'failed' };
    }
    if (this.visit !== v) {
      // ended from outside meanwhile (Pause, Do Not Disturb, quit): already counted as a break cut short
      return { completed: false, skipped: true, result: v.cutResult || null, reason: 'forced' };
    }
    v.breaking = false;
    const result = this.scheduler.answer(v.owed ? 'done' : 'yes', { now: Date.now(), rewardFactor: out.completed ? 1 : 0.5 });
    v.answered = true;
    v.stay = false;
    this.saveState();
    this.onStatus();
    if (v.overlayGone) this.endVisit();        // nobody is left to play the reward
    else this.armWatchdog();
    return { completed: out.completed, skipped: !out.completed, result, reason: out.reason };
  }

  /** A running break is being ended from outside: it counts as a Yes that was cut short. */
  cutBreakShort(v) {
    v.breaking = false;
    v.cutResult = this.scheduler.answer(v.owed ? 'done' : 'yes', { now: Date.now(), rewardFactor: 0.5 });
    if (v.cutResult) v.answered = true;
    if (this.blackout) this.blackout.cancel('forced');
  }

  /** The renderer finished its exit animation. */
  visitDone() {
    const v = this.visit;
    if (!v) { this.overlay.hide(); return; }
    if (v.breaking) return;                                         // the break runs in this process
    if (v.stay && !v.answered) return;                              // it stays until Yes; only this process ends it early
    if (!v.answered && v.ignoreDoneUntil && Date.now() < v.ignoreDoneUntil) return;   // belongs to a view just taken down
    this.endVisit();
  }

  /**
   * @param {{ hold?: boolean }} [opts] hold: an unanswered reminder stays due as it was (game, Pause, quit)
   */
  endVisit(opts = {}) {
    clearTimeout(this.watchdog);
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.releaseHotkeys();
    // Unanswered and not held: the scheduler treats it as a timeout. A staying visit keeps level 6 and stays due.
    this.scheduler.visitEnded({ now: Date.now(), hold: !!opts.hold });
    const v = this.visit;
    // a prayer card that broke down is tried again later, not over and over
    if (v && v.prayer && !v.answered && !opts.hold) this.prayer.answer(v.prayer, 'later', Date.now());
    this.visit = null;
    this.overlay.hide();
    this.saveState();
    this.onStatus();
  }

  forceEnd(seq, reason, opts = {}) {
    const v = this.visit;
    if (!v || v.seq !== seq) return;
    console.warn('[engine] visit ended by', reason);
    this.lastEvent = { type: 'forced', reason, at: Date.now() };
    if (v.breaking) this.cutBreakShort(v);
    this.overlay.send('visit:cancel', { reason });
    this.endVisit(opts);
  }

  /** Pause, Do Not Disturb: the character leaves the screen at once, whatever it was doing. */
  clearScreen(reason) {
    if (this.visit) this.forceEnd(this.visit.seq, reason, { hold: true });
    else if (this.blackout && this.blackout.active) this.blackout.cancel(reason);
  }

  overlayCrashed(reason) {
    const v = this.visit;
    if (!v) return;
    console.warn('[engine] overlay crashed during a visit:', reason);
    if (v.breaking) { v.overlayGone = true; return; }     // let the break finish; it is answered there
    this.endVisit();
  }

  testReminder(id) {
    if (this.visit) return { ok: false, reason: 'busy' };
    const { game } = this.observe();
    if (this.wantedPresentation(game) === 'hidden') return { ok: false, reason: 'game' };
    const show = this.scheduler.triggerNow(id || null, { now: Date.now() });
    if (!show) return { ok: false, reason: 'none' };
    this.beginVisit(show, game);
    return { ok: true, reminderId: show.reminderId };
  }

  // ---- settings -------------------------------------------------------------------------

  applySettings(patch) {
    const merged = sanitizeSettings({ ...this.settings, ...patch, reminders: this.settings.reminders, firstRunDone: true });
    if (!this.characters.has(merged.character.activeId)) merged.character.activeId = 'pip';
    // Timings that cannot work with the reminders are refused here too, whatever the page sent.
    const was = this.settings.scheduler;
    const asked = patch && patch.scheduler ? { ...merged.scheduler, ...patch.scheduler } : merged.scheduler;
    const { errors } = checkTiming(asked, merged.reminders);
    const clash = tooFrequent(merged.scheduler, merged.reminders).length > 0;
    const improves = clash && slotMinutes(merged.scheduler) <= slotMinutes(was);     // stepping out of an old clash is fine
    this.timingRejected = Object.keys(errors).length && !improves ? errors : null;
    if (this.timingRejected) for (const key of Object.keys(TIMING_LIMITS)) merged.scheduler[key] = was[key];
    const interval = (list) => list.find((r) => r.id === 'water')?.intervalMin;
    if (JSON.stringify(merged.prayer) !== JSON.stringify(this.settings.prayer)) {
      this.prayer.quietUntil = Date.now() + PRAYER_QUIET_MS;
      if (!merged.prayer.enabled && this.visit && this.visit.prayer) this.forceEnd(this.visit.seq, 'prayer-off');
    }
    const respread = interval(this.settings.reminders) !== interval(merged.reminders);
    this.settings = merged;
    this.scheduler.setSettings(this.schedSettings(), { now: Date.now() });
    if (respread) this.scheduler.setReminders(merged.reminders, { now: Date.now() });
    this.saveSettings();
    this.overlay.send('overlay:config', this.overlayConfig());
    this.onStatus();
    return this.settings;
  }

  /** A list with a reminder that newly repeats faster than one can be answered is refused: { error, ids }. */
  applyReminders(list) {
    const reminders = sanitizeReminders(list);
    const before = new Map(this.settings.reminders.map((r) => [r.id, r]));
    const bad = tooFrequent(this.settings.scheduler, reminders).filter((r) => {
      const o = before.get(r.id);
      return !(o && o.enabled && o.type === 'interval' && o.intervalMin <= r.intervalMin);
    });
    if (bad.length) return { error: intervalMessage(this.settings.scheduler), ids: bad.map((r) => r.id) };
    // a water rhythm picked by hand is kept from now on, whatever the goal
    const wasWater = before.get('water'); const water = reminders.find((r) => r.id === 'water');
    if (wasWater && water && (wasWater.type !== water.type || wasWater.intervalMin !== water.intervalMin)) this.settings.water.spread = false;
    this.settings.reminders = reminders;
    const v = this.visit;
    if (v && v.breaking && !reminders.some((r) => r.id === v.reminderId && r.enabled)) this.cutBreakShort(v);
    const res = this.scheduler.setReminders(reminders, { now: Date.now() });
    if (res && res.activeCancelled && this.visit) {
      this.overlay.send('visit:cancel', { reason: 'removed' });
      this.endVisit();
    } else if (v && this.visit === v && v.stay && !v.answered && !this.scheduler.status(Date.now()).activeStay) {
      // it was staying at the top level and no longer is (its level or the setting changed under it):
      // it leaves now and comes back as an ordinary visit
      this.forceEnd(v.seq, 'changed', { hold: true });
    }
    for (const id of [...this.owedBreaks]) {
      if (!reminders.some((r) => r.id === id && r.enabled)) this.owedBreaks.delete(id);
    }
    this.saveSettings();
    this.saveState();
    this.onStatus();
    return reminders;
  }

  resetReminders(defaults) {
    const list = spreadWater(defaults, { ...this.settings.water, spread: true });
    const out = this.applyReminders(list);
    if (Array.isArray(out)) { this.settings.water.spread = true; this.saveSettings(); }
    return out;
  }

  setActiveCharacter(id) {
    if (!this.characters.has(id)) return false;
    this.settings.character.activeId = id;
    this.characters.lastError = null;
    this.saveSettings();
    this.overlay.send('overlay:config', this.overlayConfig());
    this.onStatus();
    return true;
  }

  pause(minutes) {
    let until = null;
    if (minutes === 'tomorrow') {
      const d = new Date(); d.setHours(24, 0, 0, 0); d.setHours(6);
      until = d.getTime();
    } else if (Number(minutes) > 0) until = Date.now() + Number(minutes) * 60000;
    this.scheduler.pause(until);
    if (until != null) this.clearScreen('paused');
    this.saveState();
    this.onStatus();
  }

  setDnd(flag) {
    this.scheduler.setDnd(!!flag);
    if (flag) this.clearScreen('dnd');
    this.saveState();
    this.onStatus();
  }

  /** Counts a glass of water (or takes the last one back) from Settings or the tray. */
  addWater(count) {
    const res = this.scheduler.addWater(Number(count) < 0 ? -1 : 1, Date.now());
    const v = this.visit;
    // whoever is on screen asking for water has its answer: the goal is reached
    if (res && res.reached && v && !v.answered && activityFor(v.show.reminder)?.id === 'water') this.forceEnd(v.seq, 'water-goal', { hold: true });
    this.saveState();
    this.onStatus();
    return res;
  }

  /** "Remind me again in two hours", for sunscreen outdoors. Only the visit on screen can ask for it. */
  followUp() {
    const v = this.visit;
    const guide = v && guideFor(v.show.reminder);
    if (!v || !v.answered || !guide || !guide.followUpMin) return false;
    const ok = this.scheduler.followUp(v.reminderId, guide.followUpMin, Date.now());
    if (ok) { this.saveState(); this.onStatus(); }
    return ok;
  }

  /** Puts a reminder on an anger level (development and screenshots). */
  setLevel(id, level) {
    const ok = this.scheduler.setLevel(id, level);
    if (ok) { this.saveState(); this.onStatus(); }
    return ok;
  }

  resetProgress() {
    const st = this.scheduler.getState();
    this.scheduler = new Scheduler({
      reminders: this.settings.reminders, settings: this.schedSettings(),
      state: { ...st, points: 0, streak: 0, bestStreak: 0, totalYes: 0, lastYesDay: null, history: {},
        combo: 0, bestCombo: 0, badges: [] },
      now: Date.now()
    });
    this.saveState();
    this.onStatus();
  }

  status() {
    const now = Date.now();
    const st = this.scheduler.status(now);
    const state = this.scheduler.getState();
    const v = this.visit;
    return {
      now,
      ...st,
      history: state.history || {},
      hold: this.lastHold,
      visiting: !!v,
      visit: v ? { reminderId: v.reminderId, stay: v.stay, compact: v.compact, present: v.present, answered: v.answered,
        breaking: v.breaking, owed: v.owed } : null,
      game: { ...this.lastGame },
      owedBreaks: [...this.owedBreaks],
      resting: !!(this.blackout && this.blackout.active),
      characterError: this.characters.lastError,
      notices: this.notices
    };
  }
}
