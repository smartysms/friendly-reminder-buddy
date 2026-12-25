// Reactions shared by the live overlay and the preview studio: the six-step anger ladder,
// cheers, streak celebrations and the relieved moment. It only talks to the CharacterBase
// interface, the stage, the effects and the sound, so every character plays the same story.
import * as THREE from 'three';
import { ANGER_SOUNDS, SAD_SOUND, NUDGES, HISSES } from '../overlay/soundbank.js';
import { syllables } from '../overlay/voices.js';

/** One-shot body action per anger level (index 0 is calm). */
export const ANGER_ACTION = ['', 'pout', 'sulk', 'tap', 'stomp', 'rage', 'tantrum'];
/** What the character does now and then while it waits at the top level. */
const MAX_IDLE = ['glare', 'tap', 'point', 'sulk', 'stomp', 'pout', 'point', 'rage'];

export class Performer {
  /**
   * @param {object} o
   * @param {() => any} o.character current character
   * @param {() => string} [o.side] 'left' | 'right': which screen edge the character stands at
   * @param {(level: number) => void} [o.onEdge] soft red glow for levels 5 and 6 (0 turns it off)
   * @param {(k: number) => void} [o.onZoom] "bigger and closer" factor, 1 is normal
   */
  constructor({ stage, effects, sound, seq, character, side = () => 'right', bubble = null, onEdge = () => {}, onZoom = () => {} }) {
    Object.assign(this, { stage, effects, sound, seq, character, side, bubble, onEdge, onZoom });
    this.endStorm = null;
  }

  get ch() { return this.character(); }
  fxOn(mood) { const ch = this.ch; return !ch.effectsEnabled || ch.effectsEnabled(mood); }
  top() { const ch = this.ch; return (out) => ch.topPosition(out); }
  markOffset(k = 1) {
    const r = this.ch.headRadius || 0.3;
    return new THREE.Vector3((this.side() === 'left' ? -1 : 1) * r * 0.82 * k, 0.02 - (k - 1) * 0.2, 0.3);
  }
  shake(hard) { if (this.bubble) this.bubble.shake(hard); }

  /** Plays an action and what the character says with it; the words follow the clock of the action. */
  perform(action, voices = []) {
    this.sound.hush();
    const done = this.ch.act(action);
    if (voices.length) this.ch.speak(voices);
    return done;
  }

  /** Ends everything that belongs to anger: glow, closeness, the storm cloud. */
  calm() {
    this.onEdge(0);
    this.onZoom(1);
    if (this.endStorm) { this.endStorm(); this.endStorm = null; }
  }

  storm(stay) {
    if (this.endStorm) return;
    let flashes = 0;
    const end = this.effects.cloud(this.top(), {
      duration: stay ? 1e7 : 4.4,
      flashEvery: stay ? [2.8, 4.4] : [1.0, 1.5],
      onFlash: () => { flashes += 1; if (flashes <= 2) this.sound.thunder(); }
    });
    this.endStorm = end;
    if (!stay) this.seq.wait(4.5).then(() => { if (this.endStorm === end) this.endStorm = null; }, () => {});
  }

  /** Plays the reaction for one refusal level (1..6). With `stay` the storm cloud remains afterwards. */
  async anger(level, { stay = false } = {}) {
    const ch = this.ch; const fx = this.effects;
    this.run = (this.run || 0) + 1;
    level = Math.min(6, Math.max(1, level | 0));
    const mood = `angry${level}`;
    const r = ch.headRadius || 0.3;
    const on = this.fxOn(mood);
    ch.setMood(mood);
    this.stage.setMood(mood);
    this.onEdge(level >= 5 ? level : 0);
    this.onZoom(level === 6 ? 1.2 : level === 5 ? 1.12 : 1);
    if (level === 3) {
      if (on) fx.angerMark(this.top(), { duration: 2.7, scale: r * 2.7, offset: this.markOffset(1) });
      this.shake(false);
    } else if (level === 4) {
      if (on) fx.angerMark(this.top(), { duration: 2.5, scale: r * 3.3, offset: this.markOffset(1) });
      this.shake(false);
    } else if (level === 5) {
      if (on) fx.angerMark(this.top(), { duration: 3.1, scale: r * 3.8, offset: this.markOffset(1.1) });
      this.shake(true);
    } else if (level === 6) {
      if (on) { this.storm(stay); fx.angerMark(this.top(), { duration: 3.4, scale: r * 3.9, offset: this.markOffset(1.15) }); }
      this.shake(true);
    }
    await this.perform(ANGER_ACTION[level], ANGER_SOUNDS[level]);
    await this.seq.wait(0.45);
  }

