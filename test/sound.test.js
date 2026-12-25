// The sound bank and the timing rules, without a browser. The rendered result (clipping, loudness, how much
// the sounds differ) is measured by `npm run sounds`, which needs Electron's audio engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ACTIVITIES, ACTIVITY_IDS } from '../src/shared/activities.js';
import { ANGER_SOUNDS, BODY_PREVIEW, SAD_SOUND, NUDGES, THEMES, GULPS, HISSES, stayPlan, themeFor, SOFT } from '../src/renderer/overlay/soundbank.js';
import { VOICES, STYLE_VOICES, voiceFor, speakAs, syllables, footstep, stomp, landing } from '../src/renderer/overlay/voices.js';
import { Sound, limiterCurve, CEILING, DISPLAY_DELAY } from '../src/renderer/overlay/audio.js';
import { CharacterBase } from '../src/renderer/three/characterBase.js';
import { STYLE_NAMES } from '../src/renderer/three/modelMotion.js';
import { landings } from '../src/renderer/three/modelCharacter.js';

const catalog = JSON.parse(fs.readFileSync(new URL('../assets/store/catalog.json', import.meta.url), 'utf8')).characters;

function checkVoices(list, name) {
  assert.ok(list.length > 0, `${name} is empty`);
  for (const v of list) {
    assert.ok(v.kind === 'tone' || v.kind === 'noise', name);
    for (const key of ['at', 'dur', 'gain', 'f0']) assert.ok(Number.isFinite(v[key]), `${name}.${key}`);
    assert.ok(v.at >= 0 && v.dur > 0 && v.gain > 0 && v.gain <= 0.6, name);
    assert.ok((v.attack ?? 0.006) < v.dur, `${name}: attack longer than the sound`);
    assert.ok(v.f0 >= 30 && v.f0 < 8000, `${name}: ${v.f0} Hz`);
  }
}
const end = (list) => Math.max(...list.map((v) => v.at + v.dur));
const weight = (list) => list.reduce((s, v) => s + v.gain * v.dur, 0);

test('six anger sounds: each is valid, different, heavier than the one before, and over in time', () => {
  assert.equal(ANGER_SOUNDS.length, 7);
  assert.equal(BODY_PREVIEW.length, 7);
  for (let l = 1; l <= 6; l++) {
    checkVoices(ANGER_SOUNDS[l], `level ${l}`);
    assert.ok(end(ANGER_SOUNDS[l]) < 4, `level ${l} ends`);
    if (l > 1) assert.ok(weight(ANGER_SOUNDS[l]) > weight(ANGER_SOUNDS[l - 1]), `level ${l} is heavier`);
  }
  assert.equal(new Set(ANGER_SOUNDS.map((a) => JSON.stringify(a))).size, 7);
  checkVoices(SAD_SOUND, 'sad');
  NUDGES.forEach((n) => { checkVoices(n, 'nudge'); assert.ok(end(n) < 1.2); });
});

test('a character that stays goes quiet and only nudges now and then', () => {
  const turns = Array.from({ length: 80 }, (_, i) => stayPlan(i));
  assert.ok(turns.slice(0, 10).filter((t) => t.nudge).length <= 4);
  const later = turns.slice(10);
  assert.ok(later.filter((t) => t.nudge).length <= later.length / 7);
  assert.ok(later.every((t) => t.nudge || t.duck === 0), 'silent between nudges');
  for (let i = 1; i < 10; i++) assert.ok(turns[i].duck <= turns[i - 1].duck);
});

test('every activity has its own arrival, animation and reward sounds', () => {
  assert.deepEqual(Object.keys(THEMES).sort(), [...ACTIVITY_IDS].sort());
  for (const id of ACTIVITY_IDS) {
    const t = themeFor(id);
    checkVoices(t.arrive, `${id}.arrive`); checkVoices(t.yes, `${id}.yes`);
    assert.ok(end(t.arrive) < 2.2 && end(t.yes) < 2.2, `${id} is short`);
    if (id !== 'walk') assert.ok(t.doing.length > 0, id);
    let last = 0;
    for (const [at, voices] of t.doing) { assert.ok(at >= last, `${id} is in order`); last = at; checkVoices(voices, `${id}.doing`); }
  }
  for (const part of ['arrive', 'yes']) assert.equal(new Set(ACTIVITY_IDS.map((id) => JSON.stringify(THEMES[id][part]))).size, ACTIVITY_IDS.length);
  for (const bad of [undefined, null, 'none', 'toString', 'nope']) checkVoices(themeFor(bad).arrive, 'plain');
});

test('medicine, vitamins and eye drops are the gentle ones', () => {
  const loudest = (id) => Math.max(...THEMES[id].arrive.concat(THEMES[id].yes).map((v) => v.gain));
  for (const a of ACTIVITIES.filter((x) => x.gentle)) assert.ok(loudest(a.id) <= 0.075, a.id);
  assert.ok(SOFT < 1);
});

test('drinking: a gulp at every swallow, and while hot a hiss after each', () => {
  const at = themeFor('water').doing.map(([t]) => t);
  for (const g of GULPS) assert.ok(at.includes(g));
  const hot = themeFor('quench').doing;
  for (const g of GULPS) assert.ok(hot.some(([t]) => t === g));
  HISSES.forEach(([t], i) => assert.ok(t > GULPS[i], 'the hiss follows the swallow'));
  for (const [t] of HISSES) assert.ok(hot.some(([x, v]) => x === t && v.some((n) => n.type === 'highpass')));
});

