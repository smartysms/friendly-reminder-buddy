// Anger ladder (six levels, stay at the top), reward ladder (runs of Yes, milestones, badges),
// partial rewards for skipped breaks, and the quiet game-mode defer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler, sanitizeState, MAX_LEVEL, MILESTONES, MILESTONE_BONUS } from '../src/shared/scheduler.js';
import { sanitizeSettings, defaultAppSettings, parseHotkey, hotkeyLabel, sanitizeAppName } from '../src/shared/defaults.js';
import { fitStage, compactRect, STAGE, COMPACT, COMPACT_SCALE } from '../src/shared/stagefit.js';

const SEC = 1000;
const MIN = 60 * SEC;
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const T0 = at(2026, 6, 10, 9, 0);

const rem = (id, intervalMin, extra = {}) => ({ id, title: id, type: 'interval', intervalMin, enabled: true, ...extra });
const make = (settings, state = null, reminders = [rem('eyes', 20, { breakSec: 20 }), rem('water', 60)]) =>
  new Scheduler({ reminders, settings, state, now: T0 });

/** Shows `id` at `now` and answers it. Returns the answer result. */
function round(s, id, kind, now, opts = {}) {
  const v = s.triggerNow(id, { now });
  assert.ok(v, 'visit should start');
  const res = s.answer(kind, { now, ...opts });
  s.visitEnded({ now });
  return { v, res };
}

test('ladder: the cap is six and every No climbs exactly one step', () => {
  assert.equal(MAX_LEVEL, 6);
  const s = make();
  let now = T0;
  const seen = [];
  for (let i = 0; i < 9; i++) {
    const { v, res } = round(s, 'water', 'no', now);
    seen.push([v.level, res.prevLevel, res.level]);
    now += MIN;
  }
  assert.deepEqual(seen, [[0, 0, 1], [1, 1, 2], [2, 2, 3], [3, 3, 4], [4, 4, 5], [5, 5, 6], [6, 6, 6], [6, 6, 6], [6, 6, 6]]);
});

test('ladder: Yes resets to zero and reports the level it calmed down from', () => {
  const s = make();
  let now = T0;
  for (let i = 0; i < 4; i++) { round(s, 'water', 'no', now); now += MIN; }
  const { v, res } = round(s, 'water', 'yes', now);
  assert.equal(v.level, 4);
  assert.equal(res.prevLevel, 4);
  assert.equal(res.level, 0);
  assert.equal(s.triggerNow('water', { now: now + MIN }).level, 0);
});

test('ladder: snooze, dismiss, unanswered and defer never raise the level', () => {
  for (const kind of ['snooze', 'dismiss', 'timeout', 'defer']) {
    const s = make();
    let now = T0;
    round(s, 'water', 'no', now); now += MIN;
    round(s, 'water', 'no', now); now += MIN;
    for (let i = 0; i < 5; i++) {
      const { res } = round(s, 'water', kind, now);
      assert.equal(res.level, 2, `${kind} keeps the level`);
      assert.equal(res.prevLevel, 2);
      now += MIN;
    }
    // a visit that just closes with no answer at all counts as unanswered
    s.triggerNow('water', { now });
    s.visitEnded({ now });
    assert.equal(s.getState().reminders.water.refusals, 2, `${kind}: still level 2`);
  }
});

test('ladder: levels are per reminder', () => {
  const s = make();
  round(s, 'water', 'no', T0);
  round(s, 'water', 'no', T0 + MIN);
  round(s, 'eyes', 'no', T0 + 2 * MIN);
  assert.equal(s.getState().reminders.water.refusals, 2);
  assert.equal(s.getState().reminders.eyes.refusals, 1);
});

