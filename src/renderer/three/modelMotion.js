// Built-in body motion for imported models, authored once on canonical channels (see humanoid.js)
// and tuned per character style. `H` drives a humanoid skeleton, `B` moves the model as a whole
// (y, lean, pitch, yaw, squash, shake) so rigs without a usable skeleton still act with intent.
import { clamp, lerp, DEG, smoothstep } from '../common/util.js';

/** How each kind of character carries itself. `raise` 0 keeps hands below the shoulders, `jump` 0 keeps both feet on the ground. */
export const STYLES = {
  human: { label: 'Human', stride: 21, arm: 20, bounce: 1, raise: 1, jump: 1, lift: 1, sway: 1, stiff: [150, 19] },
  modest: { label: 'Long dress, modest', stride: 11, arm: 7, bounce: 0.4, raise: 0, jump: 0, lift: 0, sway: 0.8, stiff: [115, 20] },
  anime: { label: 'Anime', stride: 22, arm: 24, bounce: 1.3, raise: 1, jump: 1.15, lift: 1, sway: 1.5, stiff: [175, 16] },
  robot: { label: 'Robot', stride: 18, arm: 14, bounce: 0.35, raise: 1, jump: 0.6, lift: 1, sway: 0.25, stiff: [330, 34] },
  fantasy: { label: 'Fantasy', stride: 23, arm: 22, bounce: 1, raise: 1.1, jump: 1, lift: 1, sway: 1.1, stiff: [150, 18] },
  animal: { label: 'Animal', stride: 21, arm: 18, bounce: 1.25, raise: 1, jump: 1.1, lift: 1, sway: 1.3, stiff: [160, 17] },
  toy: { label: 'Object or toy', stride: 21, arm: 18, bounce: 1.1, raise: 1, jump: 1, lift: 1, sway: 1, stiff: [160, 17] }
};
export const STYLE_NAMES = Object.keys(STYLES);

export const ACTION_DURATION = {
  greet: 1.75, waveBye: 1.2, cheer: 2.55, celebrate: 3.6, relief: 2.0, pout: 2.3, sulk: 2.7, tap: 2.8, stomp: 2.5, rage: 3.0, tantrum: 3.3,
  nod: 0.8, sigh: 1.7, startle: 0.7, bow: 1.0, point: 1.6, glare: 2.0
};

// ---- arm poses (degrees) ---------------------------------------------------------------------

export function handsOnHips(H, k = 1) {
  for (const p of ['l', 'r']) {
    H[`${p}Down`] = lerp(H[`${p}Down`], 46, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], 84, k);
    H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 96, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], -12, k);
  }
}
export function fists(H, extra = 0, k = 1) {
  for (const p of ['l', 'r']) {
    H[`${p}Down`] = lerp(H[`${p}Down`], 60 - extra, k); H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 34 + extra, k);
    H[`${p}Swing`] = lerp(H[`${p}Swing`], -6, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], 0, k);
  }
}
export function handOnChest(H, p, k = 1) {
  H[`${p}Down`] = lerp(H[`${p}Down`], 62, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], 45, k);
  H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 120, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 6, k);
}
export function armsCrossed(H, k = 1) {
  handOnChest(H, 'l', k); handOnChest(H, 'r', k);
  H.lDown = lerp(H.lDown, 66, k); H.rDown = lerp(H.rDown, 58, k); H.lElbow = lerp(H.lElbow, 112, k);
}
export function handsFolded(H, k = 1) {
  for (const p of ['l', 'r']) {
    H[`${p}Down`] = lerp(H[`${p}Down`], 70, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], 62, k);
    H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 62, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 12, k);
  }
}
function clap(H, k, t, speed) {
  const open = (Math.sin(t * speed) * 0.5 + 0.5) * 16;
  for (const p of ['l', 'r']) {
    H[`${p}Down`] = lerp(H[`${p}Down`], 60 - open * 0.3, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], 28 - open, k);
    H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 104, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 22, k);
  }
}

