// Store: a full-height host for the store panel (./store.js, written by the model-character side).
import { h, icon, clear } from '../ui.js';

export function createStore(ctx) {
  const { api } = ctx;
  let panel = null;
  let token = 0;
  const host = h('div', { class: 'panel-host store-host' });
  const el = h('section', { class: 'section section-panel' },
    h('header', { class: 'section-head' },
      h('div', null,
        h('h1', { class: 'section-title', text: 'Store' }),
        h('p', { class: 'section-sub', text: 'Pick up new characters for your buddy.' }))),
    host);

  async function mount() {
    if (panel) return;
    const mine = ++token;
    clear(host);
    try {
      const mod = await import('../store.js');
      if (mine !== token) return;
      panel = mod.mountStore(host, { api, theme: ctx.theme(), openStudio: (character) => ctx.openStudio(character) });
    } catch (err) {
      api.log('error', `store panel: ${err && err.stack ? err.stack : err}`);
      clear(host);
      host.appendChild(h('div', { class: 'banner banner-bad' }, h('span', { class: 'banner-ic', html: icon('warning', 19, 1.9) }),
        h('div', { class: 'banner-body' }, h('strong', { text: 'The store could not be opened' }),
          h('p', { text: 'Your characters and reminders are fine. Close this window and try again.' }))));
    }
  }

  function unmount() {
    token += 1;
    const p = panel;
    panel = null;
    if (p) { try { p.dispose(); } catch (err) { api.log('error', `store dispose: ${err}`); } }
    clear(host);
  }

  return { el, onShow: mount, onHide: unmount };
}
