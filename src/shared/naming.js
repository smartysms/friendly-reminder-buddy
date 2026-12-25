// Name-based detection for imported characters: which bones form a humanoid, which clips
// suit which emotion, and which face controls make which expression. Pure functions, no three.js.

export const MAPPING_VERSION = 1;
export const MAPPED_EMOTIONS = ['greet', 'happy', 'angry1', 'angry2', 'angry3', 'sad', 'surprised'];

const NOISE = new Set(['mixamorig', 'mixamo', 'bip', 'bip01', 'bip001', 'biped', 'valvebiped', 'j', 'b', 'c', 'm', 'def', 'bone',
  'jnt', 'joint', 'rig', 'armature', 'sk', 'cc', 'base', 'bn', 'skel', 'skeleton', 'character', 'char', 'node']);
const HELPER = new Set(['ik', 'pole', 'target', 'control', 'ctrl', 'twist', 'roll', 'slot', 'end', 'aim', 'sec', 'adj', 'helper',
  'nub', 'fk', 'socket', 'attach', 'offset', 'handle', 'effector', 'goal', 'prop', 'weapon', 'cloth', 'hair', 'skirt', 'tail']);

/** Splits a name into lowercase word tokens: "mixamorig:LeftForeArm" -> [mixamorig, left, fore, arm]. */
export function tokenize(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
}

/** Side of a bone ('l', 'r' or null) and its name without side, prefixes and numbers. */
export function boneKey(name) {
  let toks = tokenize(name);
  let side = null;
  const rest = [];
  for (let t of toks) {
    if (t === 'l' || t === 'left' || t === 'lft') { side = side || 'l'; continue; }
    if (t === 'r' || t === 'right' || t === 'rgt') { side = side || 'r'; continue; }
    if (/^\d+$/.test(t)) continue;
    if (NOISE.has(t)) continue;
    rest.push(t);
  }
  // "LeftArm" style is covered above; "lShldr" / "rThigh" style has a one-letter side glued on by camelCase.
  const helper = rest.some((t) => HELPER.has(t));
  return { side, core: rest.join(''), tokens: rest, helper };
}

const BONE_RULES = {
  hips: ['hips', 'hip', 'pelvis'],
  spine: ['spine', 'abdomen', 'waist', 'abdomenlower', 'spinelower'],
  chest: ['upperchest', 'chest', 'torso', 'spineupper', 'chestupper', 'abdomenupper', 'ribcage'],
  neck: ['neck', 'necklower'],
  head: ['head'],
  shoulder: ['shoulder', 'clavicle', 'collar'],
  upperArm: ['upperarm', 'uparm', 'arm', 'shldrbend', 'shldr', 'armupper'],
  lowerArm: ['lowerarm', 'forearm', 'forearmbend', 'elbow', 'armlower', 'lowarm'],
  hand: ['hand', 'wrist', 'palm'],
  upperLeg: ['upperleg', 'upleg', 'thigh', 'thighbend', 'legupper'],
  lowerLeg: ['lowerleg', 'leg', 'calf', 'shin', 'knee', 'leglower', 'lowleg'],
  foot: ['foot', 'ankle']
};
const SIDED = ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot'];
const REQUIRED = ['hips', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm',
  'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'];

/**
 * Finds humanoid bones by name. `boneNames` should be in hierarchy order (parents first) when possible.
 * @returns {{ map: Record<string,string>, humanoid: boolean, missing: string[] }}
 */
