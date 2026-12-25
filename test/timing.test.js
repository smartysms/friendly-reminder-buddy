// The wait for an answer, the gap and the reminders have to fit together, and nothing due may get lost.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkTiming, tooFrequent, sanitizeSettings, defaultAppSettings, SETTINGS_VERSION } from '../src/shared/defaults.js';
import { Scheduler, defaultSchedulerSettings } from '../src/shared/scheduler.js';

const MIN = 60000;
const T0 = new Date(2026, 0, 5, 9, 0, 0).getTime();
const every = (id, intervalMin, more = {}) => ({ id, title: id, enabled: true, type: 'interval', intervalMin, times: [], awayPolicy: 'keep', ...more });
const at = (id, times, more = {}) => ({ id, title: id, enabled: true, type: 'fixed', intervalMin: 0, times, lateSkipMin: 60, ...more });
const timing = (more = {}) => ({ ...defaultSchedulerSettings(), ...more });

test('the wait is 2 minutes by default, and an old saved default moves to it', () => {
  assert.equal(defaultSchedulerSettings().noAnswerSec, 120);
  assert.equal(sanitizeSettings({ schemaVersion: 1, scheduler: { noAnswerSec: 60 } }).scheduler.noAnswerSec, 120);
  assert.equal(sanitizeSettings({ schemaVersion: 1, scheduler: { noAnswerSec: 90 } }).scheduler.noAnswerSec, 90);
  assert.equal(sanitizeSettings({ schemaVersion: SETTINGS_VERSION, scheduler: { noAnswerSec: 60 } }).scheduler.noAnswerSec, 60);
});

test('the shipped settings have no timing problems', () => {
  const s = defaultAppSettings();
  assert.deepEqual(checkTiming(s.scheduler, s.reminders), { errors: {}, warnings: [] });
});

test('values outside the limits are named by field', () => {
  const { errors } = checkTiming(timing({ noAnswerSec: 10, askAgainMin: 0, timeoutAgainMin: 999, minGapMin: NaN }), []);
  assert.deepEqual(Object.keys(errors).sort(), ['askAgainMin', 'minGapMin', 'noAnswerSec', 'timeoutAgainMin']);
  assert.match(errors.noAnswerSec, /30 to 600/);
});

test('wait plus gap must fit the shortest enabled interval; equal is fine', () => {
  assert.deepEqual(checkTiming(timing(), [every('a', 5)]).errors, {});
  const { errors } = checkTiming(timing(), [every('a', 4), every('b', 60)]);
  assert.match(errors.noAnswerSec, /5 minutes.*"a" repeats every 4/);
  assert.ok(errors.minGapMin);
  assert.deepEqual(checkTiming(timing(), [every('a', 4, { enabled: false })]).errors, {});
  assert.equal(tooFrequent(timing(), [at('x', ['08:00'])]).length, 0);
});

test('set times closer than wait plus gap are explained, once per pair and across midnight', () => {
  const warn = (list) => checkTiming(timing(), list).warnings;
  assert.equal(warn([at('a', ['08:00']), at('b', ['08:04'])]).length, 1);
  assert.equal(warn([at('a', ['08:00']), at('b', ['08:00'])]).length, 1);
  assert.equal(warn([at('a', ['23:58']), at('b', ['00:01'])]).length, 1);
  assert.equal(warn([at('a', ['08:00']), at('b', ['08:05'])]).length, 0);
  assert.equal(warn([at('a', ['08:00'])]).length, 0);
  assert.match(checkTiming(timing({ minGapMin: 20 }), []).warnings[0], /20 minutes/);
});

test('two reminders due together are shown one after the other', () => {
  const s = new Scheduler({ reminders: [at('a', ['09:01']), at('b', ['09:01'])], settings: timing(), now: T0 });
  let now = T0 + MIN;
  assert.equal(s.tick({ now }).show.reminderId, 'a');
  assert.equal(s.tick({ now: now += 5000 }).show, null);
  s.answer('timeout', { now: now += 2 * MIN });
  s.visitEnded({ now });
  assert.equal(s.tick({ now: now += MIN }).hold, 'gap');
  assert.equal(s.tick({ now: now += 2 * MIN }).show.reminderId, 'b');
});

