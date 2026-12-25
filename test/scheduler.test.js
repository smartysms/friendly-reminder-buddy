// Scheduler unit tests. Numbers in the test names refer to SPEC.md 10.3.
// The zone is fixed first so the daylight-saving cases are deterministic.
process.env.TZ = 'America/New_York';

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Scheduler,
  SCHEMA_VERSION,
  defaultReminders,
  defaultSchedulerSettings,
  sanitizeState,
} from '../src/shared/scheduler.js';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

/** Local wall-clock time to epoch ms (month is 1-based). */
const at = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0).getTime();
const local = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const T0 = at(2026, 6, 10, 9, 0); // an ordinary Wednesday morning, no DST change

function rem(id, intervalMin, extra = {}) {
  return {
    id, title: id, message: '', icon: 'bell', enabled: true, type: 'interval',
    intervalMin, times: [], awayPolicy: 'keep', lateSkipMin: 0, breakSec: 0, builtin: false,
    ...extra,
  };
}

function meals(extra = {}) {
  return { ...defaultReminders().find((r) => r.id === 'meals'), ...extra };
}

function make(reminders, now = T0, settings, state = null) {
  return new Scheduler({ reminders, settings, state, now });
}

/**
 * Drives the scheduler through virtual time, one tick per `step`.
 * `onShow` returns the answer to give ('yes' by default) or null to leave the
 * visit open. Returns every visit that was shown.
 */
function sim(s, from, to, opts = {}) {
  const {
    step = 5 * SEC,
    idleMs = () => 0,
    locked = () => false,
    blocked = () => false,
    onShow = () => 'yes',
    onTick = null,
  } = opts;
  const shows = [];
  for (let t = from; t <= to; t += step) {
    const r = s.tick({ now: t, idleMs: idleMs(t), locked: locked(t), blocked: blocked(t) });
    if (onTick) onTick(t, r);
    if (r.show) {
      const kind = onShow(r.show, t);
      let res = null;
      if (kind) {
        res = s.answer(kind, { now: t });
        s.visitEnded({ now: t });
      }
      shows.push({ t, id: r.show.reminderId, level: r.show.level, res });
    }
  }
  return shows;
}

const offsets = (shows, base = T0) => shows.map((x) => `${x.id}@${(x.t - base) / MIN}`);

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

test('defaults: reminders and settings match the specification', () => {
  const list = defaultReminders();
  const byId = Object.fromEntries(list.map((r) => [r.id, r]));
  assert.deepEqual(list.map((r) => r.id), ['eyes', 'water', 'stretch', 'face', 'meals']);
  assert.equal(byId.eyes.intervalMin, 20);
  assert.equal(byId.eyes.awayPolicy, 'reset');
  assert.equal(byId.eyes.breakSec, 20);
  assert.equal(byId.water.intervalMin, 100);
  assert.equal(byId.water.awayPolicy, 'keep');
  assert.equal(byId.stretch.intervalMin, 50);
  assert.equal(byId.stretch.awayPolicy, 'reset');
  assert.equal(byId.stretch.breakSec, 60);
  assert.equal(byId.face.intervalMin, 180);
  assert.equal(byId.face.awayPolicy, 'keep');
  assert.equal(byId.meals.type, 'fixed');
  assert.deepEqual(byId.meals.times, ['08:30', '13:00', '20:00']);
  assert.equal(byId.meals.lateSkipMin, 60);
  for (const r of list) {
    assert.equal(r.enabled, true);
    assert.equal(r.builtin, true);
    assert.ok(r.title.length > 0 && r.message.length > 0 && r.icon.length > 0);
    // ASCII only: no emoji in the copy
    assert.ok(/^[\x20-\x7E]+$/.test(r.title + r.message), `non-ASCII text in ${r.id}`);
  }
  assert.deepEqual(defaultSchedulerSettings(), {
    minGapMin: 3, awayAfterMin: 5, askAgainMin: 10, timeoutAgainMin: 10, noAnswerSec: 120,
    pointsPerYes: 10, activeHours: { enabled: false, start: '08:00', end: '22:00' },
  });
  // fresh copies every call
  defaultReminders()[0].title = 'changed';
  assert.equal(defaultReminders()[0].title, 'Rest your eyes');
});

// ---------------------------------------------------------------------------
// 1. An interval reminder fires at the right time, not early, and only once.
// ---------------------------------------------------------------------------

test('1: interval reminder fires exactly at its time and once per interval', () => {
  const s = make([rem('eyes', 20)]);
  const shows = sim(s, T0, T0 + 79 * MIN + 55 * SEC);
  assert.deepEqual(offsets(shows), ['eyes@20', 'eyes@40', 'eyes@60']);
  // not early: the tick 5 seconds before the first one showed nothing
  const s2 = make([rem('eyes', 20)]);
  assert.equal(s2.tick({ now: T0 + 20 * MIN - 5 * SEC }).show, null);
  assert.equal(s2.tick({ now: T0 + 20 * MIN - 1 }).show, null);
  assert.equal(s2.tick({ now: T0 + 20 * MIN }).show.reminderId, 'eyes');
});

test('1: an unanswered visit is not shown a second time', () => {
  const s = make([rem('eyes', 20), rem('water', 25)]);
  const holds = new Set();
  const shows = sim(s, T0, T0 + 3 * HOUR, {
    onShow: () => null, // never answer
    onTick: (t, r) => { if (t > T0 + 20 * MIN) holds.add(r.hold); },
  });
  assert.deepEqual(offsets(shows), ['eyes@20']);
  assert.deepEqual([...holds], ['active']); // water also had to wait: one visit at a time
  assert.equal(s.status(T0 + 3 * HOUR).activeReminderId, 'eyes');
});

test('1: a visit carries the reminder definition and a refusal level', () => {
  const s = make(defaultReminders());
  const r = s.tick({ now: T0 + 20 * MIN });
  assert.equal(r.show.reminderId, 'eyes');
  assert.equal(r.show.reminder.title, 'Rest your eyes');
  assert.equal(r.show.reminder.breakSec, 20);
  assert.equal(r.show.level, 0);
  assert.equal(r.show.forced, false);
  assert.equal(r.hold, null);
  assert.equal(r.away, false);
});

// ---------------------------------------------------------------------------
// 2. Two due together: one shows, the other waits for the gap.
// ---------------------------------------------------------------------------

test('2: two reminders due together are separated by the minimum gap', () => {
  const s = make([rem('a', 20), rem('b', 20)]);
  const gapHolds = [];
  const shows = sim(s, T0, T0 + 30 * MIN, {
    onTick: (t, r) => { if (r.hold === 'gap') gapHolds.push(t); },
  });
  assert.deepEqual(offsets(shows), ['a@20', 'b@23']);
  assert.equal(gapHolds[0], T0 + 20 * MIN + 5 * SEC);
  assert.equal(gapHolds[gapHolds.length - 1], T0 + 23 * MIN - 5 * SEC);
});

