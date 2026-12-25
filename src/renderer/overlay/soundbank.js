// What the app sounds like, as plain data: a reaction per anger level, sadness and joy, a few nudges for a
// character that stays, and a small theme for every activity. audio.js plays it; nothing here touches Web
// Audio, so the tests and the offline check (scripts/check-sounds.mjs) can read it too.
//
// A voice is { kind: 'tone' | 'noise', at, dur, gain, f0, f1, ... }: `at` and `dur` in seconds, `sus` is the
// share of `dur` held before it fades, `lp` a low-pass that keeps the rougher waves soft, `vib` and `trem`
// are [rate in Hz, depth]. `vox` marks speech: it is spoken in the voice of the character (voices.js).

const T = (at, f0, f1, dur, gain, more = {}) => ({ kind: 'tone', at, f0, f1, dur, gain, ...more });
const N = (at, type, f0, f1, dur, gain, more = {}) => ({ kind: 'noise', at, type, f0, f1, dur, gain, ...more });
const later = (voices, s) => voices.map((v) => ({ ...v, at: v.at + s }));

// ---- instruments -----------------------------------------------------------------------------------

const pluck = (at, f, gain = 0.12, dur = 0.35) => [T(at, f, f, dur, gain, { type: 'triangle' }), T(at, f * 2, f * 2, dur * 0.6, gain * 0.2)];
const bell = (at, f, gain = 0.08, dur = 0.9) => [T(at, f, f, dur, gain, { attack: 0.012 }), T(at, f * 2.76, f * 2.76, dur * 0.4, gain * 0.16)];
const softBell = (at, f, gain = 0.07, dur = 1.1) => [T(at, f, f, dur, gain, { attack: 0.05 })];
const musicBox = (at, f, gain = 0.08) => [T(at, f, f, 0.8, gain), T(at, f * 3, f * 3, 0.25, gain * 0.22)];
const wood = (at, f, gain = 0.13) => [T(at, f, f * 0.8, 0.07, gain, { attack: 0.002 }), N(at, 'bandpass', f * 2, f * 1.5, 0.03, gain * 0.35, { q: 2, attack: 0.002 })];
const clink = (at, gain = 0.05) => [T(at, 1480, 1480, 0.28, gain, { attack: 0.002 }), T(at, 2310, 2310, 0.18, gain * 0.5, { attack: 0.002 })];
const bubble = (at, f, gain = 0.11) => [T(at, f, f * 2.1, 0.085, gain)];
const drop = (at, f = 900, gain = 0.09) => [T(at, f, f * 0.55, 0.04, gain, { attack: 0.002 }), T(at + 0.045, f * 0.7, f * 1.6, 0.09, gain * 0.8)];
// a swallow: the throat closes (a dull click), then the liquid drops with a hollow "glk"
const gulp = (at, gain = 0.17) => [N(at, 'bandpass', 900, 500, 0.035, gain * 0.7, { q: 1.2, attack: 0.003 }), T(at, 430, 190, 0.075, gain, { attack: 0.004 }), T(at + 0.07, 240, 560, 0.075, gain * 0.8, { attack: 0.01 }), N(at + 0.07, 'bandpass', 500, 900, 0.07, gain * 0.35, { q: 3 })];
const splash = (at, gain = 0.09) => [N(at, 'bandpass', 1500, 700, 0.28, gain, { q: 0.6 }), ...drop(at + 0.12, 820, gain * 0.6), ...drop(at + 0.2, 1080, gain * 0.45)];
const scrub = (at, up, gain = 0.07) => [N(at, 'bandpass', up ? 2300 : 1900, up ? 2900 : 1500, 0.13, gain, { q: 1.6, attack: 0.03 })];
const squirt = (at, gain = 0.08) => [N(at, 'bandpass', 500, 1300, 0.2, gain, { q: 1.4, attack: 0.03 }), T(at, 150, 260, 0.16, gain * 0.7, { type: 'triangle' })];
const rub = (at, dur, gain = 0.035) => [N(at, 'bandpass', 900, 1300, dur, gain, { q: 0.8, attack: 0.1, sus: 0.6, trem: [5, 0.5] })];
const crunch = (at, gain = 0.09) => [N(at, 'bandpass', 1300, 800, 0.06, gain, { q: 1.2, attack: 0.003 }), N(at + 0.05, 'lowpass', 700, 400, 0.05, gain * 0.7, { attack: 0.003 })];
// running water: a soft wide rush with a brighter edge, and now and then a drop in it
const rush = (at, dur, gain = 0.05) => [N(at, 'bandpass', 850, 1050, dur, gain, { q: 0.45, attack: 0.12, sus: 0.7, trem: [7, 0.2] }), N(at, 'bandpass', 2700, 3100, dur, gain * 0.4, { q: 0.7, attack: 0.14, sus: 0.7, trem: [11, 0.3] })];
// one stroke of soapy hands: a wet slide that goes up, then down
const suds = (at, up, dur, gain = 0.05) => [N(at, 'bandpass', up ? 900 : 1450, up ? 1650 : 950, dur, gain, { q: 1.1, attack: dur * 0.35, sus: 0.3 })];
const cloth = (at, up, dur, gain = 0.05) => [N(at, 'bandpass', up ? 1700 : 2300, up ? 2500 : 1600, dur, gain, { q: 0.6, attack: dur * 0.35, sus: 0.3 })];
const breath = (at, inward, dur, gain = 0.05) => [N(at, 'bandpass', inward ? 420 : 1000, inward ? 1000 : 380, dur, gain, { q: 0.8, attack: dur * 0.4 })];
const sparkle = (at, f = 1320, gain = 0.045) => [T(at, f, f * 1.33, 0.08, gain), T(at + 0.07, f * 1.33, f * 1.33, 0.22, gain * 0.7)];
const step = (at, left, gain = 0.12) => [T(at, left ? 390 : 360, left ? 200 : 185, 0.06, gain), N(at, 'bandpass', 1000, 550, 0.05, gain * 0.8)];

