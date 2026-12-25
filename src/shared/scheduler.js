// Reminder Buddy scheduler.
//
// Pure logic: no timers, no Electron, and it never reads the clock itself. The
// only imports are the activity catalog and the water sums, plain data and pure functions. Every method
// receives the current time as epoch milliseconds, so the whole thing can be
// driven by tests. Local calendar maths (fixed-time reminders, day keys for the
// streak) goes through `new Date(ms)` getters.
//
// Nothing here knows about windows or the desktop: a phone could run the same
// reminders and state from this file and defaults.js alone.
import { ACTIVITY_IDS, getActivity, activityFor } from './activities.js';
import { waterStatus, sanitizeWaterLog, inWaterWindow, nextWaterStart } from './water.js';

export const SCHEMA_VERSION = 1;

const MIN = 60000;
const MAX_SNOOZE_MIN = 60;
const DEFAULT_SNOOZE_MIN = 10;
/** Anger ladder: every No raises the level by one, up to this cap. */
export const MAX_LEVEL = 6;
const MAX_REFUSALS = MAX_LEVEL;
// Gentle reminders (medicine, vitamins, eye drops) differ in wording, in running on set times only and in
// showing when they were last confirmed. They climb the same six-level ladder as every other reminder.
/** Reward ladder: runs of Yes answers that earn a badge and bonus points. */
export const MILESTONES = [3, 5, 10, 25];
export const MILESTONE_BONUS = { 3: 15, 5: 25, 10: 50, 25: 100 };
const DEFAULT_RETRY_MIN = 10;
const BACKWARD_TOLERANCE_MS = 60000; // small clock corrections are ignored
const AHEAD_SLACK_MS = 60000;
const HISTORY_DAYS = 60;

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export function defaultReminders() {
  return [
    {
      id: 'eyes',
      title: 'Rest your eyes',
      message: 'Sit back and look at something far away for 20 seconds.',
      icon: 'eye',
      enabled: true,
      type: 'interval',
      intervalMin: 20,
      times: [],
      awayPolicy: 'reset',
      lateSkipMin: 0,
      breakSec: 20,
      builtin: true,
      activity: 'eyes',
    },
    {
      id: 'water',
      title: 'Drink some water',
      message: 'Your glass is feeling ignored. Take a few sips.',
      icon: 'water',
      enabled: true,
      type: 'interval',
      intervalMin: 100,          // eight glasses between 08:00 and 21:00, see water.js
      times: [],
      awayPolicy: 'keep',
      lateSkipMin: 0,
      breakSec: 0,
      builtin: true,
      activity: 'water',
    },
    {
      id: 'stretch',
      title: 'Stretch a little',
      message: 'Stand up and stretch with me for one minute.',
      icon: 'stretch',
      enabled: true,
      type: 'interval',
      intervalMin: 50,
      times: [],
      awayPolicy: 'reset',
      lateSkipMin: 0,
      breakSec: 60,
      builtin: true,
      activity: 'stretch',
    },
    {
      id: 'face',
      title: 'Wash your face',
      message: 'A splash of lukewarm water makes a fresh start.',
      icon: 'face',
      enabled: true,
      type: 'interval',
      intervalMin: 180,
      times: [],
      awayPolicy: 'keep',
      lateSkipMin: 0,
      breakSec: 0,
      builtin: true,
      activity: 'washface',
    },
    {
      id: 'meals',
      title: 'Time to eat',
      message: 'Step away from the screen and enjoy a proper meal.',
      icon: 'meal',
      enabled: true,
      type: 'fixed',
      intervalMin: 0,
      times: ['08:30', '13:00', '20:00'],
      awayPolicy: 'keep',
      lateSkipMin: 60,
      breakSec: 0,
      builtin: true,
      activity: 'meal',
    },
  ];
}

/**
 * More built-in reminders, one per predefined activity. All of them start
 * switched off, so a fresh install asks about five things and no more. Medicine,
 * vitamins and eye drops come without any time: the user sets their own.
 * [id (also the activity), schedule, away policy]
 */
const EXTRA_BREAKS = { brush: 120, hands: 50, breathe: 60, walk: 180 };       // the guided ones, in seconds
const EXTRA_REMINDERS = [
  ['brush', ['08:00', '22:00'], 'keep'],
  ['lotion', ['21:30'], 'keep'],
  ['sunscreen', ['08:30'], 'keep'],
  ['breakfast', ['08:30'], 'keep'],
  ['lunch', ['13:00'], 'keep'],
  ['dinner', ['20:00'], 'keep'],
  ['walk', 120, 'reset'],
  ['breathe', 180, 'reset'],
  ['hands', 180, 'keep'],
  ['sleep', ['22:30'], 'keep'],
  ['posture', 45, 'reset'],
  ['medicine', [], 'keep'],
  ['vitamins', [], 'keep'],
  ['eyedrops', [], 'keep'],
];