export function matchHumanBones(boneNames) {
  const keys = boneNames.map((n) => ({ name: n, ...boneKey(n) })).filter((k) => !k.helper && k.core);
  const map = {};
  const pick = (rule, side, { last = false, exclude = [] } = {}) => {
    for (const want of BONE_RULES[rule]) {
      const hits = keys.filter((k) => k.core === want && k.side === side && !exclude.includes(k.name));
      if (hits.length) return (last ? hits[hits.length - 1] : hits[0]).name;
    }
    return null;
  };
  map.hips = pick('hips', null);
  map.head = pick('head', null);
  map.neck = pick('neck', null);
  // spine chain: "spine, spine1, spine2" style rigs have several bones with the same core
  const spines = keys.filter((k) => k.side === null && BONE_RULES.spine.includes(k.core)).map((k) => k.name);
  const chests = keys.filter((k) => k.side === null && BONE_RULES.chest.includes(k.core)).map((k) => k.name);
  map.spine = spines[0] || null;
  map.chest = chests.length ? chests[chests.length - 1] : (spines.length > 1 ? spines[spines.length - 1] : null);
  if (!map.spine && map.chest && chests.length > 1) map.spine = chests[0];

  for (const [side, word] of [['l', 'left'], ['r', 'right']]) {
    const cap = (s) => word + s[0].toUpperCase() + s.slice(1);
    // Mixamo style: Arm + ForeArm, UpLeg + Leg. Resolve the ambiguous short names by what else exists.
    const has = (core) => keys.some((k) => k.core === core && k.side === side);
    const upperArmRule = BONE_RULES.upperArm.filter((c) => c !== 'arm' || has('forearm') || has('lowerarm') || has('elbow'));
    const lowerLegRule = BONE_RULES.lowerLeg.filter((c) => c !== 'leg' || has('upleg') || has('thigh') || has('upperleg'));
    const first = (list) => { for (const want of list) { const h = keys.find((k) => k.core === want && k.side === side); if (h) return h.name; } return null; };
    map[cap('upperArm')] = first(upperArmRule);
    map[cap('lowerArm')] = first(BONE_RULES.lowerArm);
    map[cap('hand')] = first(BONE_RULES.hand);
    map[cap('upperLeg')] = first(BONE_RULES.upperLeg);
    map[cap('lowerLeg')] = first(lowerLegRule);
    map[cap('foot')] = first(BONE_RULES.foot);
    const sh = first(BONE_RULES.shoulder);
    map[cap('shoulder')] = sh && sh !== map[cap('upperArm')] ? sh : null;
    // "Leg01 / Leg02" style
    if (!map[cap('upperLeg')] || !map[cap('lowerLeg')]) {
      const legs = keys.filter((k) => k.core === 'leg' && k.side === side).map((k) => k.name);
      if (legs.length >= 2) { map[cap('upperLeg')] = legs[0]; map[cap('lowerLeg')] = legs[1]; }
    }
  }
  const missing = REQUIRED.filter((b) => !map[b]);
  for (const k of Object.keys(map)) if (!map[k]) delete map[k];
  return { map, humanoid: missing.length === 0, missing };
}
export { SIDED as SIDED_BONES };

// ---- animation clips ---------------------------------------------------------------------------

const CLIP_RULES = {
  idle: { words: { idle: 10, breathing: 8, breath: 8, standing: 6, stand: 6, survey: 5, rest: 5, wait: 5, waiting: 5, tpose: -20 },
    bad: ['lie', 'sit', 'jump', 'death', 'melee', 'ranged', 'crouch', 'combat', 'attack', 'aim', 'aiming', 'walk', 'run', 'up', 'down', 'floor', 'chair', 'sword', 'gun', 'rifle', 'pistol'] },
  walk: { words: { walk: 10, walking: 10, stroll: 8, strut: 6, march: 5, catwalk: 6 },
    bad: ['back', 'backward', 'backwards', 'strafe', 'left', 'right', 'jump', 'crouch', 'run', 'running', 'injured', 'turn', 'stop', 'start', 'sneak', 'carry'] },
  greet: { words: { wave: 10, waving: 10, hello: 9, greet: 9, greeting: 9, hi: 8, salute: 6, bow: 5 }, bad: ['walk', 'run'] },
  happy: { words: { cheer: 10, cheering: 10, celebrate: 9, celebration: 9, victory: 9, happy: 8, joy: 8, yay: 8, thumbsup: 7, thumbs: 7, clap: 6, clapping: 6, win: 6, excited: 6, jump: 4, dance: 3, dancing: 3, yes: 2 },
    bad: ['walk', 'run', 'idle', 'land', 'start', 'long', 'attack', 'death'] },
  angry1: { words: { no: 10, refuse: 9, disagree: 9, annoyed: 9, pout: 9, headshake: 8, shake: 6, angry: 5, mad: 5, dismiss: 4 }, bad: ['walk', 'run', 'hand'] },
  angry2: { words: { angry: 10, anger: 10, mad: 9, stomp: 9, taunt: 7, threaten: 7, punch: 6, attack: 3, block: 1 },
    bad: ['walk', 'run', 'ranged', 'shoot', 'shooting', 'reload', 'aim', 'aiming', 'dualwield', 'spin', 'spinning', 'hit', 'h', 'death'] },
  angry3: { words: { rage: 10, tantrum: 10, furious: 10, fury: 9, kick: 7, stomp: 7, smash: 7, punch: 5, angry: 4, attack: 3 },
    bad: ['walk', 'run', 'ranged', 'shoot', 'shooting', 'reload', 'aim', 'aiming', 'dualwield', 'hit', 'h', 'death'] },
  sad: { words: { sad: 10, cry: 9, crying: 9, sigh: 9, disappointed: 9, defeat: 7, defeated: 7, sorrow: 8, depressed: 7, tired: 5, dizzy: 3 }, bad: ['walk', 'run', 'death'] },
  surprised: { words: { surprised: 10, surprise: 10, shock: 9, shocked: 9, startle: 9, startled: 9, scared: 6, react: 4, reaction: 4, hit: 2 }, bad: ['walk', 'run', 'block', 'attack'] },
  nod: { words: { nod: 10, yes: 9, agree: 8, acknowledge: 6 }, bad: [] }
};