const hum = (at, f0, f1, dur, gain, more = {}) => [T(at, f0, f1, dur, gain, { vox: true, type: 'triangle', sus: 0.4, attack: 0.04, ...more })];
// pitched so that the body of the growl sits above 250 Hz: a laptop swallows anything deeper
const growl = (at, f0, f1, dur, gain, lp = 700, rate = 26) => [
  T(at, f0 * 1.7, f1 * 1.7, dur, gain, { vox: true, type: 'sawtooth', lp: lp * 1.7, sus: 0.55, attack: 0.03, trem: [rate, 0.45] }),
  T(at, f0 * 0.855, f1 * 0.855, dur, gain * 0.35, { vox: true, type: 'square', lp: lp * 1.7, sus: 0.55, attack: 0.03, trem: [rate, 0.45] })
];
const drum = (at, f, gain) => [T(at, f * 1.6, f * 0.8, 0.18, gain * 0.6, { attack: 0.003 }), T(at, f * 4, f * 2, 0.1, gain * 0.8, { attack: 0.003 }), N(at, 'bandpass', 800, 350, 0.08, gain * 0.4, { attack: 0.003, q: 0.7 })];
const brass = (at, notes, dur, gain) => notes.map((f) => T(at, f * 0.97, f, dur, gain, { type: 'sawtooth', lp: 1500, sus: 0.5, attack: 0.025 }));

// ---- anger ---------------------------------------------------------------------------------------
// Times are on the clock of the action the body plays (pout, sulk, tap, stomp, rage, tantrum in pip.js and
// modelMotion.js) and are played from that clock. Stomps, foot taps, huffs and steam come from the body; this
// is the voice on top of them. Each level is fuller, longer and busier than the one before, never shriller.

