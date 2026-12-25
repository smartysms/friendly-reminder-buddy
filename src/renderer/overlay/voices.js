// How each character sounds: its voice (pitch, colour, wobble) and its feet. Plain data plus a few pure
// helpers; audio.js plays the result. Keys are store ids; an imported model gets the profile of its style.
//
// pitch   multiplies the frequency of everything the character "says" (Pip's own voice is the reference)
// bright  multiplies the low-pass of the voice: small for dark and mellow, large for clear
// wave    replaces the waveform; vib / trem replace the wobble ([rate in Hz, depth in Hz or 0..1])
// second  [frequency ratio, gain]: a second line that gives a robot or an animal its colour
// hello   the greeting, as [start ratio, end ratio, seconds] syllables around 300 Hz x pitch
// feet    which kind of step; stepPitch and stepGain tune it

const v = (pitch, feet, hello, more = {}) => ({ pitch, feet, hello, bright: 1, gain: 1, stepPitch: 1, stepGain: 1, ...more });

export const VOICES = {
  pip: v(1, 'soft', [[1, 1.35, 0.14], [1.5, 1.4, 0.2]], { vib: [6, 6] }),
  'hijab-woman-white': v(0.86, 'sole', [[1.05, 1.12, 0.2], [0.98, 0.9, 0.32]], { bright: 0.8, vib: [5, 3], stepGain: 0.8 }),
  'hijab-stylised': v(1.08, 'sole', [[1, 1.18, 0.16], [1.25, 1.12, 0.26]], { bright: 0.95, vib: [5.5, 4], stepPitch: 1.12, stepGain: 0.8 }),
  shino: v(1.32, 'sole', [[1, 1.3, 0.1], [1.3, 1.55, 0.12], [1.5, 1.35, 0.18]], { bright: 1.2, vib: [6.5, 7], stepPitch: 1.15 }),
  fumiriya: v(0.62, 'sneaker', [[1.05, 0.95, 0.16], [1.1, 0.88, 0.24]], { bright: 1.1, vib: [4.5, 2], second: [2, 0.4], stepPitch: 0.9 }),
  'victoria-rubin': v(1.0, 'heel', [[1.35, 1.2, 0.2], [1.1, 1.3, 0.34]], { bright: 1.1, vib: [6, 9] }),
  'robot-expressive': v(0.8, 'metal', [[1, 1, 0.09], [1.5, 1.5, 0.09], [1.25, 1.25, 0.14]], { wave: 'square', bright: 1.15, trem: [44, 0.4], second: [1.5, 0.35], gain: 0.8, stepPitch: 0.85 }),
  'kaykit-mage': v(0.75, 'boot', [[0.9, 1.3, 0.3], [1.35, 1.0, 0.34]], { vib: [7, 11], second: [2.01, 0.2], stepPitch: 1.2, stepGain: 0.8 }),
  'kaykit-knight': v(0.52, 'armour', [[1.0, 0.95, 0.2], [1.05, 0.8, 0.3]], { bright: 1.1, vib: [4, 2], second: [2, 0.55] }),
  fox: v(1.55, 'paw', [[1.0, 1.7, 0.08], [1.1, 1.9, 0.1]], { wave: 'sawtooth', bright: 1.35, trem: [34, 0.25], stepPitch: 1.15 }),
  cutesaurus: v(0.68, 'stub', [[0.8, 1.25, 0.18], [1.3, 0.7, 0.34]], { bright: 1.2, trem: [19, 0.4], second: [1.5, 0.6] }),
  'megan-the-fox': v(1.22, 'paw', [[1.3, 1.6, 0.09], [1.2, 0.95, 0.22]], { wave: 'sawtooth', bright: 1.05, trem: [24, 0.2], stepPitch: 0.92 }),
  vivi: v(1.45, 'sneaker', [[1, 1.4, 0.09], [1.0, 1.4, 0.09], [1.6, 1.5, 0.16]], { bright: 1.25, vib: [7.5, 9], stepPitch: 1.2 }),
  'oa-juanita': v(0.95, 'sneaker', [[1.2, 1.3, 0.12], [1.25, 0.95, 0.24]], { bright: 1.05, vib: [5, 5] }),
  'oa-botbunny': v(1.5, 'metal', [[1, 1.5, 0.07], [1.5, 1, 0.07], [1.75, 1.75, 0.12]], { wave: 'square', bright: 1.3, trem: [62, 0.35], gain: 0.7, stepPitch: 1.45, stepGain: 0.8 }),
  'oa-lilshark': v(1.12, 'stub', [[0.9, 0.7, 0.12], [1.0, 1.45, 0.2]], { wave: 'triangle', trem: [13, 0.35], second: [1.01, 0.5], stepPitch: 1.35 })
};

