// The "Expressions" tab: how one character shows each emotion. Changes preview live on the stage and are
// stored per character with api.characters.saveMapping (null goes back to what the app detected).
import { h, icon, Button, Segmented, Switch, Slider, confirmDialog, toast } from '../ui.js';
import { MAPPED_EMOTIONS } from '../../../shared/naming.js';
import { STYLES } from '../../three/modelMotion.js';
import { EMOTION_ACTION } from '../../three/characterBase.js';
import { Select, Badge } from './controls.js';

const EMOTION = {
  greet: { name: 'Greeting', when: 'When it arrives', mood: 'greet' },
  happy: { name: 'Happy', when: 'Yes, relief and milestones', mood: 'happy' },
  angry1: { name: 'Annoyed', when: 'Anger levels 1 and 2', mood: 'angry2', level: 2 },
  angry2: { name: 'Angry', when: 'Anger levels 3 and 4', mood: 'angry4', level: 4 },
  angry3: { name: 'Furious', when: 'Anger levels 5 and 6', mood: 'angry6', level: 6 },
  sad: { name: 'Sad', when: 'A reminder went unanswered', mood: 'sad' },
  surprised: { name: 'Surprised', when: 'Startled, for example when you click it', mood: 'surprised' }
};
const MOTION_HINT = {
  auto: 'Uses the model\'s own clips where one is picked, and built-in motion for the rest.',
  builtin: 'Built-in walking and gestures on the model\'s own skeleton.',
  language: 'Hops, leans and squash for everything. Works on any model.'
};
const clone = (v) => JSON.parse(JSON.stringify(v));
const shapeName = (key) => (key.startsWith('vrm:') ? key.slice(4) : key);

/**
 * @param {{ pv: object, api: object, character: { id: string, name: string }, saved: object|null, catalogMapping: object|null,
 *   play: Function, onMapping: () => void, onDirty: (dirty: boolean) => void }} S
 */