test('a reminder waiting behind a level 6 stay survives hours of it, and time away', () => {
  for (const awayPolicy of ['keep', 'reset']) {
    const s = new Scheduler({ reminders: [every('stay', 30), at('lunch', ['09:10']), every('water', 60, { awayPolicy })],
      settings: { ...timing(), stayAtMax: true }, now: T0 });
    s.setLevel('stay', 6);
    s.state.reminders.stay.nextDue = T0;
    let now = T0;
    assert.equal(s.tick({ now }).show.stay, true);
    for (; now < T0 + 180 * MIN; now += MIN) assert.equal(s.tick({ now }).show, null);
    s.tick({ now, idleMs: 10 * MIN });
    s.tick({ now: now += 5000 });                         // back at the desk
    s.answer('yes', { now });
    s.visitEnded({ now });
    s.tick({ now: now += MIN, idleMs: 10 * MIN });        // away once more, in the gap
    s.tick({ now: now += 5000 });
    assert.equal(s.tick({ now: now += 4 * MIN }).show.reminderId, 'lunch');
    s.answer('yes', { now });
    s.visitEnded({ now });
    if (awayPolicy === 'keep') assert.equal(s.tick({ now: now += 4 * MIN }).show.reminderId, 'water');
  }
});

test('a set time that is late because the user was away is still skipped', () => {
  const s = new Scheduler({ reminders: [at('lunch', ['09:10'])], settings: timing(), now: T0 });
  s.tick({ now: T0, idleMs: 10 * MIN });
  assert.equal(s.tick({ now: T0 + 120 * MIN }).show, null);
});

test('the main process refuses timings and reminders that clash', { skip: !mock.module && 'needs --experimental-test-module-mocks' }, async () => {
  const electron = { powerMonitor: {}, nativeTheme: {}, globalShortcut: {} };
  mock.module('electron', { [Number(process.versions.node.split('.')[0]) >= 25 ? 'exports' : 'namedExports']: electron });
  const { Engine } = await import('../src/main/engine.js');
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-timing-'));
  try {
    const old = defaultAppSettings();
    old.schemaVersion = 1; old.scheduler.noAnswerSec = 60;
    fs.writeFileSync(path.join(userDir, 'settings.json'), JSON.stringify(old));
    const e = new Engine({ userDir, overlay: { send() {} }, characters: { has: () => true, descriptor: () => null } });
    e.load();
    const saved = () => JSON.parse(fs.readFileSync(path.join(userDir, 'settings.json'), 'utf8'));
    assert.equal(saved().scheduler.noAnswerSec, 120);
    const sched = (more) => ({ scheduler: { ...e.settings.scheduler, ...more } });

    e.applySettings(sched({ minGapMin: 19 }));                        // 21 min, eyes repeat every 20
    assert.ok(e.timingRejected.minGapMin);
    assert.equal(saved().scheduler.minGapMin, 3);
    e.applySettings(sched({ noAnswerSec: 5 }));                       // out of range: refused, not bent into shape
    assert.ok(e.timingRejected.noAnswerSec);
    assert.equal(e.settings.scheduler.noAnswerSec, 120);
    e.applySettings(sched({ noAnswerSec: 180 }));
    assert.equal(e.timingRejected, null);
    assert.equal(saved().scheduler.noAnswerSec, 180);

    const withEyes = (intervalMin) => e.settings.reminders.map((r) => (r.id === 'eyes' ? { ...r, intervalMin } : r));
    assert.deepEqual(e.applyReminders(withEyes(5)).ids, ['eyes']);
    assert.equal(e.settings.reminders.find((r) => r.id === 'eyes').intervalMin, 20);
    assert.ok(Array.isArray(e.applyReminders(withEyes(6))));

    // a clash saved by an older version does not block unrelated changes, and can be stepped out of
    e.settings.scheduler.minGapMin = 30;
    assert.ok(Array.isArray(e.applyReminders(e.settings.reminders)));
    e.applySettings({ sound: { enabled: false, volume: 0 } });
    assert.equal(e.timingRejected, null);
    e.applySettings(sched({ minGapMin: 25 }));
    assert.equal(e.settings.scheduler.minGapMin, 25);
  } finally { fs.rmSync(userDir, { recursive: true, force: true }); }
});