// ---- standing: breathing and the stance of each mood -------------------------------------------

export function basePose(c, H, B) {
  const t = c.time; const S = c.S; const mood = c.mood;
  const calm = (c.reducedMotion ? 0.3 : 1) * S.sway;
  const modest = S.raise === 0;
  H.lDown = 79; H.rDown = 79; H.lElbow = 16; H.rElbow = 16; H.lSwing = 4; H.rSwing = 4;
  if (modest) handsFolded(H, 1);
  const breath = Math.sin(t * 1.7) * calm;
  H.spineX = breath * 0.9; H.lDown += breath * 0.8; H.rDown += breath * 0.8;
  H.hipsRoll = Math.sin(t * 0.55) * 1.3 * calm; H.spineZ = -H.hipsRoll * 0.9; H.headZ = Math.sin(t * 0.43 + 1) * 1.2 * calm;
  B.squash = Math.sin(t * 1.9) * 0.012 * calm;
  const level = /^angry[1-6]$/.test(mood) ? Number(mood[5]) : 0;
  if (mood === 'happy' || mood === 'greet' || mood === 'relief') {
    H.spineX -= 3; H.headX = -3; H.headZ += 4 * S.sway; B.squash += Math.sin(t * 4.2) * 0.012 * calm;
    if (!modest) { H.lDown = 68; H.rDown = 68; }
  } else if (mood === 'content') { H.spineX -= 1.5; H.headZ += 3; }
  else if (level === 1) { H.spineX += 6; H.headX = 11; H.headZ += 5; B.pitch = 5; B.squash -= 0.03; }
  else if (level === 2) { armsCrossed(H, 1); H.headY += 14 * -c.pointDir; H.headX = -4; B.yaw = 12 * -c.pointDir; B.pitch = -2; }
  else if (level === 3) { handsOnHips(H, 1); H.spineX += 5; H.headX = 8; B.pitch = 6; B.squash -= 0.02; }
  else if (level >= 4) {
    const m = level - 3;                                    // 1..3
    if (modest) armsCrossed(H, 1); else fists(H, 4 * m);
    H.spineX += 5 + 2 * m; H.headX = 7 + m; B.pitch = 6 + 2 * m; B.shake = 0.0028 * m * (c.reducedMotion ? 0.3 : 1);
    if (!c.reducedMotion) { const tr = Math.sin(t * (28 + 4 * m)) * 1.1 * m; H.lDown += tr; H.rDown -= tr; if (level >= 5) H.headZ = Math.sin(t * 27) * (level - 4) * 1.5; }
  } else if (mood === 'sad') { H.spineX += 14; H.headX = 18; H.lDown = Math.max(H.lDown, 80); H.rDown = Math.max(H.rDown, 80); B.pitch = 9; B.squash -= 0.05; }
  else if (mood === 'surprised') { H.spineX -= 6; H.headX = -6; B.pitch = -5; if (!modest) { H.lDown = 52; H.rDown = 52; H.lElbow = 40; H.rElbow = 40; } }
  else if (mood === 'calm') { H.headX = -2; H.spineX += Math.sin(t * 0.8) * 1.5; }
  else if (mood === 'rest') { handsFolded(H, 1); H.headX = 12; H.spineX += 3 + Math.sin(t * 0.7) * 2.2; B.squash = Math.sin(t * 0.7) * 0.02; B.pitch = 3; }
}

// ---- walking ---------------------------------------------------------------------------------

export function walkAngle(c, style) {
  const a = c.S.stride;
  return style === 'angry' ? a * 1.18 : style === 'sad' ? a * 0.72 : style === 'happy' ? a * 1.1 : a;
}