test('stay: at level six the visit stays open until Yes', () => {
  const s = make({ stayAtMax: true });
  let now = T0;
  for (let i = 0; i < 5; i++) { const { res } = round(s, 'water', 'no', now); assert.equal(res.stay, false); now += MIN; }
  const v = s.triggerNow('water', { now });
  assert.equal(v.level, 5);
  assert.equal(v.stay, false);
  const dueBefore = s.getState().reminders.water.nextDue;
  const no6 = s.answer('no', { now });
  assert.deepEqual([no6.kind, no6.level, no6.prevLevel, no6.stay, no6.againInMin], ['no', 6, 5, true, null]);
  assert.equal(s.getState().reminders.water.nextDue, dueBefore, 'due time untouched while it stays');
  assert.equal(s.status(now).activeStay, true);
  assert.equal(s.status(now).activeReminderId, 'water');

  // nothing but Yes or No means anything now
  assert.equal(s.answer('snooze', { now, snoozeMin: 5 }), null);
  assert.equal(s.answer('dismiss', { now }), null);
  assert.equal(s.answer('timeout', { now }), null);
  assert.equal(s.answer('defer', { now }), null);
  // No again keeps it at six and keeps it here
  const again = s.answer('no', { now: now + 10 * SEC });
  assert.deepEqual([again.level, again.prevLevel, again.stay], [6, 6, true]);
  assert.equal(s.tick({ now: now + 20 * SEC }).hold, 'active');
  // repeated No while it stays is one refusal in the day's history, plus the five before
  assert.equal(s.status(now).today.no, 6);

  const yes = s.answer('yes', { now: now + MIN });
  assert.deepEqual([yes.kind, yes.level, yes.prevLevel, yes.stay], ['yes', 0, 6, false]);
  assert.ok(yes.pointsAwarded > 0);
  assert.equal(s.answer('no', { now: now + MIN }), null, 'visit is answered');
  s.visitEnded({ now: now + MIN });
  assert.equal(s.status(now + MIN).activeStay, false);
  assert.equal(s.getState().reminders.water.nextDue, now + MIN + 60 * MIN);
});

test('stay: a visit that arrives at level six is a stay visit from the start', () => {
  const s = make({ stayAtMax: true });
  s.setLevel('water', 6);
  const v = s.triggerNow('water', { now: T0 });
  assert.deepEqual([v.level, v.stay], [6, true]);
  assert.equal(s.answer('snooze', { now: T0 }), null);
  assert.equal(s.answer('timeout', { now: T0 }), null);
  assert.equal(s.answer('yes', { now: T0 }).prevLevel, 6);
});

test('stay: a forced end (Pause, Do Not Disturb, quit) keeps level six and keeps it due', () => {
  const s = make({ stayAtMax: true, minGapMin: 3 }, null, [rem('water', 60)]);
  let now = T0 + 60 * MIN;
  s.setLevel('water', 5);
  const first = s.tick({ now });
  assert.equal(first.show.reminderId, 'water');
  assert.equal(s.answer('no', { now }).stay, true);
  s.setDnd(true);
  s.visitEnded({ now });                       // engine removes the character at once
  assert.equal(s.getState().reminders.water.refusals, 6);
  assert.ok(s.getState().reminders.water.nextDue <= now, 'still owed');
  for (let t = now + 5 * SEC; t <= now + 10 * MIN; t += 5 * SEC) assert.equal(s.tick({ now: t }).hold, 'dnd');
  s.setDnd(false);
  const back = s.tick({ now: now + 10 * MIN + 5 * SEC });
  assert.deepEqual([back.show.reminderId, back.show.level, back.show.stay], ['water', 6, true]);
  // the same through Pause, while the character is on screen at level six from the start
  s.pause(now + 40 * MIN);
  s.visitEnded({ now: now + 11 * MIN });
  assert.equal(s.tick({ now: now + 11 * MIN + 5 * SEC }).hold, 'paused');
  assert.equal(s.getState().reminders.water.refusals, 6);
  s.pause(null);
  for (let t = now + 11 * MIN + 10 * SEC; t < now + 14 * MIN; t += 5 * SEC) assert.equal(s.tick({ now: t }).hold, 'gap');
  assert.equal(s.tick({ now: now + 14 * MIN + 5 * SEC }).show.stay, true);
});

test('stay off: level six behaves like every other level', () => {
  const s = make({ stayAtMax: false });
  s.setLevel('water', 5);
  const v = s.triggerNow('water', { now: T0 });
  assert.equal(v.stay, false);
  const res = s.answer('no', { now: T0 });
  assert.deepEqual([res.level, res.stay, res.againInMin], [6, false, 10]);
  assert.equal(s.answer('no', { now: T0 }), null);
  s.visitEnded({ now: T0 });
  const v2 = s.triggerNow('water', { now: T0 + MIN });
  assert.deepEqual([v2.level, v2.stay], [6, false]);
  assert.equal(s.answer('snooze', { now: T0 + MIN, snoozeMin: 5 }).againInMin, 5);
  // the explicit option wins over the setting in both directions
  const t = make({ stayAtMax: false });
  t.setLevel('water', 5);
  t.triggerNow('water', { now: T0 });
  assert.equal(t.answer('no', { now: T0, stay: true }).stay, true);
  const u = make({ stayAtMax: true });
  u.setLevel('water', 5);
  u.triggerNow('water', { now: T0 });
  assert.equal(u.answer('no', { now: T0, stay: false }).stay, false);
});