const ANGER_BANK = [
  [],
  // 1 disappointed: a hummed "hm-hmm" that droops with the head, before the sigh
  [...hum(0.12, 370, 349, 0.32, 0.085), ...hum(0.5, 330, 262, 0.75, 0.09, { vib: [5, 4] })],
  // 2 sulking: "hmph" as it turns away, then muttering over the shoulder
  [...growl(0.36, 215, 140, 0.34, 0.24, 700, 20), ...growl(1.25, 150, 138, 0.15, 0.2, 600, 20), ...growl(1.42, 162, 140, 0.15, 0.2, 600, 20), ...growl(1.62, 145, 108, 0.36, 0.22, 600, 20)],
  // 3 annoyed: "tsk, tsk", the foot taps, then "ah-HEM" as it points
  [...[0.08, 0.28].flatMap((at) => [N(at, 'bandpass', 2600, 1900, 0.06, 0.15, { q: 1.5, attack: 0.003 }), T(at, 900, 620, 0.04, 0.07)]),
    ...growl(1.74, 196, 185, 0.2, 0.27, 1000, 14), ...growl(1.98, 262, 208, 0.62, 0.32, 1100, 14)],
  // 4 angry: a growl that climbs into the stomps and a bark after them
  [...growl(0.05, 98, 185, 0.62, 0.3, 800, 27), ...growl(0.95, 140, 185, 0.4, 0.26, 800, 27), ...growl(1.86, 247, 140, 0.6, 0.34, 1000, 27)],
  // 5 furious: the kettle comes to the boil over a rolling drum, then two barks
  [T(0.1, 480, 1150, 1.95, 0.06, { sus: 0.85, attack: 0.5, vib: [7, 22] }), N(0.3, 'bandpass', 700, 1300, 1.75, 0.05, { sus: 0.8, attack: 0.6, q: 0.8 }),
    ...growl(0.05, 92, 165, 2.0, 0.27, 850, 30), ...[0.1, 0.32, 0.54, 0.98, 1.42, 1.62].flatMap((at, i) => drum(at, 120 + i * 5, 0.09 + i * 0.012)),
    ...growl(2.2, 262, 147, 0.24, 0.34, 1100, 30), ...growl(2.48, 294, 150, 0.5, 0.36, 1100, 30)],
  // 6 maximum: a cartoon storm. Rumble, three brass hits over the hops and the big one with the last stomp
  [N(0, 'bandpass', 560, 330, 3.1, 0.2, { q: 0.5, sus: 0.8, attack: 0.3, trem: [6, 0.35] }), ...growl(0.05, 110, 156, 2.1, 0.3, 850, 32),
    ...[0.6, 0.96, 1.32].flatMap((at, i) => brass(at, [262, 311, 370].map((f) => f * 1.06 ** i), 0.3, 0.12)),
    ...[1.75, 1.92, 2.08, 2.22, 2.34, 2.45].flatMap((at, i) => drum(at, 115 + i * 5, 0.12 + i * 0.015)),
    ...brass(2.66, [262, 311, 370, 523], 0.95, 0.13), ...drum(2.66, 120, 0.3), ...growl(2.66, 247, 110, 0.9, 0.34, 1000, 32)]
];
// crosser, not painful: kept low enough that the limiter has little to do at the default volume
export const ANGER_SOUNDS = ANGER_BANK.map((list, level) => list.map((v) => ({ ...v, gain: v.gain * (level < 2 ? 0.8 : 0.62) })));

/** Nobody answered: a small falling "aww" before the sigh. */
export const SAD_SOUND = [...hum(0.12, 349, 330, 0.28, 0.12, { vib: [5, 5] }), ...hum(0.42, 311, 196, 0.85, 0.13, { vib: [5, 6], sus: 0.3 })];

/** What the body does at each level, with Pip's timing: only for the preview in Settings, where nobody is on stage. */
export const BODY_PREVIEW = [
  [],
  [[1.5, 'huff', { soft: true }]],
  [[0.42, 'huff', {}]],
  [0.54, 0.84, 1.14, 1.44, 1.74].map((t) => [t, 'footstep', { style: 'tap' }]),
  [[0.15, 'steam', {}], ...[0.6, 1.16, 1.72].map((t, i) => [t, 'stomp', { strength: 0.7 + i * 0.15 }]), [1.5, 'steam', {}]],
  [[0.15, 'steam', {}], ...[0.76, 1.21, 1.66, 2.11].map((t) => [t, 'stomp', { strength: 1.1 }]), [1.6, 'steam', {}]],
  [[0.2, 'steam', {}], ...[0.6, 0.96, 1.32, 1.68, 2.04].map((t) => [t, 'stomp', { strength: 0.9 }]), [2.66, 'stomp', { strength: 1.5 }], [2.7, 'steam', {}]]
];

