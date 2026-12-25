// Character studio: a live stage with every state, every activity, a practice simulator and the
// expression mapping editor. Mounted by the Character section for Pip, store and imported characters.
// mountMappingEditor(container, { character, api, theme, onClose }) -> { dispose() }
import { h, icon, clear, Segmented, Button } from './ui.js';
import { PreviewStage } from './studio/previewStage.js';
import { Badge, Notice } from './studio/controls.js';
import { createStates, TIER_TEXT } from './studio/states.js';
import { createActivities } from './studio/activities.js';
import { createSimulator } from './studio/simulator.js';
import { createExpressions } from './studio/expressions.js';
import { STYLES } from '../three/modelMotion.js';

const TABS = [
  { value: 'states', label: 'States' },
  { value: 'activities', label: 'Activities' },
  { value: 'try', label: 'Try it' },
  { value: 'expressions', label: 'Expressions' }
];

/**
 * @param {HTMLElement} container
 * @param {{ character: { id: string, name?: string, kind?: string }, api: object, theme?: string, onClose?: () => void }} opts
 */
export function mountMappingEditor(container, { character, api, onClose } = {}) {
  let disposed = false;
  let pv = null;
  let tab = 'states';
  let playSeq = 0;
  let playingRow = null;
  const panels = {};

  const pvHost = h('div', { class: 'studio-pv', style: 'flex:1;min-height:0;display:flex' });
  const facts = h('div', { class: 'studio-facts' });
  const tabsHost = h('div', { class: 'studio-tabs' });
  const body = h('div', { class: 'studio-body' });
  const side = h('div', { class: 'studio-side' }, tabsHost, body);
  const root = h('div', { class: 'studio' }, h('div', { class: 'studio-stage' }, pvHost, facts), side);
  clear(container);
  container.appendChild(root);

  /** Plays one piece of choreography and marks the row it belongs to while it runs. */
  async function play(row, fn, opts) {
    if (!pv || !pv.character) return false;
    const mine = ++playSeq;
    if (playingRow) playingRow.classList.remove('is-playing');
    playingRow = row || null;
    if (row) row.classList.add('is-playing');
    const done = await pv.run(fn, opts);
    if (mine === playSeq) {
      if (row) row.classList.remove('is-playing');
      playingRow = null;
      if (done && row && tab !== 'try') pv.setCaption(null);
    }
    return done;
  }

  function paintFacts() {
    clear(facts);
    const ch = pv && pv.character;
    if (!ch) return;
    if (ch.kind !== 'model') {
      facts.append(Badge('Built in', 'line'), Badge('Own face and motion', 'good'), Badge(TIER_TEXT.hands.title));
      return;
    }
    const d = ch.describe();
    facts.append(
      Badge(String(d.format || 'model').toUpperCase().replace(/^\./, ''), 'line'),
      Badge(d.capabilities.face ? 'Own face shapes' : 'No face shapes', d.capabilities.face ? 'good' : '', d.capabilities.face ? `${d.expressions || d.morphs} available` : 'Emotions use motion and effects'),
      Badge(d.clips ? `${d.clips} ${d.clips === 1 ? 'clip' : 'clips'}` : 'No clips', d.clips ? 'good' : ''),
      Badge(`${(STYLES[d.style] || {}).label || d.style} motion`),
      Badge(TIER_TEXT[d.activityTier].title, '', TIER_TEXT[d.activityTier].text));
  }

  function showTab(next) {
    const prev = tab;
    tab = next;
    if (playingRow) { playingRow.classList.remove('is-playing'); playingRow = null; }
    playSeq += 1;
    if (prev === 'try' && panels.try) panels.try.leave();
    if (prev === 'expressions' && panels.expressions) panels.expressions.leave();
    for (const [k, p] of Object.entries(panels)) p.el.hidden = k !== next;
    body.scrollTop = 0;
    const after = () => {
      if (disposed || tab !== next) return;
      if (next === 'try') panels.try.show();
      if (next === 'expressions') panels.expressions.show();
      if (next === 'activities') panels.activities.refresh();
    };
    if (pv) pv.rest().then(after); else after();
  }

  function fail(title, text) {
    clear(side);
    side.appendChild(h('div', { style: 'padding:14px' },
      Notice({ tone: 'warn', iconName: 'warning', title, text }),
      h('div', { style: 'margin-top:12px' }, Button({ label: 'Back to characters', icon: 'arrowLeft', kind: 'quiet', onClick: () => { if (onClose) onClose(); } }))));
  }

  (async () => {
    let all = null;
    try { all = await api.getAll(); } catch (err) { api.log('error', `studio settings: ${err && err.message ? err.message : err}`); }
    if (disposed) return;
    const settings = (all && all.settings) || {};
    let c = character || {};
    if (!c.kind && all && Array.isArray(all.characters)) c = all.characters.find((x) => x.id === c.id) || c;
    if (!c.kind) { fail('This character is not in your library', 'Add it from the Store or import it first, then open it here.'); return; }
    let saved = null;
    if (c.kind !== 'pip') { try { saved = await api.characters.getMapping(c.id); } catch { saved = null; } }
    if (disposed) return;

    const rm = settings.behaviour ? settings.behaviour.reducedMotion : 'auto';
    const reduced = rm === 'on' || (rm !== 'off' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
      pv = new PreviewStage(pvHost, { sound: settings.sound || {}, reducedMotion: reduced, caption: true,
        captionHint: 'Press play on the right to watch a moment here.', log: (m) => api.log('warn', m) });
    } catch (err) {
      api.log('error', `studio stage: ${err && err.stack ? err.stack : err}`);
      fail('3D preview is not available', 'This computer could not start the 3D view. The character itself still works in reminders.');
      return;
    }
    pv.onBusy = (on) => root.classList.toggle('is-busy', !!on);
    const desc = c.kind === 'pip' ? { id: 'pip', kind: 'pip' }
      : { id: c.id, kind: 'model', format: c.format, url: c.url, style: c.style || null, outfit: c.outfit || null, turn: c.turn || 0, mapping: saved || c.mapping || null };
    const res = await pv.load(desc, { label: `Loading ${c.name || 'character'}` });
    if (disposed || res.stale) return;
    if (!res.ok) { fail('This character could not be shown', res.error || 'The file may be damaged.'); return; }

    const S = {
      api, pv, play, character: c, saved, catalogMapping: saved ? null : (c.mapping || null),
      stayDefault: !settings.behaviour || settings.behaviour.stayAtMax !== false,
      level: () => (panels.try ? panels.try.level() : 0),
      settle: () => pv.rest(),
      onMapping: () => { paintFacts(); if (panels.states) panels.states.refresh(); if (panels.activities) panels.activities.refresh(); },
      onDirty: () => {}
    };
    panels.states = createStates(S);
    panels.activities = createActivities(S);
    panels.try = createSimulator(S);
    panels.expressions = createExpressions(S);
    const seg = Segmented({ value: tab, options: TABS, label: 'Studio', onChange: (v) => showTab(v) });
    tabsHost.appendChild(seg);
    for (const [k, p] of Object.entries(panels)) { p.el.hidden = k !== tab; body.appendChild(p.el); }
    side.appendChild(panels.expressions.foot);
    paintFacts();
    pv.run(async ({ ch, step }) => { ch.setMood('greet'); await step(ch.act('greet')); });
  })();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      playSeq += 1;
      if (panels.expressions) panels.expressions.dispose();
      if (pv) { try { pv.dispose(); } catch (err) { api.log('error', `studio dispose: ${err}`); } pv = null; }
      clear(container);
    }
  };
}