const clipName = (c) => (typeof c === 'string' ? c : (c && c.name) || '');

function scoreClip(name, rule) {
  const toks = tokenize(name);
  const joined = toks.join('');
  let best = 0;
  for (const [w, s] of Object.entries(rule.words)) {
    if (toks.includes(w) || joined === w) best = s > 0 ? Math.max(best, s) : Math.min(best || s, s);
  }
  if (best <= 0) return best < 0 ? -1 : 0;
  let score = best;
  for (const t of toks) if (rule.bad.includes(t)) score -= 4;
  score -= Math.max(0, toks.length - 1) * 0.35;          // "Idle" beats "Unarmed_Idle"
  return score;
}

/** Best clip per slot, or null. */
export function matchClips(clips) {
  const names = clips.map(clipName).filter(Boolean);
  const out = {};
  for (const [slot, rule] of Object.entries(CLIP_RULES)) {
    let best = null; let bestScore = 0.5;
    for (const n of names) {
      const s = scoreClip(n, rule);
      if (s > bestScore) { best = n; bestScore = s; }
    }
    out[slot] = best;
  }
  // The top anger level should differ from the middle one when there is a choice.
  if (out.angry3 && out.angry3 === out.angry2) {
    let alt = null; let altScore = 0.5;
    for (const n of names) {
      if (n === out.angry2) continue;
      const s = scoreClip(n, CLIP_RULES.angry3);
      if (s > altScore) { alt = n; altScore = s; }
    }
    if (alt) out.angry3 = alt;
  }
  if (!out.angry2 && out.angry3) out.angry2 = out.angry3;
  if (!out.angry3 && out.angry2) out.angry3 = out.angry2;
  return out;
}

// ---- face controls -----------------------------------------------------------------------------

const ARKIT = {
  happy: { mouthSmileLeft: 0.85, mouthSmileRight: 0.85, cheekSquintLeft: 0.55, cheekSquintRight: 0.55, eyeSquintLeft: 0.3, eyeSquintRight: 0.3, browInnerUp: 0.12 },
  greet: { mouthSmileLeft: 0.55, mouthSmileRight: 0.55, browOuterUpLeft: 0.25, browOuterUpRight: 0.25, cheekSquintLeft: 0.2, cheekSquintRight: 0.2 },
  angry1: { browDownLeft: 0.6, browDownRight: 0.6, mouthFrownLeft: 0.4, mouthFrownRight: 0.4, mouthPressLeft: 0.4, mouthPressRight: 0.4, eyeSquintLeft: 0.25, eyeSquintRight: 0.25 },
  angry2: { browDownLeft: 0.85, browDownRight: 0.85, mouthFrownLeft: 0.6, mouthFrownRight: 0.6, noseSneerLeft: 0.45, noseSneerRight: 0.45, eyeSquintLeft: 0.45, eyeSquintRight: 0.45, mouthPressLeft: 0.3, mouthPressRight: 0.3 },
  angry3: { browDownLeft: 1, browDownRight: 1, noseSneerLeft: 0.8, noseSneerRight: 0.8, mouthFrownLeft: 0.7, mouthFrownRight: 0.7, eyeSquintLeft: 0.6, eyeSquintRight: 0.6, jawOpen: 0.22, mouthUpperUpLeft: 0.4, mouthUpperUpRight: 0.4, jawForward: 0.3 },
  sad: { browInnerUp: 0.9, mouthFrownLeft: 0.7, mouthFrownRight: 0.7, eyeSquintLeft: 0.2, eyeSquintRight: 0.2, eyeLookDownLeft: 0.35, eyeLookDownRight: 0.35, mouthPucker: 0.12 },
  surprised: { eyeWideLeft: 1, eyeWideRight: 1, browInnerUp: 0.7, browOuterUpLeft: 0.8, browOuterUpRight: 0.8, jawOpen: 0.4 }
};
const ARKIT_BLINK = ['eyeBlinkLeft', 'eyeBlinkRight'];