/** What a character that stays says now and then: short, soft and well apart (see stayPlan). */
export const NUDGES = [
  [...growl(0.1, 185, 175, 0.14, 0.17, 800, 14), ...growl(0.3, 220, 175, 0.32, 0.19, 900, 14)],
  [...wood(0.1, 420, 0.13), ...wood(0.28, 420, 0.13), ...wood(0.6, 360, 0.14)],
  [...growl(0.1, 170, 110, 0.4, 0.2, 600, 20)]
];

/**
 * The idle turns of a character that stays at level 6: how loud its body is and whether it speaks up.
 * It starts clear, gets quiet, and after about two minutes only a rare soft nudge is left.
 */
export function stayPlan(turn) {
  if (turn < 3) return { duck: 1, nudge: turn !== 1 };
  if (turn < 6) return { duck: 0.5, nudge: turn === 5 };
  if (turn < 10) return { duck: 0.25, nudge: false };
  const nudge = (turn - 10) % 8 === 0;
  return { duck: nudge ? 0.4 : 0, nudge };
}

/** Medicine, vitamins and eye drops, and the small view during a game, play everything softer. */
export const SOFT = 0.6;

/** Water on something hot: a sharp hiss that thins out. */
export const sizzle = (k = 1, at = 0) => [N(at, 'highpass', 5200, 2400, 1.5, 0.075 * k, { q: 0.5, attack: 0.03 }), N(at, 'bandpass', 3400, 1100, 0.9, 0.045 * k, { q: 0.8, attack: 0.05 })];

// ---- activities ----------------------------------------------------------------------------------
// arrive: the signature when the question appears. doing: [seconds, voices] pairs on the clock of the
// animation in activityPlayer.js. yes: the reward, in the activity's own key and instrument.

/** The swallows of the drinking animation, in seconds: the body gulps and the sound plays at the same moments. */
export const GULPS = [1.12, 1.5, 1.88];
/** In the pill animation the glass comes up this much later. */
export const PILL_DRINK_AT = 1.05;
/** Red hot: every swallow is followed by a hiss as the water lands; [seconds, strength]. */
export const HISSES = [[1.28, 1], [2.02, 0.6], [2.75, 0.35]];

/** Washing hands: seconds from one turn of each rubbing movement to the next. The hands and the sounds both keep to it. */
export const WASH_BEAT = { palms: 0.42, backs: 0.5, laced: 0.34, thumbs: 0.46, nails: 0.24, dry: 0.42 };
/** The short hand wash, in seconds: what is seen and what is heard both read it from here. */
export const WASH = { soap: 0.15, lather: 1.0, backs: 1.9, pour: 2.75, hit: 3.17, dry: 3.9, towel: 4.45, wipe: 4.95, clean: 5.95, end: 6.9 };
const strokes = (what, from, to) => { const b = WASH_BEAT[what]; const out = []; for (let n = Math.ceil((from - 0.4) / b); 0.4 + n * b < to; n++) out.push(0.4 + n * b); return out; };

const run = (inst, notes, gap, gain) => notes.flatMap((f, i) => inst(i * gap, f, gain));
const many = (times, fn) => times.map((at, i) => [at, fn(i)]);
const sips = (gain) => many(GULPS.map((t) => t + PILL_DRINK_AT), () => gulp(0, gain));