test('run of Yes: grows across reminders, a No ends it, nothing else touches it', () => {
  const s = make();
  let now = T0;
  const step = () => { now += MIN; return now; };
  assert.equal(round(s, 'water', 'yes', step()).res.combo, 1);
  assert.equal(round(s, 'eyes', 'yes', step()).res.combo, 2);
  for (const kind of ['snooze', 'dismiss', 'timeout', 'defer']) {
    const { res } = round(s, 'water', kind, step());
    assert.equal(res.combo, 2, `${kind} keeps the run`);
    assert.equal(res.pointsAwarded, 0);
  }
  assert.equal(round(s, 'water', 'yes', step()).res.combo, 3);
  assert.equal(s.status(now).bestCombo, 3);
  assert.equal(round(s, 'eyes', 'no', step()).res.combo, 0);
  assert.equal(round(s, 'eyes', 'yes', step()).res.combo, 1);
  assert.equal(s.status(now).bestCombo, 3);
  assert.equal(s.status(now).combo, 1);
});

test('daily streak is not broken by No, snooze, dismiss or an unanswered reminder', () => {
  const s = make();
  const d1 = at(2026, 6, 10, 10, 0); const d2 = at(2026, 6, 11, 10, 0);
  assert.equal(round(s, 'water', 'yes', d1).res.streak, 1);
  for (const kind of ['no', 'snooze', 'dismiss', 'timeout', 'defer']) round(s, 'water', kind, d1 + MIN);
  assert.equal(s.status(d1 + 2 * MIN).streak, 1);
  const next = round(s, 'water', 'yes', d2).res;
  assert.deepEqual([next.streak, next.streakGrew], [2, true]);
});

test('milestones: 3, 5, 10 and 25 in a row give a badge once and bonus points every time', () => {
  assert.deepEqual(MILESTONES, [3, 5, 10, 25]);
  const s = make({ pointsPerYes: 10 });
  let now = T0;
  const got = [];
  for (let i = 1; i <= 26; i++) {
    now += MIN;
    const { res } = round(s, 'water', 'yes', now);
    assert.equal(res.combo, i);
    if (res.milestone) got.push([res.milestone, res.badge && res.badge.id, res.pointsAwarded]);
    else { assert.equal(res.badge, null); assert.equal(res.pointsAwarded, 10); }
  }
  assert.deepEqual(got, [[3, 'combo-3', 25], [5, 'combo-5', 35], [10, 'combo-10', 60], [25, 'combo-25', 110]]);
  assert.deepEqual(MILESTONE_BONUS, { 3: 15, 5: 25, 10: 50, 25: 100 });
  const st = s.status(now);
  assert.deepEqual(st.badges.map((b) => b.id), ['combo-3', 'combo-5', 'combo-10', 'combo-25']);
  assert.equal(st.nextMilestone, null);

  // a new run reaches 3 again: bonus yes, second badge no
  round(s, 'water', 'no', now + MIN);
  assert.equal(s.status(now + MIN).nextMilestone, 3);
  let last = null;
  for (let i = 0; i < 3; i++) { now += 2 * MIN; last = round(s, 'water', 'yes', now).res; }
  assert.deepEqual([last.milestone, last.badge, last.pointsAwarded], [3, null, 25]);
  assert.equal(s.getState().badges.length, 4);
  assert.equal(s.status(now).nextMilestone, 5);
});

test('rewardFactor: a skipped break halves the points, the run and streak still count', () => {
  const s = make({ pointsPerYes: 10 });
  const full = round(s, 'eyes', 'yes', T0, { rewardFactor: 1 }).res;
  assert.equal(full.pointsAwarded, 10);
  const half = round(s, 'eyes', 'yes', T0 + MIN, { rewardFactor: 0.5 }).res;
  assert.deepEqual([half.pointsAwarded, half.combo, half.streak, half.level], [5, 2, 1, 0]);
  // nonsense factors are ignored, tiny ones still give one point
  assert.equal(round(s, 'water', 'yes', T0 + 2 * MIN, { rewardFactor: -3 }).res.pointsAwarded, 10 + 15);
  assert.equal(round(s, 'water', 'yes', T0 + 3 * MIN, { rewardFactor: 7 }).res.pointsAwarded, 10);
  assert.equal(round(s, 'water', 'yes', T0 + 4 * MIN, { rewardFactor: 0.001 }).res.pointsAwarded, 1 + 25);
  assert.equal(s.status(T0 + 5 * MIN).totalYes, 5);
});