export function walkPose(c, H, B) {
  const w = c.walk; const style = w.style; const S = c.S;
  if (c.reducedMotion) return;
  if (w.clip) { clipSteps(c, style); return; }              // the clip moves the body
  // half a cycle per step; `at` is the phase of a landing. The limbs follow their targets through springs, so
  // the foot is down a moment (footLag) after the target pose says so.
  const steps = (at) => {
    const rate = Math.max(1e-3, c.phaseRate || 0);          // radians per second at this moment
    const seen = c.walkPhase - rate * c.footLag;
    const next = c.lastStepIndex;
    const wait = (at + next * Math.PI - seen) / rate;
    if (wait <= c.horizon && c.cuedStep !== next) { c.cuedStep = next; c.cue('footstep', { style, side: next % 2 ? 'R' : 'L' }, wait); }
    if (wait <= 0) { c.lastStepIndex = next + 1; c.emit('footstep', { style }); }
  };
  const ph = c.walkPhase;
  if (c.rig && c.useBuiltin) {
    const A = walkAngle(c, style);
    const s = Math.sin(ph); const co = Math.cos(ph);
    const k = smoothstep(0, 0.12, w.s) * smoothstep(0, 0.1, w.dist - w.s);
    H.lLeg = A * s * k; H.rLeg = -A * s * k;
    const knee = 20 + A * 1.35;
    H.lKnee = (4 + knee * Math.max(0, co)) * k; H.rKnee = (4 + knee * Math.max(0, -co)) * k;
    H.lFoot = -H.lLeg * 0.3; H.rFoot = -H.rLeg * 0.3;
    if (S.raise === 0) { H.spineY = 3 * s * k; H.headZ += 2 * co * k; } else {
      const arm = S.arm * (style === 'angry' ? 0.7 : style === 'sad' ? 0.4 : 1);
      H.lSwing += -arm * s * k; H.rSwing += arm * s * k;
      const bend = c.style === 'robot' ? 55 : 10;
      H.lElbow += (bend + 8 * Math.max(0, -s)) * k; H.rElbow += (bend + 8 * Math.max(0, s)) * k;
      H.spineY = 5 * s * k * S.sway; H.hipsYaw = -5 * s * k * S.sway; H.hipsRoll = 2.5 * co * k * S.sway; H.spineZ = -2 * co * k * S.sway;
    }
    B.y -= c.rig.legLength * (1 - Math.cos(A * DEG * Math.abs(s))) * 0.9 * k;
    if (style === 'happy') B.y += Math.abs(co) * 0.025 * c.baseHeight * k * S.bounce;
    if (style === 'angry') H.spineX += 5;
    if (style === 'sad') H.headX += 6;
    steps(Math.PI / 2);                                     // a leg stretched out in front: heel strike
    return;
  }
  // no usable legs: a glide with little hops
  const hop = (style === 'sad' ? 0.018 : style === 'angry' ? 0.05 : 0.04) * S.bounce;
  B.y += Math.abs(Math.sin(ph)) * hop * c.baseHeight;
  B.pitch += style === 'sad' ? 8 : 5;
  B.lean += Math.sin(ph) * 3;
  B.squash += (Math.abs(Math.sin(ph)) - 0.5) * 0.06;
  steps(Math.PI);                                           // the bottom of each hop
}

/**
 * Steps of a walk that comes with the model: `walkContacts` says when each foot of the clip meets the ground
 * (measured from the skeleton). Without recognisable feet two even steps per cycle are the best guess.
 */
function clipSteps(c, style) {
  const a = c.cur; const w = c.walk;
  if (!a) return;
  const T = a.getClip().duration;
  const speed = Math.max(0.05, Math.abs(a.getEffectiveTimeScale()));
  const list = c.walkContacts && c.walkContacts.length ? c.walkContacts : [{ t: T * 0.25, side: 'L' }, { t: T * 0.75, side: 'R' }];
  w.steps = w.steps || list.map(() => -1);
  list.forEach((s, i) => {
    const wait = ((((s.t - a.time) % T) + T) % T) / speed;
    if (wait > c.horizon || c.time - w.steps[i] < (T / speed) * 0.5) return;       // not yet, or already announced
    w.steps[i] = c.time;
    c.cue('footstep', { style, side: s.side }, wait);
    c.emit('footstep', { style });
  });
}