export function createExpressions(S) {
  const { pv, api } = S;
  const ch = pv.character;
  const el = h('div', { class: 'mp' });
  const foot = h('div', { class: 'studio-foot', hidden: true });

  if (!ch || ch.kind !== 'model') {
    el.appendChild(h('div', { class: 'mp-pip' }, h('div', { class: 'mp-pip-ic', html: icon('check', 22, 2.2) }),
      h('strong', { text: 'Nothing to set up' }),
      h('span', { text: 'Pip was made for this app: every face, gesture and activity is its own. Imported and store characters get their mapping controls here.' })));
    return { el, foot, show() {}, leave() {}, dispose() {}, dirty: () => false };
  }

  const info = ch.info || { clips: [], morphs: [], vrmExpressions: [] };
  const clipNames = (info.clips || []).map((c) => (typeof c === 'string' ? c : c.name));
  const faceKeys = [...(info.vrmExpressions || []).map((x) => `vrm:${typeof x === 'string' ? x : x.name}`), ...(info.morphs || [])];
  const auto = clone(ch.autoMapping);
  let styleOverride = S.saved && STYLES[S.saved.style] ? S.saved.style : '';
  let draft = clone(ch.mapping);
  let baseline = '';
  let hasSaved = !!S.saved;
  let openEmotion = null;
  let raf = 0;
  let busy = false;
  let disposed = false;

  const toSaved = () => {
    const out = { version: 1, fit: draft.fit, idle: draft.idle, walk: draft.walk, nod: draft.nod, emotions: draft.emotions, blink: draft.blink, motion: draft.motion };
    if (styleOverride) out.style = styleOverride;
    return clone(out);
  };
  const isDirty = () => JSON.stringify(toSaved()) !== baseline;

  // ---- footer ------------------------------------------------------------------------------------
  const footState = h('span', { class: 'foot-state' });
  const detectBtn = Button({ label: 'Detect again', icon: 'refresh', kind: 'ghost', small: true, title: 'Go back to what the app finds in the model by itself. Not saved until you press Save.', onClick: detectAgain });
  const resetBtn = Button({ label: 'Reset', icon: 'undo', kind: 'ghost', small: true, title: 'Remove your saved changes for this character', onClick: resetSaved });
  const saveBtn = Button({ label: 'Save', icon: 'check', kind: 'primary', small: true, onClick: save });
  foot.append(footState, detectBtn, resetBtn, saveBtn);

  function paintFoot() {
    const dirty = isDirty();
    footState.textContent = dirty ? 'Unsaved changes' : hasSaved ? 'Saved for this character' : 'Detected automatically';
    footState.classList.toggle('is-dirty', dirty);
    saveBtn.disabled = !dirty || busy;
    resetBtn.disabled = (!hasSaved && !dirty) || busy;
    S.onDirty(dirty);
  }

  // ---- applying ----------------------------------------------------------------------------------
  function apply() {
    raf = 0;
    if (disposed || pv.character !== ch) return;
    try { ch.setMapping(toSaved()); } catch (err) { api.log('error', `mapping apply: ${err && err.stack ? err.stack : err}`); }
    for (const e of MAPPED_EMOTIONS) { const r = emoRefs[e]; if (r) r.how.textContent = `${EMOTION[e].when}. ${ch.labels[e].text}`; }
    styleSel.setOptions(styleOptions(), styleOverride);
    S.onMapping();
    paintFoot();
  }
  const applySoon = () => { if (!raf) raf = requestAnimationFrame(apply); };

  // ---- fit ---------------------------------------------------------------------------------------
  const fitRow = (label, key, min, max, step, fmt) => {
    const val = h('span', { class: 'mp-val', text: fmt(draft.fit[key]) });
    const slider = Slider({ value: draft.fit[key], min, max, step, label, onInput: (v) => { draft.fit[key] = v; val.textContent = fmt(v); applySoon(); } });
    return { el: h('div', { class: 'mp-row' }, h('span', { class: 'mp-label', text: label }), slider, val), set: () => { slider.set(draft.fit[key]); val.textContent = fmt(draft.fit[key]); } };
  };
  const fitRows = [
    fitRow('Size', 'scale', 0.3, 3, 0.01, (v) => `${Math.round(v * 100)}%`),
    fitRow('Turn', 'yaw', -180, 180, 1, (v) => `${Math.round(v)}\u00b0`),
    fitRow('Lift', 'lift', -1, 1, 0.01, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`)
  ];
  const fitBlock = h('div', { class: 'mp-block' },
    h('div', { class: 'mp-title' }, h('span', { text: 'Fit' })),
    h('p', { class: 'mp-sub', text: 'For a model that came in too big, facing away or sunk into the floor.' }),
    fitRows.map((r) => r.el));

  // ---- motion ------------------------------------------------------------------------------------
  function styleOptions() {
    const detected = STYLES[ch.hintStyle] ? ch.hintStyle : (styleOverride ? null : ch.style);
    const autoLabel = detected && STYLES[detected] ? `Automatic (${STYLES[detected].label})` : 'Automatic';
    return [{ value: '', label: autoLabel }, ...Object.entries(STYLES).map(([k, v]) => ({ value: k, label: v.label }))];
  }
  const styleSel = Select({ value: styleOverride, options: styleOptions(), label: 'Motion style', small: true,
    onChange: (v) => { styleOverride = STYLES[v] ? v : ''; apply(); previewWalk(); } });
  const motionHint = h('p', { class: 'mp-sub' });
  const paintMotionHint = () => {
    motionHint.textContent = draft.motion === 'builtin' && !info.humanoid
      ? 'This model has no humanoid skeleton, so built-in motion falls back to body language.' : MOTION_HINT[draft.motion] || MOTION_HINT.auto;
  };
  const motionSeg = Segmented({ value: draft.motion, label: 'Motion', compact: true, options: [
    { value: 'auto', label: 'Auto' }, { value: 'builtin', label: 'Built-in' }, { value: 'language', label: 'Body language' }
  ], onChange: (v) => { draft.motion = v; paintMotionHint(); apply(); previewWalk(); } });
  paintMotionHint();
  const walkBtn = Button({ label: 'Walk', icon: 'walk', kind: 'ghost', small: true, title: 'Watch it walk in', onClick: () => previewWalk() });
  const motionBlock = h('div', { class: 'mp-block' },
    h('div', { class: 'mp-title' }, h('span', { text: 'Motion' }), h('span', { style: 'flex:1' }), walkBtn),
    h('div', { class: 'mp-row mp-row-2' }, h('span', { class: 'mp-label', text: 'Style' }), styleSel),
    h('div', { class: 'mp-row mp-row-2' }, h('span', { class: 'mp-label', text: 'Motion' }), motionSeg),
    motionHint);

  function previewWalk() {
    return S.play(null, async ({ ch: c, step }) => {
      c.place(pv.offstage(1), -Math.PI / 2);
      await step(c.walkTo(0, 'normal'));
      await step(c.turnTo((c.standTurn || 0) * c.pointDir));
    });
  }

  // ---- clips -------------------------------------------------------------------------------------
  const clipOptions = () => [{ value: '', label: 'None (built-in)' }, ...clipNames.map((n) => ({ value: n, label: n }))];
  const slotSels = {};
  let clipBlock;
  if (clipNames.length) {
    const slotRow = (label, slot, preview) => {
      const sel = Select({ value: draft[slot].clip || '', options: clipOptions(), label: `${label} clip`, small: true,
        onChange: (v) => { draft[slot].clip = v || null; apply(); preview(); } });
      slotSels[slot] = sel;
      return h('div', { class: 'mp-row mp-row-2' }, h('span', { class: 'mp-label', text: label }), sel);
    };
    clipBlock = h('div', { class: 'mp-block' },
      h('div', { class: 'mp-title' }, h('span', { text: 'Its own animations' }), Badge(`${clipNames.length} ${clipNames.length === 1 ? 'clip' : 'clips'}`)),
      h('p', { class: 'mp-sub', text: 'Which clip plays while it waits, walks and nods.' }),
      slotRow('Idle', 'idle', () => S.play(null, async ({ wait }) => { await wait(1.5); })),
      slotRow('Walk', 'walk', previewWalk),
      slotRow('Nod', 'nod', () => S.play(null, async ({ ch: c, step }) => { await step(c.act('nod')); })));
  } else {
    clipBlock = h('div', { class: 'mp-block' },
      h('div', { class: 'mp-title' }, h('span', { text: 'Its own animations' }), Badge('None')),
      h('p', { class: 'mp-sub', text: info.humanoid
        ? 'This model has no animation clips, so walking, waiting and every gesture use the built-in motion on its skeleton.'
        : 'This model has no animation clips and no humanoid skeleton, so it moves with body language: hops, leans and squash.' }));
  }

  // ---- emotions ----------------------------------------------------------------------------------
  const emoRefs = {};
  const emoList = h('div');

  function playEmotion(e, row) {
    const meta = EMOTION[e];
    return S.play(row, async ({ ch: c, step, wait }) => {
      if (meta.level) { await step(pv.performer.anger(meta.level)); await wait(0.6); pv.performer.calm(); } else if (e === 'happy') { await step(pv.performer.cheer()); } else if (e === 'sad') { await step(pv.performer.sad()); } else {
        c.setMood(meta.mood);
        await step(c.act(EMOTION_ACTION[e] || 'nod'));
      }
      await wait(0.4);
    });
  }

  function holdEmotion(e) {
    openEmotion = e;
    pv.restMood = e ? EMOTION[e].mood : 'neutral';
    if (pv.character && !pv.busy) { pv.character.setMood(pv.restMood); }
  }

  function buildFace(e, host) {
    host.textContent = '';
    const entry = draft.emotions[e];
    host.appendChild(h('div', { class: 'mp-face-title', text: 'Face shapes' }));
    if (!faceKeys.length) {
      host.appendChild(h('p', { class: 'mp-none', text: 'This model has no face shapes, so this emotion is shown with body motion and effects.' }));
      return;
    }
    const used = Object.keys(entry.face);
    for (const key of used) {
      const val = h('span', { class: 'mp-val', text: `${Math.round(entry.face[key] * 100)}` });
      const slider = Slider({ value: entry.face[key], min: 0, max: 1, step: 0.01, label: `${shapeName(key)} strength`,
        onInput: (v) => { entry.face[key] = v; val.textContent = `${Math.round(v * 100)}`; applySoon(); } });
      const x = h('button', { class: 'mp-x', type: 'button', 'aria-label': `Remove ${shapeName(key)}`, title: 'Remove', html: icon('x', 13, 2.3) });
      x.addEventListener('click', () => { delete entry.face[key]; buildFace(e, host); apply(); });
      host.appendChild(h('div', { class: 'mp-shape' }, h('span', { class: 'mp-shape-name', text: shapeName(key), title: key }), slider, val, x));
    }
    if (!used.length) host.appendChild(h('p', { class: 'mp-none', text: 'No face shape is used for this emotion yet. Pick one below.' }));
    const free = faceKeys.filter((k) => !used.includes(k));
    if (free.length) {
      const add = Select({ value: '', small: true, label: 'Add a face shape', options: [{ value: '', label: 'Add a face shape' },
        ...free.map((k) => ({ value: k, label: shapeName(k), group: k.startsWith('vrm:') ? 'Expressions' : 'Face shapes' }))],
      onChange: (k) => { if (!k) return; entry.face[k] = 1; buildFace(e, host); holdEmotion(e); apply(); } });
      host.appendChild(h('div', { class: 'mp-add' }, add));
    }
  }

  function buildEmotions() {
    emoList.textContent = '';
    for (const e of MAPPED_EMOTIONS) {
      const meta = EMOTION[e];
      const entry = draft.emotions[e];
      const play = h('span', { class: 'st-play', role: 'button', tabindex: '0', 'aria-label': `Play ${meta.name}`, title: `Play ${meta.name}`, html: icon('play', 14, 2.2) });
      const how = h('span', { class: 'mp-emo-how', text: `${meta.when}. ${ch.labels[e].text}` });
      const head = h('button', { class: 'mp-emo-head', type: 'button', 'aria-expanded': 'false' }, play,
        h('span', { style: 'min-width:0' }, h('span', { class: 'mp-emo-name', text: meta.name }), how),
        h('span', { class: 'mp-emo-chev', html: icon('chevronDown', 16, 2) }));
      const body = h('div', { class: 'mp-emo-body', hidden: true });
      const box = h('div', { class: 'mp-emo', dataset: { emotion: e } }, head, body);
      let built = false;
      const build = () => {
        built = true;
        body.textContent = '';
        if (clipNames.length) {
          const sel = Select({ value: entry.clip || '', options: clipOptions(), label: `${meta.name} clip`, small: true,
            onChange: (v) => { entry.clip = v || null; apply(); playEmotion(e, box); } });
          body.appendChild(h('div', { class: 'mp-row mp-row-2' }, h('span', { class: 'mp-label', text: 'Clip' }), sel));
        }
        const faceHost = h('div', { class: 'mp-face' });
        buildFace(e, faceHost);
        const fx = Switch({ checked: entry.effects !== false, label: `Effects for ${meta.name}`, onChange: (v) => { entry.effects = v; apply(); } });
        body.append(faceHost, h('div', { class: 'mp-fx' },
          h('div', { class: 'mp-fx-text' }, 'Effects', h('small', { text: 'Hearts, anger marks, steam, the storm cloud and tears.' })), fx));
      };
      const setOpen = (open) => {
        box.classList.toggle('is-open', open);
        head.setAttribute('aria-expanded', String(open));
        body.hidden = !open;
        if (open && !built) build();
      };
      const doPlay = (ev) => { ev.stopPropagation(); ev.preventDefault(); playEmotion(e, box); };
      play.addEventListener('click', doPlay);
      play.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') doPlay(ev); });
      head.addEventListener('click', () => {
        const open = openEmotion !== e;
        for (const k of MAPPED_EMOTIONS) if (emoRefs[k]) emoRefs[k].setOpen(false);
        setOpen(open);
        holdEmotion(open ? e : null);
      });
      emoRefs[e] = { how, setOpen, rebuild: () => { built = false; if (!body.hidden) build(); } };
      emoList.appendChild(box);
    }
  }

  const emoBlock = h('div', { class: 'mp-block' },
    h('div', { class: 'mp-title' }, h('span', { text: 'Emotions' }), faceKeys.length ? Badge(`${faceKeys.length} face ${faceKeys.length === 1 ? 'shape' : 'shapes'}`) : Badge('No face shapes')),
    h('p', { class: 'mp-sub', text: 'Open one to see it held on the stage while you adjust it.' }),
    emoList);

  el.append(h('p', { class: 'st-intro', text: 'The app works out a mapping by itself. Change anything that looks off; the stage shows it straight away.' }),
    emoBlock, clipBlock, motionBlock, fitBlock);
  buildEmotions();

  function syncControls() {
    for (const r of fitRows) r.set();
    for (const [slot, sel] of Object.entries(slotSels)) sel.set(draft[slot].clip || '');
    styleSel.setOptions(styleOptions(), styleOverride);
    motionSeg.set(draft.motion);
    paintMotionHint();
    const keep = openEmotion;
    openEmotion = null;
    buildEmotions();
    if (keep && emoRefs[keep]) { emoRefs[keep].setOpen(true); openEmotion = keep; }
  }

  // ---- actions -----------------------------------------------------------------------------------
  function detectAgain() {
    draft = clone(auto);
    styleOverride = '';
    syncControls();
    apply();
  }

  async function saveThumb() {
    await S.settle();
    const url = pv.snapshot();
    if (url) { try { await api.characters.saveThumb(S.character.id, url); } catch (err) { api.log('warn', `thumb: ${err && err.message ? err.message : err}`); } }
    holdEmotion(openEmotion);
  }

  async function save() {
    if (busy || !isDirty()) return;
    busy = true; paintFoot();
    const data = toSaved();
    let ok = false;
    try { ok = await api.characters.saveMapping(S.character.id, data); } catch (err) { api.log('error', `saveMapping: ${err && err.message ? err.message : err}`); }
    if (disposed) return;
    if (ok) {
      baseline = JSON.stringify(data); hasSaved = true;
      await saveThumb();
      toast('Expressions saved.', 'good');
    } else toast('That could not be saved. Nothing was changed.', 'bad');
    busy = false;
    if (!disposed) paintFoot();
  }

  async function resetSaved() {
    if (busy) return;
    const yes = await confirmDialog({ title: 'Reset expressions?', text: `Your changes for ${S.character.name || 'this character'} are removed and the app's own mapping is used again.`,
      confirmLabel: 'Reset', danger: true, iconName: 'undo' });
    if (!yes || disposed) return;
    busy = true; paintFoot();
    let ok = false;
    try { ok = await api.characters.saveMapping(S.character.id, null); } catch (err) { api.log('error', `saveMapping reset: ${err && err.message ? err.message : err}`); }
    if (disposed) return;
    if (ok) {
      try { ch.setMapping(S.catalogMapping || null); } catch (err) { api.log('error', `mapping reset: ${err}`); }
      draft = clone(ch.mapping);
      styleOverride = S.catalogMapping && STYLES[S.catalogMapping.style] ? S.catalogMapping.style : '';
      hasSaved = false;
      baseline = JSON.stringify(toSaved());
      syncControls();
      S.onMapping();
      await saveThumb();
      toast('Back to the automatic mapping.', 'good');
    } else toast('That could not be reset.', 'bad');
    busy = false;
    if (!disposed) paintFoot();
  }

  baseline = JSON.stringify(toSaved());
  paintFoot();

  return {
    el, foot,
    show() { foot.hidden = false; holdEmotion(openEmotion); },
    leave() { foot.hidden = true; pv.restMood = 'neutral'; },
    dirty: isDirty,
    dispose() { disposed = true; if (raf) cancelAnimationFrame(raf); }
  };
}
