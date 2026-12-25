import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDES, GUIDE_IDS, guideFor, dimsScreen, breakSeconds, breakRange, stepAt } from '../src/shared/guides.js';
import { ACTIVITIES, getActivity } from '../src/shared/activities.js';
import { defaultReminders, extraReminders } from '../src/shared/scheduler.js';
import { defaultAppSettings, sanitizeSettings, SETTINGS_VERSION } from '../src/shared/defaults.js';
import { POSES, GuidePlayer } from '../src/renderer/three/guidePlayer.js';
import { ActivityPlayer } from '../src/renderer/three/activityPlayer.js';

const r = (activity, breakSec = 0) => ({ id: 'x', icon: 'bell', activity, breakSec });

test('guides: every routine is complete, in order and plain ASCII', () => {
  for (const id of GUIDE_IDS) {
    const g = GUIDES[id];
    assert.ok(id === 'meal' || getActivity(id), id);
    if (g.kind === 'card') { assert.ok(g.lines.length >= 2); assert.ok(g.lines.every((l) => /^[\x20-\x7E]+$/.test(l))); continue; }
    assert.equal(g.steps[0].at, 0);
    g.steps.forEach((s, i) => {
      assert.ok(/^[\x20-\x7E]+$/.test(s.name + s.text), `${id} ${i}`);
      if (i) assert.ok(s.at > g.steps[i - 1].at, `${id} ${i}`);
      assert.ok(s.at < g.seconds);
      if (g.kind === 'screen') assert.ok(POSES[s.pose || s.act], `${id}: no pose for ${s.pose || s.act}`);
    });
  }
});

test('guides: the stretch is one minute of seven 8 second holds, both sides alike', () => {
  const g = guideFor(r('stretch', 60));
  assert.equal(g.seconds, 60);
  assert.deepEqual(g.steps.map((s) => s.until - s.at), [4, 8, 8, 8, 8, 8, 8, 8]);
  const all = g.steps.map((s) => `${s.name} ${s.text}`).join(' ').toLowerCase();
  for (const part of ['neck', 'shoulder', 'arms and hands', 'back', 'hips and legs']) assert.ok(all.includes(part), part);
  assert.ok(!/bounce|circle/.test(all));
});

test('guides: a routine fits the length the user chose', () => {
  const long = guideFor(r('stretch', 120));
  assert.equal(long.steps.length, 16);                                  // twice round, no double-length holds
  assert.equal(long.steps[9].until - long.steps[9].at, 8);
  const breath = guideFor(r('breathe', 45));
  assert.equal(breath.seconds % 10, 0);
  assert.ok(breath.steps.every((s, i) => s.until - s.at === (i % 2 ? 6 : 4)));
  assert.equal(guideFor(r('hands', 20)).seconds, 40);                   // never too short to be of use
  assert.equal(breakSeconds(r('hands', 20)), 40);
  for (const id of GUIDE_IDS) for (const sec of [5, 45, 90, 600]) {
    const g = guideFor(r(id, sec)); if (!g || g.kind === 'card') continue;
    assert.equal(g.steps.at(-1).until, g.seconds, id);
    assert.ok(g.seconds <= 600, id);
    g.steps.forEach((s, i) => { if (i) assert.equal(s.at, g.steps[i - 1].until); });
  }
  assert.deepEqual([0, 3.9, 4, 59, 80].map((t) => stepAt(guideFor(r('stretch', 60)).steps, t)), [0, 0, 1, 7, 7]);
});

test('hand wash: 40 to 60 s in all, never less than 20 s of rubbing, dried with a towel', () => {
  const rubbing = ['washPalms', 'washBacks', 'washBetween', 'washThumbs', 'washNails'];
  assert.ok(GUIDES.hands.seconds >= 40 && GUIDES.hands.seconds <= 60);
  for (const sec of [5, 40, 50, 60, 600]) {
    const g = guideFor(r('hands', sec));
    const scrub = g.steps.filter((s) => rubbing.includes(s.act)).reduce((sum, s) => sum + s.until - s.at, 0);
    assert.ok(g.seconds >= 40 && scrub >= 20 - 1e-9, `${sec}: ${scrub}`);
  }
  assert.ok(/towel/.test(GUIDES.hands.steps.at(-1).text));
  for (const s of GUIDES.hands.steps) assert.equal(POSES[s.act].hands, true, s.act);
});