/** For imported models, by the style chosen for them (see STYLES in three/modelMotion.js). */
export const STYLE_VOICES = {
  human: v(0.8, 'sole', [[1.1, 1.2, 0.14], [1.1, 0.95, 0.24]], { vib: [5, 3] }),
  modest: v(0.9, 'sole', [[1.05, 1.12, 0.2], [1, 0.92, 0.3]], { bright: 0.85, vib: [5, 3], stepGain: 0.8 }),
  anime: v(1.25, 'sole', [[1, 1.3, 0.12], [1.4, 1.3, 0.2]], { bright: 1.15, vib: [6, 6], stepPitch: 1.1 }),
  robot: v(0.9, 'metal', [[1, 1, 0.09], [1.5, 1.5, 0.12]], { wave: 'square', trem: [50, 0.4], second: [1.5, 0.3], gain: 0.8 }),
  fantasy: v(0.7, 'boot', [[0.95, 1.15, 0.22], [1.1, 0.9, 0.3]], { vib: [5, 5] }),
  animal: v(1.2, 'paw', [[1, 1.6, 0.1], [1.1, 1.5, 0.12]], { wave: 'sawtooth', trem: [26, 0.3] }),
  toy: v(1.3, 'soft', [[1, 1.5, 0.1], [1.5, 1.5, 0.14]], { wave: 'triangle' })
};

/** The profile for a character descriptor. `style` is what the loaded model settled on, if known. */
export function voiceFor(descriptor, style = null) {
  if (!descriptor || descriptor.kind === 'pip' || descriptor.id === 'pip') return VOICES.pip;
  const id = String(descriptor.id || '').replace(/^store-/, '');
  if (Object.hasOwn(VOICES, id)) return VOICES[id];
  const s = style || descriptor.style;
  return Object.hasOwn(STYLE_VOICES, s || '') ? STYLE_VOICES[s] : STYLE_VOICES.human;
}

/** One line of speech in this character's voice (one voice in, one or two out). */
export function speakAs(p, x) {
  const out = { ...x, f0: x.f0 * p.pitch, f1: (x.f1 || x.f0) * p.pitch, gain: x.gain * p.gain, lp: Math.min(2600, (x.lp || 1400) * p.bright * Math.sqrt(p.pitch)) };
  if (p.wave) out.type = p.wave;
  if (p.vib && !x.trem) out.vib = p.vib;
  if (p.trem) out.trem = p.trem;
  return p.second ? [out, { ...out, f0: out.f0 * p.second[0], f1: out.f1 * p.second[0], gain: out.gain * p.second[1] }] : [out];
}

/** Syllables ([start ratio, end ratio, seconds]) as speech, one after the other. */
export function syllables(list, { at = 0, gain = 0.13, base = 300, gap = 0.03 } = {}) {
  let t = at;
  return list.map(([a, b, dur]) => {
    const x = { kind: 'tone', vox: true, at: t, f0: base * a, f1: base * b, dur: dur + 0.06, gain, type: 'triangle', sus: 0.6, attack: 0.018 };
    t += dur + gap;
    return x;
  });
}