const SIMPLE = {
  happy: ['joy', 'happy', 'smile', 'fun', 'laugh', 'grin'],
  angry: ['angry', 'anger', 'mad', 'rage'],
  sad: ['sorrow', 'sad', 'cry', 'unhappy'],
  surprised: ['surprised', 'surprise', 'shock', 'shocked']
};
const BLINK_WORDS = ['blink', 'close', 'closed', 'eyesclosed', 'eyeclose'];

const flat = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const lastPart = (n) => { const i = String(n).lastIndexOf('.'); return i >= 0 ? String(n).slice(i + 1) : String(n); };

/**
 * Builds a face recipe for every emotion from morph target names.
 * @returns {{ style: 'arkit'|'named'|'none', emotions: Record<string, Record<string, number>>, blink: string[] }}
 */
export function matchFace(morphNames) {
  const names = [...new Set(morphNames.filter(Boolean))];
  const emotions = {};
  for (const e of MAPPED_EMOTIONS) emotions[e] = {};
  if (!names.length) return { style: 'none', emotions, blink: [] };

  // ARKit: names end with the standard key, whatever the prefix ("blendShape1.AK_01_BrowDownLeft").
  const norm = names.map((n) => ({ raw: n, f: flat(lastPart(n).replace(/[_.]l$/i, 'Left').replace(/[_.]r$/i, 'Right')) }));
  const findArkit = (key) => { const k = key.toLowerCase(); const h = norm.find((x) => x.f === k) || norm.find((x) => x.f.endsWith(k)); return h ? h.raw : null; };
  const arkitHits = ['mouthSmileLeft', 'browDownLeft', 'eyeBlinkLeft', 'jawOpen', 'eyeWideLeft', 'mouthFrownLeft'].filter(findArkit).length;
  if (arkitHits >= 4) {
    for (const e of MAPPED_EMOTIONS) {
      for (const [key, w] of Object.entries(ARKIT[e])) { const raw = findArkit(key); if (raw) emotions[e][raw] = w; }
    }
    return { style: 'arkit', emotions, blink: ARKIT_BLINK.map(findArkit).filter(Boolean) };
  }

  // Named shapes: "Angry", "Fcl_ALL_Joy", "Face_Happy" ... Prefer whole-face shapes over partial ones.
  const toks = names.map((n) => ({ raw: n, t: tokenize(lastPart(n)) }));
  const partial = new Set(['brw', 'brow', 'eye', 'eyes', 'mth', 'mouth', 'l', 'r', 'left', 'right', 'ha', 'teeth', 'tongue']);
  const find = (words) => {
    let best = null; let bestScore = -1;
    for (const x of toks) {
      const idx = words.findIndex((w) => x.t.includes(w));
      if (idx < 0) continue;
      let score = 10 - idx;
      if (x.t.includes('all')) score += 5;
      if (x.t.some((t) => partial.has(t))) score -= 6;
      score -= x.t.length * 0.2;
      if (score > bestScore) { best = x.raw; bestScore = score; }
    }
    return best;
  };
  const happy = find(SIMPLE.happy); const angry = find(SIMPLE.angry); const sad = find(SIMPLE.sad); const surprised = find(SIMPLE.surprised);
  if (happy) { emotions.happy[happy] = 1; emotions.greet[happy] = 0.6; }
  if (angry) { emotions.angry1[angry] = 0.55; emotions.angry2[angry] = 0.8; emotions.angry3[angry] = 1; }
  if (sad) emotions.sad[sad] = 1;
  if (surprised) emotions.surprised[surprised] = 1;
  const blinkAll = toks.filter((x) => BLINK_WORDS.some((w) => x.t.includes(w)) && x.t.some((t) => t === 'eye' || t === 'eyes' || t === 'blink')
    && !x.t.some((t) => t === 'l' || t === 'r' || t === 'left' || t === 'right'));
  const blink = blinkAll.length ? [blinkAll[0].raw] : [];
  const any = happy || angry || sad || surprised;
  return { style: any ? 'named' : 'none', emotions, blink };
}

const VRM_WORDS = {
  happy: ['happy', 'joy'], angry: ['angry'], sad: ['sad', 'sorrow'], surprised: ['surprised'], relaxed: ['relaxed', 'fun'], blink: ['blink']
};