test('hand wash: the stored length is the one that runs, and an untouched 40 s moves to the new default', () => {
  const d = defaultAppSettings();
  const wash = (schemaVersion, over) => sanitizeSettings({ ...d, schemaVersion, reminders: d.reminders.map((x) => (x.id === 'hands' ? { ...x, ...over } : x)) }).reminders.find((x) => x.id === 'hands').breakSec;
  assert.equal(wash(3, { breakSec: 40 }), 50);
  assert.equal(wash(3, { breakSec: 60 }), 60);                          // the user's own choice stays
  assert.equal(wash(3, { breakSec: 0 }), 0);
  assert.equal(wash(SETTINGS_VERSION, { breakSec: 40 }), 40);
  assert.equal(wash(SETTINGS_VERSION, { breakSec: 30 }), 40);           // shorter than it can be: say so instead of hiding it
  assert.deepEqual(breakRange(r('hands')), { seconds: 50, min: 40 });
  assert.equal(breakRange(r('water')), null); assert.equal(breakRange(r('medicine')), null);
});

test('guides: who gets the full screen', () => {
  for (const id of ['stretch', 'eyes', 'breathe', 'rest', 'hands', 'brush', 'washface', 'lotion']) {
    assert.equal(dimsScreen(r(id, 60)), true, id);
    assert.equal(dimsScreen(r(id, 0)), false, id);
  }
  for (const id of ['walk', 'posture', 'sunscreen', 'sleep', 'lunch', 'water']) assert.equal(dimsScreen(r(id, 60)), false, id);
  assert.equal(breakSeconds(r('water', 45)), 45);                       // any other timed break counts down in the bubble
  assert.equal(guideFor(null), null);
});

test('guides: medicine, vitamins and eye drops get no advice at all', () => {
  const gentle = ACTIVITIES.filter((a) => a.gentle);
  assert.ok(gentle.length >= 3);
  for (const a of gentle) { assert.equal(guideFor(r(a.id, 60)), null, a.id); assert.equal(dimsScreen(r(a.id, 60)), false); }
});

test('guides: the built-in reminders bring the guides they should', () => {
  const kinds = Object.fromEntries([...defaultReminders(), ...extraReminders()].map((x) => [x.id, guideFor(x) && guideFor(x).kind]));
  assert.equal(kinds.stretch, 'screen'); assert.equal(kinds.eyes, 'screen'); assert.equal(kinds.breathe, 'screen');
  assert.equal(kinds.hands, 'screen'); assert.equal(kinds.brush, 'screen'); assert.equal(kinds.walk, 'timer');
  assert.equal(kinds.water, null); assert.equal(kinds.face, null); assert.equal(kinds.lotion, null);   // optional ones start off
  assert.equal(kinds.meals, 'card'); assert.equal(kinds.posture, 'card');
});

test('lotion and the hand wash are only acted out by a character with hands, never faked on one without', async () => {
  const character = (activityTier) => ({ activityTier, poseTier: 'simple', kind: 'model', reach: {}, setMood() {}, turnTo() {}, setPosing() {} });
  const player = new ActivityPlayer({ stage: {}, effects: {} });
  player.setCharacter(character('floating'));
  for (const id of ['lotion', 'hands']) assert.equal(await player.perform({ id }), false, id);
  assert.equal(player.busy, false);
  assert.equal(player.can({ id: 'water' }), true);              // the other activities are as they were
  player.setCharacter(character('hands'));
  assert.equal(player.can({ id: 'lotion' }), true);

  const guide = new GuidePlayer({ stage: {}, effects: {} });
  guide.setCharacter(character('floating'));
  for (const pose of ['pump', 'creamBacks', 'creamFingers', ...GUIDES.hands.steps.map((s) => s.act)]) guide.hold(pose);
  assert.deepEqual(guide.held.map((e) => e.name), ['tall']);
});
