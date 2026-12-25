import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultWater, sanitizeWater, waterGoal, glassesFor, waterInterval, waterStatus, waterText, sanitizeWaterLog } from '../src/shared/water.js';
import { Scheduler, dayKey } from '../src/shared/scheduler.js';
import { sanitizeSettings, defaultAppSettings, SETTINGS_VERSION } from '../src/shared/defaults.js';

const MIN = 60000; const HOUR = 60 * MIN;
const at = (h, m = 0, day = 10) => new Date(2026, 5, day, h, m).getTime();
const w = (x = {}) => sanitizeWater({ ...defaultWater(), ...x });
const water = { id: 'water', title: 'Water', message: '', icon: 'water', enabled: true, type: 'interval', intervalMin: 60, builtin: true, awayPolicy: 'keep' };
const make = (profile, now = at(9), state) => new Scheduler({ reminders: [water], settings: { water: profile }, now, state });
const ask = (s, now, kind) => { assert.ok(s.triggerNow('water', { now })); const out = s.answer(kind, { now }); s.visitEnded({ now }); return out; };

test('water: the goal without and with details', () => {
  assert.equal(waterGoal(w()), 2000);
  assert.equal(glassesFor(w()), 8);
  assert.equal(waterInterval(w()), 100);                                 // 13 hours / 8 glasses
  assert.equal(waterGoal(w({ sex: 'female' })), 1750);
  assert.equal(waterGoal(w({ sex: 'male' })), 2250);
  assert.equal(waterGoal(w({ weightKg: 70 })), 2000);
  assert.equal(waterGoal(w({ weightKg: 120, sex: 'male' })), 3000);      // capped
  assert.equal(waterGoal(w({ weightKg: 40, sex: 'female' })), 1500);
  assert.equal(waterGoal(w({ hotClimate: true })), 2500);
  assert.equal(waterGoal(w({ exerciseMin: 30 })), 2250);
  assert.equal(waterGoal(w({ sex: 'female', weightKg: 60, breastfeeding: true })), 2500);
  assert.equal(waterGoal(w({ weightKg: 120, exerciseMin: 300, hotClimate: true })), 3500);
  assert.ok(waterInterval(w({ glassMl: 50 })) >= 45);
});

test('water: a fluid limit means no computed goal, and an own amount is taken as it is', () => {
  assert.equal(waterGoal(w({ restricted: true, weightKg: 90, hotClimate: true })), null);
  assert.equal(glassesFor(w({ restricted: true })), null);
  assert.equal(waterGoal(w({ restricted: true, ownGoalMl: 800 })), 800);
  assert.equal(waterGoal(w({ ownGoalMl: 800 })), 2000);                  // only with a limit
});

test('water: bad details are dropped, there is no height or BMI', () => {
  const s = sanitizeWater({ weightKg: 'x', sex: 'other', exerciseMin: -5, glassMl: 9, start: '22:00', end: '09:00', heightCm: 180, bmi: 22, pregnant: 'yes' });
  assert.deepEqual(s, defaultWater());
  assert.equal(sanitizeWater({ sex: 'male', pregnant: true }).pregnant, false);
  assert.equal(sanitizeWater({ weightKg: '' }).weightKg, null);
  for (const raw of [null, 5, 'x', []]) assert.deepEqual(sanitizeWater(raw), defaultWater());
  assert.deepEqual(sanitizeWaterLog({ day: 'x', entries: [1] }), { day: null, entries: [] });
});

test('water: Yes counts a glass, No does not, and the count starts again the next day', () => {
  const s = make(w());
  assert.equal(ask(s, at(9), 'yes').water.glasses, 1);
  assert.equal(ask(s, at(10), 'no').water, null);
  assert.equal(s.status(at(10)).water.glasses, 1);
  assert.equal(waterText(s.status(at(10)).water), '1 of 8 glasses today');
  assert.equal(s.status(at(9, 0, 11)).water.glasses, 0);
  const again = make(w(), at(11), JSON.parse(JSON.stringify(s.getState())));
  assert.equal(again.status(at(11)).water.glasses, 1);                   // survives a restart
  assert.equal(again.addWater(-1, at(11)).glasses, 0);
  assert.equal(again.addWater(-1, at(11)).glasses, 0);
});