test('every character of the catalog has its own voice, imported ones get one by style', () => {
  for (const c of catalog) assert.ok(Object.hasOwn(VOICES, c.id), `${c.id} has no voice`);
  assert.equal(voiceFor({ id: `store-${catalog[0].id}`, kind: 'model' }), VOICES[catalog[0].id]);
  assert.equal(voiceFor({ id: 'pip', kind: 'pip' }), VOICES.pip);
  assert.equal(voiceFor(null), VOICES.pip);
  assert.deepEqual(Object.keys(STYLE_VOICES).sort(), [...STYLE_NAMES].sort());
  assert.equal(voiceFor({ id: 'user-1', kind: 'model' }, 'robot'), STYLE_VOICES.robot);
  assert.equal(voiceFor({ id: 'user-1', kind: 'model', style: 'nope' }), STYLE_VOICES.human);
  const all = [...Object.values(VOICES), ...Object.values(STYLE_VOICES)];
  for (const p of all) {
    checkVoices(syllables(p.hello).flatMap((x) => speakAs(p, x)), 'hello');
    for (const style of ['normal', 'happy', 'angry', 'sad', 'tap']) checkVoices(footstep(p, style, 'L'), `step ${p.feet}`);
    checkVoices(stomp(p, 1.5), 'stomp'); checkVoices(landing(p, 1), 'landing');
    for (const l of [1, 2, 3, 4, 5, 6]) checkVoices(ANGER_SOUNDS[l].filter((v) => v.vox).flatMap((v) => speakAs(p, v)), 'speech');
  }
  const own = Object.values(VOICES);
  assert.equal(new Set(own.map((p) => JSON.stringify([p.pitch, p.wave, p.trem, p.second, p.hello]))).size, own.length);
  assert.equal(new Set(own.map((p) => JSON.stringify([p.feet, p.stepPitch, p.stepGain]))).size, own.length, 'no two share their steps');
});

test('the limiter never lets anything past its ceiling and leaves normal levels alone', () => {
  const c = limiterCurve();
  let last = -Infinity;
  for (const v of c) { assert.ok(Math.abs(v) < CEILING); assert.ok(v >= last); last = v; }
  const at = (x) => c[Math.round(((x + 1) / 2) * (c.length - 1))];
  assert.ok(Math.abs(at(0.25) - 0.25) < 1e-3);
  assert.ok(Math.abs(at(0)) < 1e-6);
});

test('volume: 0 and mute are silent at once, and a change reaches what is already playing', () => {
  const s = new Sound();
  s.master = { gain: { value: 1 } };
  s.configure({ enabled: true, volume: 0.5 }); const half = s.master.gain.value;
  s.configure({ enabled: true, volume: 1 }); assert.equal(s.master.gain.value, half * 2);
  s.duck(0.5); assert.equal(s.master.gain.value, half);
  s.configure({ enabled: true, volume: 0 }); assert.equal(s.master.gain.value, 0); assert.equal(s.ensure(), null);
  s.configure({ enabled: false, volume: 1 }); assert.equal(s.master.gain.value, 0); assert.equal(s.ensure(), null);
  s.configure({ enabled: true, volume: NaN }); assert.ok(s.volume > 0);
});

test('sounds are sent ahead by exactly the delay of the speakers', () => {
  const s = new Sound();
  s.ctx = { outputLatency: 0.11, baseLatency: 0.01 };
  assert.ok(Math.abs(s.lead() - (0.12 - DISPLAY_DELAY)) < 1e-9);
  // announced `lead` before the pose, the sound starts now and is heard when the pose is seen
  assert.ok(Math.abs(s.sync(s.lead())) < 1e-9);
  const fast = new Sound();
  fast.ctx = { outputLatency: 0.01, baseLatency: 0.005 };
  assert.equal(fast.lead(), 0);
  assert.ok(fast.sync(0) > 0, 'fast speakers wait for the screen');
});

test('words follow the clock of the action, and stop when it is interrupted', () => {
  const ch = new CharacterBase();
  const said = [];
  ch.events.on('cue', (e) => said.push([e.voice.id, e.in]));
  const words = [{ id: 'a', at: 0.1 }, { id: 'c', at: 0.9 }, { id: 'b', at: 0.5 }];
  ch.action = { t: 0, d: 1 };
  ch.lead = 0.05;
  ch.speak(words);
  assert.equal(said.length, 0, 'nothing at the click');
  for (let i = 0; i < 40 && ch.action.t < 0.6; i++) { ch.action.t += 1 / 60; ch.setHorizon(1 / 60); ch.stepVoices(ch.action); }
  assert.deepEqual(said.map((x) => x[0]), ['a', 'b']);
  for (const [, wait] of said) assert.ok(wait >= 0 && wait <= 0.05 + 0.03, 'known in time, not long before');
  ch.stopAction();
  assert.equal(said.length, 2);
});

test('a foot is found where its height curve comes down, once per landing', () => {
  const wave = Array.from({ length: 60 }, (_, i) => Math.max(0, Math.sin((i / 60) * Math.PI * 2)));     // up in the first half
  const hit = landings(wave, 0.01);
  assert.equal(hit.length, 1);
  assert.ok(Math.abs(hit[0] - 30) <= 2);
  assert.equal(landings(Array.from({ length: 120 }, (_, i) => Math.max(0, Math.sin((i / 30) * Math.PI * 2))), 0.01).length, 4);
  assert.deepEqual(landings(new Array(60).fill(1), 0.01), []);
  assert.deepEqual(landings(wave.map((v) => v * 0.001), 0.01), []);
});