// ---- events for native clips, so effects and sounds still land -----------------------------------

export function clipEvents(c, a) {
  const u = a.t / a.d;
  const at = (u0, key, name, payload) => {
    const wait = (u0 - u) * a.d;
    if (wait <= c.horizon && !a.fired.has(`cue-${key}`)) { a.fired.add(`cue-${key}`); c.emitCue(name, payload, wait); }
    if (u >= u0 && !a.fired.has(key)) { a.fired.add(key); c.emit(name, payload); }
  };
  // where the feet of this clip really come down, if they leave the ground at all
  const hits = a.hits || [];
  if (hits.length && ['stomp', 'rage', 'tantrum', 'cheer', 'celebrate'].includes(a.name)) {
    const joy = a.name === 'cheer' || a.name === 'celebrate';
    if (joy) at(Math.max(0.05, hits[0] - 0.25), 'apex', 'apex'); else at(0.06, 'steam', 'steam');
    hits.forEach((h, i) => at(h, `hit${i}`, joy ? 'land' : 'stomp', { strength: a.name === 'stomp' ? 1 : a.name === 'rage' ? 1.2 : a.name === 'tantrum' ? 1.4 : 0.8 }));
    return;
  }
  switch (a.name) {
    case 'cheer': at(0.3, 'apex', 'apex'); at(0.62, 'land', 'land', { strength: 0.8 }); break;
    case 'celebrate': at(0.2, 'apex', 'apex'); at(0.6, 'apex2', 'apex'); at(0.8, 'land', 'land', { strength: 1 }); break;
    case 'sulk': at(0.3, 'huff', 'huff', { soft: false }); break;
    case 'pout': at(0.6, 'huff', 'huff', { soft: true }); break;
    case 'stomp': at(0.08, 'steam', 'steam'); at(0.5, 's1', 'stomp', { strength: 1 }); break;
    case 'rage': at(0.06, 'steam', 'steam'); at(0.35, 's1', 'stomp', { strength: 1.2 }); at(0.7, 's2', 'stomp', { strength: 1.2 }); break;
    case 'tantrum': at(0.06, 'steam', 'steam'); at(0.3, 's1', 'stomp', { strength: 1.4 }); at(0.55, 's2', 'stomp', { strength: 1.4 }); at(0.6, 'steam2', 'steam'); at(0.82, 's3', 'stomp', { strength: 1.4 }); break;
    case 'sigh': case 'relief': at(0.45, 'huff', 'huff', { soft: true }); break;
    default: break;
  }
}

// ---- one-shot actions --------------------------------------------------------------------------

