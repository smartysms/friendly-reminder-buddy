// App settings: defaults and sanitising. Pure, shared by main and tests (no Electron, no DOM).
import { builtinReminders, defaultSchedulerSettings, cleanActivity, needsTimes } from './scheduler.js';

export const SETTINGS_VERSION = 1;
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

export function sanitizeSettings(raw) {
  const d = defaultAppSettings();
  const s = raw && typeof raw === 'object' ? raw : {};
  const sch = s.scheduler && typeof s.scheduler === 'object' ? s.scheduler : {};
  const ah = sch.activeHours && typeof sch.activeHours === 'object' ? sch.activeHours : {};
  const ap = s.appearance && typeof s.appearance === 'object' ? s.appearance : {};
  const so = s.sound && typeof s.sound === 'object' ? s.sound : {};
  const be = s.behaviour && typeof s.behaviour === 'object' ? s.behaviour : {};
  const ch = s.character && typeof s.character === 'object' ? s.character : {};
  return {
    schemaVersion: SETTINGS_VERSION,
    scheduler: {
      minGapMin: num(sch.minGapMin, 0, 120, d.scheduler.minGapMin),
      awayAfterMin: num(sch.awayAfterMin, 1, 120, d.scheduler.awayAfterMin),
      askAgainMin: num(sch.askAgainMin, 1, 240, d.scheduler.askAgainMin),
      timeoutAgainMin: num(sch.timeoutAgainMin, 1, 240, d.scheduler.timeoutAgainMin),
      noAnswerSec: num(sch.noAnswerSec, 15, 600, d.scheduler.noAnswerSec),
      pointsPerYes: num(sch.pointsPerYes, 1, 1000, d.scheduler.pointsPerYes),
      activeHours: {
        enabled: bool(ah.enabled, false),
        start: parseTime(ah.start) || d.scheduler.activeHours.start,
        end: parseTime(ah.end) || d.scheduler.activeHours.end
      }
    },
    reminders: Array.isArray(s.reminders) ? sanitizeReminders(s.reminders) : d.reminders,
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
    character: { activeId: str(ch.activeId, 64, 'pip') || 'pip' },
    firstRunDone: bool(s.firstRunDone, false)
  };
}
