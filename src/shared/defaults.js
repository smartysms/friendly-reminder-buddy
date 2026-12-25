// App settings: defaults and sanitising. Pure, shared by main and tests (no Electron, no DOM).
import { builtinReminders, defaultSchedulerSettings, cleanActivity, needsTimes } from './scheduler.js';
import { defaultWater, sanitizeWater, waterInterval } from './water.js';
import { breakRange } from './guides.js';
import { defaultPrayer, sanitizePrayer } from './prayer.js';

export const SETTINGS_VERSION = 4;     // 2: the character waits 2 minutes for an answer, not 1; 3: guided routines and the water goal; 4: a hand wash of 50 s
// Every name here must exist in renderer/common/icons.js: the reminder editor draws them all.
export const ICONS = ['eye', 'water', 'stretch', 'face', 'meal', 'walk', 'pill', 'breath', 'sun', 'heart', 'bell', 'leaf',
  'moon', 'smile', 'sparkle', 'tooth', 'bottle', 'posture', 'hands'];
// Activity icons the app cannot draw yet, and what stands in for them. Once an icon exists,
// add its name to ICONS and remove its line here: new installs then pick it up by themselves.
const ICON_FALLBACK = {};
const drawableIcon = (name) => (ICONS.includes(name) ? name : (ICON_FALLBACK[name] && ICONS.includes(ICON_FALLBACK[name]) ? ICON_FALLBACK[name] : 'bell'));

/** All built-in reminders as the app ships them: five switched on, the rest off until the user wants them. */
export function appReminders() {
  return builtinReminders(drawableIcon);
}
export const SIZES = { small: 0.82, medium: 1, large: 1.22 };

export const GAME_MODES = ['small', 'sound', 'wait'];
export const GAME_CORNERS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
export const DEFAULT_HOTKEYS = { yes: 'Control+Alt+Y', no: 'Control+Alt+N', snooze: 'Control+Alt+S' };
export const MAX_GAME_APPS = 50;

export function defaultAppSettings() {
  return {
    schemaVersion: SETTINGS_VERSION,
    scheduler: defaultSchedulerSettings(),
    reminders: appReminders(),
    appearance: { side: 'right', size: 'medium', theme: 'auto', display: 'cursor' },
    sound: { enabled: true, volume: 0.6 },
    behaviour: {
      reducedMotion: 'auto',      // 'auto' follows the system, 'on', 'off'
      holdOnFullscreen: true,
      openAtLogin: false,         // never switched on by the app itself
      snoozeMin: 10,
      followCursor: true,
      stayAtMax: true             // at anger level 6 the character stays until the answer is Yes
    },
    // What happens when a reminder comes due while a game or another fullscreen app is in front.
    game: {
      mode: 'small',              // 'small' compact corner view, 'sound' chime only, 'wait' hold silently
      corner: 'bottom-right',
      chime: true,                // soft chime when a reminder is being held
      apps: [],                   // extra programs to treat as games (lowercase exe names)
      hotkeys: { ...DEFAULT_HOTKEYS },
      retryMin: 10                // nobody answered in the compact view: ask again after this long
    },
    rest: {
      blackout: true,             // dim the screen for timed breaks
      tips: true
    },
    water: defaultWater(),        // details for the daily goal: optional, and never sent anywhere
    prayer: defaultPrayer(),      // off until a place or a time is set
    character: { activeId: 'pip' },
    firstRunDone: false
  };
}

const str = (v, max, fallback = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : fallback);
const num = (v, min, max, fallback) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);