test('defer: comes back after the retry time and changes nothing else', () => {
  const s = make();
  round(s, 'water', 'no', T0);
  round(s, 'eyes', 'yes', T0 + MIN);
  const before = s.getState();
  const { res } = round(s, 'water', 'defer', T0 + 2 * MIN, { retryMin: 7 });
  assert.deepEqual([res.kind, res.againInMin, res.level, res.combo, res.pointsAwarded], ['defer', 7, 1, 1, 0]);
  const after = s.getState();
  assert.equal(after.reminders.water.nextDue, T0 + 9 * MIN);
  assert.equal(after.points, before.points);
  assert.equal(after.streak, before.streak);
  assert.deepEqual(after.history, before.history);
  // default and clamp
  assert.equal(round(s, 'water', 'defer', T0 + 20 * MIN).res.againInMin, 10);
  assert.equal(round(s, 'water', 'defer', T0 + 40 * MIN, { retryMin: 100000 }).res.againInMin, 240);
});

test('state migration: an older state file keeps its progress and gains the new fields', () => {
  const old = {
    schemaVersion: 1,
    reminders: { eyes: { nextDue: T0 + 5 * MIN, refusals: 3 }, water: { nextDue: T0 + 9 * MIN, refusals: 0 } },
    points: 420, streak: 6, bestStreak: 9, lastYesDay: '2026-06-09', totalYes: 37,
    history: { '2026-06-09': { yes: 4, no: 1, snooze: 2 } },
  };
  const st = sanitizeState(old, [rem('eyes', 20), rem('water', 60)], T0);
  assert.deepEqual([st.points, st.streak, st.bestStreak, st.totalYes, st.lastYesDay], [420, 6, 9, 37, '2026-06-09']);
  assert.deepEqual(st.reminders.eyes, { nextDue: T0 + 5 * MIN, refusals: 3, lastYesAt: null });
  assert.deepEqual([st.combo, st.bestCombo, st.badges], [0, 0, []]);
  assert.deepEqual(st.history, old.history);

  // newer fields survive a round trip, rubbish in them is dropped
  const s = new Scheduler({ reminders: [rem('water', 60)], state: { ...old, combo: 4, bestCombo: 2,
    badges: [{ id: 'combo-3', milestone: 3, at: 5 }, { milestone: 3 }, { milestone: 4 }, 'x', { id: 'combo-5', milestone: 5 }] }, now: T0 });
  const back = s.getState();
  assert.deepEqual([back.combo, back.bestCombo], [4, 4]);
  assert.deepEqual(back.badges, [{ id: 'combo-3', milestone: 3, at: 5 }, { id: 'combo-5', milestone: 5, at: T0 }]);
  const again = new Scheduler({ reminders: [rem('water', 60)], state: JSON.parse(JSON.stringify(back)), now: T0 });
  assert.deepEqual(again.getState().badges, back.badges);
  assert.equal(again.status(T0).nextMilestone, 5);
});

test('settings: game mode, rest and stay defaults, and their sanitizer', () => {
  const d = defaultAppSettings();
  assert.deepEqual(d.game, { mode: 'small', corner: 'bottom-right', chime: true, apps: [],
    hotkeys: { yes: 'Control+Alt+Y', no: 'Control+Alt+N', snooze: 'Control+Alt+S' }, retryMin: 10 });
  assert.deepEqual(d.rest, { blackout: true, tips: true });
  assert.equal(d.behaviour.stayAtMax, true);
  // an old settings file without the new groups gets the defaults
  const old = sanitizeSettings({ behaviour: { holdOnFullscreen: false }, sound: { volume: 0.2 } });
  assert.deepEqual(old.game, d.game);
  assert.deepEqual(old.rest, d.rest);
  assert.equal(old.behaviour.stayAtMax, true);
  assert.equal(old.behaviour.holdOnFullscreen, false);
  const s = sanitizeSettings({
    game: { mode: 'loud', corner: 'top-left', chime: false, retryMin: 9999,
      apps: ['  Valorant.EXE ', 'C:\\Games\\cs2.exe', 'bad name?.exe', 42, 'valorant.exe', ''],
      hotkeys: { yes: 'Control+Shift+F9', no: 'y', snooze: 'Alt+<script>' } },
    rest: { blackout: false, tips: 'yes' },
    behaviour: { stayAtMax: false },
    reminders: [{ id: 'eyes', title: 'Eyes', intervalMin: 20, breakSec: 5000 }],
  });
  assert.equal(s.game.mode, 'small');
  assert.equal(s.game.corner, 'top-left');
  assert.equal(s.game.chime, false);
  assert.equal(s.game.retryMin, 240);
  assert.deepEqual(s.game.apps, ['valorant.exe', 'cs2.exe']);
  assert.deepEqual(s.game.hotkeys, { yes: 'Control+Shift+F9', no: 'Control+Alt+N', snooze: 'Control+Alt+S' });
  assert.deepEqual(s.rest, { blackout: false, tips: true });
  assert.equal(s.behaviour.stayAtMax, false);
  assert.equal(s.reminders[0].breakSec, 600);
});

