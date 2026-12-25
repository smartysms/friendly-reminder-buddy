// Activities on reminders: the `activity` field, the built-in reminders that start switched off,
// the upgrade merge, the rules for medicine, vitamins and eye drops (set times only, gentle wording,
// the same six-level ladder as everything else), and "last confirmed".
process.env.TZ = 'America/New_York';

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Scheduler, sanitizeState, defaultReminders, extraReminders, builtinReminders,
  cleanActivity, isGentleReminder, needsTimes, MAX_LEVEL,
} from '../src/shared/scheduler.js';
import {
  sanitizeReminder, sanitizeReminders, sanitizeSettings, defaultAppSettings, appReminders, ICONS,
} from '../src/shared/defaults.js';
import { ACTIVITIES, ACTIVITY_IDS, getActivity } from '../src/shared/activities.js';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const T0 = at(2026, 6, 10, 9, 0);

const CORE = ['eyes', 'water', 'stretch', 'face', 'meals'];
const EXTRA = ['brush', 'lotion', 'sunscreen', 'breakfast', 'lunch', 'dinner', 'walk', 'breathe', 'hands', 'sleep',
  'posture', 'medicine', 'vitamins', 'eyedrops'];
const GENTLE = ['medicine', 'vitamins', 'eyedrops'];

const rem = (id, extra = {}) => ({
  id, title: id, message: '', icon: 'bell', enabled: true, type: 'interval', intervalMin: 60, times: [],
  awayPolicy: 'keep', lateSkipMin: 0, breakSec: 0, builtin: false, ...extra,
});
const make = (reminders, settings, state = null, now = T0) => new Scheduler({ reminders, settings, state, now });

/** Shows `id` at `now` and answers it. */
function round(s, id, kind, now, opts = {}) {
  const v = s.triggerNow(id, { now });
  assert.ok(v, 'visit should start');
  const res = s.answer(kind, { now, ...opts });
  s.visitEnded({ now });
  return { v, res };
}