test('2: the gap counts from the end of the visit, not from its start', () => {
  const s = make([rem('a', 20), rem('b', 20)]);
  assert.equal(s.tick({ now: T0 + 20 * MIN }).show.reminderId, 'a');
  // the visit lasts 90 seconds
  assert.equal(s.tick({ now: T0 + 21 * MIN }).hold, 'active');
  s.answer('yes', { now: T0 + 21 * MIN });
  assert.equal(s.tick({ now: T0 + 21 * MIN + 10 * SEC }).hold, 'active'); // still leaving
  s.visitEnded({ now: T0 + 21 * MIN + 30 * SEC });
  assert.equal(s.tick({ now: T0 + 24 * MIN + 25 * SEC }).hold, 'gap');
  assert.equal(s.tick({ now: T0 + 24 * MIN + 30 * SEC }).show.reminderId, 'b');
});

test('2: a configurable gap is honoured', () => {
  const s = make([rem('a', 20), rem('b', 20)], T0, { minGapMin: 7 });
  assert.deepEqual(offsets(sim(s, T0, T0 + 35 * MIN)), ['a@20', 'b@27']);
});

// ---------------------------------------------------------------------------
// 3. Blocked by fullscreen for an hour.
// ---------------------------------------------------------------------------

/** The defaults with water once an hour. */
const hourlyWater = () => defaultReminders().map((r) => (r.id === 'water' ? { ...r, intervalMin: 60 } : r));

test('3: after an hour of fullscreen each reminder visits exactly once, spaced by the gap', () => {
  const s = make(hourlyWater());
  const holdsWhileBlocked = new Set();
  const shows = sim(s, T0, T0 + 79 * MIN + 55 * SEC, {
    blocked: (t) => t < T0 + 60 * MIN,
    onTick: (t, r) => { if (t < T0 + 60 * MIN) holdsWhileBlocked.add(r.hold); },
  });
  // eyes came due 3 times, stretch and water once: one visit each, none lost
  assert.deepEqual(offsets(shows), ['eyes@60', 'stretch@63', 'water@66']);
  assert.deepEqual([...holdsWhileBlocked], ['fullscreen']);
  // and afterwards the normal rhythm continues from the answers
  const later = sim(s, T0 + 80 * MIN, T0 + 115 * MIN);
  assert.deepEqual(offsets(later), ['eyes@80', 'eyes@100', 'stretch@113']);
});

// ---------------------------------------------------------------------------
// 4. Away for 5 minutes.
// ---------------------------------------------------------------------------

test('4: away resets eyes, keeps water, and nothing shows while away', () => {
  const s = make(hourlyWater());
  const idleFrom = T0 + 14 * MIN;   // hands off the keyboard at 09:14
  const back = T0 + 30 * MIN;       // back at 09:30
  const awayTicks = [];
  const shows = sim(s, T0, T0 + 65 * MIN, {
    idleMs: (t) => (t > idleFrom && t < back ? t - idleFrom : 0),
    onTick: (t, r) => { if (r.away) awayTicks.push(t); assert.equal(r.away, r.hold === 'away'); },
  });
  // away starts once idle reaches 5 minutes (09:19) and ends at 09:30
  assert.equal(awayTicks[0], T0 + 19 * MIN);
  assert.equal(awayTicks[awayTicks.length - 1], back - 5 * SEC);
  // eyes was due at 09:20, in the middle of the away period: not shown then,
  // and reset to 20 minutes after the return. Water kept its original time.
  // Stretch (reset policy, originally 09:50) moved to 10:20.
  assert.deepEqual(offsets(shows), ['eyes@50', 'water@60']);
  assert.equal(s.getState().reminders.stretch.nextDue, back + 50 * MIN);
});

test('4: idle below the threshold is not away', () => {
  const s = make([rem('eyes', 20, { awayPolicy: 'reset' })]);
  const idleFrom = T0 + 16 * MIN;
  const shows = sim(s, T0, T0 + 25 * MIN, {
    idleMs: (t) => (t > idleFrom && t < T0 + 20 * MIN + 30 * SEC ? t - idleFrom : 0),
  });
  assert.deepEqual(offsets(shows), ['eyes@20']); // idle was only 4 minutes
});

test('4: a locked screen is away at once, whatever the idle time', () => {
  const s = make([rem('eyes', 20, { awayPolicy: 'reset' }), rem('water', 22)]);
  const lockFrom = T0 + 19 * MIN;
  const unlock = T0 + 25 * MIN;
  const shows = sim(s, T0, T0 + 50 * MIN, { locked: (t) => t >= lockFrom && t < unlock });
  // water (keep) waits for the gap after the return; eyes restarts
  assert.deepEqual(offsets(shows), ['water@28', 'eyes@45', 'water@50']);
});

// ---------------------------------------------------------------------------
// 5. Sleep for 3 hours: no burst of visits on wake.
// ---------------------------------------------------------------------------

test('5: waking from a 3 hour sleep does not produce a burst', () => {
  const s = make(defaultReminders());
  assert.deepEqual(sim(s, T0, T0 + 10 * MIN), []);
  const wake = T0 + 3 * HOUR + 10 * MIN; // 12:10, no ticks happened in between
  const shows = sim(s, wake, wake + 19 * MIN + 55 * SEC);
  // Without the rules, eyes, stretch, water and face would all fire at 12:10.
  // Eyes and stretch restart; water and face (keep) come one at a time, the
  // first only after the minimum gap.
  assert.deepEqual(offsets(shows, wake), ['water@3', 'face@6']);
  const st = s.getState();
  assert.equal(st.reminders.eyes.nextDue, wake + 20 * MIN);
  assert.equal(st.reminders.stretch.nextDue, wake + 50 * MIN);
});

test('5: restarting the app after a long time behaves like waking up', () => {
  const s1 = make(defaultReminders());
  sim(s1, T0, T0 + 10 * MIN);
  const saved = JSON.parse(JSON.stringify(s1.getState()));
  const start = T0 + 5 * HOUR + 30 * MIN; // 14:30, lunch at 13:00 was missed by more than an hour
  const s2 = make(defaultReminders(), start, undefined, saved);
  const shows = sim(s2, start, start + 2 * MIN + 55 * SEC);
  assert.deepEqual(shows, []);
  const next = sim(s2, start + 3 * MIN, start + 10 * MIN);
  assert.deepEqual(offsets(next, start), ['water@3', 'face@6']);
  assert.equal(local(s2.getState().reminders.meals.nextDue), '2026-06-10 20:00:00'); // lunch skipped
});

test('5: a meal that is exactly at the late limit is still shown after a restart', () => {
  const s1 = make([meals()], at(2026, 6, 10, 12, 0));
  sim(s1, at(2026, 6, 10, 12, 0), at(2026, 6, 10, 12, 10));
  const saved = JSON.parse(JSON.stringify(s1.getState()));
  const start = at(2026, 6, 10, 14, 0); // 60 minutes late is not "more than 60"
  const s2 = make([meals()], start, undefined, saved);
  assert.deepEqual(offsets(sim(s2, start, start + 10 * MIN), start), ['meals@3']);
});

