// Store panel: the characters that ship with the app, with a live 3D preview.
// Everything is bundled: nothing is downloaded, there are no accounts and nothing costs money.
// mountStore(container, { api, theme, openStudio(character) }) -> { dispose() }
import { h, icon, clear, Button } from './ui.js';
import { PreviewStage } from './studio/previewStage.js';
import { Badge, Notice, formatBytes } from './studio/controls.js';

const CATEGORIES = ['All', 'Human', 'Anime', 'Robot', 'Fantasy', 'Animal'];
const PIP = {
  id: 'pip', storeId: null, pip: true, name: 'Pip', kind: 'pip', category: 'Built-in', added: true,
  tagline: 'The original buddy. Every expression is its own.', license: 'Made for this app', credit: '', creditRequired: false,
  expressions: 'Native face', bytes: 0, thumbUrl: null
};

const shortLicense = (text) => {
  const t = String(text || '');
  if (/CC BY/i.test(t)) return /CC0/i.test(t) ? 'CC0 + CC BY 4.0' : 'CC BY 4.0';
  return t.length > 16 ? t.split(/[ (]/)[0] : t;
};

/**
 * @param {HTMLElement} container
 * @param {{ api: object, theme?: string, openStudio?: (c: { id: string }) => void }} opts
 */
export function mountStore(container, { api, openStudio } = {}) {
  let disposed = false;
  let items = [PIP];
  let activeId = 'pip';
  let filter = 'All';
  let selectedId = null;
  let loadedId = null;
  let busy = false;
  let notice = null;
  let pv = null;
  let listSeq = 0;
  const cards = new Map();

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Category' });
  const note = h('p', { class: 'store-note' }, h('span', { html: icon('shield', 15, 1.9) }),
    h('span', { text: 'Ships with the app: free, works offline, no accounts, no payments.' }));
  const grid = h('div', { class: 'store-grid' });
  const stageHost = h('div', { class: 'sprev-stage' });
  const acts = h('div', { class: 'sprev-acts' });
  const body = h('div', { class: 'sprev-body' });
  const actionsHost = h('div', { class: 'sprev-foot' });
  const prev = h('aside', { class: 'sprev', 'aria-label': 'Preview' }, stageHost, body, actionsHost);
  const root = h('div', { class: 'store' }, h('div', { class: 'store-top' }, chips),
    h('div', { class: 'store-body' }, h('div', { class: 'store-left' }, grid, note), prev));
  clear(container);
  container.appendChild(root);

  const current = () => items.find((i) => i.id === selectedId) || items[0];
  const stateOf = (it) => (it.id === activeId ? 'use' : it.pip ? 'yours' : it.added ? 'added' : '');

  // ---- preview -------------------------------------------------------------------------------
  const actBtn = (label, ic, fn) => {
    const b = Button({ label, icon: ic, kind: 'soft', small: true, onClick: async () => {
      if (!pv || !pv.character) return;
      for (const x of acts.children) x.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      const done = await fn();
      if (done) b.setAttribute('aria-pressed', 'false');
    } });
    b.setAttribute('aria-pressed', 'false');
    return b;
  };
  const walkIn = () => pv.run(async ({ ch, step, wait }) => {
    ch.place(pv.offstage(1), -Math.PI / 2);
    ch.setMood('neutral');
    await wait(0.12);
    await step(ch.walkTo(0, 'normal'));
    await step(ch.turnTo(0));
    ch.setMood('greet');
    await step(ch.act('greet'));
  });
  acts.append(
    actBtn('Walk', 'walk', walkIn),
    actBtn('Happy', 'smile', () => pv.run(async ({ step, wait }) => { await step(pv.performer.cheer()); await wait(0.5); })),
    actBtn('Angry', 'bolt', () => pv.run(async ({ step, wait }) => { await step(pv.performer.anger(4)); await wait(0.7); pv.performer.calm(); })));

  async function showInPreview(it) {
    if (!pv || disposed || !it || loadedId === it.id) return;
    loadedId = it.id;
    for (const x of acts.children) x.setAttribute('aria-pressed', 'false');
    const desc = it.pip ? { id: 'pip', kind: 'pip' } : { id: it.id, kind: 'model', format: it.format, url: it.url, style: it.style || null, outfit: it.outfit || null, turn: it.turn || 0, mapping: it.mapping || null };
    const res = await pv.load(desc, { label: `Loading ${it.name}` });
    if (disposed || res.stale) return;
    if (!res.ok) { loadedId = null; api.log('warn', `store preview ${it.id}: ${res.error}`); return; }
    pv.run(async ({ ch, step }) => { ch.setMood('greet'); await step(ch.act('greet')); });
  }

  function paintPanel() {
    const it = current();
    clear(body); clear(actionsHost);
    if (!it) return;
    const st = stateOf(it);
    const credit = h('div', { class: 'sprev-credit' });
    if (it.pip) {
      credit.append(h('span', { class: 'credit-line' }, h('b', { text: 'Built in. ' }), 'Pip was drawn and animated for Reminder Buddy and is always available.'));
    } else {
      credit.append(h('span', { class: 'credit-line' }, h('b', { text: 'License: ' }), it.license || 'Not stated'));
      if (it.credit) credit.append(h('span', { class: 'credit-line' }, h('b', { text: it.creditRequired ? 'Credit (required): ' : 'Credit: ' }), it.credit));
    }
    const chipsRow = h('div', { class: 'sprev-chips' },
      Badge(it.category, 'line'),
      it.pip ? null : Badge(shortLicense(it.license), it.creditRequired ? 'accent' : '', it.license),
      it.expressions ? Badge(it.expressions, 'good', 'How its emotions are shown') : null,
      it.bytes ? Badge(formatBytes(it.bytes), '', 'Size on disk. Already part of the app.') : null);

    const actions = h('div', { class: 'sprev-actions' });
    const run = (fn) => async () => { if (busy) return; busy = true; root.classList.add('is-busy'); try { await fn(); } finally { busy = false; root.classList.remove('is-busy'); } };
    const studioBtn = Button({ label: 'Preview and expressions', icon: 'wand', kind: 'quiet', onClick: () => { if (openStudio) openStudio({ id: it.id, name: it.name }); } });
    studioBtn.classList.add('sbtn-wide');
    const removeBtn = () => Button({ label: 'Remove', icon: 'trash', kind: 'ghost-danger', title: 'Take it out of your characters. It stays in the store.', onClick: run(() => remove(it)) });
    if (st === 'use') {
      actions.append(h('span', { class: 'inuse' }, h('span', { html: icon('check', 15, 2.4) }), h('span', { text: 'In use' })));
      if (!it.pip) actions.append(removeBtn());
      else actions.firstChild.classList.add('sbtn-wide');
    } else if (it.pip || it.added) {
      actions.append(Button({ label: it.pip ? 'Use Pip' : 'Use this one', icon: 'check', kind: 'primary', onClick: run(() => use(it)) }));
      if (!it.pip) actions.append(removeBtn());
      else actions.firstChild.classList.add('sbtn-wide');
    } else {
      actions.append(
        Button({ label: 'Add and use', icon: 'plus', kind: 'primary', onClick: run(() => add(it, true)) }),
        Button({ label: 'Add', kind: 'quiet', onClick: run(() => add(it, false)) }));
      studioBtn.disabled = true;
      studioBtn.title = 'Add this character first';
    }
    actions.append(studioBtn);

    const failed = notice && notice.id === it.id
      ? Notice({ tone: 'warn', iconName: 'warning', title: 'Not added', text: notice.text, onClose: () => { notice = null; paintPanel(); } }) : null;
    body.append(...[
      h('div', { class: 'sprev-head' }, h('h2', { class: 'sprev-name', text: it.name }),
        st === 'yours' ? Badge('Yours already', 'good') : st === 'added' ? Badge('Added', 'good') : null),
      h('p', { class: 'sprev-tag', text: it.tagline || '' }),
      chipsRow, failed, credit].filter(Boolean));
    actionsHost.appendChild(actions);
  }

  // ---- grid ----------------------------------------------------------------------------------
  function paintChips() {
    clear(chips);
    for (const c of CATEGORIES) {
      const n = c === 'All' ? items.length : items.filter((i) => i.category === c).length;
      if (c !== 'All' && n === 0) continue;
      const b = h('button', { class: 'chipbtn', type: 'button', 'aria-pressed': String(filter === c) }, c, h('span', { class: 'chip-n', text: String(n) }));
      b.addEventListener('click', () => { if (filter !== c) { filter = c; paintChips(); paintGrid(); } });
      chips.appendChild(b);
    }
  }

  function thumb(it) {
    const box = h('div', { class: 'scard-thumb' });
    const placeholder = () => { clear(box); box.appendChild(h('span', { class: 'thumb-ph', html: icon(it.pip ? 'smile' : 'cube', 38, 1.4) })); };
    if (it.thumbUrl) {
      const img = h('img', { src: it.thumbUrl, alt: '', draggable: 'false' });
      img.addEventListener('error', placeholder);
      box.appendChild(img);
    } else placeholder();
    return box;
  }

  function paintGrid() {
    clear(grid);
    cards.clear();
    const shown = items.filter((i) => filter === 'All' || i.category === filter);
    for (const it of shown) {
      const st = stateOf(it);
      const label = st === 'use' ? 'In use' : st === 'yours' ? 'Yours already' : st === 'added' ? 'Added' : '';
      const card = h('button', { class: 'scard', type: 'button', 'aria-pressed': String(it.id === selectedId), dataset: { id: it.id }, title: `${it.name}. ${it.tagline || ''}` },
        h('span', { class: 'scard-top' }, thumb(it),
          label ? h('span', { class: `scard-state${st === 'use' ? ' is-use' : ''}` }, h('span', { html: icon('check', 12, 2.6) }), h('span', { text: label })) : null),
        h('div', { class: 'scard-info' },
          h('span', { class: 'scard-name', text: it.name }),
          h('span', { class: 'scard-tag', text: it.tagline || '' }),
          h('span', { class: 'scard-meta' }, h('span', { class: 'scard-cat', text: it.category }),
            it.pip ? null : Badge(shortLicense(it.license), it.creditRequired ? 'accent' : '', it.license))));
      card.addEventListener('click', () => select(it.id));
      cards.set(it.id, card);
      grid.appendChild(card);
    }
    if (!shown.length) grid.appendChild(h('p', { class: 'store-empty', text: 'Nothing in this category yet.' }));
  }

  function select(id) {
    if (selectedId === id && loadedId === id) return;
    selectedId = id;
    for (const [cid, card] of cards) card.setAttribute('aria-pressed', String(cid === id));
    paintPanel();
    showInPreview(current());
  }

  // ---- data ----------------------------------------------------------------------------------
  async function refresh({ keep = true } = {}) {
    const seq = ++listSeq;
    let res = null; let all = null;
    try { [res, all] = await Promise.all([api.store.list(), api.getAll()]); } catch (err) { api.log('error', `store list: ${err && err.message ? err.message : err}`); }
    if (disposed || seq !== listSeq) return null;
    const pipItem = { ...PIP };
    const libPip = all && Array.isArray(all.characters) ? all.characters.find((c) => c.id === 'pip') : null;
    if (libPip && libPip.thumbUrl) pipItem.thumbUrl = libPip.thumbUrl;
    items = [pipItem, ...((res && Array.isArray(res.items)) ? res.items : [])];
    activeId = (res && res.activeId) || (all && all.settings && all.settings.character && all.settings.character.activeId) || 'pip';
    if (!keep || !items.some((i) => i.id === selectedId)) selectedId = items.some((i) => i.id === activeId) ? activeId : 'pip';
    paintChips(); paintGrid(); paintPanel();
    return all;
  }

  async function add(it, useIt) {
    notice = null;
    let res = null;
    try { res = await api.store.add(it.storeId, !!useIt); } catch (err) { res = { ok: false }; api.log('error', `store add: ${err && err.message ? err.message : err}`); }
    if (disposed) return;
    if (!res || !res.ok) notice = { id: it.id, text: (res && res.message) || 'This character could not be added. Nothing else was changed.' };
    await refresh();
  }
  async function use(it) {
    try { await api.characters.setActive(it.id); } catch (err) { api.log('error', `store use: ${err && err.message ? err.message : err}`); }
    if (!disposed) await refresh();
  }
  async function remove(it) {
    try { await api.store.remove(it.storeId); } catch (err) { api.log('error', `store remove: ${err && err.message ? err.message : err}`); }
    if (!disposed) await refresh();
  }

  const offChanged = api.characters && api.characters.onChanged ? api.characters.onChanged(() => { if (!disposed && !busy) refresh(); }) : null;

  (async () => {
    const all = await refresh({ keep: false });
    if (disposed) return;
    const s = (all && all.settings) || {};
    const rm = s.behaviour ? s.behaviour.reducedMotion : 'auto';
    const reduced = rm === 'on' || (rm !== 'off' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
      pv = new PreviewStage(stageHost, { sound: s.sound || {}, reducedMotion: reduced, hint: false, fill: 0.67, ground: 0.19, log: (m) => api.log('warn', m) });
      stageHost.appendChild(acts);
      showInPreview(current());
    } catch (err) {
      api.log('error', `store preview: ${err && err.stack ? err.stack : err}`);
      stageHost.appendChild(h('div', { class: 'pv-error' }, h('span', { html: icon('warning', 18, 1.9) }), h('span', { text: '3D preview is not available on this computer. The characters still work.' })));
    }
  })();

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      listSeq += 1;
      if (offChanged) offChanged();
      if (pv) { try { pv.dispose(); } catch (err) { api.log('error', `store dispose: ${err}`); } pv = null; }
      clear(container);
    }
  };
}