test('water: at the goal there are no more reminders and no more anger until tomorrow', () => {
  const s = make(w());
  ask(s, at(9), 'no'); ask(s, at(9, 10), 'no');
  assert.equal(s.getState().reminders.water.refusals, 2);
  let res = null;
  for (let i = 0; i < 8; i++) res = s.addWater(1, at(10 + i));
  assert.equal(res.reachedNow, true);
  assert.equal(s.getState().reminders.water.refusals, 0);
  for (let t = at(17, 5); t < at(23, 55); t += 5 * MIN) assert.equal(s.tick({ now: t, idleMs: 0 }).show, null);
  assert.equal(s.status(at(18)).items[0].nextDue, at(8, 0, 11));
  // asked by hand after the goal: a No costs nothing
  const no = ask(s, at(18), 'no');
  assert.equal(s.getState().reminders.water.refusals, 0);
  assert.ok(!no.stay);
  let first = null;
  for (let t = at(7, 0, 11); t < at(10, 0, 11) && !first; t += MIN) if (s.tick({ now: t, idleMs: 0 }).show) first = t;
  assert.ok(first >= at(8, 0, 11) && first < at(8, 5, 11));
});

test('water: nobody with a fluid limit is pushed, and none outside the drinking day', () => {
  const s = make(w({ restricted: true }));
  for (let i = 0; i < 7; i++) assert.ok(!ask(s, at(9, i * 5), 'no').stay);
  assert.equal(s.getState().reminders.water.refusals, 0);
  const late = make(w(), at(20, 30));
  for (let t = at(21, 0); t < at(23, 50); t += 5 * MIN) assert.equal(late.tick({ now: t, idleMs: 0 }).show, null);
});

test('water: three glasses within an hour say slow down', () => {
  const log = (mins) => ({ day: dayKey(at(12)), entries: mins.map((m) => ({ at: at(12) - m * MIN, ml: 250 })) });
  assert.equal(waterStatus(w(), log([1, 20, 50]), dayKey(at(12)), at(12)).fast, true);
  assert.equal(waterStatus(w(), log([1, 20, 70]), dayKey(at(12)), at(12)).fast, false);
});

test('water: without a profile nothing is counted or held back', () => {
  const s = new Scheduler({ reminders: [water], now: at(22) });
  assert.equal(s.status(at(22)).water, null);
  assert.equal(s.addWater(1, at(22)), null);
  assert.ok(s.tick({ now: at(23, 1), idleMs: 0 }).show);
});

test('a sunscreen follow-up only ever moves the next visit closer', () => {
  const s = new Scheduler({ reminders: [{ ...water, id: 'sun', icon: 'sun', activity: 'sunscreen', type: 'fixed', times: ['08:30'] }], now: at(9) });
  assert.equal(s.followUp('sun', 120, at(9)), true);
  assert.equal(s.getState().reminders.sun.nextDue, at(11));
  s.followUp('sun', 240, at(9));
  assert.equal(s.getState().reminders.sun.nextDue, at(11));
  assert.equal(s.followUp('nope', 120, at(9)), false);
});

test('settings: the water interval follows the goal, and older files keep what the user changed', () => {
  const d = defaultAppSettings();
  assert.deepEqual(d.water, defaultWater());
  const pick = (s, id) => s.reminders.find((r) => r.id === id);
  assert.equal(pick(sanitizeSettings({ ...d, water: { hotClimate: true } }), 'water').intervalMin, waterInterval(w({ hotClimate: true })));
  const old = (over = {}) => ({ ...d, schemaVersion: 2, water: undefined, reminders: d.reminders.map((r) => {
    const was = { stretch: { title: 'Stretch and fix your posture', message: 'Stand up, roll your shoulders and reach for the ceiling.', breakSec: 30 }, water: { intervalMin: 60 }, brush: { breakSec: 0 } }[r.id];
    return { ...r, ...was, ...over[r.id] };
  }) });
  const up = sanitizeSettings(old());
  assert.equal(up.schemaVersion, SETTINGS_VERSION);
  assert.equal(pick(up, 'stretch').breakSec, 60); assert.equal(pick(up, 'brush').breakSec, 120);
  assert.equal(pick(up, 'water').intervalMin, 100); assert.equal(up.water.spread, true);
  const mine = sanitizeSettings(old({ stretch: { breakSec: 45, title: 'My stretch' }, water: { intervalMin: 30 } }));
  assert.equal(pick(mine, 'stretch').breakSec, 45); assert.equal(pick(mine, 'stretch').title, 'My stretch');
  assert.equal(pick(mine, 'water').intervalMin, 30); assert.equal(mine.water.spread, false);
  assert.deepEqual(sanitizeSettings(mine), mine);                        // and it stays that way
});