test('game mode: a blocked tick names the reminder it is holding, and an interrupted visit stays due', () => {
  const s = make({ minGapMin: 3 }, null, [rem('water', 60)]);
  let now = T0;
  for (; now < T0 + 59 * MIN; now += 5 * SEC) {
    const r = s.tick({ now, blocked: true });
    assert.deepEqual([r.hold, r.held], ['fullscreen', null]);
  }
  now = T0 + 60 * MIN;
  assert.deepEqual(s.tick({ now, blocked: true }), { show: null, away: false, hold: 'fullscreen', held: 'water' });
  // the way is clear: it shows; then a game comes to the front before any answer
  const shown = s.tick({ now: now + 5 * SEC });
  assert.equal(shown.show.reminderId, 'water');
  s.visitEnded({ now: now + 10 * SEC, hold: true });
  assert.equal(s.status(now + 10 * SEC).activeReminderId, null);
  assert.equal(s.getState().reminders.water.nextDue, T0 + 60 * MIN, 'still due at its old time');
  assert.equal(s.getState().lastVisitEnd, null, 'no gap is counted');
  assert.equal(s.tick({ now: now + 15 * SEC, blocked: true }).held, 'water');
  assert.equal(s.tick({ now: now + 20 * SEC }).show.reminderId, 'water');
  // hold does not undo an answer that was already given
  s.answer('yes', { now: now + 25 * SEC });
  s.visitEnded({ now: now + 25 * SEC, hold: true });
  assert.equal(s.getState().lastVisitEnd, now + 25 * SEC);
  assert.equal(s.getState().reminders.water.nextDue, now + 25 * SEC + 60 * MIN);
});

test('done: closes a visit without touching anything', () => {
  const s = make();
  round(s, 'water', 'no', T0);
  round(s, 'eyes', 'yes', T0 + MIN);
  const before = JSON.stringify({ ...s.getState(), lastVisitEnd: 0 });
  const { res } = round(s, 'eyes', 'done', T0 + 2 * MIN);
  assert.deepEqual([res.kind, res.pointsAwarded, res.level, res.combo, res.stay], ['done', 0, 0, 1, false]);
  assert.equal(JSON.stringify({ ...s.getState(), lastVisitEnd: 0 }), before);
  // not available while the character stays at the top level
  s.setLevel('water', 6);
  s.setSettings({ stayAtMax: true });
  s.triggerNow('water', { now: T0 + 3 * MIN });
  assert.equal(s.answer('done', { now: T0 + 3 * MIN }), null);
});

test('stay: a staying visit that was started by hand is owed at once when it is taken off the screen', () => {
  const s = make({ stayAtMax: true, minGapMin: 3 }, null, [rem('water', 60)]);
  s.setLevel('water', 5);
  s.triggerNow('water', { now: T0 });                    // not due for another hour
  assert.equal(s.answer('no', { now: T0 }).stay, true);
  s.pause(T0 + 30 * MIN);
  s.visitEnded({ now: T0 + SEC, hold: true });           // Pause
  assert.equal(s.getState().reminders.water.nextDue, T0 + SEC);
  assert.equal(s.getState().reminders.water.refusals, 6);
  assert.equal(s.tick({ now: T0 + 5 * SEC }).hold, 'paused');
  s.pause(null);
  const back = s.tick({ now: T0 + 10 * SEC });
  assert.deepEqual([back.show.reminderId, back.show.level, back.show.stay], ['water', 6, true]);
  // a crash is not a hold: the gap applies before it returns
  s.visitEnded({ now: T0 + 15 * SEC });
  assert.equal(s.getState().reminders.water.refusals, 6);
  assert.equal(s.tick({ now: T0 + 20 * SEC }).hold, 'gap');
  assert.equal(s.tick({ now: T0 + 15 * SEC + 3 * MIN }).show.stay, true);
});