// ---- feet ----------------------------------------------------------------------------------------
// Each step peaks within a few milliseconds of the contact and carries most of its energy between 250 Hz and
// 3 kHz, because laptop speakers hardly reproduce anything lower.

const T = (f0, f1, dur, gain, more = {}) => ({ kind: 'tone', at: 0, f0, f1, dur, gain, attack: 0.002, ...more });
const N = (type, f0, f1, dur, gain, more = {}) => ({ kind: 'noise', at: 0, type, f0, f1, dur, gain, attack: 0.002, ...more });

const FEET = {
  soft: () => [T(430, 210, 0.07, 0.14), N('bandpass', 950, 500, 0.05, 0.1, { q: 0.8 })],
  sole: () => [T(330, 170, 0.055, 0.13), N('bandpass', 1300, 700, 0.045, 0.13, { q: 0.9 }), N('bandpass', 900, 600, 0.03, 0.05, { at: 0.05 })],
  sneaker: () => [T(370, 190, 0.06, 0.12), N('bandpass', 800, 420, 0.075, 0.16, { q: 0.7 })],
  heel: () => [T(1050, 760, 0.035, 0.11), N('bandpass', 2600, 1900, 0.022, 0.12, { q: 1.4 }), T(420, 260, 0.04, 0.08, { at: 0.055 })],
  boot: () => [T(350, 170, 0.09, 0.17), N('bandpass', 700, 380, 0.07, 0.14, { q: 0.8 }), N('bandpass', 1500, 1100, 0.03, 0.05, { at: 0.045 })],
  armour: () => [T(370, 180, 0.09, 0.15), N('bandpass', 800, 400, 0.06, 0.1), T(1730, 1700, 0.12, 0.028, { at: 0.012 }), T(2480, 2440, 0.09, 0.02, { at: 0.03 })],
  metal: () => [T(390, 350, 0.13, 0.13, { type: 'triangle' }), T(1010, 990, 0.1, 0.05), N('bandpass', 2100, 1500, 0.03, 0.1, { q: 1.6 })],
  paw: () => [T(440, 260, 0.045, 0.14), N('bandpass', 720, 480, 0.05, 0.2, { q: 0.8 }), N('bandpass', 2900, 2500, 0.015, 0.09, { q: 2 })],
  stub: () => [T(310, 135, 0.1, 0.17), N('bandpass', 560, 300, 0.08, 0.14, { q: 0.7 })]
};
const STEP_STYLE = { normal: [1.35, 1], happy: [1.4, 1.08], angry: [2, 0.88], sad: [0.85, 0.86], tap: [1.25, 1.25] };

/** A foot meeting the ground. `side` 'L' and 'R' differ slightly, like real feet. */
export function footstep(p, style = 'normal', side = 'R') {
  const [k, f] = STEP_STYLE[style] || STEP_STYLE.normal;
  const pitch = p.stepPitch * f * (side === 'L' ? 1.07 : 1);
  return FEET[p.feet]().map((x) => ({ ...x, f0: x.f0 * pitch, f1: x.f1 * pitch, gain: x.gain * k * p.stepGain }));
}

/** The same foot, driven into the ground: the step itself plus a thump with an audible knock on top. */
export function stomp(p, strength = 1, side = 'R') {
  const s = Math.min(1.5, strength);
  return [...footstep(p, 'angry', side),
    T(230 * Math.sqrt(p.stepPitch), 90, 0.16, 0.05 * s), T(680 * p.stepPitch, 330 * p.stepPitch, 0.12, 0.21 * s), N('bandpass', 1100, 420, 0.13, 0.24 * s, { q: 0.6 })];
}

/** Both feet after a jump. */
export const landing = (p, strength = 1) => [...footstep(p, 'normal', 'L'), ...footstep(p, 'normal', 'R'), T(230 * p.stepPitch, 90, 0.12, 0.13 * strength)];