  /** A varied little reaction while waiting at the top level. With `quiet` it moves without a word. */
  async maxIdle(i, { quiet = false } = {}) {
    const ch = this.ch;
    const name = MAX_IDLE[i % MAX_IDLE.length];
    this.run = (this.run || 0) + 1;
    ch.setMood('angry6');
    this.stage.setMood('angry6');
    if ((name === 'glare' || name === 'point') && this.fxOn('angry6')) {
      this.effects.angerMark(this.top(), { duration: 1.8, scale: (ch.headRadius || 0.3) * 3.2, offset: this.markOffset(1) });
    }
    await this.perform(name, quiet ? [] : NUDGES[i % NUDGES.length]);
  }

  /** The reward, in the sound of the activity it was for. A streak milestone gets the long celebration. */
  async cheer({ milestone = 0, activity = null } = {}) {
    const ch = this.ch;
    const run = this.run = (this.run || 0) + 1;
    this.calm();
    ch.setMood('happy');
    this.stage.setMood('happy');
    if (activity) this.sound.yes(activity.id);
    if (!activity || (milestone && !activity.gentle)) this.sound.reward(activity ? 0.9 : 0);
    const yay = syllables(this.sound.profile.hello, { at: 0.3, gain: 0.1, base: 345 });
    const v = ch.topPosition(new THREE.Vector3());
    this.effects.hearts(v, milestone ? 7 : 4);
    if (milestone) {
      this.effects.confetti(v, { count: 150, power: 1.2 });
      await this.perform('celebrate', yay);
    } else await this.perform('cheer', yay);
    if (run === this.run) ch.setMood('content');       // unless another reaction has started meanwhile
  }

  /**
   * Yes to water while red hot: it drinks, the water hisses, steam comes off and the red fades sip by sip.
   * Call relief() afterwards. The colour only ever moves one way, so nothing flashes.
   */
  async quench(activity, level) {
    const ch = this.ch; const fx = this.effects;
    const run = this.run = (this.run || 0) + 1;
    this.calm();
    const r = ch.headRadius || 0.3;
    const cool = (to) => () => { if (run !== this.run) return; const m = `angry${to}`; ch.setMood(m); this.stage.setMood(m); };
    const vapour = (k) => () => {
      if (run === this.run) fx.vapour((out) => ch.headPosition(out), r * 1.05, { seconds: 0.9 + 0.7 * k, amount: k });
    };
    cool(level)();
    this.sound.hush();
    // on the clock of the drinking itself, like its gulps and hisses (soundbank.js)
    const colours = [Math.max(3, level - 2), 2, 1];
    const marks = HISSES.flatMap(([at, k], i) => [[at, vapour(k)], [at + 0.15, cool(colours[i])]]);
    await activity.perform({ id: 'quench' }, { marks });
  }

  /** Yes after refusals: the storm clears and the character breathes out before it cheers. */
  async relief() {
    const ch = this.ch;
    this.run = (this.run || 0) + 1;
    this.calm();
    ch.setMood('relief');
    this.stage.setMood('relief');
    await this.perform('relief');
  }

  async snooze() {
    const ch = this.ch;
    this.run = (this.run || 0) + 1;
    ch.setMood('neutral');
    await this.perform('nod');
  }

  async sad() {
    const ch = this.ch;
    this.run = (this.run || 0) + 1;
    ch.setMood('sad');
    this.stage.setMood('sad');
    if (this.fxOn('sad')) this.effects.tear((out) => ch.headPosition(out), new THREE.Vector3((ch.headRadius || 0.3) * 0.33, -0.02, 0.32));
    await this.perform('sigh', SAD_SOUND);
  }
}