export const THEMES = {
  water: {
    arrive: [...bubble(0, 380), ...bubble(0.1, 470), ...bubble(0.2, 590), ...drop(0.36, 1050, 0.08)],
    doing: [[0.12, bubble(0, 480, 0.12)], ...many(GULPS, () => gulp(0)), [2.35, [...breath(0, false, 0.5, 0.06), ...sparkle(0.1)]]],
    yes: [...run(pluck, [523, 659, 784, 1047], 0.09, 0.13), ...bubble(0.42, 520, 0.08), ...bubble(0.5, 660, 0.08), ...bubble(0.58, 820, 0.08)]
  },
  eyes: {
    arrive: [T(0, 587, 587, 0.9, 0.06, { attack: 0.15 }), T(0.22, 880, 880, 1.0, 0.055, { attack: 0.18 })],
    doing: [[0.35, [T(0, 440, 660, 1.5, 0.05, { attack: 0.4, sus: 0.5 }), T(0.2, 880, 990, 1.3, 0.025, { attack: 0.4 })]], [2.72, wood(0, 900, 0.05)], [3.1, wood(0, 1000, 0.05)]],
    yes: [...run(softBell, [587, 740, 880, 1175], 0.13, 0.085)]
  },
  rest: {
    arrive: [...breath(0, false, 0.8, 0.06), T(0.15, 196, 196, 1.1, 0.09, { type: 'triangle', attack: 0.15 }), T(0.15, 294, 294, 1.1, 0.06, { attack: 0.15 })],
    doing: [[0.25, breath(0, true, 1.1)], [1.6, [...breath(0, false, 1.2, 0.06), T(0, 262, 196, 1.2, 0.05, { type: 'triangle', attack: 0.2 })]]],
    yes: [196, 247, 294, 392].map((f, i) => T(i * 0.1, f, f, 1.3, 0.1, { type: 'triangle', attack: 0.06 }))
  },
  washface: {
    arrive: [...splash(0, 0.1), ...drop(0.4, 1200, 0.06)],
    doing: [...many([0.55, 0.9, 1.25], () => splash(0)), ...many([2.0, 2.35, 2.7], () => rub(0, 0.28, 0.05)), [3.25, sparkle(0)]],
    yes: [...splash(0, 0.07), ...run(pluck, [440, 554, 659, 880], 0.1, 0.13)]
  },
  brush: {
    arrive: [...[0, 0.13, 0.26, 0.39].flatMap((at, i) => scrub(at, i % 2 === 0)), ...bell(0.56, 1568, 0.05, 0.6)],
    // the brush changes direction every PI / 15 s
    doing: [...many([4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (n * Math.PI) / 15), (i) => scrub(0, i % 2 === 0, 0.05)), [3.1, bell(0, 1568, 0.06, 0.7)]],
    yes: [...run(bell, [784, 988, 1175, 1568], 0.08, 0.08), ...scrub(0.42, true, 0.05), ...scrub(0.55, false, 0.05)]
  },
  lotion: {
    arrive: [...squirt(0), ...squirt(0.3), ...rub(0.55, 0.45)],
    doing: [[0.65, squirt(0)], [1.05, squirt(0)], [1.75, rub(0, 0.85)], [2.65, rub(0, 0.65)], [3.45, rub(0, 0.65)], [4.4, sparkle(0, 990)]],
    yes: [...run(pluck, [349, 440, 523, 698], 0.12, 0.13), ...rub(0.3, 0.6, 0.03)]
  },
  sunscreen: {
    arrive: [...pluck(0, 494), ...pluck(0.12, 622), ...pluck(0.24, 740), ...pluck(0.42, 622), ...pluck(0.54, 988, 0.13)],
    doing: [[0.55, squirt(0)], ...many([1.3, 1.8, 2.3], (i) => bubble(0, 420 + i * 70, 0.09)), [2.75, rub(0, 0.6)], [3.4, sparkle(0, 1245)]],
    yes: [...run(pluck, [494, 622, 740, 988, 740, 988], 0.09, 0.12)]
  },
  medicine: {
    arrive: [...softBell(0, 392), ...softBell(0.35, 523, 0.065, 1.2)],
    doing: [[0.1, softBell(0, 392, 0.04, 0.6)], ...sips(0.08), [4.0, softBell(0, 523, 0.05)]],
    yes: [...softBell(0, 392), ...softBell(0.22, 494), ...softBell(0.44, 587, 0.07, 1.4)]
  },
  vitamins: {
    arrive: [...run(softBell, [440, 554, 659], 0.16, 0.06)],
    doing: [[0.1, softBell(0, 440, 0.04, 0.6)], ...sips(0.08), [4.0, softBell(0, 659, 0.05)]],
    yes: [...run(softBell, [440, 554, 659, 880], 0.17, 0.065)]
  },
  eyedrops: {
    arrive: [...drop(0, 760, 0.06), ...drop(0.32, 760, 0.06), ...softBell(0.6, 698, 0.05)],
    doing: [[1.36, drop(0, 880, 0.06)], [2.51, drop(0, 760, 0.06)], [3.0, softBell(0, 698, 0.04, 0.6)]],
    yes: [...softBell(0, 349), ...softBell(0.2, 440), ...softBell(0.4, 698, 0.06, 1.3)]
  },
  breakfast: {
    arrive: [...clink(0), ...pluck(0.18, 392), ...pluck(0.32, 523), ...pluck(0.46, 659), ...clink(0.66)],
    doing: eating(0.09),
    yes: [...run(pluck, [392, 523, 659, 784], 0.09, 0.13), ...clink(0.45), ...clink(0.58)]
  },
  lunch: {
    arrive: [...bell(0, 784, 0.1), ...bell(0.2, 784, 0.1), ...bell(0.4, 1047, 0.1)],
    doing: eating(0.075),
    yes: [...run(bell, [523, 784, 1047], 0.12, 0.1), ...clink(0.45)]
  },
  dinner: {
    arrive: [...bell(0, 330, 0.11, 1.3), ...bell(0.32, 262, 0.11, 1.4), ...clink(0.75, 0.035)],
    doing: eating(0.06),
    yes: [...run(bell, [262, 330, 392, 523], 0.14, 0.1), ...clink(0.62, 0.035)]
  },
  meal: {
    arrive: [...clink(0), ...clink(0.14), ...crunch(0.34), ...crunch(0.5)],
    doing: eating(0.085),
    yes: [...run(pluck, [440, 523, 659, 880], 0.08, 0.12), ...crunch(0.42, 0.06), ...crunch(0.56, 0.06)]
  },
  stretch: {
    arrive: [T(0, 247, 740, 0.7, 0.1, { sus: 0.6, attack: 0.06, vib: [6, 6] }), ...wood(0.76, 740, 0.08)],
    doing: [[0.2, [T(0, 247, 659, 0.8, 0.07, { sus: 0.6, attack: 0.08 })]], [1.3, [T(0, 520, 440, 0.45, 0.04, { attack: 0.1, vib: [9, 14] })]], [2.0, [T(0, 440, 540, 0.45, 0.04, { attack: 0.1, vib: [9, 14] })]], [3.0, breath(0, false, 0.5, 0.06)]],
    yes: [T(0, 294, 880, 0.42, 0.09, { sus: 0.6, attack: 0.04 }), ...later(run(pluck, [587, 740, 880], 0.1, 0.12), 0.42)]
  },
  posture: {
    arrive: [...wood(0, 330), ...wood(0.13, 440), ...wood(0.26, 587), ...pluck(0.4, 784, 0.11)],
    doing: [[0.15, [T(0, 440, 196, 0.5, 0.07, { type: 'triangle', sus: 0.4 })]], [1.42, [...wood(0, 330, 0.1), ...wood(0.1, 440, 0.1), ...wood(0.2, 587, 0.1)]], [1.75, sparkle(0, 1175)]],
    yes: [...wood(0, 392), ...wood(0.1, 494), ...wood(0.2, 587), ...pluck(0.32, 784), ...pluck(0.32, 988, 0.09)]
  },
  walk: {
    arrive: [0, 0.2, 0.4, 0.6].flatMap((at, i) => [...step(at, i % 2 === 0), ...(i > 1 ? pluck(at, i === 2 ? 587 : 784, 0.06, 0.18) : [])]),
    doing: [],                                  // the feet of the character make the sound
    yes: [0, 0.16, 0.32, 0.48].flatMap((at, i) => [...step(at, i % 2 === 0, 0.1), ...pluck(at, [392, 494, 587, 784][i], 0.12, 0.25)])
  },
  breathe: {
    arrive: [...breath(0, true, 0.55, 0.07), ...breath(0.55, false, 0.75, 0.07)],
    doing: [[0.3, breath(0, true, 1.35, 0.06)], [2.0, breath(0, false, 1.3, 0.07)]],
    yes: [...breath(0, false, 0.9, 0.05), T(0.05, 262, 262, 1.4, 0.08, { attack: 0.25 }), T(0.2, 392, 392, 1.4, 0.07, { attack: 0.25 }), T(0.35, 523, 523, 1.4, 0.06, { attack: 0.25 })]
  },
  hands: {
    arrive: [...[0, 0.07, 0.15, 0.21, 0.3, 0.36].flatMap((at, i) => bubble(at, [700, 900, 760, 1050, 880, 1200][i], 0.06)), T(0.5, 780, 1050, 0.12, 0.05, { vib: [30, 30] })],
    doing: [[WASH.soap, [...bubble(0, 620, 0.07), ...bubble(0.09, 880, 0.06)]],
      ...many(strokes('palms', WASH.lather, WASH.backs), (i) => [...suds(0, i % 2 === 0, WASH_BEAT.palms * 0.9), ...bubble(0.1, 760 + i * 70, 0.045)]),
      ...many(strokes('backs', WASH.backs, WASH.pour), (i) => [...suds(0, i % 2 === 0, WASH_BEAT.backs * 0.9), ...bubble(0.12, 960 + i * 60, 0.045)]),
      [WASH.hit, [...rush(0, WASH.dry - WASH.hit + 0.3, 0.075), ...drop(0.25, 980, 0.035), ...drop(0.6, 1180, 0.03)]],
      ...many(strokes('dry', WASH.wipe, WASH.clean - 0.1), (i) => cloth(0, i % 2 === 0, WASH_BEAT.dry * 0.9)),
      [WASH.clean, sparkle(0, 1320)]],
    yes: [...run(pluck, [466, 587, 698, 932], 0.085, 0.12), ...[0.38, 0.45, 0.53, 0.6].flatMap((at, i) => bubble(at, 760 + i * 130, 0.05))]
  },
  sleep: {
    arrive: [...musicBox(0, 784), ...musicBox(0.28, 659), ...musicBox(0.56, 523)],
    doing: [[0.5, musicBox(0, 784, 0.05)], [0.85, [...hum(0, 300, 420, 0.55, 0.06, { attack: 0.15, sus: 0.7 }), ...hum(0.5, 420, 200, 0.95, 0.07, { attack: 0.05 })]], [2.7, [...musicBox(0, 659, 0.05), ...musicBox(0.35, 523, 0.045)]]],
    yes: [...musicBox(0, 523), ...musicBox(0.2, 659), ...musicBox(0.4, 784), ...musicBox(0.7, 659, 0.06), ...musicBox(1.0, 523, 0.06)]
  }
};

