// Character library: pick who visits, add your own model, open the preview and expressions studio.
import { h, icon, clear, Button, openMenu } from '../ui.js';

const FORMAT_LABEL = { 'built-in': 'Original', vrm: 'VRM', glb: 'GLB', gltf: 'GLTF', fbx: 'FBX' };
const GENERIC_IMPORT_ERROR = 'Something went wrong while adding this model. Nothing was added and nothing else changed.';

/** Keeps anything that looks like a stack trace or a file-system dump away from the user. */
function friendly(message) {
  const t = String(message || '').trim();
  if (!t || t.length > 400 || /\n\s+at\s|^\w*Error:|node_modules|\\Users\\|file:\/\//.test(t)) return GENERIC_IMPORT_ERROR;
  return t;
}

export function createCharacter(ctx) {
  const { api, state } = ctx;
  let busy = false;
  let banner = null;          // { tone, title, text, list? }
  let editor = null;
  let studio = null;          // character shown in the preview and expressions studio
  let renamingId = null;
  let dragDepth = 0;

  const bannerHost = h('div', { class: 'banner-host' });
  const grid = h('div', { class: 'cgrid' });
  const dropVeil = h('div', { class: 'dropveil', hidden: true },
    h('div', { class: 'dropveil-card' }, h('span', { html: icon('upload', 28, 1.7) }),
      h('strong', { text: 'Drop to add this character' }), h('span', { text: 'It is checked first, then added to your library.' })));

  const gridView = h('div', { class: 'cview' },
    h('header', { class: 'section-head' },
      h('div', null,
        h('h1', { class: 'section-title', text: 'Character' }),
        h('p', { class: 'section-sub', text: 'Choose who visits you. Find more in the Store, or bring your own 3D model.' }))),
    bannerHost, grid,
    h('p', { class: 'safe-note' }, h('span', { html: icon('shield', 16, 1.8) }),
      h('span', { text: 'Models are checked before they are used and never load anything from the internet. Supported: .glb, .gltf, .vrm and .fbx.' })));

  const mapTitle = h('h1', { class: 'section-title map-title' });
  const mapSub = h('p', { class: 'section-sub', text: 'Preview every mood and fine-tune the expressions.' });
  const mapHost = h('div', { class: 'panel-host map-host' });
  const backBtn = Button({ icon: 'arrowLeft', kind: 'quiet', title: 'Back to characters', onClick: () => closeStudio(false) });
  backBtn.setAttribute('aria-label', 'Back to characters');
  const mapView = h('div', { class: 'cview mapview', hidden: true },
    h('header', { class: 'section-head map-head' }, backBtn, h('div', { class: 'map-headtext' }, mapTitle, mapSub)),
    mapHost);

  const el = h('section', { class: 'section section-character' }, gridView, mapView, dropVeil);

  // ---- banners ----
  function paintBanner() {
    clear(bannerHost);
    const items = [];
    const ce = state.status && state.status.characterError;
    if (ce && ce.message) {
      const who = state.characters.find((c) => c.id === ce.id);
      items.push({ tone: 'warn', title: `${who ? who.name : 'That character'} could not be shown, so Pip stepped in`, text: friendly(ce.message) });
    }
    if (banner) items.push({ ...banner, closable: true });
    for (const b of items) {
      const node = h('div', { class: `banner banner-${b.tone}`, role: b.tone === 'bad' ? 'alert' : 'status' },
        h('span', { class: 'banner-ic', html: icon(b.tone === 'good' ? 'check' : b.tone === 'info' ? 'info' : 'warning', 19, 1.9) }),
        h('div', { class: 'banner-body' }, h('strong', { text: b.title }), b.text ? h('p', { text: b.text }) : null,
          b.list && b.list.length ? h('ul', null, b.list.map((t) => h('li', { text: t }))) : null));
      if (b.closable) {
        const x = h('button', { class: 'banner-x', type: 'button', 'aria-label': 'Dismiss', html: icon('x', 15, 2.1) });
        x.addEventListener('click', () => { banner = null; paintBanner(); });
        node.appendChild(x);
      }
      bannerHost.appendChild(node);
    }
  }

  // ---- cards ----
  function thumb(c) {
    const box = h('button', { class: 'ccard-thumb', type: 'button', tabIndex: -1, 'aria-hidden': 'true', title: 'Preview and expressions' });
    box.addEventListener('click', () => openStudio(c));
    const placeholder = () => {
      clear(box);
      box.classList.add('is-empty');
      box.appendChild(c.kind === 'pip'
        ? h('span', { class: 'thumb-mark', html: ctx.brandMark })
        : h('span', { class: 'thumb-ph', html: icon('cube', 40, 1.3) }));
    };
    if (c.thumbUrl) {
      const img = h('img', { alt: '', draggable: 'false' });
      img.addEventListener('error', placeholder, { once: true });
      img.src = c.thumbUrl;
      box.appendChild(img);
    } else placeholder();
    return box;
  }

  function noteFor(c) {
    if (c.note) return c.note;
    const labels = c.summary && Array.isArray(c.summary.labels) ? c.summary.labels.filter((t) => typeof t === 'string') : [];
    if (labels.length) return labels.slice(0, 2).join('. ');
    return 'Your own model.';
  }

  function card(c) {
    const active = c.id === state.activeId;
    const nameEl = h('span', { class: 'ccard-name', text: c.name, title: c.name });
    const nameRow = h('div', { class: 'ccard-namerow' }, nameEl,
      h('span', { class: 'badge', text: FORMAT_LABEL[c.format] || String(c.format || '').toUpperCase() }));
    const actions = h('div', { class: 'ccard-actions' });

    if (active) actions.appendChild(h('span', { class: 'inuse' }, h('span', { html: icon('check', 14, 2.6) }), h('span', { text: 'In use' })));
    else actions.appendChild(Button({ label: 'Use', kind: 'soft', small: true, onClick: () => use(c) }));
    if (!c.builtin) {
      const more = h('button', { class: 'iconbtn', type: 'button', 'aria-label': `More for ${c.name}`, 'aria-haspopup': 'menu', html: icon('dots', 18, 2.6) });
      more.addEventListener('click', () => openMenu(more, [
        { label: 'Rename', icon: 'pencil', onSelect: () => { renamingId = c.id; render(); } },
        { label: 'Remove', icon: 'trash', danger: true, onSelect: () => remove(c) }
      ]));
      actions.appendChild(more);
    }
    const studioBtn = Button({ label: 'Preview and expressions', icon: 'wand', kind: 'quiet', small: true, onClick: () => openStudio(c) });
    studioBtn.classList.add('ccard-studio');

    if (renamingId === c.id) {
      const input = h('input', { class: 'field field-small', type: 'text', maxlength: 40, value: c.name, 'aria-label': 'Character name' });
      let done = false;
      const finish = async (commit) => {
        if (done) return; done = true;
        renamingId = null;
        const name = input.value.trim();
        if (commit && name && name !== c.name) {
          try { await api.characters.rename(c.id, name); c.name = name; } catch { ctx.toast('The name could not be changed.', 'bad'); }
        }
        await refresh();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
      input.addEventListener('blur', () => finish(true));
      nameRow.replaceChild(input, nameEl);
      requestAnimationFrame(() => { input.focus(); input.select(); });
    }

    return h('article', { class: `ccard${active ? ' is-active' : ''}`, dataset: { id: c.id } },
      thumb(c),
      h('div', { class: 'ccard-info' }, nameRow, h('p', { class: 'ccard-note', text: noteFor(c) }), actions, studioBtn));
  }

  function storeTile() {
    const onlyPip = state.characters.length <= 1;
    const tile = h('button', { class: 'ccard sidetile storetile', type: 'button' },
      h('span', { class: 'sidetile-ic', html: icon('bag', 24, 1.8) }),
      h('strong', { text: onlyPip ? 'Pip is the only one here' : 'Looking for more?' }),
      h('span', { text: 'The Store has more characters ready to move in.' }),
      h('span', { class: 'sidetile-go' }, h('span', { text: 'Open the Store' }), h('span', { html: icon('chevronRight', 15, 2.2) })));
    tile.addEventListener('click', () => ctx.go('store'));
    return tile;
  }

  function addTile() {
    if (busy) {
      return h('div', { class: 'ccard sidetile is-busy', role: 'status' },
        h('div', { class: 'spinner' }),
        h('strong', { text: 'Checking the model' }),
        h('span', { text: 'A test load makes sure it is safe to use. Big files can take up to half a minute.' }),
        h('div', { class: 'bar' }, h('div', { class: 'bar-fill' })));
    }
    const tile = h('button', { class: 'ccard sidetile addtile', type: 'button' },
      h('span', { class: 'sidetile-ic', html: icon('plus', 24, 1.9) }),
      h('strong', { text: 'Add your own' }),
      h('span', { text: 'Choose a file or drop it here' }),
      h('span', { class: 'formats' }, ['.glb', '.gltf', '.vrm', '.fbx'].map((f) => h('span', { class: 'format', text: f }))));
    tile.addEventListener('click', pick);
    return tile;
  }

  function render() {
    paintBanner();
    clear(grid);
    for (const c of state.characters) grid.appendChild(card(c));
    grid.appendChild(storeTile());
    grid.appendChild(addTile());
  }

  async function refresh() {
    try { ctx.setCharacters(await api.characters.list()); } catch { render(); }
  }

  // ---- actions ----
  async function use(c) {
    try {
      const ok = await api.characters.setActive(c.id);
      if (ok) {
        state.activeId = c.id;
        state.settings.character.activeId = c.id;
        ctx.saveState('saved');
        ctx.toast(`${c.name} will visit you from now on.`, 'good');
      } else ctx.toast('That character is not available any more.', 'warn');
    } catch { ctx.toast('That did not work. Please try again.', 'bad'); }
    render();
  }

  async function remove(c) {
    const ok = await ctx.confirm({ title: `Remove ${c.name}?`, text: 'The copy inside the app and its expression settings are deleted. Your original file is not touched.',
      confirmLabel: 'Remove', danger: true, iconName: 'trash' });
    if (!ok) return;
    try { await api.characters.remove(c.id); } catch { ctx.toast('It could not be removed.', 'bad'); }
    await refresh();
    try { ctx.setStatus(await api.getStatus()); } catch { /* keep the last one */ }
  }

  async function runImport(start) {
    if (busy) return;
    busy = true; banner = null; render();
    let res = null;
    try { res = await start(); } catch (err) {
      api.log('error', `import: ${err && err.message ? err.message : err}`);
      res = { ok: false, message: GENERIC_IMPORT_ERROR };
    }
    busy = false;
    if (res && res.ok) {
      const name = res.character && res.character.name ? res.character.name : 'Your character';
      const notes = Array.isArray(res.warnings) ? res.warnings.filter((t) => typeof t === 'string').slice(0, 4) : [];
      banner = notes.length
        ? { tone: 'info', title: `${name} was added, with a few notes`, list: notes }
        : { tone: 'good', title: `${name} was added`, text: 'Press Use to make it your buddy, or open Preview and expressions to fine-tune its moods.' };
    } else if (res && res.cancelled) {
      banner = null;
    } else {
      banner = { tone: 'bad', title: 'That model was not added', text: friendly(res && res.message) };
    }
    await refresh();
    render();
    if (banner) bannerHost.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function pick() { runImport(() => api.characters.pick()); }

  function importDropped(file) {
    const p = file ? api.pathForFile(file) : '';
    if (!p) {
      banner = { tone: 'bad', title: 'That model was not added', text: 'Only files saved on this computer can be added. Drag the model file itself, not a link or a picture of it.' };
      render();
      return;
    }
    runImport(() => api.characters.importPath(p));
  }

  // ---- drag and drop ----
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  el.addEventListener('dragenter', (e) => { if (!hasFiles(e) || studio) return; e.preventDefault(); dragDepth += 1; dropVeil.hidden = false; });
  el.addEventListener('dragover', (e) => { if (!hasFiles(e) || studio) return; e.preventDefault(); e.dataTransfer.dropEffect = busy ? 'none' : 'copy'; });
  el.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropVeil.hidden = true; });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0; dropVeil.hidden = true;
    if (studio || busy || !hasFiles(e)) return;
    const files = [...e.dataTransfer.files];
    if (files.length > 1) ctx.toast('One model at a time, please. The first one is being added.', 'neutral');
    importDropped(files[0]);
  });

  // Test hook: lets an automated check run the same import path a drop uses. It can do nothing the page could not already do.
  el.addEventListener('rb-test-import', (e) => { if (typeof e.detail === 'string') runImport(() => api.characters.importPath(e.detail)); });

  // ---- preview and expressions studio (./mapping.js, written by the model-character side) ----
  async function openStudio(c) {
    if (!c || !c.id) return;
    if (studio) closeStudio(false, true);
    studio = c;
    mapTitle.textContent = c.name || 'Character';
    clear(mapHost);
    gridView.hidden = true; mapView.hidden = false;
    el.classList.add('is-mapping');
    el.scrollTop = 0;
    try {
      const mod = await import('../mapping.js');
      if (studio !== c) return;
      editor = mod.mountMappingEditor(mapHost, { character: c, api, theme: ctx.theme(), onClose: () => closeStudio(true) });
    } catch (err) {
      api.log('error', `studio: ${err && err.stack ? err.stack : err}`);
      clear(mapHost);
      mapHost.appendChild(h('div', { class: 'banner banner-bad' }, h('span', { class: 'banner-ic', html: icon('warning', 19, 1.9) }),
        h('div', { class: 'banner-body' }, h('strong', { text: 'The preview could not be opened' }),
          h('p', { text: 'The character itself still works. Go back and try again.' }))));
    }
  }

  function closeStudio(fromEditor, keepView = false) {
    if (!studio) return;
    const ed = editor;
    editor = null; studio = null;
    if (ed && !fromEditor) { try { ed.dispose(); } catch (err) { api.log('error', `studio dispose: ${err}`); } }
    clear(mapHost);
    if (keepView) return;
    mapView.hidden = true; gridView.hidden = false;
    el.classList.remove('is-mapping');
    refresh();
  }

  render();

  return {
    el,
    onShow() { refresh(); },
    onHide() { closeStudio(false); },
    onCharacters() { if (!renamingId) render(); },
    onStatus() { paintBanner(); },
    /** Called by the shell (and through it by the Store panel). Accepts a list item or anything with an id. */
    openStudio(c) { openStudio(state.characters.find((x) => x.id === c.id) || c); }
  };
}