export function parseTime(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

const HOTKEY_MODS = ['Control', 'Alt', 'Shift', 'Super'];
const HOTKEY_KEY = /^([A-Z]|[0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|num[0-9])$/;

/**
 * A global shortcut as Electron writes it: "Control+Alt+Y". At least Control,
 * Alt or Super is required so a plain letter can never be taken from a game.
 * Returns the tidy form or null.
 */
export function parseHotkey(text) {
  if (typeof text !== 'string' || text.length > 40) return null;
  const parts = text.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return null;
  const alias = { ctrl: 'Control', control: 'Control', alt: 'Alt', option: 'Alt', shift: 'Shift', super: 'Super', win: 'Super', meta: 'Super', cmd: 'Super', command: 'Super' };
  const mods = new Set();
  for (const p of parts.slice(0, -1)) {
    const m = alias[p.toLowerCase()];
    if (!m || mods.has(m)) return null;
    mods.add(m);
  }
  if (!mods.has('Control') && !mods.has('Alt') && !mods.has('Super')) return null;
  let key = parts[parts.length - 1];
  if (key.length === 1) key = key.toUpperCase();
  else if (/^f\d+$/i.test(key)) key = key.toUpperCase();
  else key = Object.fromEntries(['Space', 'Tab', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Up', 'Down', 'Left', 'Right'].map((k) => [k.toLowerCase(), k]))[key.toLowerCase()] || key;
  if (!HOTKEY_KEY.test(key)) return null;
  return [...HOTKEY_MODS.filter((m) => mods.has(m)), key].join('+');
}

/** "Control+Alt+Y" as people read it: "Ctrl+Alt+Y" (Windows) or "Ctrl+Option+Y" (macOS). */
export function hotkeyLabel(accel, mac = false) {
  return String(accel || '').split('+').map((p) => (
    p === 'Control' ? 'Ctrl' : p === 'Alt' ? (mac ? 'Option' : 'Alt') : p === 'Super' ? (mac ? 'Cmd' : 'Win') : p
  )).join('+');
}

/** A program name for the game list: "C:\\Games\\Foo.EXE" becomes "foo.exe". */
export function sanitizeAppName(raw) {
  if (typeof raw !== 'string') return null;
  let name = raw.trim().split(/[\\/]/).pop().toLowerCase();
  if (!name || name.length > 64 || !/^[a-z0-9 _.()+&'\-]+$/.test(name)) return null;
  if (!/\.[a-z0-9]{1,4}$/.test(name)) name += '.exe';
  return name;
}

function sanitizeGame(raw, d) {
  const g = raw && typeof raw === 'object' ? raw : {};
  const hk = g.hotkeys && typeof g.hotkeys === 'object' ? g.hotkeys : {};
  const apps = [];
  for (const a of Array.isArray(g.apps) ? g.apps : []) {
    const name = sanitizeAppName(a);
    if (name && !apps.includes(name)) apps.push(name);
    if (apps.length >= MAX_GAME_APPS) break;
  }
  const hotkeys = {};
  for (const k of ['yes', 'no', 'snooze']) hotkeys[k] = parseHotkey(hk[k]) || d.hotkeys[k];
  // two actions on one key would make the second one dead
  if (new Set(Object.values(hotkeys)).size < 3) Object.assign(hotkeys, d.hotkeys);
  return {
    mode: oneOf(g.mode, GAME_MODES, d.mode),
    corner: oneOf(g.corner, GAME_CORNERS, d.corner),
    chime: bool(g.chime, d.chime),
    apps,
    hotkeys,
    retryMin: Math.round(num(g.retryMin, 1, 240, d.retryMin))
  };
}

/** What the timing fields accept. Shared by the settings page and the main process. */
export const TIMING_LIMITS = {
  noAnswerSec: { min: 30, max: 600, unit: 'seconds' },
  minGapMin: { min: 0, max: 120, unit: 'minutes' },
  askAgainMin: { min: 1, max: 240, unit: 'minutes' },
  timeoutAgainMin: { min: 1, max: 240, unit: 'minutes' }
};
const DAY_MIN = 24 * 60;
const minutesText = (m) => { const n = Math.round(m * 10) / 10; return `${n} ${n === 1 ? 'minute' : 'minutes'}`; };

/** Minutes one reminder can occupy: the wait for an answer plus the gap that follows it. */
export const slotMinutes = (scheduler) => scheduler.noAnswerSec / 60 + scheduler.minGapMin;

/** Enabled interval reminders that repeat faster than one can be shown and answered. */
export function tooFrequent(scheduler, reminders) {
  const need = slotMinutes(scheduler);
  return reminders.filter((r) => r.enabled && r.type === 'interval' && r.intervalMin < need);
}
export const intervalMessage = (scheduler) => `Use at least ${Math.ceil(slotMinutes(scheduler))} minutes, or shorten the wait or the gap in Behaviour.`;

/**
 * Problems with a set of timings. `errors` (by field) must not be saved; `warnings` explain what will happen.
 * @returns {{ errors: Object<string, string>, warnings: string[] }}
 */
export function checkTiming(scheduler, reminders) {
  const errors = {};
  for (const [key, l] of Object.entries(TIMING_LIMITS)) {
    const v = scheduler[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < l.min || v > l.max) errors[key] = `Use ${l.min} to ${l.max} ${l.unit}.`;
  }
  const warnings = [];
  if (Object.keys(errors).length) return { errors, warnings };
  const need = slotMinutes(scheduler);
  const fast = tooFrequent(scheduler, reminders).sort((a, b) => a.intervalMin - b.intervalMin)[0];
  if (fast) {
    const text = `Wait plus gap is ${minutesText(need)}, but "${fast.title}" repeats every ${minutesText(fast.intervalMin)}. Shorten these or lengthen that reminder.`;
    errors.noAnswerSec = text;
    errors.minGapMin = text;
  }
  for (const [key, name] of [['askAgainMin', 'Not now'], ['timeoutAgainMin', 'no answer']]) {
    if (scheduler[key] < scheduler.minGapMin) warnings.push(`After ${name} it comes back in ${minutesText(scheduler.minGapMin)}, because the gap is longer than the ${minutesText(scheduler[key])} set here.`);
  }
  const slots = [];
  for (const r of reminders) {
    if (!r.enabled || r.type !== 'fixed') continue;
    for (const t of r.times) { const [h, m] = t.split(':').map(Number); slots.push({ at: h * 60 + m, t, title: r.title }); }
  }
  slots.sort((a, b) => a.at - b.at);
  slots.forEach((a, i) => {
    if (slots.length < 2 || (slots.length === 2 && i === 1 && slots[1].at - slots[0].at <= DAY_MIN / 2)) return;
    const b = slots[(i + 1) % slots.length];
    const apart = (b.at - a.at + DAY_MIN) % DAY_MIN;
    if (apart < need) warnings.push(`"${a.title}" (${a.t}) and "${b.title}" (${b.t}) are closer than ${minutesText(need)}. The second one waits its turn.`);
  });
  return { errors, warnings };
}

let idCounter = 0;
export function makeReminderId() {
  idCounter += 1;
  return `custom-${Date.now().toString(36)}-${idCounter}`;
}

export function sanitizeReminder(raw, fallbackId) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const type = oneOf(r.type, ['interval', 'fixed'], 'interval');
  let times = Array.isArray(r.times) ? r.times.map(parseTime).filter(Boolean) : [];
  times = [...new Set(times)].sort().slice(0, 12);
  const id = str(r.id, 48).replace(/[^a-zA-Z0-9_-]/g, '') || fallbackId || makeReminderId();
  const out = {
    id,
    title: str(r.title, 60, 'Reminder') || 'Reminder',
    message: str(r.message, 160, ''),
    icon: oneOf(r.icon, ICONS, 'bell'),
    enabled: bool(r.enabled, true),
    type: type === 'fixed' && times.length === 0 ? 'interval' : type,
    intervalMin: Math.round(num(r.intervalMin, 1, 1440, 60)),
    times,
    awayPolicy: oneOf(r.awayPolicy, ['reset', 'keep'], 'keep'),
    lateSkipMin: Math.round(num(r.lateSkipMin, 5, 720, 60)),
    breakSec: Math.round(num(r.breakSec, 0, 600, 0)),
    builtin: bool(r.builtin, false)
  };
  // Which animation acts the reminder out: a known activity id or 'none'. Absent means automatic (by icon).
  const activity = cleanActivity(r.activity);
  if (activity) out.activity = activity;
  // a break shorter than its routine can be would run longer than the settings say
  const range = breakRange(out);
  if (range && out.breakSec > 0) out.breakSec = Math.max(range.min, out.breakSec);
  if (needsTimes(out)) {
    // Medicine, vitamins and eye drops work on set times only, and stay off until the user has set one.
    out.type = 'fixed';
    if (!times.length) out.enabled = false;
  }
  return out;
}

const MAX_REMINDERS = 60;

/**
 * Cleans a saved or edited list. Built-in reminders always exist: any that are missing (a list saved by
 * an older version, or "Restore defaults") are added switched off, after the other built-in ones, so an
 * upgrade never starts asking about something new and never loses what the user changed.
 */
export function sanitizeReminders(list) {
  if (!Array.isArray(list)) return appReminders();
  const seen = new Set();
  const out = [];
  for (const raw of list.slice(0, MAX_REMINDERS)) {
    const r = sanitizeReminder(raw);
    if (seen.has(r.id)) r.id = makeReminderId();
    seen.add(r.id);
    out.push(r);
  }
  const missing = appReminders().filter((b) => !seen.has(b.id)).map((b) => sanitizeReminder({ ...b, enabled: false }));
  if (missing.length) {
    let at = -1;
    out.forEach((r, i) => { if (r.builtin) at = i; });
    if (at < 0) out.push(...missing); else out.splice(at + 1, 0, ...missing);
  }
  return out;
}

// What the built-in reminders said and how long their breaks were before version 3: [field, old value].
const BEFORE_V3 = {
  stretch: [['title', 'Stretch and fix your posture'], ['message', 'Stand up, roll your shoulders and reach for the ceiling.'], ['breakSec', 30]],
  water: [['intervalMin', 60]],
  face: [['message', 'A splash of cool water makes a fresh start.']],
  brush: [['message', 'Two minutes, little circles. Your smile will thank you.'], ['breakSec', 0]],
  hands: [['message', 'Soap, twenty seconds, done.'], ['breakSec', 0]],
  breathe: [['message', 'In through the nose, out through the mouth. Three times.'], ['breakSec', 0]],
  sunscreen: [['message', 'Going out? A little sunscreen first.']],
  posture: [['message', 'Sit tall, shoulders back, feet on the floor.']],
  walk: [['breakSec', 0]]
};
const BEFORE_V4 = { hands: [['breakSec', 40]] };
/** Moves whatever the user never changed to the new defaults; anything edited stays as it is. */
function upgradeReminders(list, before) {
  const fresh = new Map(appReminders().map((r) => [r.id, r]));
  return list.map((r) => {
    if (!r || r.builtin !== true || !Object.hasOwn(before, r.id)) return r;
    const out = { ...r };
    for (const [field, was] of before[r.id]) if (out[field] === was) out[field] = fresh.get(r.id)[field];
    return out;
  });
}

/** While the water reminder follows the goal, its interval comes from the profile. */
export function spreadWater(reminders, water) {
  if (!water.spread) return reminders;
  return reminders.map((r) => (r.id === 'water' && r.type === 'interval' ? { ...r, intervalMin: waterInterval(water) } : r));
}

export function sanitizeSettings(raw) {
  const d = defaultAppSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  const sch = s.scheduler && typeof s.scheduler === 'object' ? { ...s.scheduler } : {};
  // before version 2 the wait was 60 s by default; a value the user picked is kept
  if (!(Number(s.schemaVersion) >= 2) && Number(sch.noAnswerSec) === 60) sch.noAnswerSec = d.scheduler.noAnswerSec;
  const timing = (key) => num(sch[key], TIMING_LIMITS[key].min, TIMING_LIMITS[key].max, d.scheduler[key]);
  const ah = sch.activeHours && typeof sch.activeHours === 'object' ? sch.activeHours : {};
  const ap = s.appearance && typeof s.appearance === 'object' ? s.appearance : {};
  const so = s.sound && typeof s.sound === 'object' ? s.sound : {};
  const be = s.behaviour && typeof s.behaviour === 'object' ? s.behaviour : {};
  const ch = s.character && typeof s.character === 'object' ? s.character : {};
  let list = Array.isArray(s.reminders) ? s.reminders : null;
  const water = sanitizeWater(s.water);
  if (list && !(Number(s.schemaVersion) >= 3)) {
    const w = list.find((r) => r && r.id === 'water');
    if (w && (w.type !== 'interval' || w.intervalMin !== 60)) water.spread = false;      // the user picked their own rhythm
    list = upgradeReminders(list, BEFORE_V3);
  } else if (list && Number(s.schemaVersion) === 3) list = upgradeReminders(list, BEFORE_V4);
  const reminders = spreadWater(list ? sanitizeReminders(list) : d.reminders, water);
  return {
    schemaVersion: SETTINGS_VERSION,
    scheduler: {
      minGapMin: timing('minGapMin'),
      awayAfterMin: num(sch.awayAfterMin, 1, 120, d.scheduler.awayAfterMin),
      askAgainMin: timing('askAgainMin'),
      timeoutAgainMin: timing('timeoutAgainMin'),
      noAnswerSec: timing('noAnswerSec'),
      pointsPerYes: num(sch.pointsPerYes, 1, 1000, d.scheduler.pointsPerYes),
      activeHours: {
        enabled: bool(ah.enabled, false),
        start: parseTime(ah.start) || d.scheduler.activeHours.start,
        end: parseTime(ah.end) || d.scheduler.activeHours.end
      }
    },
    reminders,
    appearance: {
      side: oneOf(ap.side, ['left', 'right'], d.appearance.side),
      size: oneOf(ap.size, Object.keys(SIZES), d.appearance.size),
      theme: oneOf(ap.theme, ['auto', 'light', 'dark'], d.appearance.theme),
      display: oneOf(ap.display, ['cursor', 'primary'], d.appearance.display)
    },
    sound: { enabled: bool(so.enabled, true), volume: num(so.volume, 0, 1, d.sound.volume) },
    behaviour: {
      reducedMotion: oneOf(be.reducedMotion, ['auto', 'on', 'off'], 'auto'),
      holdOnFullscreen: bool(be.holdOnFullscreen, true),
      openAtLogin: bool(be.openAtLogin, false),
      snoozeMin: oneOf(Number(be.snoozeMin), [5, 10, 15], 10),
      followCursor: bool(be.followCursor, true),
      stayAtMax: bool(be.stayAtMax, true)
    },
    game: sanitizeGame(s.game, d.game),
    rest: {
      blackout: bool(s.rest && s.rest.blackout, d.rest.blackout),
      tips: bool(s.rest && s.rest.tips, d.rest.tips)
    },
    water,
    prayer: sanitizePrayer(s.prayer),
    character: { activeId: str(ch.activeId, 64, 'pip') || 'pip' },
    firstRunDone: bool(s.firstRunDone, false)
  };
}