// ---- full-screen routines ---------------------------------------------------------------------------
/** A soft two-note "next", a small arpeggio to finish, and the breath itself, as long as the breath is. */
export const GUIDE_SOUNDS = {
  start: [...softBell(0, 392, 0.07, 1.3), ...softBell(0.22, 587, 0.06, 1.4)],
  step: [...softBell(0, 659, 0.075, 0.8), ...softBell(0.13, 880, 0.06, 1.0)],
  half: softBell(0, 659, 0.05, 0.8),                           // a quiet mark inside a long step
  finish: [...run(softBell, [523, 659, 784, 1047], 0.14, 0.08)]
};
/** in: rising air and a rising tone; out: both fall again. */
export const breathSound = (inward, seconds) => [
  N(0, 'bandpass', inward ? 380 : 1100, inward ? 1150 : 340, seconds * 0.95, inward ? 0.13 : 0.15, { q: 0.8, attack: seconds * 0.35 }),
  T(0, inward ? 294 : 440, inward ? 440 : 294, seconds * 0.95, 0.05, { type: 'triangle', attack: seconds * 0.3, sus: 0.5 })
];
/** What a held activity sounds like, over and over: one bit of it every `every` seconds. */
export const STEADY_SOUNDS = {
  brush: { every: Math.PI / 9, voices: (i) => scrub(0, i % 2 === 0, 0.16) },
  // washing hands: a stroke at every turn of the movement, bubbles while there is foam, water only while it runs
  washWet: { every: 0.5, voices: (i) => (i < 1 ? [] : [...rush(0, 0.85, 0.1), ...(i % 2 ? drop(0.2, 900 + (i % 5) * 90, 0.05) : [])]) },
  washSoap: { every: WASH_BEAT.palms, voices: (i) => (i < 1 ? bubble(0, 640, 0.09) : i < 4 ? [] : [...suds(0, i % 2 === 0, 0.38, 0.09), ...bubble(0.12, 720 + (i % 4) * 90, 0.05)]) },
  washPalms: washing('palms', 0.09),
  washBacks: washing('backs', 0.1),
  washBetween: washing('laced', 0.09),
  washThumbs: washing('thumbs', 0.09),
  washNails: washing('nails', 0.075),
  washRinse: { every: 0.5, voices: (i) => (i < 1 ? [] : [...rush(0, 0.85, 0.12), ...(i % 2 ? drop(0.2, 880 + (i % 5) * 100, 0.06) : [])]) },
  washDry: { every: WASH_BEAT.dry, until: 0.8, voices: (i) => (i < 4 ? [] : cloth(0, i % 2 === 0, 0.38, 0.1)) },
  splash: { every: 0.9, voices: () => splash(0, 0.1) },
  cleanse: { every: 1.1, voices: () => rub(0, 0.9, 0.05) },
  towel: { every: 0.9, voices: () => rub(0, 0.6, 0.06) },
  // two pumps, then the rubbing
  pump: { every: 0.4, voices: (i) => (i === 2 || i === 3 ? squirt(0) : (i > 7 && i % 3 === 0 ? rub(0, 0.9, 0.05) : [])) },
  creamBacks: { every: 1.1, voices: () => rub(0, 0.9, 0.05) },
  creamFingers: { every: 0.8, voices: () => rub(0, 0.45, 0.04) }
};