test('stage size: full size on 1920 x 1080 and never more than a third of a smaller screen', () => {
  assert.deepEqual(fitStage({ width: 1920, height: 1040 }), { width: 940, height: 700, fit: 1 });
  assert.deepEqual(fitStage({ width: 3840, height: 2100 }), { width: 940, height: 700, fit: 1 });
  for (const [w, h] of [[1536, 824], [1366, 728], [1280, 680], [1024, 728], [800, 560], [2560, 500], [600, 1900]]) {
    const f = fitStage({ width: w, height: h });
    assert.ok(f.width * f.height <= (w * h) / 3 + 1, `${w}x${h}: ${f.width}x${f.height} covers more than a third`);
    assert.ok(f.width <= w && f.height <= h, `${w}x${h}: sticks out`);
    assert.ok(f.fit > 0 && f.fit < 1);
    assert.ok(Math.abs(f.width / f.height - STAGE.width / STAGE.height) < 0.02, 'keeps its shape');
  }
  const none = fitStage(null);                             // nonsense in, something harmless out
  assert.deepEqual([none.width, none.height], [1, 1]);
});

test('corner view: 520 x 330 in the chosen corner, smaller on small screens', () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(compactRect(screen, 'bottom-right'), { x: 1400, y: 750, width: 520, height: 330, side: 'right', corner: 'bottom-right', fit: COMPACT_SCALE });
  assert.deepEqual(compactRect(screen, 'top-left'), { x: 0, y: 0, width: 520, height: 330, side: 'left', corner: 'top-left', fit: COMPACT_SCALE });
  const second = { x: 1920, y: -200, width: 2560, height: 1440 };
  assert.deepEqual([compactRect(second, 'top-right').x, compactRect(second, 'top-right').y], [1920 + 2560 - 520, -200]);
  assert.deepEqual([compactRect(second, 'bottom-left').x, compactRect(second, 'bottom-left').y], [1920, -200 + 1440 - 330]);
  assert.equal(compactRect(screen, 'middle').corner, 'bottom-right');
  const small = compactRect({ x: 0, y: 0, width: 1280, height: 720 }, 'bottom-right');
  assert.ok(small.width < COMPACT.width && small.width * small.height <= (1280 * 720) / 8 + 1);
  assert.ok(small.fit < COMPACT_SCALE);
  assert.equal(small.x + small.width, 1280);
  assert.equal(small.y + small.height, 720);
});

test('hotkeys: only safe global combinations are accepted', () => {
  assert.equal(parseHotkey('Control+Alt+Y'), 'Control+Alt+Y');
  assert.equal(parseHotkey('ctrl + alt + y'), 'Control+Alt+Y');
  assert.equal(parseHotkey('Alt+Shift+F9'), 'Alt+Shift+F9');
  assert.equal(parseHotkey('Shift+Control+f12'), 'Control+Shift+F12');
  for (const bad of ['Y', 'Shift+Y', 'Control+Alt', 'Control+Control+Y', 'Control+Alt+Escape', 'Control+Alt+Delete', 'Control+Alt+<script>', '', null, 42, 'Control+Alt+Shift+Super+Y+Z']) {
    assert.equal(parseHotkey(bad), null, String(bad));
  }
  assert.equal(hotkeyLabel('Control+Alt+Y'), 'Ctrl+Alt+Y');
  assert.equal(hotkeyLabel('Control+Alt+Y', true), 'Ctrl+Option+Y');
  assert.equal(sanitizeAppName('C:\\Program Files\\Some Game\\Game Launcher.EXE'), 'game launcher.exe');
  assert.equal(sanitizeAppName('eldenring'), 'eldenring.exe');
  assert.equal(sanitizeAppName('..\\..\\x|y.exe'), null);
  // two actions on one key would leave one of them dead: the defaults come back
  const s = sanitizeSettings({ game: { hotkeys: { yes: 'Control+Alt+Y', no: 'Control+Alt+Y', snooze: 'Control+Alt+S' } } });
  assert.deepEqual(s.game.hotkeys, { yes: 'Control+Alt+Y', no: 'Control+Alt+N', snooze: 'Control+Alt+S' });
});