export function actionTargets(c, a, H, B) {
  const u = clamp(a.t / a.d, 0, 1); const t = a.t; const h = c.baseHeight; const S = c.S;
  const env = (i = 0.16, o = 0.2) => smoothstep(0, i, u) * (1 - smoothstep(1 - o, 1, u));
  const at = (u0, key, fn) => {
    const wait = (u0 - u) * a.d;
    if (wait <= c.horizon && !a.fired.has(`cue-${key}`)) { a.fired.add(`cue-${key}`); c.cueing = wait; fn(); c.cueing = null; }      // emit() announces
    if (u >= u0 && !a.fired.has(key)) { a.fired.add(key); fn(); }
  };
  const still = c.reducedMotion;
  const modest = S.raise === 0;
  const jumpK = still ? 0 : S.jump;
  const builtin = c.rig && c.useBuiltin;
  const wob = (f) => (still ? 0 : Math.sin(t * f));
  const bh = c.bigHead || 0;
  const armsUp = (k, shake) => {
    const top = lerp(-58, -34, bh);                          // big heads: a wide V with straight arms, so the hands clear the head
    H.lDown = lerp(H.lDown, top + wob(16) * shake, k); H.rDown = lerp(H.rDown, top - wob(16) * shake, k);
    H.lTwist = lerp(H.lTwist, -90, k); H.rTwist = lerp(H.rTwist, -90, k); H.lElbow = lerp(H.lElbow, lerp(24, 8, bh), k); H.rElbow = lerp(H.rElbow, lerp(24, 8, bh), k);
    H.lSwing = lerp(H.lSwing, 0, k); H.rSwing = lerp(H.rSwing, 0, k);
    H.lFwd = lerp(H.lFwd, 12 * bh, k); H.rFwd = lerp(H.rFwd, 12 * bh, k);
  };
  const hopArc = (u0, u1, height) => (u > u0 && u < u1 ? Math.sin(Math.PI * (u - u0) / (u1 - u0)) * height : 0);
  // a stomp (or a soft toe tap) that lands at u0; modest characters keep the foot under the dress
  const footHit = (u0, strength, key, soft = false) => {
    const lift = smoothstep(u0 - 0.1, u0 - 0.03, u) * (1 - smoothstep(u0 - 0.02, u0, u));
    if (soft || !S.lift) H.rFoot -= 22 * lift; else { H.rLeg += 40 * lift * strength; H.rKnee += 62 * lift * strength; }
    if (!builtin) B.y += lift * (soft ? 0.025 : 0.07) * h;
    const hit = smoothstep(u0, u0 + 0.02, u) * (1 - smoothstep(u0 + 0.02, u0 + 0.1, u));
    if (!soft) { B.squash -= 0.12 * hit * strength; H.crouch += 8 * hit * strength; }
    // the leg trails its target by footLag, so that is when it hits the floor
    if (!still) at(u0 + c.footLag / a.d, key, () => c.emit(soft ? 'footstep' : 'stomp', soft ? { style: 'tap' } : { strength }));
  };
  switch (a.name) {
    case 'greet': case 'waveBye': {
      const k = env(0.18, 0.22);
      if (modest) {                                         // hand on the heart and a small bow of the head
        handOnChest(H, 'r', k);
        const bow = Math.sin(Math.PI * clamp((u - 0.2) / 0.6, 0, 1));
        H.spineX += 9 * k * bow; H.headX += 8 * k * bow; H.headZ += -4 * k; B.pitch += 5 * k * bow;
      } else {
        H.rDown = lerp(H.rDown, lerp(-28, -26, bh) + wob(11) * 9 * bh, k); H.rTwist = -90 * k; H.rElbow = lerp(H.rElbow, lerp(62, 20, bh) + wob(11) * lerp(24, 14, bh), k); H.rSwing = lerp(H.rSwing, 0, k);
        H.rFwd = lerp(H.rFwd, 14 * bh, k);
        H.headZ += -6 * k * S.sway; H.spineZ += -3 * k;
        if (c.style === 'anime') { H.lDown = lerp(H.lDown, 62, k); H.lElbow += 20 * k; H.hipsRoll += 4 * k; }
        B.y += Math.abs(wob(5.5)) * 0.02 * h * k * S.bounce;
      }
      B.lean += -4 * k; B.squash += wob(11) * 0.015 * k;
      break;
    }
    case 'cheer': case 'celebrate': {
      const big = a.name === 'celebrate';
      if (modest || jumpK === 0) {                          // a happy clap and a light bounce on the toes
        const k = env(0.14, 0.2);
        clap(H, k, still ? 0 : t, big ? 13 : 11);
        H.headZ += wob(5) * 5 * k; H.spineX -= 3 * k;
        B.y += Math.abs(wob(big ? 7 : 6)) * 0.018 * h * k; B.squash += wob(12) * 0.02 * k;
        at(0.25, 'apex', () => c.emit('apex'));
        if (big) {
          at(0.6, 'apex2', () => c.emit('apex'));
          const bow = smoothstep(0.7, 0.82, u) * (1 - smoothstep(0.9, 1, u));
          H.spineX += 12 * bow; H.headX += 8 * bow;
        }
        break;
      }
      const jumps = big ? [[0.1, 0.36, 0.2], [0.44, 0.72, 0.26], [0.78, 0.92, 0.08]] : [[0.15, 0.47, 0.2], [0.56, 0.76, 0.09]];
      const pre = smoothstep(0, jumps[0][0] - 0.04, u) * (1 - smoothstep(jumps[0][0] - 0.02, jumps[0][0] + 0.02, u));
      H.crouch += 24 * pre; B.squash -= 0.16 * pre;
      jumps.forEach(([u0, u1, ht], i) => {
        const j = hopArc(u0, u1, ht * h * jumpK);
        B.y += j;
        if (j > 0) { B.squash += 0.1; if (c.style === 'anime') { H.rKnee += 70; H.lLegSide += 6; } else { H.lKnee += 22; H.rKnee += 22; } }
        const land = smoothstep(u1, u1 + 0.02, u) * (1 - smoothstep(u1 + 0.02, u1 + 0.09, u));
        H.crouch += 16 * land; B.squash -= 0.14 * land;
        at((u0 + u1) / 2, `apex${i}`, () => { if (i < 2) c.emit('apex'); });
        at(u1 + c.hopLag / a.d, `land${i}`, () => c.emit('land', { strength: i === 0 ? 1 : 0.6 }));
      });
      if (big && !still) { const sp = smoothstep(0.44, 0.72, u); c.spin = sp < 1 ? sp * Math.PI * 2 : 0; }
      armsUp(smoothstep(0.08, 0.2, u) * (1 - smoothstep(0.88, 1, u)), c.style === 'robot' ? 0 : 9);
      if (c.style === 'robot') { H.lElbow += wob(9) * 30; H.rElbow -= wob(9) * 30; }
      H.spineX -= 6 * env(0.15, 0.2); H.headX -= 8 * env(0.15, 0.2);
      break;
    }
    case 'relief': {                                        // a long breath out, shoulders drop, a hand on the heart
      const k = env(0.2, 0.25);
      const inhale = smoothstep(0, 0.25, u) * (1 - smoothstep(0.3, 0.55, u));
      const out = smoothstep(0.35, 0.6, u) * k;
      H.spineX += -7 * inhale + 5 * out; H.headX += -6 * inhale + 6 * out;
      handOnChest(H, 'r', k); H.headZ += 6 * k * S.sway;
      B.squash += 0.08 * inhale - 0.05 * out; B.lean += 3 * k;
      at(0.36, 'huff', () => c.emit('huff', { soft: true }));
      break;
    }
    case 'pout': {                                          // level 1, disappointed: droops and slowly shakes the head
      const k = env(0.16, 0.2);
      H.spineX += 7 * k; H.headX += 9 * k; H.headY += Math.sin(u * Math.PI * 4) * 12 * k;
      if (!modest) { H.lDown = lerp(H.lDown, 80, k); H.rDown = lerp(H.rDown, 80, k); }
      B.pitch += 5 * k; B.squash -= 0.05 * k; B.lean += Math.sin(u * Math.PI * 4) * 2.5 * k;
      at(0.62, 'huff', () => c.emit('huff', { soft: true }));
      break;
    }
    case 'sulk': {                                          // level 2: arms crossed, turns away, one glance back
      const k = env(0.14, 0.16);
      const away = -c.pointDir;
      const glance = smoothstep(0.5, 0.58, u) * (1 - smoothstep(0.66, 0.76, u));
      armsCrossed(H, k);
      B.yaw += 32 * k * away; H.headY += (18 - 46 * glance) * k * away; H.headX -= 8 * k * (1 - glance);
      B.lean += 3 * k; B.pitch -= 3 * k; B.squash += 0.06 * smoothstep(0.26, 0.34, u) * (1 - smoothstep(0.38, 0.5, u));
      at(0.3, 'huff', () => c.emit('huff', { soft: false }));
      break;
    }
    case 'tap': {                                           // level 3: hands on hips, foot tap, then points at you
      const k = env(0.1, 0.14);
      const pointing = smoothstep(0.62, 0.72, u) * (1 - smoothstep(0.9, 1, u));
      handsOnHips(H, k * (1 - pointing)); H.spineX += 5 * k; H.headX += 6 * k; B.pitch += 5 * k;
      for (let i = 0; i < 5; i++) footHit(0.14 + i * 0.09, 0.5, `t${i}`, true);
      if (modest) {                                         // a raised finger at chest height instead of an outstretched arm
        H.rSwing = lerp(H.rSwing, 26, pointing); H.rElbow = lerp(H.rElbow, 74 + wob(13) * 12, pointing); H.rTwist = lerp(H.rTwist, -40, pointing); H.rDown = lerp(H.rDown, 66, pointing);
      } else {
        H.rDown = lerp(H.rDown, 6, pointing); H.rFwd = 82 * pointing; H.rElbow = lerp(H.rElbow, 6 + wob(14) * 5, pointing); H.rTwist = lerp(H.rTwist, 0, pointing);
      }
      H.spineX += 6 * pointing; B.pitch += 5 * pointing; B.lean += wob(14) * 1.5 * pointing;
      break;
    }
    case 'stomp': {                                         // level 4: fists down, two hard stomps
      const k = env(0.12, 0.16);
      if (modest) armsCrossed(H, k); else fists(H, 6, k);
      H.spineX += 7 * k; H.headX += 5 * k; B.pitch += 6 * k;
      footHit(0.36, 1, 's0'); footHit(0.68, 1, 's1');
      at(0.06, 'steam', () => c.emit('steam'));
      break;
    }
    case 'rage': {                                          // level 5: leans right in with shaking fists and fast stomps
      const k = env(0.1, 0.14);
      const sh = wob(21);
      H.lDown = lerp(H.lDown, (modest ? 52 : 38) + sh * 7, k); H.rDown = lerp(H.rDown, (modest ? 52 : 38) - sh * 7, k);
      H.lElbow = lerp(H.lElbow, 104, k); H.rElbow = lerp(H.rElbow, 104, k);
      H.lTwist = lerp(H.lTwist, 14, k); H.rTwist = lerp(H.rTwist, 14, k); H.lSwing = lerp(H.lSwing, 18, k); H.rSwing = lerp(H.rSwing, 18, k);
      H.spineX += 13 * k; H.headX += 4 * k; H.headY += wob(17) * 7 * k; B.pitch += 11 * k; B.shake += 0.005 * k * (still ? 0 : 1);
      footHit(0.3, 1.2, 's0'); footHit(0.5, 1.2, 's1'); footHit(0.7, 1.2, 's2');
      at(0.05, 'steam', () => c.emit('steam'));
      at(0.6, 'steam2', () => c.emit('steam'));
      break;
    }
    case 'tantrum': {                                       // level 6: the full storm
      const k = env(0.1, 0.14);
      if (modest) {
        H.lDown = lerp(H.lDown, 48 + wob(19) * 8, k); H.rDown = lerp(H.rDown, 48 - wob(19) * 8, k);
        H.lElbow = lerp(H.lElbow, 106, k); H.rElbow = lerp(H.rElbow, 106, k); H.lSwing = lerp(H.lSwing, 20, k); H.rSwing = lerp(H.rSwing, 20, k);
      } else {
        H.lDown = lerp(H.lDown, -30 + wob(19) * 16, k); H.rDown = lerp(H.rDown, -30 - wob(19) * 16, k);
        H.lTwist = lerp(H.lTwist, -90, k); H.rTwist = lerp(H.rTwist, -90, k); H.lElbow = lerp(H.lElbow, 78, k); H.rElbow = lerp(H.rElbow, 78, k);
      }
      H.headY += wob(15) * 13 * k; H.spineX += 8 * k; B.shake += 0.007 * k * (still ? 0 : 1); B.pitch += 6 * k;
      at(0.06, 'steam', () => c.emit('steam'));
      for (const [i, u0] of [[0, 0.16], [1, 0.4], [2, 0.64]]) {
        const j = hopArc(u0, u0 + 0.17, 0.11 * h * jumpK);
        B.y += j;
        if (j > 0) { H.lKnee += 30; H.rKnee += 30; H.lLeg += 14; H.rLeg += 14; }
        const hit = smoothstep(u0 + 0.17, u0 + 0.19, u) * (1 - smoothstep(u0 + 0.19, u0 + 0.26, u));
        B.squash -= 0.15 * hit; H.crouch += (jumpK ? 14 : 8) * hit;
        if (!still) at(u0 + 0.17 + c.hopLag / a.d, `s${i}`, () => c.emit('stomp', { strength: 1.4 }));
      }
      at(0.55, 'steam2', () => c.emit('steam'));
      break;
    }
    case 'point': {                                         // points at the speech bubble, looks at it, then back at you
      const k = env(0.2, 0.25); const p = c.pointDir < 0 ? 'r' : 'l';
      if (modest) {
        H[`${p}Down`] = lerp(H[`${p}Down`], 54, k); H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 58, k); H[`${p}Twist`] = lerp(H[`${p}Twist`], -60, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 4, k);
      } else {
        H[`${p}Down`] = lerp(H[`${p}Down`], 8 + wob(9) * 5, k); H[`${p}Elbow`] = lerp(H[`${p}Elbow`], 8, k);
        H[`${p}Twist`] = lerp(H[`${p}Twist`], 0, k); H[`${p}Swing`] = lerp(H[`${p}Swing`], 0, k);
      }
      H.headY += 24 * k * c.pointDir * (u < 0.6 ? 1 : -0.2); H.headX += Math.max(0, Math.sin(u * Math.PI * 3)) * 7 * k;
      B.lean += 4 * k * c.pointDir;
      break;
    }
    case 'glare': {                                         // leans in and stares
      const k = env(0.25, 0.25);
      if (!modest) fists(H, 2, k);
      H.spineX += 15 * k; H.headX += -5 * k; B.pitch += 12 * k; B.shake += 0.003 * k * (still ? 0 : 1); B.squash -= 0.03 * k;
      break;
    }
    case 'nod': {
      const k = env(0.1, 0.15);
      const dip = Math.max(0, Math.sin(u * Math.PI * 2 - 0.2));
      H.headX += dip * 15 * k + 2 * k; B.pitch += dip * 5 * k;
      break;
    }
    case 'sigh': {
      const k = env(0.3, 0.25);
      H.spineX += 9 * k; H.headX += 10 * k;
      if (!modest) { H.lDown = lerp(H.lDown, 84, k); H.rDown = lerp(H.rDown, 84, k); }
      B.squash -= 0.06 * k; B.pitch += 5 * k;
      const rise = smoothstep(0.1, 0.4, u) * (1 - smoothstep(0.45, 0.7, u));
      H.spineX -= 8 * rise; B.squash += 0.07 * rise;
      at(0.5, 'huff', () => c.emit('huff', { soft: true }));
      break;
    }
    case 'startle': {
      const k = env(0.12, 0.4);
      H.spineX -= 9 * k; H.headX -= 7 * k; B.squash += 0.08 * k; B.pitch -= 5 * k;
      if (!modest) { H.lDown = lerp(H.lDown, 42, k); H.rDown = lerp(H.rDown, 42, k); H.lElbow += 30 * k; H.rElbow += 30 * k; }
      B.y += hopArc(0, 0.55, 0.05 * h) * jumpK;
      break;
    }
    case 'bow': {
      const k = env(0.3, 0.3);
      H.spineX += 26 * k; H.headX += 10 * k; B.pitch += 14 * k;
      break;
    }
    default: break;
  }
}