/**
 * @param {(name: string) => string} [iconFor] maps an activity icon to one the app can draw
 */
export function extraReminders(iconFor = (name) => name) {
  const out = [];
  for (const [id, schedule, awayPolicy] of EXTRA_REMINDERS) {
    const a = getActivity(id);
    if (!a) continue;                       // the catalog no longer has it
    const fixed = Array.isArray(schedule);
    out.push({
      id,
      title: a.title,
      message: a.message,
      icon: iconFor(a.icon),
      enabled: false,
      type: fixed ? 'fixed' : 'interval',
      intervalMin: fixed ? 0 : schedule,
      times: fixed ? [...schedule] : [],
      awayPolicy,
      lateSkipMin: fixed ? (a.gentle ? 120 : 60) : 0,
      breakSec: EXTRA_BREAKS[id] || 0,
      builtin: true,
      activity: id,
    });
  }
  return out;
}

/** Every built-in reminder: the five that are on by default, then the ones that start off. */
export function builtinReminders(iconFor) {
  return [...defaultReminders(), ...extraReminders(iconFor)];
}

// ---------------------------------------------------------------------------
// Activities on reminders
// ---------------------------------------------------------------------------

/** A reminder's own `activity` choice when it is a known one ('none' included), else undefined (automatic). */
export function cleanActivity(value) {
  return typeof value === 'string' && (value === 'none' || ACTIVITY_IDS.includes(value)) ? value : undefined;
}

/** Medicine, vitamins, eye drops: by the reminder's own choice or, when it has none, by its icon. */
export function isGentleReminder(r) {
  const a = activityFor(r);
  return !!(a && a.gentle);
}

/**
 * A reminder that was explicitly given a gentle activity works on set times only:
 * without at least one time it cannot be switched on. (A reminder that merely has
 * the pill icon keeps whatever schedule the user gave it.)
 */
export function needsTimes(r) {
  const a = r && typeof r.activity === 'string' ? getActivity(r.activity) : null;
  return !!(a && a.gentle);
}