/** Every visit the scheduler starts by itself between two times (answered Yes). */
function shown(s, from, to, step = 30 * SEC) {
  const out = [];
  for (let t = from; t <= to; t += step) {
    const r = s.tick({ now: t });
    if (r.show) { out.push({ id: r.show.reminderId, t }); s.answer('yes', { now: t }); s.visitEnded({ now: t }); }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The activity field
// ---------------------------------------------------------------------------

test('activity: known ids and "none" are kept, anything else is dropped', () => {
  for (const id of ACTIVITY_IDS) assert.equal(cleanActivity(id), id);
  assert.equal(cleanActivity('none'), 'none');
  for (const bad of ['', 'dance', 'WATER', ' water', 42, null, undefined, {}, ['water'], true]) {
    assert.equal(cleanActivity(bad), undefined);
  }
  assert.equal(sanitizeReminder({ id: 'a', activity: 'brush' }).activity, 'brush');
  assert.equal(sanitizeReminder({ id: 'a', activity: 'none' }).activity, 'none');
  for (const bad of ['dance', '<script>', 7, null, { id: 'water' }]) {
    assert.equal('activity' in sanitizeReminder({ id: 'a', activity: bad }), false);
  }
  // absent stays absent: automatic, the renderer picks by icon
  assert.equal('activity' in sanitizeReminder({ id: 'a', icon: 'water' }), false);
});

test('activity: survives a save and load of the settings and reaches the visit', () => {
  const saved = JSON.parse(JSON.stringify(sanitizeSettings({
    reminders: [rem('mine', { activity: 'lotion' }), rem('plain', { activity: 'none' }), rem('auto', { activity: 'nope' })],
  })));
  const again = sanitizeSettings(saved);
  const byId = Object.fromEntries(again.reminders.map((r) => [r.id, r]));
  assert.equal(byId.mine.activity, 'lotion');
  assert.equal(byId.plain.activity, 'none');
  assert.equal('activity' in byId.auto, false);
  const s = make(again.reminders);
  assert.equal(s.triggerNow('mine', { now: T0 }).reminder.activity, 'lotion');
  s.visitEnded({ now: T0, hold: true });
  assert.equal(s.triggerNow('plain', { now: T0 }).reminder.activity, 'none');
  s.visitEnded({ now: T0, hold: true });
  assert.equal('activity' in s.triggerNow('auto', { now: T0 }).reminder, false);
  // the scheduler cleans the field by itself too
  const direct = make([rem('x', { activity: 'dance' }), rem('y', { activity: 'water' })]);
  assert.equal('activity' in direct.triggerNow('x', { now: T0 }).reminder, false);
  direct.visitEnded({ now: T0, hold: true });
  assert.equal(direct.triggerNow('y', { now: T0 }).reminder.activity, 'water');
});

// ---------------------------------------------------------------------------
// Built-in reminders
// ---------------------------------------------------------------------------

test('defaults: the five original reminders are unchanged and name their activity', () => {
  const list = defaultReminders();
  assert.deepEqual(list.map((r) => r.id), CORE);
  assert.deepEqual(list.map((r) => r.activity), ['eyes', 'water', 'stretch', 'washface', 'meal']);
  for (const r of list) { assert.equal(r.enabled, true); assert.ok(getActivity(r.activity)); }
});

test('defaults: the new built-in reminders exist, are switched off and follow the activity catalog', () => {
  const extra = extraReminders();
  assert.deepEqual(extra.map((r) => r.id), EXTRA);
  const byId = Object.fromEntries(extra.map((r) => [r.id, r]));
  for (const r of extra) {
    const a = getActivity(r.id);
    assert.ok(a, `no activity for ${r.id}`);
    assert.equal(r.enabled, false, `${r.id} must start off`);
    assert.equal(r.builtin, true);
    assert.equal(r.activity, r.id);
    assert.equal(r.title, a.title);
    assert.equal(r.message, a.message);
    assert.equal(r.breakSec, { brush: 120, hands: 50, breathe: 60, walk: 180 }[r.id] || 0);
    assert.ok(/^[\x20-\x7E]+$/.test(r.title + r.message), `non-ASCII text in ${r.id}`);
  }
  const fixed = (id) => [byId[id].type, byId[id].times];
  const every = (id) => [byId[id].type, byId[id].intervalMin];
  assert.deepEqual(fixed('brush'), ['fixed', ['08:00', '22:00']]);
  assert.deepEqual(fixed('lotion'), ['fixed', ['21:30']]);
  assert.deepEqual(fixed('sunscreen'), ['fixed', ['08:30']]);
  assert.deepEqual(fixed('breakfast'), ['fixed', ['08:30']]);
  assert.deepEqual(fixed('lunch'), ['fixed', ['13:00']]);
  assert.deepEqual(fixed('dinner'), ['fixed', ['20:00']]);
  assert.deepEqual(fixed('sleep'), ['fixed', ['22:30']]);
  assert.deepEqual(every('walk'), ['interval', 120]);
  assert.deepEqual(every('breathe'), ['interval', 180]);
  assert.deepEqual(every('hands'), ['interval', 180]);
  assert.deepEqual(every('posture'), ['interval', 45]);
  for (const id of GENTLE) assert.deepEqual(byId[id].times, [], `${id} must come without times`);
  assert.deepEqual(builtinReminders().map((r) => r.id), [...CORE, ...EXTRA]);
  // fresh copies every call
  extraReminders()[0].times.push('00:00');
  assert.deepEqual(extraReminders()[0].times, ['08:00', '22:00']);
});

test('defaults: a fresh install has every built-in reminder, only the original five switched on', () => {
  const fresh = [defaultAppSettings().reminders, sanitizeSettings(undefined).reminders, sanitizeSettings({}).reminders,
    sanitizeReminders(null), appReminders()];
  for (const list of fresh) {
    assert.deepEqual(list.map((r) => r.id), [...CORE, ...EXTRA]);
    assert.deepEqual(list.filter((r) => r.enabled).map((r) => r.id), CORE);
    for (const r of list) assert.ok(ICONS.includes(r.icon), `${r.id} uses an icon the app cannot draw: ${r.icon}`);
  }
  // they stay off after a round trip through the sanitizer and a JSON file
  const again = sanitizeSettings(JSON.parse(JSON.stringify(defaultAppSettings())));
  assert.deepEqual(again.reminders.filter((r) => r.enabled).map((r) => r.id), CORE);
  assert.deepEqual(again.reminders.map((r) => r.id), [...CORE, ...EXTRA]);
});

test('defaults: a quiet day on a fresh install only ever shows the original five', () => {
  const s = make(defaultAppSettings().reminders, undefined, null, at(2026, 6, 10, 7, 0));
  const ids = new Set(shown(s, at(2026, 6, 10, 7, 0), at(2026, 6, 10, 23, 30)).map((x) => x.id));
  assert.deepEqual([...ids].sort(), [...CORE].sort());
});

// ---------------------------------------------------------------------------
// Upgrade and "Restore defaults"
// ---------------------------------------------------------------------------

test('upgrade: an older list gains the new built-in reminders, off, and keeps every edit', () => {
  // what a settings file from before looked like: five built-in ones (edited) and two of the user's own
  const old = defaultReminders().map((r) => { const { activity, ...rest } = r; return rest; });
  old[1] = { ...old[1], title: 'Sip sip', intervalMin: 45, enabled: false };       // water, edited and off
  old[4] = { ...old[4], times: ['09:15', '14:00'] };                               // meals, own times
  old.push(rem('custom-a', { title: 'Call mum', icon: 'heart', type: 'fixed', times: ['18:00'] }));
  old.push(rem('custom-b', { title: 'Water the plants', icon: 'leaf', intervalMin: 300 }));

  const up = sanitizeSettings({ reminders: old, sound: { volume: 0.3 } });
  const ids = up.reminders.map((r) => r.id);
  // new built-in ones sit with the other built-in ones, the user's own stay last
  assert.deepEqual(ids, [...CORE, ...EXTRA, 'custom-a', 'custom-b']);
  const byId = Object.fromEntries(up.reminders.map((r) => [r.id, r]));
  assert.equal(byId.water.title, 'Sip sip');
  assert.equal(byId.water.intervalMin, 45);
  assert.equal(byId.water.enabled, false);
  assert.deepEqual(byId.meals.times, ['09:15', '14:00']);
  assert.equal(byId['custom-a'].title, 'Call mum');
  assert.deepEqual(byId['custom-a'].times, ['18:00']);
  assert.equal(byId['custom-b'].intervalMin, 300);
  for (const id of EXTRA) { assert.equal(byId[id].enabled, false, `${id} must arrive switched off`); assert.equal(byId[id].builtin, true); }
  assert.deepEqual(up.reminders.filter((r) => r.enabled).map((r) => r.id), ['eyes', 'stretch', 'face', 'meals', 'custom-a', 'custom-b']);
  assert.equal(up.sound.volume, 0.3);
  // doing it again changes nothing, and a new one the user switched on stays on
  const twice = sanitizeReminders(up.reminders);
  assert.deepEqual(twice, up.reminders);
  byId.brush.enabled = true;
  assert.equal(sanitizeReminders(up.reminders).find((r) => r.id === 'brush').enabled, true);
});

test('upgrade: old progress keeps working and the new reminders get a schedule', () => {
  const oldState = { schemaVersion: 1, points: 120, streak: 4, bestStreak: 6, lastYesDay: '2026-06-09', totalYes: 12,
    reminders: { eyes: { nextDue: T0 + 5 * MIN, refusals: 3 }, water: { nextDue: T0 + 9 * MIN, refusals: 0 } } };
  const s = make(sanitizeReminders(defaultReminders()), undefined, oldState);
  const st = s.getState();
  assert.equal(st.points, 120);
  assert.equal(st.streak, 4);
  assert.deepEqual(st.reminders.eyes, { nextDue: T0 + 5 * MIN, refusals: 3, lastYesAt: null });
  assert.deepEqual(Object.keys(st.reminders), [...CORE, ...EXTRA]);
  assert.equal(st.reminders.walk.nextDue, T0 + 120 * MIN);
  assert.equal(st.reminders.medicine.lastYesAt, null);
  // none of the new ones turn up on their own
  const ids = new Set(shown(s, T0, T0 + 14 * HOUR).map((x) => x.id));
  for (const id of EXTRA) assert.equal(ids.has(id), false, `${id} showed although it is off`);
});

test('restore defaults: the original five come back on and the others come back off', () => {
  // the list a user ended up with: one built-in reminder edited, some new ones on, one of their own
  const edited = sanitizeReminders([
    ...appReminders().map((r) => (r.id === 'brush' || r.id === 'walk' ? { ...r, enabled: true } : r)),
    rem('custom-x'),
  ]).filter((r) => r.id !== 'face');
  assert.equal(edited.find((r) => r.id === 'walk').enabled, true);
  // "Restore defaults" hands the original five to the sanitizer
  const restored = sanitizeReminders(defaultReminders());
  assert.deepEqual(restored.map((r) => r.id), [...CORE, ...EXTRA]);
  assert.deepEqual(restored.filter((r) => r.enabled).map((r) => r.id), CORE);
  // a built-in reminder that is missing from a list comes back switched off, never on
  const back = sanitizeReminders(edited);
  assert.equal(back.find((r) => r.id === 'face').enabled, false);
  assert.equal(back[back.length - 1].id, 'custom-x');
});

test('reminder lists: the user\'s own reminders keep their place when there are no built-in ones', () => {
  const list = sanitizeReminders([rem('mine', { breakSec: 9999 })]);
  assert.equal(list[0].id, 'mine');
  assert.equal(list[0].breakSec, 600);
  assert.deepEqual(list.slice(1).map((r) => r.id), [...CORE, ...EXTRA]);
  assert.equal(list.slice(1).some((r) => r.enabled), false);
});

// ---------------------------------------------------------------------------
// Gentle reminders: medicine, vitamins, eye drops
// ---------------------------------------------------------------------------

test('gentle: the catalog marks exactly medicine, vitamins and eye drops', () => {
  assert.deepEqual(ACTIVITIES.filter((a) => a.gentle).map((a) => a.id).sort(), [...GENTLE].sort());
  assert.equal(MAX_LEVEL, 6);
  for (const id of GENTLE) {
    assert.equal(isGentleReminder({ activity: id, icon: 'bell' }), true);
    assert.equal(needsTimes({ activity: id }), true);
  }
  // by icon when the reminder has no choice of its own; "none" switches the animation off and the rule with it
  assert.equal(isGentleReminder({ icon: 'pill' }), true);
  assert.equal(needsTimes({ icon: 'pill' }), false);
  assert.equal(isGentleReminder({ icon: 'pill', activity: 'none' }), false);
  assert.equal(isGentleReminder({ icon: 'pill', activity: 'water' }), false);
  assert.equal(isGentleReminder({ icon: 'water' }), false);
});

test('gentle: without a time it cannot be switched on, with one it runs at set times only', () => {
  for (const id of GENTLE) {
    const off = sanitizeReminder({ id, activity: id, enabled: true, type: 'interval', intervalMin: 30, times: [] });
    assert.equal(off.enabled, false, `${id} without times must be off`);
    assert.equal(off.type, 'fixed');
    const on = sanitizeReminder({ id, activity: id, enabled: true, type: 'interval', intervalMin: 30, times: ['08:00', '20:00'] });
    assert.equal(on.enabled, true);
    assert.equal(on.type, 'fixed');
    assert.deepEqual(on.times, ['08:00', '20:00']);
  }
  // times that are not times do not count
  assert.equal(sanitizeReminder({ id: 'm', activity: 'medicine', enabled: true, type: 'fixed', times: ['25:00', 'soon'] }).enabled, false);
  // switching every reminder on in one go still leaves them off
  const all = sanitizeReminders(appReminders().map((r) => ({ ...r, enabled: true })));
  assert.deepEqual(all.filter((r) => !r.enabled).map((r) => r.id), GENTLE);
  // a reminder of the user's own that only has the pill icon keeps the schedule they gave it
  const own = sanitizeReminder(rem('own', { icon: 'pill', intervalMin: 240 }));
  assert.equal(own.enabled, true);
  assert.equal(own.type, 'interval');
});

test('gentle: a medicine reminder without times is never due, whatever was saved', () => {
  // straight into the scheduler, switched on, with a due time in the past in the saved state
  const defs = [rem('medicine', { activity: 'medicine', enabled: true, type: 'fixed', times: [] }),
    rem('vitamins', { activity: 'vitamins', enabled: true, type: 'interval', intervalMin: 1 }),
    rem('water')];
  const state = { reminders: { medicine: { nextDue: T0 - HOUR, refusals: 0 }, vitamins: { nextDue: T0 - HOUR, refusals: 0 } } };
  const s = make(defs, undefined, state);
  const ids = new Set(shown(s, T0, T0 + 2 * DAY, MIN).map((x) => x.id));
  assert.deepEqual([...ids], ['water']);
  const st = s.status(T0 + 2 * DAY);
  for (const id of ['medicine', 'vitamins']) {
    const item = st.items.find((i) => i.id === id);
    assert.equal(item.enabled, false);
    assert.equal(item.needsTimes, true);
    assert.equal(item.nextDue, null);
  }
  assert.equal(st.items.find((i) => i.id === 'water').needsTimes, false);
  // asked for by hand (the Test button) it can still be looked at
  assert.equal(s.triggerNow('medicine', { now: T0 + 2 * DAY }).reminderId, 'medicine');
});

test('gentle: with a time set it comes at that time', () => {
  const start = at(2026, 6, 10, 7, 0);
  const defs = sanitizeReminders([{ ...extraReminders().find((r) => r.id === 'medicine'), enabled: true, times: ['08:00', '20:00'] }])
    .filter((r) => r.id === 'medicine');
  assert.equal(defs[0].enabled, true);
  const s = make(defs, undefined, null, start);
  const got = shown(s, start, at(2026, 6, 11, 9, 0));
  const hm = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  assert.deepEqual(got.map((x) => hm(x.t)), ['8:00', '20:00', '8:00']);
  assert.equal(s.status(at(2026, 6, 11, 9, 0)).items[0].needsTimes, false);
});

test('gentle: the ladder climbs to level 6 like every other reminder, and it stays there', () => {
  const s = make([rem('medicine', { activity: 'medicine', type: 'fixed', times: ['08:00'] }), rem('water')], { stayAtMax: true });
  let now = T0;
  const seen = [];
  for (let i = 0; i < 5; i++) {
    const { v, res } = round(s, 'medicine', 'no', now);
    seen.push([v.level, res.level]);
    assert.deepEqual([v.gentle, res.gentle, v.stay, res.stay], [true, true, false, false]);
    assert.equal(res.againInMin, 10);          // below the top it leaves and asks again later
    now += MIN;
  }
  assert.deepEqual(seen, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
  // the sixth No: top of the ladder, and with the setting on it stays until Yes
  const v = s.triggerNow('medicine', { now });
  assert.deepEqual([v.level, v.stay, v.gentle], [5, false, true]);
  const sixth = s.answer('no', { now });
  assert.deepEqual([sixth.level, sixth.stay, sixth.gentle, sixth.againInMin], [6, true, true, null]);
  assert.equal(s.status(now).activeStay, true);
  assert.equal(s.answer('snooze', { now }), null);           // staying: only Yes and No
  assert.equal(s.answer('dismiss', { now }), null);
  assert.deepEqual([s.answer('no', { now }).level, s.status(now).activeStay], [6, true]);   // No keeps it at 6
  const item = s.status(now).items.find((i) => i.id === 'medicine');
  assert.deepEqual([item.refusals, item.gentle, item.maxLevel], [6, true, 6]);
  // one Yes: back to calm, the time is recorded, the visit can end
  const yes = s.answer('yes', { now });
  assert.deepEqual([yes.prevLevel, yes.level, yes.stay, yes.lastYesAt], [6, 0, false, now]);
  assert.equal(s.status(now).activeStay, false);
  s.visitEnded({ now });
});

test('gentle: with "stay" switched off it leaves at level 6 and comes back later, still at 6', () => {
  const s = make([rem('vitamins', { activity: 'vitamins', type: 'fixed', times: ['08:00'] })], { stayAtMax: false });
  let now = T0;
  const levels = [];
  for (let i = 0; i < 8; i++) {
    const { v, res } = round(s, 'vitamins', 'no', now, { stay: false });
    levels.push(res.level);
    assert.deepEqual([v.stay, res.stay, res.againInMin], [false, false, 10]);
    now += MIN;
  }
  assert.deepEqual(levels, [1, 2, 3, 4, 5, 6, 6, 6]);
  assert.equal(s.status(now).activeStay, false);
});

test('gentle: snooze and dismiss work at every level below the top and do not change the level', () => {
  const s = make([rem('eyedrops', { activity: 'eyedrops', type: 'fixed', times: ['08:00'] })], { stayAtMax: true });
  let now = T0;
  for (let i = 0; i < 4; i++) { round(s, 'eyedrops', 'no', now); now += MIN; }
  const snoozed = round(s, 'eyedrops', 'snooze', now, { snoozeMin: 15 });
  assert.equal(snoozed.v.stay, false);
  assert.equal(snoozed.res.kind, 'snooze');
  assert.equal(snoozed.res.againInMin, 15);
  assert.equal(snoozed.res.level, 4);
  now += MIN;
  const dismissed = round(s, 'eyedrops', 'dismiss', now);
  assert.equal(dismissed.res.kind, 'dismiss');
  assert.equal(dismissed.res.level, 4);
  now += MIN;
  const timedOut = round(s, 'eyedrops', 'timeout', now);
  assert.deepEqual([timedOut.res.kind, timedOut.res.level], ['timeout', 4]);     // no answer never raises the level
  now += MIN;
  const yes = round(s, 'eyedrops', 'yes', now);
  assert.deepEqual([yes.res.prevLevel, yes.res.level], [4, 0]);
});

test('gentle: a saved or previewed level is kept up to 6, exactly as for any reminder', () => {
  const defs = [rem('pills', { icon: 'pill' }), rem('water')];       // gentle by its icon
  const st = sanitizeState({ reminders: { pills: { nextDue: T0, refusals: 6 }, water: { nextDue: T0, refusals: 9 } } }, defs, T0);
  assert.equal(st.reminders.pills.refusals, 6);
  assert.equal(st.reminders.water.refusals, 6);                       // nothing goes past the top
  const s = make(defs, { stayAtMax: true }, { reminders: { pills: { nextDue: T0, refusals: 6 } } });
  const v = s.triggerNow('pills', { now: T0 });
  assert.deepEqual([v.level, v.stay, v.gentle], [6, true, true]);
  s.answer('yes', { now: T0 });
  s.visitEnded({ now: T0, hold: true });
  // setLevel (preview and tests)
  assert.equal(s.setLevel('pills', 5), true);
  assert.equal(s.getState().reminders.pills.refusals, 5);
  s.setLevel('pills', 40);
  assert.equal(s.getState().reminders.pills.refusals, 6);
  s.setLevel('water', 5);
  // an angry reminder turned into a medicine one keeps its level
  s.setReminders([rem('pills', { icon: 'pill' }), rem('water', { activity: 'vitamins', type: 'fixed', times: ['10:00'] })], { now: T0 });
  assert.equal(s.getState().reminders.water.refusals, 5);
});

test('gentle: a character that is staying keeps staying when its reminder becomes a medicine one', () => {
  const s = make([rem('water')], { stayAtMax: true });
  let now = T0;
  for (let i = 0; i < 5; i++) { round(s, 'water', 'no', now); now += MIN; }
  s.triggerNow('water', { now });
  assert.equal(s.answer('no', { now }).stay, true);
  assert.equal(s.status(now).activeStay, true);
  s.setReminders([rem('water', { activity: 'medicine', type: 'fixed', times: ['08:00'] })], { now });
  assert.equal(s.status(now).activeStay, true);
  assert.deepEqual([s.status(now).items[0].refusals, s.status(now).items[0].gentle], [6, true]);
  assert.equal(s.answer('snooze', { now }), null);           // still only Yes and No
  assert.equal(s.answer('yes', { now }).level, 0);
});

// ---------------------------------------------------------------------------
// Last confirmed
// ---------------------------------------------------------------------------

test('last confirmed: every Yes is recorded per reminder, nothing else touches it', () => {
  const s = make([rem('medicine', { activity: 'medicine', type: 'fixed', times: ['08:00'] }), rem('water')]);
  const item = (id, now) => s.status(now).items.find((i) => i.id === id);
  assert.equal(item('medicine', T0).lastYesAt, null);
  assert.equal(s.getState().reminders.medicine.lastYesAt, null);

  const first = s.triggerNow('medicine', { now: T0 });
  assert.equal(first.lastYesAt, null);                       // never confirmed yet
  const r1 = s.answer('yes', { now: T0 + 2 * SEC });
  s.visitEnded({ now: T0 + 3 * SEC });
  assert.equal(r1.lastYesAt, T0 + 2 * SEC);
  assert.equal(r1.prevYesAt, null);
  assert.equal(item('medicine', T0 + MIN).lastYesAt, T0 + 2 * SEC);
  assert.equal(item('water', T0 + MIN).lastYesAt, null);     // per reminder
  assert.equal(s.getState().reminders.medicine.lastYesAt, T0 + 2 * SEC);

  // No, snooze, dismiss, timeout and a visit that is taken away leave it alone
  let now = T0 + 10 * MIN;
  for (const kind of ['no', 'snooze', 'dismiss', 'timeout']) {
    const { v, res } = round(s, 'medicine', kind, now);
    assert.equal(v.lastYesAt, T0 + 2 * SEC, 'the visit says when it was last confirmed');
    assert.equal(res.lastYesAt, T0 + 2 * SEC);
    now += MIN;
  }
  s.triggerNow('medicine', { now });
  s.visitEnded({ now, hold: true });
  assert.equal(item('medicine', now).lastYesAt, T0 + 2 * SEC);

  // the next Yes moves it and reports the one before
  const { v, res } = round(s, 'medicine', 'yes', T0 + 12 * HOUR);
  assert.equal(v.lastYesAt, T0 + 2 * SEC);
  assert.equal(res.prevYesAt, T0 + 2 * SEC);
  assert.equal(res.lastYesAt, T0 + 12 * HOUR);
  // and other reminders have their own
  round(s, 'water', 'yes', T0 + 13 * HOUR);
  assert.equal(item('water', T0 + 14 * HOUR).lastYesAt, T0 + 13 * HOUR);
  assert.equal(item('medicine', T0 + 14 * HOUR).lastYesAt, T0 + 12 * HOUR);
});

test('last confirmed: saved with the state, and still there after a restart or an edit', () => {
  const defs = [rem('medicine', { activity: 'medicine', type: 'fixed', times: ['08:00'] }), rem('water')];
  const s1 = make(defs);
  round(s1, 'medicine', 'yes', T0 + MIN);
  const text = JSON.stringify(s1.getState());
  const s2 = make(defs, undefined, JSON.parse(text), T0 + HOUR);
  assert.equal(s2.status(T0 + HOUR).items[0].lastYesAt, T0 + MIN);
  assert.equal(s2.triggerNow('medicine', { now: T0 + HOUR }).lastYesAt, T0 + MIN);
  s2.visitEnded({ now: T0 + HOUR, hold: true });
  // changing the times, switching it off and on, editing other reminders: the record stays
  s2.setReminders([{ ...defs[0], times: ['09:30', '21:30'] }, defs[1]], { now: T0 + 2 * HOUR });
  assert.equal(s2.status(T0 + 2 * HOUR).items[0].lastYesAt, T0 + MIN);
  s2.setReminders([{ ...defs[0], enabled: false }, defs[1], rem('new')], { now: T0 + 2 * HOUR });
  s2.setReminders([{ ...defs[0], enabled: true }, defs[1], rem('new')], { now: T0 + 3 * HOUR });
  assert.equal(s2.status(T0 + 3 * HOUR).items[0].lastYesAt, T0 + MIN);
  assert.equal(s2.status(T0 + 3 * HOUR).items[2].lastYesAt, null);
  // junk in a saved file becomes "never"
  for (const bad of ['yesterday', NaN, -5, 0, null, {}, Infinity]) {
    const st = sanitizeState({ reminders: { medicine: { nextDue: T0, refusals: 0, lastYesAt: bad } } }, defs, T0);
    assert.equal(st.reminders.medicine.lastYesAt, null);
  }
});

test('last confirmed: resetting progress clears points and streak but keeps the record', () => {
  const defs = [rem('medicine', { activity: 'medicine', type: 'fixed', times: ['08:00'] }), rem('water')];
  const s = make(defs);
  round(s, 'medicine', 'yes', T0 + MIN);
  round(s, 'water', 'yes', T0 + 2 * MIN);
  round(s, 'water', 'no', T0 + 3 * MIN);
  const st = s.getState();
  assert.ok(st.points > 0);
  // exactly what the app does for "Reset progress"
  const fresh = new Scheduler({
    reminders: defs, settings: undefined, now: T0 + 5 * MIN,
    state: { ...st, points: 0, streak: 0, bestStreak: 0, totalYes: 0, lastYesDay: null, history: {}, combo: 0, bestCombo: 0, badges: [] },
  });
  const after = fresh.status(T0 + 5 * MIN);
  assert.deepEqual([after.points, after.streak, after.totalYes, after.combo], [0, 0, 0, 0]);
  assert.equal(after.items[0].lastYesAt, T0 + MIN);
  assert.equal(after.items[1].lastYesAt, T0 + 2 * MIN);
});

test('status: every item says when it was last confirmed and how far its ladder goes', () => {
  const s = make(sanitizeReminders(defaultReminders()));
  const st = s.status(T0);
  assert.equal(st.items.length, CORE.length + EXTRA.length);
  for (const i of st.items) {
    assert.deepEqual(Object.keys(i).sort(), ['enabled', 'gentle', 'id', 'lastYesAt', 'maxLevel', 'needsTimes', 'nextDue', 'refusals']);
    assert.equal(i.lastYesAt, null);
    assert.equal(i.gentle, GENTLE.includes(i.id));
    assert.equal(i.maxLevel, 6);
    assert.equal(i.needsTimes, GENTLE.includes(i.id));
    assert.equal(i.enabled, CORE.includes(i.id));
  }
});

test('cooling down: only water, and only above level 3', async () => {
  const { quenches, getActivity: get } = await import('../src/shared/activities.js');
  assert.deepEqual([0, 3, 4, 5, 6].map((l) => quenches(get('water'), l)), [false, false, true, true, true]);
  assert.equal(quenches(get('brush'), 6), false);
  assert.equal(quenches(null, 6), false);
});