/** Maps VRM expression names (preset or custom) to emotions. Keys in the recipe are "vrm:<name>". */
export function matchVrmExpressions(expressions) {
  const list = expressions.map((x) => (typeof x === 'string' ? { name: x, preset: x } : x)).filter((x) => x && x.name);
  const find = (words) => {
    for (const w of words) {
      const h = list.find((x) => String(x.preset || '').toLowerCase() === w) || list.find((x) => String(x.name).toLowerCase() === w);
      if (h) return h.name;
    }
    return null;
  };
  const emotions = {};
  for (const e of MAPPED_EMOTIONS) emotions[e] = {};
  const happy = find(VRM_WORDS.happy); const angry = find(VRM_WORDS.angry); const sad = find(VRM_WORDS.sad);
  const surprised = find(VRM_WORDS.surprised); const relaxed = find(VRM_WORDS.relaxed);
  if (happy) emotions.happy[`vrm:${happy}`] = 1;
  if (relaxed) emotions.greet[`vrm:${relaxed}`] = 0.8; else if (happy) emotions.greet[`vrm:${happy}`] = 0.5;
  if (angry) { emotions.angry1[`vrm:${angry}`] = 0.5; emotions.angry2[`vrm:${angry}`] = 0.78; emotions.angry3[`vrm:${angry}`] = 1; }
  if (sad) emotions.sad[`vrm:${sad}`] = 1;
  if (surprised) emotions.surprised[`vrm:${surprised}`] = 1;
  const blink = find(VRM_WORDS.blink);
  return { emotions, blink: blink ? [`vrm:${blink}`] : [] };
}

// ---- mapping -----------------------------------------------------------------------------------

/**
 * @param {{ clips?: Array<string|{name:string}>, morphs?: string[], vrmExpressions?: Array<string|{name:string,preset?:string}>, humanoid?: boolean }} info
 */
export function autoMapping(info) {
  const clips = matchClips(info.clips || []);
  const vrmList = info.vrmExpressions || [];
  const face = vrmList.length ? matchVrmExpressions(vrmList) : matchFace(info.morphs || []);
  const emotions = {};
  for (const e of MAPPED_EMOTIONS) {
    emotions[e] = { clip: clips[e] || null, face: { ...(face.emotions[e] || {}) }, effects: true };
  }
  return {
    version: MAPPING_VERSION,
    fit: { scale: 1, yaw: 0, lift: 0 },
    idle: { clip: clips.idle || null },
    walk: { clip: clips.walk || null },
    nod: { clip: clips.nod || null },
    emotions,
    blink: face.blink || [],
    motion: 'auto'
  };
}

const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

/** Lays a saved (user edited) mapping over the detected one, dropping anything the model no longer has. */
export function mergeMapping(auto, saved, info) {
  if (!saved || typeof saved !== 'object') return auto;
  const clipSet = new Set((info.clips || []).map(clipName));
  const faceSet = new Set([...(info.morphs || []), ...(info.vrmExpressions || []).map((x) => `vrm:${typeof x === 'string' ? x : x.name}`)]);
  const clip = (v, fallback) => (v === null ? null : (typeof v === 'string' && clipSet.has(v) ? v : fallback));
  const out = JSON.parse(JSON.stringify(auto));
  if (saved.fit) out.fit = { scale: num(saved.fit.scale, 0.3, 3, 1), yaw: num(saved.fit.yaw, -180, 180, 0), lift: num(saved.fit.lift, -1, 1, 0) };
  for (const slot of ['idle', 'walk', 'nod']) if (saved[slot] && 'clip' in saved[slot]) out[slot].clip = clip(saved[slot].clip, auto[slot].clip);
  for (const e of MAPPED_EMOTIONS) {
    const s = saved.emotions && saved.emotions[e];
    if (!s) continue;
    if ('clip' in s) out.emotions[e].clip = clip(s.clip, auto.emotions[e].clip);
    if (s.face && typeof s.face === 'object') {
      const f = {};
      for (const [k, w] of Object.entries(s.face)) if (faceSet.has(k)) f[k] = num(w, 0, 1, 0);
      out.emotions[e].face = f;
    }
    if ('effects' in s) out.emotions[e].effects = s.effects !== false;
  }
  if (Array.isArray(saved.blink)) out.blink = saved.blink.filter((k) => faceSet.has(k));
  if (['auto', 'builtin', 'language'].includes(saved.motion)) out.motion = saved.motion;
  return out;
}

/** Honest description of how one emotion will be shown. */
export function describeEmotion(entry, { humanoid, motion }) {
  const face = entry && entry.face && Object.keys(entry.face).length > 0;
  const body = entry && entry.clip ? 'clip' : (humanoid && motion !== 'language' ? 'builtin' : 'language');
  const parts = [];
  if (face) parts.push('Native face');
  if (body === 'clip') parts.push('Native animation');
  else if (body === 'builtin') parts.push('Built-in motion');
  const text = parts.length && (face || body === 'clip')
    ? parts.join(' + ')
    : (body === 'builtin' ? 'Built-in motion and effects' : 'Simulated with body language and effects');
  return { face: face ? 'native' : 'none', body, text };
}