export function defaultSchedulerSettings() {
  return {
    minGapMin: 3,
    awayAfterMin: 5,
    askAgainMin: 10,
    timeoutAgainMin: 10,
    noAnswerSec: 120,
    pointsPerYes: 10,
    activeHours: { enabled: false, start: '08:00', end: '22:00' },
  };
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function num(v, fallback, min, max) {
  if (!isNum(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function count(v) {
  return isNum(v) && v > 0 ? Math.floor(v) : 0;
}

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** Local calendar day of a time, as 'YYYY-MM-DD'. */
export function dayKey(ms) {
  const d = new Date(ms);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function previousDayKey(ms) {
  const d = new Date(ms);
  // Noon avoids any daylight-saving edge around midnight.
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12, 0, 0, 0).getTime());
}

/** 'HH:MM' to minutes after local midnight, or null. */
function parseHM(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

function formatHM(minutes) {
  return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
}

function normalizeHM(s, fallback) {
  const m = parseHM(s);
  return m == null ? fallback : formatHM(m);
}

/**
 * First local occurrence of any of `times` strictly after `after`.
 * Built from local date parts, so month ends and daylight-saving changes are
 * handled by the Date object. Returns null when there are no valid times.
 */
export function nextFixedTime(times, after) {
  const mins = [];
  for (const t of Array.isArray(times) ? times : []) {
    const m = parseHM(t);
    if (m != null) mins.push(m);
  }
  if (!mins.length || !isNum(after)) return null;
  mins.sort((a, b) => a - b);
  const d = new Date(after);
  for (let off = 0; off <= 2; off++) {
    for (const m of mins) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + off,
        Math.floor(m / 60), m % 60, 0, 0).getTime();
      if (t > after) return t;
    }
  }
  return null;
}

function normalizeReminder(r) {
  if (!isObj(r) || r.id == null || r.id === '') return null;
  const type = r.type === 'fixed' ? 'fixed' : 'interval';
  const seen = new Set();
  for (const t of Array.isArray(r.times) ? r.times : []) {
    const m = parseHM(t);
    if (m != null) seen.add(formatHM(m));
  }
  const times = [...seen].sort();
  const out = {
    ...r,
    id: String(r.id),
    title: typeof r.title === 'string' ? r.title : 'Reminder',
    message: typeof r.message === 'string' ? r.message : '',
    icon: typeof r.icon === 'string' ? r.icon : 'bell',
    enabled: r.enabled !== false,
    type,
    intervalMin: type === 'fixed' ? num(r.intervalMin, 0, 0, 7 * 24 * 60) : num(r.intervalMin, 60, 1, 7 * 24 * 60),
    times,
    awayPolicy: r.awayPolicy === 'reset' ? 'reset' : 'keep',
    lateSkipMin: num(r.lateSkipMin, type === 'fixed' ? 60 : 0, 0, 24 * 60),
    breakSec: num(r.breakSec, 0, 0, 600),
    builtin: r.builtin === true,
  };
  const activity = cleanActivity(r.activity);
  if (activity) out.activity = activity; else delete out.activity;
  if (needsTimes(out)) {
    // set times only, and off until there is one
    out.type = 'fixed';
    out.intervalMin = num(r.intervalMin, 0, 0, 7 * 24 * 60);
    if (type !== 'fixed') out.lateSkipMin = Math.max(60, num(r.lateSkipMin, 60, 0, 24 * 60));
    if (!times.length) out.enabled = false;
  }
  return out;
}

function normalizeReminders(list) {
  const out = [];
  const ids = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const r = normalizeReminder(raw);
    if (!r || ids.has(r.id)) continue;
    ids.add(r.id);
    out.push(r);
  }
  return out;
}

function normalizeSettings(s) {
  const d = defaultSchedulerSettings();
  const src = isObj(s) ? s : {};
  const ah = isObj(src.activeHours) ? src.activeHours : {};
  return {
    ...src,
    minGapMin: num(src.minGapMin, d.minGapMin, 0, 240),
    awayAfterMin: num(src.awayAfterMin, d.awayAfterMin, 1, 240),
    askAgainMin: num(src.askAgainMin, d.askAgainMin, 1, 240),
    timeoutAgainMin: num(src.timeoutAgainMin, d.timeoutAgainMin, 1, 240),
    noAnswerSec: num(src.noAnswerSec, d.noAnswerSec, 5, 3600),
    pointsPerYes: Math.round(num(src.pointsPerYes, d.pointsPerYes, 0, 1000)),
    stayAtMax: src.stayAtMax === true,
    activeHours: {
      enabled: ah.enabled === true,
      start: normalizeHM(ah.start, d.activeHours.start),
      end: normalizeHM(ah.end, d.activeHours.end),
    },
  };
}

/** When a reminder that is (re)scheduled at `now` comes due. */
function scheduleFrom(def, now) {
  if (def.type === 'fixed') return nextFixedTime(def.times, now);
  return now + def.intervalMin * MIN;
}

function scheduleKey(def) {
  return def.type === 'fixed' ? 'fixed|' + def.times.join(',') : 'interval|' + def.intervalMin;
}

function trimHistory(history) {
  const keys = Object.keys(history).sort();
  while (keys.length > HISTORY_DAYS) delete history[keys.shift()];
}

function publicReminder(def) {
  return { ...def, times: [...def.times] };
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/**
 * Builds a valid state from anything: null, a string, an older or newer
 * schema, NaN times. Known good values are kept, the rest is rebuilt.
 */
export function sanitizeState(raw, reminders, now) {
  const defs = normalizeReminders(reminders);
  const src = isObj(raw) ? raw : {};
  const srcRem = isObj(src.reminders) ? src.reminders : {};

  const outRem = {};
  for (const def of defs) {
    const e = isObj(srcRem[def.id]) ? srcRem[def.id] : null;
    let nextDue;
    if (e && isNum(e.nextDue)) nextDue = e.nextDue;
    else if (e && e.nextDue === null && def.type === 'fixed' && !def.times.length) nextDue = null;
    else nextDue = scheduleFrom(def, now);
    const refusals = e ? Math.min(MAX_REFUSALS, count(e.refusals)) : 0;
    // when this reminder last got a Yes: shown so that medicine is not taken twice
    const lastYesAt = e && isNum(e.lastYesAt) && e.lastYesAt > 0 ? e.lastYesAt : null;
    outRem[def.id] = { nextDue, refusals, lastYesAt };
  }

  const history = {};
  if (isObj(src.history)) {
    for (const [k, v] of Object.entries(src.history)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isObj(v)) continue;
      history[k] = { yes: count(v.yes), no: count(v.no), snooze: count(v.snooze) };
    }
    trimHistory(history);
  }

  const streak = count(src.streak);
  const combo = count(src.combo);
  const badges = [];
  if (Array.isArray(src.badges)) {
    const seen = new Set();
    for (const b of src.badges) {
      if (!isObj(b)) continue;
      const m = Number(b.milestone);
      if (!MILESTONES.includes(m) || seen.has(m)) continue;
      seen.add(m);
      badges.push({ id: 'combo-' + m, milestone: m, at: isNum(b.at) ? b.at : now });
    }
    badges.sort((a, b) => a.milestone - b.milestone);
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    reminders: outRem,
    points: count(src.points),
    streak,
    bestStreak: Math.max(streak, count(src.bestStreak)),
    lastYesDay: typeof src.lastYesDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(src.lastYesDay)
      ? src.lastYesDay : null,
    totalYes: count(src.totalYes),
    combo,
    bestCombo: Math.max(combo, count(src.bestCombo)),
    badges,
    pausedUntil: isNum(src.pausedUntil) ? src.pausedUntil : null,
    dnd: src.dnd === true,
    lastVisitEnd: isNum(src.lastVisitEnd) ? src.lastVisitEnd : null,
    returnedAt: isNum(src.returnedAt) ? src.returnedAt : null,
    lastTick: isNum(src.lastTick) ? src.lastTick : null,
    water: sanitizeWaterLog(src.water),
    history,
  };
}

// ---------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------

export class Scheduler {
  constructor({ reminders, settings, state, now } = {}) {
    this.reminders = normalizeReminders(reminders);
    this.settings = normalizeSettings(settings);
    this.state = sanitizeState(state, this.reminders, now);
    this.active = null;   // { reminderId, forced, answered, stay } while a visit shows
    this._away = false;   // away as of the last tick
  }

  // -- queries --------------------------------------------------------------

  _def(id) {
    return this.reminders.find((r) => r.id === id) || null;
  }

  _visit(def, forced) {
    const e = this.state.reminders[def.id];
    const gentle = isGentleReminder(def);
    const level = Math.min(e.refusals, MAX_LEVEL);
    // At the top of the ladder the character stays until the answer is Yes.
    const stay = this.settings.stayAtMax && level >= MAX_LEVEL;
    if (this.active) this.active.stay = stay;
    return {
      reminderId: def.id,
      reminder: publicReminder(def),
      level,
      stay,
      forced,
      gentle,
      lastYesAt: e.lastYesAt == null ? null : e.lastYesAt,
    };
  }

  _nextMilestone() {
    const c = this.state.combo;
    for (const m of MILESTONES) if (m > c) return m;
    return null;
  }

  // -- water ----------------------------------------------------------------
  // Only with a water profile in the settings: today's glasses count toward a goal, and a day that reached it,
  // or an hour outside the user's drinking day, asks for no more.

  _isWater(def) {
    const a = this.settings.water ? activityFor(def) : null;
    return !!a && a.id === 'water';
  }

  water(now) {
    return this.settings.water ? waterStatus(this.settings.water, this.state.water, dayKey(now), now) : null;
  }

  /** Earliest moment this reminder may ask (0: any time). */
  _notBefore(def, now) {
    if (!this._isWater(def)) return 0;
    const w = this.settings.water;
    if (this.water(now).reached) {
      const d = new Date(now);
      return nextWaterStart(w, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1);
    }
    return inWaterWindow(w, now) ? 0 : nextWaterStart(w, now);
  }

  /** Counts a glass (or takes the last one back). Returns the new standing with `reachedNow`. */
  addWater(count, now) {
    if (!this.settings.water) return null;
    const before = this.water(now);
    const today = dayKey(now);
    const log = this.state.water.day === today ? this.state.water : { day: today, entries: [] };
    if (count < 0) log.entries.pop();
    else if (log.entries.length < 60) log.entries.push({ at: now, ml: this.settings.water.glassMl });
    this.state.water = log;
    const after = this.water(now);
    if (after.reached) for (const def of this.reminders) if (this._isWater(def)) this.state.reminders[def.id].refusals = 0;
    return { ...after, reachedNow: after.reached && !before.reached };
  }

  /** Enabled reminders that are due, in the order they should be shown. */
  _dueList(now) {
    const due = [];
    this.reminders.forEach((def, index) => {
      if (!def.enabled) return;
      const e = this.state.reminders[def.id];
      if (!e || e.nextDue == null || e.nextDue > now || this._notBefore(def, now) > now) return;
      due.push({ def, index, nextDue: e.nextDue });
    });
    due.sort((a, b) => {
      const fa = a.def.type === 'fixed' ? 0 : 1;
      const fb = b.def.type === 'fixed' ? 0 : 1;
      if (fa !== fb) return fa - fb;            // fixed-time first
      if (a.nextDue !== b.nextDue) return a.nextDue - b.nextDue; // most overdue
      return a.index - b.index;
    });
    return due.map((d) => d.def);
  }

  _inActiveHours(now) {
    const ah = this.settings.activeHours;
    if (!ah.enabled) return true;
    const s = parseHM(ah.start);
    const e = parseHM(ah.end);
    if (s == null || e == null || s === e) return true;
    const d = new Date(now);
    const m = d.getHours() * 60 + d.getMinutes();
    return s < e ? (m >= s && m < e) : (m >= s || m < e);
  }

  _gapEnd() {
    const st = this.state;
    const anchor = Math.max(
      st.lastVisitEnd == null ? -Infinity : st.lastVisitEnd,
      st.returnedAt == null ? -Infinity : st.returnedAt,
    );
    return anchor + this.settings.minGapMin * MIN;
  }

  _streakAt(now) {
    const st = this.state;
    if (!st.lastYesDay) return 0;
    const today = dayKey(now);
    if (st.lastYesDay >= today || st.lastYesDay === previousDayKey(now)) return st.streak;
    return 0; // a full local day passed without a yes
  }

  // -- time keeping ---------------------------------------------------------

  /** The clock jumped backward: nothing may be left waiting on the old time. */
  _clockMovedBack(now) {
    const st = this.state;
    if (st.lastVisitEnd != null && st.lastVisitEnd > now) st.lastVisitEnd = now;
    if (st.returnedAt != null && st.returnedAt > now) st.returnedAt = now;
    for (const def of this.reminders) {
      const e = st.reminders[def.id];
      if (!e || e.nextDue == null || e.nextDue <= now) continue;
      const fresh = scheduleFrom(def, now);
      if (fresh != null && e.nextDue > fresh) e.nextDue = fresh;
    }
  }

  /** A due time further ahead than it could legitimately be is recomputed. */
  _fixFarAhead(now) {
    const cfg = this.settings;
    for (const def of this.reminders) {
      const e = this.state.reminders[def.id];
      if (!e || e.nextDue == null) continue;
      if (def.type === 'fixed') {
        const next = nextFixedTime(def.times, now);
        if (next == null) e.nextDue = null;
        else if (e.nextDue > next + AHEAD_SLACK_MS) e.nextDue = next;
      } else {
        const longest = Math.max(def.intervalMin, cfg.askAgainMin, cfg.timeoutAgainMin, MAX_SNOOZE_MIN) * MIN;
        if (e.nextDue - now > longest + AHEAD_SLACK_MS) e.nextDue = now + def.intervalMin * MIN;
      }
    }
  }

  /** The user is back after being away (idle, locked or asleep). */
  _applyReturn(now) {
    for (const def of this.reminders) {
      if (!def.enabled) continue;
      const e = this.state.reminders[def.id];
      if (!e) continue;
      // Queued behind the character on screen: it is late because of us, so it is never dropped or restarted.
      if (this.active && e.nextDue != null && e.nextDue <= now) continue;
      if (def.type === 'fixed') {
        // time spent queued behind an earlier visit does not count as late either
        const since = e.nextDue != null && this.state.lastVisitEnd != null ? Math.max(e.nextDue, this.state.lastVisitEnd) : e.nextDue;
        if (since != null && now - since > def.lateSkipMin * MIN) {
          e.nextDue = nextFixedTime(def.times, now);
        }
      } else if (def.awayPolicy === 'reset') {
        e.nextDue = now + def.intervalMin * MIN;
      }
    }
    this.state.returnedAt = now; // the minimum gap starts again
  }

  // -- main entry points ----------------------------------------------------

  tick({ now, idleMs = 0, locked = false, blocked = false } = {}) {
    const st = this.state;
    const awayMs = this.settings.awayAfterMin * MIN;

    let slept = false;
    if (st.lastTick != null) {
      if (now < st.lastTick - BACKWARD_TOLERANCE_MS) this._clockMovedBack(now);
      else if (now - st.lastTick > awayMs) slept = true; // sleep, hang or app closed
    }
    this._fixFarAhead(now);
    st.lastTick = now;

    if (st.pausedUntil != null && now >= st.pausedUntil) st.pausedUntil = null;
    if (st.streak > 0 && this._streakAt(now) === 0) st.streak = 0;

    const awayNow = locked === true || idleMs >= awayMs;
    if (awayNow) {
      this._away = true;
      return { show: null, away: true, hold: this.active ? 'active' : 'away' };
    }
    if (this._away || slept) {
      this._away = false;
      this._applyReturn(now);
    }

    if (this.active) return { show: null, away: false, hold: 'active' };
    if (st.pausedUntil != null) return { show: null, away: false, hold: 'paused' };
    if (st.dnd) return { show: null, away: false, hold: 'dnd' };
    if (blocked) {
      // `held` names the reminder that would be on screen now if nothing was in the way
      const waiting = this._inActiveHours(now) && now >= this._gapEnd() ? this._dueList(now)[0] : null;
      return { show: null, away: false, hold: 'fullscreen', held: waiting ? waiting.id : null };
    }
    if (!this._inActiveHours(now)) return { show: null, away: false, hold: 'hours' };

    const due = this._dueList(now);
    if (!due.length) return { show: null, away: false, hold: null };
    if (now < this._gapEnd()) return { show: null, away: false, hold: 'gap' };

    const def = due[0];
    this.active = { reminderId: def.id, forced: false, answered: false, stay: false };
    return { show: this._visit(def, false), away: false, hold: null };
  }

  /** Shows a reminder at once (tray "test now", --test-reminder). */
  triggerNow(reminderId, { now } = {}) {
    if (this.active) return null;
    let def = null;
    if (reminderId != null) {
      def = this._def(String(reminderId));
    } else {
      def = this._dueList(now)[0]
        || this.reminders.find((r) => r.enabled)
        || this.reminders[0]
        || null;
    }
    if (!def) return null;
    this.active = { reminderId: def.id, forced: true, answered: false, stay: false };
    return this._visit(def, true);
  }

  /**
   * Records the answer for the visit on screen.
   *  yes      next round, level back to 0, points (times rewardFactor), run of Yes +1
   *  no       comes back after askAgainMin, level +1 (cap MAX_LEVEL), run of Yes ends.
   *           With `stay` (or settings.stayAtMax) the visit stays open at the top level.
   *  snooze, dismiss, timeout, defer   never change level, run or daily streak
   *  done     closes the visit and changes nothing (used for a break owed from a game)
   */
  answer(kind, { now, snoozeMin, rewardFactor, stay, retryMin } = {}) {
    const act = this.active;
    if (!act || act.answered) return null;
    const def = this._def(act.reminderId);
    const st = this.state;
    const e = def && st.reminders[def.id];
    if (!def || !e) return null;
    const cfg = this.settings;
    // While the character stays at the top level only Yes and No mean anything.
    if (act.stay && kind !== 'yes' && kind !== 'no') return null;

    let pointsAwarded = 0;
    let streakGrew = false;
    let milestone = null;
    let badge = null;
    let stays = false;
    let water = null;
    const gentle = isGentleReminder(def);       // wording only: the ladder is the same for every reminder
    const cap = MAX_REFUSALS;
    if (e.refusals > cap) e.refusals = cap;
    const prevLevel = e.refusals;
    const prevYesAt = e.lastYesAt == null ? null : e.lastYesAt;

    if (kind === 'yes') {
      e.nextDue = scheduleFrom(def, now);
      e.refusals = 0;
      e.lastYesAt = now;
      const today = dayKey(now);
      if (st.lastYesDay === today) {
        // second yes of the day: streak unchanged
      } else if (st.lastYesDay && st.lastYesDay > today) {
        // clock moved backward: keep the streak, do not punish
        st.lastYesDay = today;
        if (st.streak < 1) st.streak = 1;
      } else {
        st.streak = st.lastYesDay === previousDayKey(now) ? st.streak + 1 : 1;
        st.lastYesDay = today;
        streakGrew = true;
      }
      if (st.streak > st.bestStreak) st.bestStreak = st.streak;
      const factor = isNum(rewardFactor) && rewardFactor > 0 ? Math.min(1, rewardFactor) : 1;
      const base = cfg.pointsPerYes + Math.min(Math.max(st.streak - 1, 0), 10);
      pointsAwarded = factor >= 1 ? base : Math.max(1, Math.round(base * factor));
      st.combo += 1;
      if (st.combo > st.bestCombo) st.bestCombo = st.combo;
      if (MILESTONES.includes(st.combo)) {
        milestone = st.combo;
        pointsAwarded += MILESTONE_BONUS[milestone];
        if (!st.badges.some((b) => b.milestone === milestone)) {
          badge = { id: 'combo-' + milestone, milestone, at: now };
          st.badges.push(badge);
          st.badges.sort((a, b) => a.milestone - b.milestone);
        }
      }
      st.points += pointsAwarded;
      st.totalYes += 1;
      this._bump('yes', now);
      if (this._isWater(def)) water = this.addWater(1, now);
    } else if (kind === 'no') {
      const wasStaying = act.stay === true;
      // nobody is pushed to drink past the goal, or against a doctor's limit
      const calm = this._isWater(def) && (this.settings.water.restricted || this.water(now).reached);
      e.refusals = calm ? 0 : Math.min(cap, e.refusals + 1);
      if (calm) act.stay = false;
      st.combo = 0;
      const wantStay = typeof stay === 'boolean' ? stay : cfg.stayAtMax;
      stays = wantStay && e.refusals >= MAX_LEVEL;
      if (stays) act.stay = true;                       // due time untouched: it is still owed
      else e.nextDue = now + cfg.askAgainMin * MIN;
      if (!wasStaying) this._bump('no', now);           // repeated No while it stays counts once
    } else if (kind === 'snooze') {
      const m = isNum(snoozeMin) && snoozeMin >= 1 ? Math.min(snoozeMin, MAX_SNOOZE_MIN) : DEFAULT_SNOOZE_MIN;
      e.nextDue = now + m * MIN;
      this._bump('snooze', now);
    } else if (kind === 'dismiss') {
      e.nextDue = scheduleFrom(def, now);
    } else if (kind === 'timeout') {
      e.nextDue = now + cfg.timeoutAgainMin * MIN;
    } else if (kind === 'defer') {
      // game mode, nobody answered: come back quietly, nothing else changes
      const m = isNum(retryMin) && retryMin >= 1 ? Math.min(retryMin, 240) : DEFAULT_RETRY_MIN;
      e.nextDue = now + m * MIN;
    } else if (kind === 'done') {
      // a visit that only delivers something already earned (a break owed from a game): no effect at all
    } else {
      return null;
    }

    if (!stays) { act.answered = true; act.stay = false; }
    return {
      reminderId: def.id,
      kind,
      level: e.refusals,
      prevLevel,
      stay: stays,
      nextDue: e.nextDue,
      againInMin: stays || e.nextDue == null ? null : Math.round((e.nextDue - now) / MIN),
      pointsAwarded,
      points: st.points,
      streak: st.streak,
      streakGrew,
      combo: st.combo,
      milestone,
      badge,
      totalYes: st.totalYes,
      gentle,
      lastYesAt: e.lastYesAt == null ? null : e.lastYesAt,   // after this answer
      prevYesAt,                                             // the Yes before this visit, if any
      water,                                                 // after a Yes to water: see waterStatus()
    };
  }

  /** The visit is over (character has left). The minimum gap starts here. */
  visitEnded({ now, hold = false } = {}) {
    const act = this.active;
    if (!act) return;
    if (!act.answered && act.stay) {
      // A character that was staying at the top level was taken off the screen
      // (Pause, Do Not Disturb, quit, a game, a crash). It keeps its level and is
      // owed from this moment, so it returns as soon as it is allowed to.
      const e = this.state.reminders[act.reminderId];
      if (e && (e.nextDue == null || e.nextDue > now)) e.nextDue = now;
      this.active = null;
      if (!hold) this.state.lastVisitEnd = now;
      return;
    }
    if (hold && !act.answered) {
      // Interrupted before it could be answered (a game came to the front): it is
      // still due exactly as before and no gap is counted, so it shows when the way is clear.
      this.active = null;
      return;
    }
    // A visit that closed without any answer is treated like a timeout, so the
    // same reminder cannot come straight back.
    if (!act.answered) this.answer('timeout', { now });
    this.active = null;
    this.state.lastVisitEnd = now;
  }

  _bump(kind, now) {
    const h = this.state.history;
    const k = dayKey(now);
    const e = h[k] || (h[k] = { yes: 0, no: 0, snooze: 0 });
    e[kind] += 1;
    trimHistory(h);
  }

  // -- configuration --------------------------------------------------------

  setReminders(list, { now } = {}) {
    const next = normalizeReminders(list);
    const prevById = new Map(this.reminders.map((r) => [r.id, r]));
    const st = this.state;
    const entries = {};

    for (const def of next) {
      const prev = prevById.get(def.id);
      const old = st.reminders[def.id];
      if (!prev || !old) {
        entries[def.id] = { nextDue: scheduleFrom(def, now), refusals: 0, lastYesAt: old && isNum(old.lastYesAt) ? old.lastYesAt : null };
      } else if (scheduleKey(prev) !== scheduleKey(def) || (def.enabled && !prev.enabled)) {
        // edited schedule, or switched back on: start again from now
        entries[def.id] = { nextDue: scheduleFrom(def, now), refusals: old.refusals, lastYesAt: old.lastYesAt == null ? null : old.lastYesAt };
      } else {
        entries[def.id] = old;
      }
    }

    let activeCancelled = false;
    if (this.active) {
      const id = this.active.reminderId;
      const def = next.find((r) => r.id === id);
      const prev = prevById.get(id);
      const switchedOff = def && !def.enabled && (!prev || prev.enabled);
      if (!def || switchedOff) {
        this.active = null;
        st.lastVisitEnd = now;
        activeCancelled = true;
      }
    }

    this.reminders = next;
    st.reminders = entries;
    return { activeCancelled };
  }

  setSettings(settings, { now } = {}) {
    this.settings = normalizeSettings(settings);
    if (isNum(now)) this._fixFarAhead(now);
  }

  /** Asks once more in `min` minutes, sooner than the schedule would (sunscreen outdoors). */
  followUp(reminderId, min, now) {
    const e = this.state.reminders[String(reminderId)];
    if (!e || !(min > 0)) return false;
    const at = now + min * MIN;
    if (e.nextDue == null || e.nextDue > at) e.nextDue = at;
    return true;
  }

  /** Puts a reminder on a given anger level (preview and tests). */
  setLevel(reminderId, level) {
    const e = this.state.reminders[String(reminderId)];
    if (!e) return false;
    e.refusals = Math.min(MAX_REFUSALS, count(level));
    return true;
  }

  /** Hold reminders until the given time. null resumes at once. */
  pause(untilMs) {
    this.state.pausedUntil = isNum(untilMs) ? untilMs : null;
  }

  setDnd(on) {
    this.state.dnd = on === true;
  }

  // -- output ---------------------------------------------------------------

  getState() {
    const st = this.state;
    const reminders = {};
    for (const [id, e] of Object.entries(st.reminders)) {
      reminders[id] = { nextDue: e.nextDue, refusals: e.refusals, lastYesAt: e.lastYesAt == null ? null : e.lastYesAt };
    }
    const history = {};
    for (const [k, v] of Object.entries(st.history)) {
      history[k] = { yes: v.yes, no: v.no, snooze: v.snooze };
    }
    return {
      schemaVersion: SCHEMA_VERSION,
      reminders,
      points: st.points,
      streak: st.streak,
      bestStreak: st.bestStreak,
      lastYesDay: st.lastYesDay,
      totalYes: st.totalYes,
      combo: st.combo,
      bestCombo: st.bestCombo,
      badges: st.badges.map((b) => ({ id: b.id, milestone: b.milestone, at: b.at })),
      pausedUntil: st.pausedUntil,
      dnd: st.dnd,
      lastVisitEnd: st.lastVisitEnd,
      returnedAt: st.returnedAt,
      lastTick: st.lastTick,
      water: { day: st.water.day, entries: st.water.entries.map((x) => ({ ...x })) },
      history,
    };
  }

  status(now) {
    const st = this.state;
    const paused = st.pausedUntil != null && now < st.pausedUntil;
    const t = st.history[dayKey(now)];
    return {
      paused,
      pausedUntil: paused ? st.pausedUntil : null,
      dnd: st.dnd,
      away: this._away,
      activeReminderId: this.active ? this.active.reminderId : null,
      points: st.points,
      streak: this._streakAt(now),
      bestStreak: st.bestStreak,
      totalYes: st.totalYes,
      combo: st.combo,
      bestCombo: st.bestCombo,
      badges: st.badges.map((b) => ({ id: b.id, milestone: b.milestone, at: b.at })),
      nextMilestone: this._nextMilestone(),
      milestones: [...MILESTONES],
      maxLevel: MAX_LEVEL,
      activeStay: !!(this.active && this.active.stay),
      water: this.water(now),
      today: t ? { yes: t.yes, no: t.no, snooze: t.snooze } : { yes: 0, no: 0, snooze: 0 },
      items: this.reminders.map((def) => {
        const e = st.reminders[def.id];
        const gentle = isGentleReminder(def);
        const cap = MAX_LEVEL;
        return {
          id: def.id,
          nextDue: e && e.nextDue != null ? Math.max(e.nextDue, this._notBefore(def, now)) : null,
          refusals: e ? Math.min(e.refusals, cap) : 0,
          enabled: def.enabled,
          lastYesAt: e && e.lastYesAt != null ? e.lastYesAt : null,
          gentle,
          maxLevel: cap,
          needsTimes: needsTimes(def) && def.times.length === 0,   // cannot be switched on until a time is set
        };
      }),
    };
  }
}