// ---------------------------------------------------------------------------
// 6. Every No raises the level by one up to 6, then it stays at 6. Yes resets it.
// ---------------------------------------------------------------------------

test('6: refusals escalate to level 6, stay there, and yes resets them', () => {
  const s = make([rem('water', 60)]);
  const answers = ['no', 'no', 'no', 'no', 'no', 'no', 'no', 'yes'];
  let i = 0;
  const shows = sim(s, T0, T0 + 191 * MIN, { onShow: () => answers[i++] || 'yes' });
  // asked again 10 minutes after each no; a full interval after the yes
  assert.deepEqual(offsets(shows), ['water@60', 'water@70', 'water@80', 'water@90', 'water@100', 'water@110', 'water@120', 'water@130', 'water@190']);
  assert.deepEqual(shows.map((x) => x.level), [0, 1, 2, 3, 4, 5, 6, 6, 0]);      // level shown on arrival
  assert.deepEqual(shows.slice(0, 8).map((x) => x.res.level), [1, 2, 3, 4, 5, 6, 6, 0]); // level after the answer
  assert.deepEqual(shows.slice(0, 8).map((x) => x.res.prevLevel), [0, 1, 2, 3, 4, 5, 6, 6]);
  assert.deepEqual(shows.slice(0, 7).map((x) => x.res.againInMin), [10, 10, 10, 10, 10, 10, 10]);
  assert.equal(shows[7].res.againInMin, 60);
  // a no earns nothing
  assert.deepEqual(shows.slice(0, 7).map((x) => x.res.pointsAwarded), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(shows[7].res.pointsAwarded, 10);
  assert.deepEqual(s.status(T0 + 191 * MIN).today, { yes: 2, no: 7, snooze: 0 });
});

test('6: refusal levels are tracked per reminder', () => {
  const s = make([rem('a', 20), rem('b', 30)]);
  const shows = sim(s, T0, T0 + 45 * MIN, { onShow: (v) => (v.reminderId === 'a' ? 'no' : 'yes') });
  assert.deepEqual(offsets(shows), ['a@20', 'a@30', 'b@33', 'a@40']);
  assert.deepEqual(shows.map((x) => x.level), [0, 1, 0, 2]);
});

// ---------------------------------------------------------------------------
// 7. Snooze, dismiss and timeout.
// ---------------------------------------------------------------------------

test('7: snooze, dismiss and timeout set the right next time and keep the level', () => {
  const s = make([rem('water', 60)]);
  // build up refusal level 2 first
  let now = T0;
  for (let i = 0; i < 2; i++) {
    assert.ok(s.triggerNow('water', { now }));
    assert.equal(s.answer('no', { now }).level, i + 1);
    s.visitEnded({ now });
    now += MIN;
  }
  const cases = [
    ['snooze', { snoozeMin: 5 }, 5],
    ['snooze', { snoozeMin: 15 }, 15],
    ['snooze', {}, 10],                 // default
    ['snooze', { snoozeMin: 'soon' }, 10], // nonsense falls back to the default
    ['dismiss', {}, 60],                // full interval
    ['timeout', {}, 10],                // asks again in 10 minutes
  ];
  for (const [kind, extra, minutes] of cases) {
    const v = s.triggerNow('water', { now });
    assert.equal(v.level, 2, `${kind}: level on arrival`);
    const res = s.answer(kind, { now, ...extra });
    assert.equal(res.kind, kind);
    assert.equal(res.nextDue, now + minutes * MIN, `${kind} ${JSON.stringify(extra)}`);
    assert.equal(res.againInMin, minutes);
    assert.equal(res.level, 2, `${kind}: level unchanged`);
    assert.equal(res.pointsAwarded, 0);
    assert.equal(s.getState().reminders.water.nextDue, now + minutes * MIN);
    s.visitEnded({ now });
    now += MIN;
  }
  assert.equal(s.status(now).points, 0);
  assert.equal(s.status(now).streak, 0);
});

test('7: snoozed, dismissed and timed-out reminders really come back at those times', () => {
  const answers = ['snooze', 'timeout', 'dismiss', 'yes'];
  let i = 0;
  const s = make([rem('eyes', 20)]);
  const shows = sim(s, T0, T0 + 61 * MIN, { onShow: () => answers[i++] });
  assert.deepEqual(offsets(shows), ['eyes@20', 'eyes@30', 'eyes@40', 'eyes@60']);
  assert.deepEqual(shows.map((x) => x.level), [0, 0, 0, 0]);
});

test('7: a visit that ends with no answer at all is treated as a timeout', () => {
  const s = make([rem('eyes', 20)]);
  const v = s.tick({ now: T0 + 20 * MIN });
  assert.ok(v.show);
  s.visitEnded({ now: T0 + 21 * MIN }); // overlay closed without an answer
  assert.equal(s.getState().reminders.eyes.nextDue, T0 + 31 * MIN);
  assert.equal(s.getState().reminders.eyes.refusals, 0);
});

test('7: answers without a visit, unknown answers and double answers are ignored', () => {
  const s = make([rem('eyes', 20)]);
  assert.equal(s.answer('yes', { now: T0 }), null);
  s.triggerNow('eyes', { now: T0 });
  assert.equal(s.answer('maybe', { now: T0 }), null);
  assert.equal(s.answer('yes', { now: T0 }).points, 10);
  assert.equal(s.answer('yes', { now: T0 }), null); // only one answer per visit
  assert.equal(s.status(T0).points, 10);
  s.visitEnded({ now: T0 });
  s.visitEnded({ now: T0 + MIN }); // harmless
  assert.equal(s.getState().lastVisitEnd, T0);
});

// ---------------------------------------------------------------------------
// 8. Lunch at 13:00.
// ---------------------------------------------------------------------------

test('8: lunch is shown at 13:20 after an away period that ended at 13:17', () => {
  const day = (h, m, sec = 0) => at(2026, 6, 10, h, m, sec);
  const s = make([meals()], day(12, 0));
  const idleFrom = day(12, 40);
  const back = day(13, 17);
  const shows = sim(s, day(12, 0), day(14, 0), {
    idleMs: (t) => (t > idleFrom && t < back ? t - idleFrom : 0),
  });
  assert.deepEqual(shows.map((x) => local(x.t)), ['2026-06-10 13:20:00']);
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-10 20:00:00');
});

test('8: lunch is skipped when the user only returns at 14:27', () => {
  const day = (h, m, sec = 0) => at(2026, 6, 10, h, m, sec);
  const s = make([meals()], day(12, 0));
  const idleFrom = day(12, 40);
  const back = day(14, 27);
  const shows = sim(s, day(12, 0), day(19, 59, 55), {
    idleMs: (t) => (t > idleFrom && t < back ? t - idleFrom : 0),
  });
  assert.deepEqual(shows, []); // nothing at 14:30, nothing all afternoon
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-10 20:00:00');
  const dinner = sim(s, day(20, 0), day(20, 10));
  assert.deepEqual(dinner.map((x) => local(x.t)), ['2026-06-10 20:00:00']);
});

test('8: lunch is skipped after sleeping through it', () => {
  const day = (h, m) => at(2026, 6, 10, h, m);
  const s = make([meals()], day(12, 0));
  sim(s, day(12, 0), day(12, 50));
  const shows = sim(s, day(14, 30), day(15, 0)); // lid opened at 14:30
  assert.deepEqual(shows, []);
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-10 20:00:00');
});

test('8: with the user present, lunch shows at 13:00 sharp and wins over interval reminders', () => {
  const day = (h, m) => at(2026, 6, 10, h, m);
  const s = make([rem('water', 60), meals()], day(12, 0));
  const shows = sim(s, day(12, 0), day(13, 10));
  assert.deepEqual(shows.map((x) => `${x.id} ${local(x.t)}`),
    ['meals 2026-06-10 13:00:00', 'water 2026-06-10 13:03:00']);
});

// ---------------------------------------------------------------------------
// 9. Midnight rollover, end of month, daylight saving in both directions.
// ---------------------------------------------------------------------------

test('9: an interval reminder keeps its rhythm across midnight and the end of a month', () => {
  const start = at(2026, 1, 31, 23, 30);
  const s = make([rem('eyes', 20)], start);
  const shows = sim(s, start, at(2026, 2, 1, 0, 35));
  assert.deepEqual(shows.map((x) => local(x.t)),
    ['2026-01-31 23:50:00', '2026-02-01 00:10:00', '2026-02-01 00:30:00']);
  const st = s.getState();
  assert.deepEqual(st.history['2026-01-31'], { yes: 1, no: 0, snooze: 0 });
  assert.deepEqual(st.history['2026-02-01'], { yes: 2, no: 0, snooze: 0 });
  assert.equal(st.streak, 2); // a new local day began at midnight
});

test('9: after dinner the next meal is breakfast on the next calendar day', () => {
  const cases = [
    [at(2026, 1, 31, 20, 0), '2026-02-01 08:30:00'],
    [at(2026, 2, 28, 20, 0), '2026-03-01 08:30:00'], // 2026 is not a leap year
    [at(2028, 2, 28, 20, 0), '2028-02-29 08:30:00'], // 2028 is
    [at(2026, 12, 31, 20, 0), '2027-01-01 08:30:00'],
  ];
  for (const [dinner, expected] of cases) {
    const s = make([meals()], dinner - HOUR);
    const v = s.tick({ now: dinner });
    assert.equal(v.show.reminderId, 'meals');
    const res = s.answer('yes', { now: dinner });
    assert.equal(local(res.nextDue), expected);
  }
});

test('9: first run schedules a fixed reminder for later today or for tomorrow', () => {
  const morning = make([meals()], at(2026, 6, 10, 7, 0));
  assert.equal(local(morning.getState().reminders.meals.nextDue), '2026-06-10 08:30:00');
  const late = make([meals()], at(2026, 6, 30, 21, 0));
  assert.equal(local(late.getState().reminders.meals.nextDue), '2026-07-01 08:30:00');
  // exactly on the minute counts as passed: the next one is used
  const exact = make([meals()], at(2026, 6, 10, 13, 0));
  assert.equal(local(exact.getState().reminders.meals.nextDue), '2026-06-10 20:00:00');
});

test('9: spring forward (2026-03-08): breakfast still comes at 08:30 local, once', () => {
  const dinner = at(2026, 3, 7, 20, 0);
  const s = make([meals()], dinner - HOUR);
  assert.equal(s.tick({ now: dinner }).show.reminderId, 'meals');
  const res = s.answer('yes', { now: dinner });
  s.visitEnded({ now: dinner });
  assert.equal(local(res.nextDue), '2026-03-08 08:30:00');
  assert.equal(res.nextDue - dinner, 11.5 * HOUR); // the night is one hour short
  const shows = sim(s, dinner + 10 * SEC, at(2026, 3, 8, 12, 59, 50), { step: 10 * SEC });
  assert.deepEqual(shows.map((x) => local(x.t)), ['2026-03-08 08:30:00']);
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-03-08 13:00:00');
});

test('9: fall back (2026-11-01): breakfast still comes at 08:30 local, once', () => {
  const dinner = at(2026, 10, 31, 20, 0);
  const s = make([meals()], dinner - HOUR);
  assert.equal(s.tick({ now: dinner }).show.reminderId, 'meals');
  const res = s.answer('yes', { now: dinner });
  s.visitEnded({ now: dinner });
  assert.equal(local(res.nextDue), '2026-11-01 08:30:00');
  assert.equal(res.nextDue - dinner, 13.5 * HOUR); // the night is one hour long
  const shows = sim(s, dinner + 10 * SEC, at(2026, 11, 1, 12, 59, 50), { step: 10 * SEC });
  assert.deepEqual(shows.map((x) => local(x.t)), ['2026-11-01 08:30:00']);
});

test('9: interval reminders count real minutes through the repeated hour of fall back', () => {
  const start = at(2026, 11, 1, 0, 0); // local midnight before the clocks go back
  const s = make([rem('eyes', 20)], start);
  const shows = sim(s, start, start + 4 * HOUR);
  assert.equal(shows.length, 12); // every 20 real minutes for 4 real hours
  for (let i = 0; i < shows.length; i++) assert.equal(shows[i].t, start + (i + 1) * 20 * MIN);
  // sanity: those four real hours cover only three hours of wall clock
  assert.equal(local(start + 4 * HOUR), '2026-11-01 03:00:00');
});

test('9: interval reminders count real minutes through the missing hour of spring forward', () => {
  const start = at(2026, 3, 8, 1, 0);
  const s = make([rem('eyes', 20)], start);
  const shows = sim(s, start, start + 2 * HOUR);
  assert.equal(shows.length, 6);
  assert.equal(local(start + 2 * HOUR), '2026-03-08 04:00:00');
});

// ---------------------------------------------------------------------------
// 10. Clock moved backward by a day does not freeze reminders.
// ---------------------------------------------------------------------------

test('10: moving the clock back a day does not freeze reminders or the gap', () => {
  const s = make([rem('eyes', 20), rem('water', 45)]);
  const before = sim(s, T0, T0 + 25 * MIN);
  assert.deepEqual(offsets(before), ['eyes@20']); // a visit ended at +20, eyes next at +40
  const jumped = T0 + 25 * MIN - 24 * HOUR;       // the user sets the clock back one day
  const shows = sim(s, jumped, jumped + 50 * MIN);
  // Frozen would mean: nothing for 24 hours (due times and the "last visit"
  // used for the gap are all a day ahead). Instead every reminder is
  // recomputed as a full interval from the new time.
  assert.deepEqual(offsets(shows, jumped), ['eyes@20', 'eyes@40', 'water@45']);
  const st = s.getState();
  assert.ok(st.lastVisitEnd <= jumped + 50 * MIN);
  assert.ok(st.lastTick <= jumped + 50 * MIN);
});

test('10: a fixed reminder recovers from a backward clock change', () => {
  const start = at(2026, 6, 10, 19, 0);
  const s = make([meals()], start);
  const shows = sim(s, start, at(2026, 6, 10, 20, 5));
  assert.equal(shows.length, 1); // dinner eaten, next is tomorrow 08:30
  const jumped = at(2026, 6, 9, 12, 0); // back to yesterday noon
  s.tick({ now: jumped });
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-09 13:00:00');
});

test('10: a due time absurdly far ahead (damaged state) is recomputed', () => {
  const state = { schemaVersion: 1, reminders: { eyes: { nextDue: T0 + 400 * 24 * HOUR, refusals: 2 } } };
  const s = make([rem('eyes', 20)], T0, undefined, state);
  const shows = sim(s, T0, T0 + 25 * MIN);
  assert.deepEqual(offsets(shows), ['eyes@20']);
  assert.equal(shows[0].level, 2); // the refusal level survived
});

test('10: the streak survives a backward clock change', () => {
  const s = make([rem('eyes', 20)]);
  s.triggerNow('eyes', { now: T0 });
  assert.equal(s.answer('yes', { now: T0 }).streak, 1);
  s.visitEnded({ now: T0 });
  const yesterday = T0 - 24 * HOUR;
  s.tick({ now: yesterday });
  assert.equal(s.status(yesterday).streak, 1);
  s.triggerNow('eyes', { now: yesterday + MIN });
  const res = s.answer('yes', { now: yesterday + MIN });
  assert.equal(res.streak, 1);
  assert.equal(res.streakGrew, false);
});

// ---------------------------------------------------------------------------
// 11. Streak: same day twice, next day, missed day.
// ---------------------------------------------------------------------------

test('11: streak grows once per local day and breaks after a missed day', () => {
  const s = make([rem('water', 60)], at(2026, 6, 10, 9, 0));
  const yes = (now) => {
    assert.ok(s.triggerNow('water', { now }), 'visit expected');
    const res = s.answer('yes', { now });
    s.visitEnded({ now });
    return res;
  };

  const a = yes(at(2026, 6, 10, 9, 0));
  assert.deepEqual([a.streak, a.streakGrew, a.pointsAwarded, a.points, a.totalYes], [1, true, 10, 10, 1]);

  const b = yes(at(2026, 6, 10, 23, 59)); // same local day
  assert.deepEqual([b.streak, b.streakGrew, b.pointsAwarded, b.points, b.totalYes], [1, false, 10, 20, 2]);

  const c = yes(at(2026, 6, 11, 0, 1)); // two minutes later, but a new day
  assert.deepEqual([c.streak, c.streakGrew, c.pointsAwarded, c.points], [2, true, 11 + 15, 46]); // third Yes in a row: +15

  const d = yes(at(2026, 6, 12, 22, 0));
  assert.deepEqual([d.streak, d.streakGrew, d.pointsAwarded], [3, true, 12]);

  // 13 June passes with no yes at all
  assert.equal(s.status(at(2026, 6, 13, 23, 0)).streak, 3); // still alive during the 13th
  assert.equal(s.status(at(2026, 6, 14, 8, 0)).streak, 0);  // broken on the 14th
  const e = yes(at(2026, 6, 14, 8, 0));
  assert.deepEqual([e.streak, e.streakGrew, e.pointsAwarded], [1, true, 10 + 25]); // fifth Yes in a row: +25

  const st = s.status(at(2026, 6, 14, 8, 1));
  assert.equal(st.bestStreak, 3);
  assert.equal(st.totalYes, 5);
  assert.equal(st.points, 10 + 10 + 26 + 12 + 35);
  assert.deepEqual(st.today, { yes: 1, no: 0, snooze: 0 });
});

test('11: no, snooze and dismiss do not feed the streak', () => {
  const s = make([rem('water', 60)]);
  let now = T0;
  for (const kind of ['no', 'snooze', 'dismiss', 'timeout']) {
    s.triggerNow('water', { now });
    const res = s.answer(kind, { now });
    assert.equal(res.streak, 0);
    assert.equal(res.streakGrew, false);
    s.visitEnded({ now });
    now += MIN;
  }
  assert.equal(s.getState().lastYesDay, null);
});

test('11: streak bonus is capped and the streak crosses a month end', () => {
  const s = make([rem('water', 60)], at(2026, 1, 20, 9, 0));
  let last = null;
  for (let d = 20; d <= 34; d++) { // 20 Jan .. 3 Feb, via Date overflow
    const now = new Date(2026, 0, d, 9, 0).getTime();
    s.triggerNow('water', { now });
    last = s.answer('yes', { now });
    s.visitEnded({ now });
  }
  assert.equal(last.streak, 15);
  assert.equal(last.pointsAwarded, 20); // 10 + bonus capped at 10
  assert.equal(s.getState().lastYesDay, '2026-02-03');
});

test('11: history keeps the last 60 days only', () => {
  const s = make([rem('water', 60)], at(2026, 1, 1, 9, 0));
  for (let d = 1; d <= 75; d++) {
    const now = new Date(2026, 0, d, 9, 0).getTime();
    s.triggerNow('water', { now });
    s.answer('yes', { now });
    s.visitEnded({ now });
  }
  const keys = Object.keys(s.getState().history).sort();
  assert.equal(keys.length, 60);
  assert.equal(keys[0], '2026-01-16');
  assert.equal(keys[59], '2026-03-16');
});

// ---------------------------------------------------------------------------
// 12. Pause expiry, Do Not Disturb, active hours across midnight.
// ---------------------------------------------------------------------------

test('12: a pause holds reminders and expires by itself', () => {
  const s = make([rem('eyes', 20)]);
  s.pause(T0 + 45 * MIN);
  const holds = new Set();
  const shows = sim(s, T0, T0 + 70 * MIN, {
    onTick: (t, r) => { if (t < T0 + 45 * MIN) holds.add(r.hold); },
  });
  // due at +20 and +40 during the pause: counted once, shown when it expires
  assert.deepEqual(offsets(shows), ['eyes@45', 'eyes@65']);
  assert.deepEqual([...holds], ['paused']);
  assert.equal(s.status(T0 + 10 * MIN).pausedUntil, null); // expired and cleared
  assert.equal(s.getState().pausedUntil, null);
});

test('12: status reports the pause, and pause(null) resumes at once', () => {
  const s = make([rem('eyes', 20)]);
  s.pause(T0 + 8 * HOUR);
  assert.deepEqual(
    [s.status(T0 + MIN).paused, s.status(T0 + MIN).pausedUntil],
    [true, T0 + 8 * HOUR],
  );
  assert.equal(s.tick({ now: T0 + 30 * MIN }).hold, 'paused');
  s.pause(null);
  assert.equal(s.status(T0 + 30 * MIN).paused, false);
  assert.equal(s.tick({ now: T0 + 30 * MIN + 5 * SEC }).show.reminderId, 'eyes');
});

test('12: Do Not Disturb holds reminders until it is switched off', () => {
  const s = make([rem('eyes', 20), rem('water', 30)]);
  s.setDnd(true);
  assert.equal(s.status(T0).dnd, true);
  const during = sim(s, T0, T0 + 44 * MIN + 55 * SEC, {
    onTick: (t, r) => assert.equal(r.hold, 'dnd'),
  });
  assert.deepEqual(during, []);
  s.setDnd(false);
  const after = sim(s, T0 + 45 * MIN, T0 + 70 * MIN);
  assert.deepEqual(offsets(after), ['eyes@45', 'water@48', 'eyes@65']);
});

test('12: active hours that cross midnight (22:00 to 06:00)', () => {
  const start = at(2026, 6, 10, 21, 0);
  const s = make([rem('eyes', 20)], start, { activeHours: { enabled: true, start: '22:00', end: '06:00' } });
  const holds = {};
  const shows = sim(s, start, at(2026, 6, 11, 8, 0), {
    step: 10 * SEC,
    onTick: (t, r) => { if (r.hold) holds[local(t).slice(11, 16)] = r.hold; },
  });
  // due at 21:20 but outside the hours: held, never dropped, shown at 22:00
  assert.equal(local(shows[0].t), '2026-06-10 22:00:00');
  assert.equal(holds['21:30'], 'hours');
  // every 20 minutes through midnight until 05:40
  assert.equal(shows.length, 24);
  assert.equal(local(shows[6].t), '2026-06-11 00:00:00');
  assert.equal(local(shows[23].t), '2026-06-11 05:40:00');
  // 06:00 is outside again
  assert.equal(holds['06:00'], 'hours');
  assert.equal(holds['07:59'], 'hours');
  assert.equal(holds['23:00'], undefined);
});

test('12: ordinary active hours (09:00 to 17:00) and switching them off', () => {
  const settings = { activeHours: { enabled: true, start: '09:00', end: '17:00' } };
  const s = make([rem('eyes', 20)], at(2026, 6, 10, 16, 30), settings);
  const shows = sim(s, at(2026, 6, 10, 16, 30), at(2026, 6, 10, 18, 0));
  assert.deepEqual(shows.map((x) => local(x.t)), ['2026-06-10 16:50:00']);
  assert.equal(s.tick({ now: at(2026, 6, 10, 18, 0, 5) }).hold, 'hours');
  s.setSettings({ activeHours: { enabled: false, start: '09:00', end: '17:00' } }, { now: at(2026, 6, 10, 18, 0, 5) });
  assert.equal(s.tick({ now: at(2026, 6, 10, 18, 0, 10) }).show.reminderId, 'eyes');
});

// ---------------------------------------------------------------------------
// 13. Interval edited, reminder disabled or deleted while queued or showing.
// ---------------------------------------------------------------------------

/** a is shown at +20 and answered; b is due too and waits in the queue (gap). */
function queuedSetup() {
  const list = [rem('a', 20), rem('b', 20)];
  const s = make(list);
  const shows = sim(s, T0, T0 + 21 * MIN);
  assert.deepEqual(offsets(shows), ['a@20']);
  assert.equal(s.tick({ now: T0 + 21 * MIN + 5 * SEC }).hold, 'gap'); // b is queued
  return { s, list };
}

test('13: editing the interval of a queued reminder reschedules it from now', () => {
  const { s, list } = queuedSetup();
  const editAt = T0 + 22 * MIN;
  const out = s.setReminders([list[0], { ...list[1], intervalMin: 30 }], { now: editAt });
  assert.deepEqual(out, { activeCancelled: false });
  const shows = sim(s, editAt, T0 + 55 * MIN);
  assert.deepEqual(offsets(shows), ['a@40', 'b@52']); // b: 22 + 30, not 23
});

test('13: editing text only does not move the due time', () => {
  const { s, list } = queuedSetup();
  s.setReminders([list[0], { ...list[1], title: 'New title', message: 'New words', breakSec: 15 }], { now: T0 + 22 * MIN });
  const shows = sim(s, T0 + 22 * MIN, T0 + 24 * MIN);
  assert.deepEqual(offsets(shows), ['b@23']);
  const s2 = queuedSetup().s;
  assert.equal(s2.tick({ now: T0 + 23 * MIN }).show.reminder.title, 'b');
});

test('13: disabling a queued reminder removes it; enabling starts it again from now', () => {
  const { s, list } = queuedSetup();
  s.setReminders([list[0], { ...list[1], enabled: false }], { now: T0 + 22 * MIN });
  const shows = sim(s, T0 + 22 * MIN, T0 + 3 * HOUR);
  assert.ok(shows.length >= 7);
  assert.ok(shows.every((x) => x.id === 'a'), 'b must never show while disabled');
  assert.equal(s.status(T0 + 3 * HOUR).items.find((i) => i.id === 'b').enabled, false);
  const onAt = T0 + 3 * HOUR + MIN;
  s.setReminders(list, { now: onAt });
  assert.equal(s.getState().reminders.b.nextDue, onAt + 20 * MIN);
});

test('13: deleting a queued reminder removes it and its state', () => {
  const { s, list } = queuedSetup();
  s.setReminders([list[0]], { now: T0 + 22 * MIN });
  assert.equal('b' in s.getState().reminders, false);
  const shows = sim(s, T0 + 22 * MIN, T0 + 2 * HOUR);
  assert.ok(shows.length >= 4);
  assert.ok(shows.every((x) => x.id === 'a'));
  assert.equal(s.triggerNow('b', { now: T0 + 2 * HOUR + MIN }), null); // unknown now
});

test('13: editing the interval while the reminder is showing keeps the visit', () => {
  const list = [rem('a', 20)];
  const s = make(list);
  assert.ok(s.tick({ now: T0 + 20 * MIN }).show);
  const out = s.setReminders([{ ...list[0], intervalMin: 45 }], { now: T0 + 20 * MIN + 10 * SEC });
  assert.deepEqual(out, { activeCancelled: false });
  assert.equal(s.status(T0 + 21 * MIN).activeReminderId, 'a');
  const res = s.answer('yes', { now: T0 + 21 * MIN });
  assert.equal(res.nextDue, T0 + 21 * MIN + 45 * MIN); // the new interval applies
});

test('13: disabling the reminder that is showing cancels the visit', () => {
  const list = [rem('a', 20), rem('b', 20)];
  const s = make(list);
  assert.equal(s.tick({ now: T0 + 20 * MIN }).show.reminderId, 'a');
  const out = s.setReminders([{ ...list[0], enabled: false }, list[1]], { now: T0 + 20 * MIN + 30 * SEC });
  assert.deepEqual(out, { activeCancelled: true });
  assert.equal(s.status(T0 + 21 * MIN).activeReminderId, null);
  assert.equal(s.answer('yes', { now: T0 + 21 * MIN }), null); // too late, nothing to answer
  assert.equal(s.status(T0 + 21 * MIN).points, 0);
  // the next one still respects the gap, counted from the cancellation
  const shows = sim(s, T0 + 21 * MIN, T0 + 30 * MIN);
  assert.deepEqual(offsets(shows), ['b@23.5']);
});

test('13: deleting the reminder that is showing cancels the visit', () => {
  const list = [rem('a', 20), rem('b', 25)];
  const s = make(list);
  assert.equal(s.tick({ now: T0 + 20 * MIN }).show.reminderId, 'a');
  const out = s.setReminders([list[1]], { now: T0 + 21 * MIN });
  assert.deepEqual(out, { activeCancelled: true });
  assert.equal(s.answer('no', { now: T0 + 21 * MIN }), null);
  assert.deepEqual(Object.keys(s.getState().reminders), ['b']);
  assert.deepEqual(offsets(sim(s, T0 + 21 * MIN, T0 + 30 * MIN)), ['b@25']);
});

test('13: a new reminder is scheduled from the moment it is added', () => {
  const s = make([rem('a', 20)]);
  s.setReminders([rem('a', 20), rem('tea', 15)], { now: T0 + 10 * MIN });
  assert.equal(s.getState().reminders.a.nextDue, T0 + 20 * MIN); // untouched
  assert.equal(s.getState().reminders.tea.nextDue, T0 + 25 * MIN);
  assert.deepEqual(offsets(sim(s, T0 + 10 * MIN, T0 + 26 * MIN)), ['a@20', 'tea@25']);
});

test('13: changing the times of a fixed reminder reschedules it', () => {
  const start = at(2026, 6, 10, 12, 0);
  const s = make([meals()], start);
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-10 13:00:00');
  s.setReminders([meals({ times: ['12:30', '19:00'] })], { now: start + MIN });
  assert.equal(local(s.getState().reminders.meals.nextDue), '2026-06-10 12:30:00');
  s.setReminders([meals({ times: [] })], { now: start + 2 * MIN });
  assert.equal(s.getState().reminders.meals.nextDue, null); // no times: never due
  assert.deepEqual(sim(s, start + 2 * MIN, start + 26 * HOUR, { step: MIN }), []);
});

// ---------------------------------------------------------------------------
// 14. Corrupt or older state loads safely.
// ---------------------------------------------------------------------------

test('14: sanitizeState builds a valid state from anything', () => {
  const defs = defaultReminders();
  const garbage = [
    null, undefined, 42, 'not json', [], [1, 2, 3], true, {},
    { reminders: 'nope' }, { reminders: [] }, { reminders: { eyes: 7 } },
    { schemaVersion: 'x', points: 'many', streak: -4, history: 'none' },
  ];
  for (const raw of garbage) {
    const st = sanitizeState(raw, defs, T0);
    assert.equal(st.schemaVersion, SCHEMA_VERSION);
    assert.deepEqual(Object.keys(st.reminders), ['eyes', 'water', 'stretch', 'face', 'meals']);
    assert.equal(st.reminders.eyes.nextDue, T0 + 20 * MIN);
    assert.equal(st.reminders.water.nextDue, T0 + 100 * MIN);
    assert.equal(local(st.reminders.meals.nextDue), '2026-06-10 13:00:00');
    for (const e of Object.values(st.reminders)) assert.equal(e.refusals, 0);
    assert.deepEqual(
      [st.points, st.streak, st.bestStreak, st.totalYes, st.lastYesDay, st.pausedUntil, st.dnd, st.lastVisitEnd, st.lastTick],
      [0, 0, 0, 0, null, null, false, null, null],
    );
    assert.deepEqual(st.history, {});
    assert.doesNotThrow(() => JSON.stringify(st));
  }
});

test('14: bad fields are repaired one by one, good ones are kept', () => {
  const raw = {
    schemaVersion: 1,
    reminders: {
      eyes: { nextDue: NaN, refusals: 99 },
      water: { nextDue: '12345', refusals: -3 },
      stretch: { nextDue: T0 + 7 * MIN, refusals: 2 },
      face: { nextDue: Infinity, refusals: 1.9 },
      ghost: { nextDue: T0, refusals: 1 }, // no such reminder any more
    },
    points: 1234.9, streak: 5, bestStreak: 3, totalYes: 77,
    lastYesDay: '10/06/2026', pausedUntil: 'tomorrow', dnd: 'yes',
    lastVisitEnd: null, lastTick: NaN,
    history: {
      '2026-06-09': { yes: 4, no: -1, snooze: 'two' },
      'yesterday': { yes: 1, no: 1, snooze: 1 },
      '2026-06-08': null,
    },
  };
  const st = sanitizeState(raw, defaultReminders(), T0);
  assert.deepEqual(st.reminders.eyes, { nextDue: T0 + 20 * MIN, refusals: 6, lastYesAt: null });
  assert.deepEqual(st.reminders.water, { nextDue: T0 + 100 * MIN, refusals: 0, lastYesAt: null });
  assert.deepEqual(st.reminders.stretch, { nextDue: T0 + 7 * MIN, refusals: 2, lastYesAt: null });
  assert.deepEqual(st.reminders.face, { nextDue: T0 + 180 * MIN, refusals: 1, lastYesAt: null });
  assert.equal('ghost' in st.reminders, false);
  assert.equal(local(st.reminders.meals.nextDue), '2026-06-10 13:00:00'); // missing one added
  assert.equal(st.points, 1234);
  assert.equal(st.streak, 5);
  assert.equal(st.bestStreak, 5); // never below the current streak
  assert.equal(st.totalYes, 77);
  assert.equal(st.lastYesDay, null);
  assert.equal(st.pausedUntil, null);
  assert.equal(st.dnd, false);
  assert.equal(st.lastTick, null);
  assert.deepEqual(st.history, { '2026-06-09': { yes: 4, no: 0, snooze: 0 } });
});

test('14: an older and a newer schema version both load and keep progress', () => {
  for (const schemaVersion of [0, undefined, 99]) {
    const raw = {
      schemaVersion,
      points: 250, streak: 4, bestStreak: 9, totalYes: 25, lastYesDay: '2026-06-09',
      someFieldFromTheFuture: { a: 1 },
      // an older layout had no per-reminder table at all
    };
    const s = make(defaultReminders(), T0, undefined, raw);
    const st = s.getState();
    assert.equal(st.schemaVersion, SCHEMA_VERSION);
    assert.equal('someFieldFromTheFuture' in st, false);
    assert.deepEqual([st.points, st.bestStreak, st.totalYes], [250, 9, 25]);
    assert.equal(s.status(T0).streak, 4); // yesterday's yes keeps it alive
    // and it simply works
    const shows = sim(s, T0, T0 + 21 * MIN);
    assert.deepEqual(offsets(shows), ['eyes@20']);
    assert.equal(shows[0].res.streak, 5);
    assert.equal(shows[0].res.points, 250 + 10 + 4);
  }
});

test('14: a scheduler built on garbage state and garbage definitions still runs', () => {
  const reminders = [
    null, 'water', { title: 'no id' },
    rem('ok', 20),
    rem('ok', 99),                                         // duplicate id: first wins
    { id: 'weird', type: 'sometimes', intervalMin: 'x', times: 'noon', enabled: 'yes' },
    { id: 'fx', type: 'fixed', times: ['25:00', '7:5', 'lunch', '09:15', '09:15', '9:15'] },
  ];
  const s = new Scheduler({ reminders, settings: 'fast', state: '{{{', now: T0 });
  assert.deepEqual(s.status(T0).items.map((i) => i.id), ['ok', 'weird', 'fx']);
  assert.equal(s.getState().reminders.ok.nextDue, T0 + 20 * MIN);
  assert.equal(s.getState().reminders.weird.nextDue, T0 + 60 * MIN); // default interval
  assert.equal(local(s.getState().reminders.fx.nextDue), '2026-06-10 09:15:00');
  const shows = sim(s, T0, T0 + 64 * MIN);
  assert.deepEqual(offsets(shows), ['fx@15', 'ok@20', 'ok@40', 'ok@60', 'weird@63']);
});

test('14: state survives a JSON round trip unchanged', () => {
  const s1 = make(defaultReminders());
  const answers = ['no', 'yes', 'snooze', 'yes'];
  let i = 0;
  sim(s1, T0, T0 + 2 * HOUR, { onShow: () => answers[i++ % answers.length] });
  s1.pause(T0 + 5 * HOUR);
  s1.setDnd(true);
  const saved = s1.getState();
  const text = JSON.stringify(saved);
  const s2 = make(defaultReminders(), T0 + 2 * HOUR, undefined, JSON.parse(text));
  assert.deepEqual(s2.getState(), saved);
  // getState returns a copy, not the live object
  saved.reminders.eyes.nextDue = 0;
  saved.history = {};
  assert.notEqual(s1.getState().reminders.eyes.nextDue, 0);
  assert.notDeepEqual(s1.getState().history, {});
});

// ---------------------------------------------------------------------------
// triggerNow and status
// ---------------------------------------------------------------------------

test('triggerNow shows at once and ignores gap, fullscreen, pause, DND and away', () => {
  const s = make([rem('eyes', 20), rem('water', 60)]);
  s.pause(T0 + 8 * HOUR);
  s.setDnd(true);
  assert.equal(s.tick({ now: T0 + MIN, locked: true, blocked: true }).hold, 'away');
  const v = s.triggerNow('water', { now: T0 + MIN });
  assert.equal(v.reminderId, 'water');
  assert.equal(v.forced, true);
  assert.equal(v.level, 0);
  assert.equal(v.reminder.intervalMin, 60);
  assert.equal(s.triggerNow('eyes', { now: T0 + MIN }), null); // one visit at a time
  const res = s.answer('yes', { now: T0 + 2 * MIN });
  assert.equal(res.nextDue, T0 + 62 * MIN);
  s.visitEnded({ now: T0 + 2 * MIN });
  // straight after a visit, inside the gap: still allowed
  assert.equal(s.triggerNow('eyes', { now: T0 + 2 * MIN + SEC }).reminderId, 'eyes');
  s.answer('dismiss', { now: T0 + 2 * MIN + SEC });
  s.visitEnded({ now: T0 + 2 * MIN + SEC });
  assert.equal(s.triggerNow('nobody', { now: T0 + 3 * MIN }), null);
});

test('triggerNow(null) picks the most overdue reminder, else the first enabled one', () => {
  const list = [rem('off', 5, { enabled: false }), rem('a', 30), rem('b', 20)];
  const s = make(list);
  assert.equal(s.triggerNow(null, { now: T0 + MIN }).reminderId, 'a'); // nothing due: first enabled
  s.answer('dismiss', { now: T0 + MIN });
  s.visitEnded({ now: T0 + MIN });
  // at +40: b (due at +20) is more overdue than a (due at +31)
  assert.equal(s.triggerNow(null, { now: T0 + 40 * MIN }).reminderId, 'b');
  s.visitEnded({ now: T0 + 40 * MIN });
  assert.equal(make([], T0).triggerNow(null, { now: T0 }), null);
  // a disabled reminder can still be previewed by id, and stays out of the queue
  const s2 = make(list);
  assert.equal(s2.triggerNow('off', { now: T0 }).reminderId, 'off');
  assert.deepEqual(s2.setReminders(list, { now: T0 }), { activeCancelled: false });
});

test('a forced visit can be refused repeatedly to walk through the anger levels', () => {
  const s = make(defaultReminders());
  const levels = [];
  let now = T0;
  for (let i = 0; i < 8; i++) {
    const v = s.triggerNow('water', { now });
    levels.push(v.level);
    s.answer('no', { now });
    s.visitEnded({ now });
    now += 30 * SEC;
  }
  assert.deepEqual(levels, [0, 1, 2, 3, 4, 5, 6, 6]);
});

test('status lists every reminder with its next time', () => {
  const s = make(defaultReminders());
  const st = s.status(T0);
  assert.deepEqual(Object.keys(st).sort(), [
    'activeReminderId', 'activeStay', 'away', 'badges', 'bestCombo', 'bestStreak', 'combo', 'dnd', 'items',
    'maxLevel', 'milestones', 'nextMilestone', 'paused', 'pausedUntil', 'points', 'streak', 'today', 'totalYes', 'water',
  ]);
  assert.equal(st.water, null);          // no water profile in these settings: nothing is counted
  assert.deepEqual(st.items.map((i) => [i.id, (i.nextDue - T0) / MIN, i.refusals, i.enabled]), [
    ['eyes', 20, 0, true], ['water', 100, 0, true], ['stretch', 50, 0, true],
    ['face', 180, 0, true], ['meals', 240, 0, true],
  ]);
  s.tick({ now: T0 + MIN, idleMs: 6 * MIN });
  assert.equal(s.status(T0 + MIN).away, true);
  s.tick({ now: T0 + MIN + 5 * SEC });
  assert.equal(s.status(T0 + MIN + 5 * SEC).away, false);
});

test('a whole simulated working day never shows two visits closer than the gap', () => {
  const start = at(2026, 6, 10, 8, 0);
  const s = make(defaultReminders(), start);
  const answers = ['yes', 'no', 'snooze', 'yes', 'dismiss', 'timeout', 'no', 'yes'];
  let i = 0;
  const shows = sim(s, start, at(2026, 6, 10, 21, 0), {
    onShow: (v) => (v.reminderId === 'meals' ? 'yes' : answers[i++ % answers.length]),
    idleMs: (t) => (t > at(2026, 6, 10, 12, 0) && t < at(2026, 6, 10, 12, 20) ? t - at(2026, 6, 10, 12, 0) : 0),
  });
  assert.ok(shows.length > 40, `expected a busy day, got ${shows.length}`);
  for (let k = 1; k < shows.length; k++) {
    assert.ok(shows[k].t - shows[k - 1].t >= 3 * MIN,
      `visits too close: ${local(shows[k - 1].t)} and ${local(shows[k].t)}`);
  }
  // all three meals were announced on time
  assert.deepEqual(shows.filter((x) => x.id === 'meals').map((x) => local(x.t).slice(11, 16)),
    ['08:30', '13:00', '20:00']);
});