function washing(what, gain) {
  const every = WASH_BEAT[what];
  return { every, voices: (i) => [...suds(0, i % 2 === 0, every * 0.92, gain), ...(i % 3 === 1 ? bubble(every * 0.3, 720 + (i % 5) * 85, 0.05) : [])] };
}
/** The hands are clean. */
export const GLEAM = sparkle(0, 1320, 0.07);

/** Two bites: spoon on the bowl, three chews, and a happy "mm" at the end. */
function eating(gain) {
  return [...[0.45, 1.85].flatMap((bite) => [[bite + 0.18, clink(0, 0.04)], ...many([bite + 0.98, bite + 1.17, bite + 1.36], () => crunch(0, gain))]),
    [3.25, hum(0, 262, 330, 0.35, 0.08)]];
}

/** A reminder without an activity: two plain friendly notes and the classic reward. */
export const PLAIN = { arrive: [...pluck(0, 523, 0.1), ...pluck(0.14, 698, 0.1)], doing: [], yes: [] };

// drinking while red hot: a swallow, then the hiss
const QUENCH = { arrive: [], yes: [], doing: [[0.12, bubble(0, 480, 0.12)], ...many(GULPS, () => gulp(0)), ...HISSES.map(([at, k]) => [at, sizzle(k)])].sort((a, b) => a[0] - b[0]) };

// Noises and clicks carry far less than bells at the same gain; this evens the themes out using measured levels.
const TRIM = { breathe: 3.2, washface: 1.9, lotion: 2.1, hands: 1.8, meal: 1.6, water: 1.5, brush: 1.5, rest: 1.5, walk: 1.4, posture: 1.3 };
for (const [id, k] of Object.entries(TRIM)) {
  const louder = (list) => list.map((v) => ({ ...v, gain: v.gain * k }));
  THEMES[id].arrive = louder(THEMES[id].arrive);
  THEMES[id].doing = THEMES[id].doing.map(([at, list]) => [at, louder(list)]);
}

export const themeFor = (id) => (id === 'quench' ? QUENCH : (Object.hasOwn(THEMES, id || '') ? THEMES[id] : PLAIN));
