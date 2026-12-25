// Small DOM toolkit for the settings window: element builder and hand-styled controls.
// User-provided text always goes through textContent; `html` is used only for our own SVG strings.
import { icon as baseIcon } from '../common/icons.js';

const EXTRA = {
  minus: '<path d="M5.5 12h13"/>',
  bellOff: '<path d="M6 16.500V11a6 6 0 0 1 9.300-5M18 11v5.500l1.500 2h-15"/><path d="M10 20.400a2.200 2.200 0 0 0 4 0"/><path d="M4 4l16 16"/>',
  undo: '<path d="M8.500 5.500L4.500 9.500l4 4"/><path d="M4.500 9.500h9.200a5.300 5.300 0 0 1 0 10.600H9"/>',
  spark2: '<path d="M12 4v3M12 17v3M4 12h3M17 12h3M6.300 6.300l2.100 2.100M15.600 15.600l2.100 2.100M6.300 17.700l2.100-2.100M15.600 8.400l2.100-2.100"/>'
};

export function icon(name, size = 20, stroke = 1.75) {
  if (EXTRA[name]) {
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EXTRA[name]}</svg>`;
  }
  return baseIcon(name, size, stroke);
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'tabIndex') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  add(el, children);
  return el;
}

function add(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); };

export function debounce(fn, ms) {
  let t = null;
  const run = (...args) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
  run.flush = (...args) => { if (t) { clearTimeout(t); t = null; fn(...args); } };
  run.cancel = () => { clearTimeout(t); t = null; };
  return run;
}

// ---- controls -------------------------------------------------------------------------------

export function Switch({ checked = false, label, onChange, disabled = false }) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(!!checked),
    'aria-label': label || null, disabled }, h('span', { class: 'switch-knob' }));
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next));
    if (onChange) onChange(next);
  });
  el.set = (v) => el.setAttribute('aria-checked', String(!!v));
  return el;
}

/** options: [{ value, label, icon? }] */
export function Segmented({ value, options, onChange, label, compact = false }) {
  const el = h('div', { class: `seg${compact ? ' seg-compact' : ''}`, role: 'radiogroup', 'aria-label': label || null });
  const buttons = options.map((o) => {
    const b = h('button', { class: 'seg-item', type: 'button', role: 'radio', dataset: { value: String(o.value) } },
      o.icon ? h('span', { class: 'seg-ic', html: icon(o.icon, 16, 1.9) }) : null, h('span', { text: o.label }));
    b.addEventListener('click', () => choose(o.value, true));
    b.addEventListener('keydown', (e) => {
      const i = options.findIndex((x) => String(x.value) === b.dataset.value);
      let j = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % options.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + options.length) % options.length;
      if (j >= 0) { e.preventDefault(); choose(options[j].value, true); buttons[j].focus(); }
    });
    el.appendChild(b);
    return b;
  });
  let current = value;
  function paint() {
    buttons.forEach((b, i) => {
      const on = String(options[i].value) === String(current);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function choose(v, emit) {
    if (String(v) === String(current)) return;
    current = v; paint();
    if (emit && onChange) onChange(v);
  }
  el.set = (v) => { current = v; paint(); };
  paint();
  return el;
}

export function Stepper({ value, min = 0, max = 999, step = 1, unit = '', label, onChange, onInvalid, width }) {
  const input = h('input', { class: 'stepper-input', type: 'text', inputmode: 'numeric', value: String(value),
    'aria-label': label || null, style: width ? `width:${width}px` : null });
  const clampV = (v) => Math.min(max, Math.max(min, Math.round(v)));
  let current = clampV(Number(value) || 0);
  const commit = (v, emit = true) => {
    const next = clampV(Number.isFinite(v) ? v : current);
    const changed = next !== current;
    current = next;
    input.value = String(next);
    el.classList.remove('is-invalid');
    if (onInvalid) onInvalid(false);
    if (changed && emit && onChange) onChange(next);
  };
  const dec = h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'Less', tabIndex: -1, html: icon('minus', 15, 2.1) });
  const inc = h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'More', tabIndex: -1, html: icon('plus', 15, 2.1) });
  dec.addEventListener('click', () => commit(current - step));
  inc.addEventListener('click', () => commit(current + step));
  input.addEventListener('input', () => {
    const t = input.value.trim();
    const ok = /^\d{1,5}$/.test(t) && Number(t) >= min && Number(t) <= max;
    el.classList.toggle('is-invalid', !ok);
    if (onInvalid) onInvalid(!ok);
    if (ok) { const n = Number(t); if (n !== current) { current = n; if (onChange) onChange(n); } }
  });
  input.addEventListener('blur', () => commit(Number(input.value.trim())));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); commit(current + step); }
    if (e.key === 'ArrowDown') { e.preventDefault(); commit(current - step); }
    if (e.key === 'Enter') input.blur();
  });
  const el = h('div', { class: 'stepper' }, dec, input, unit ? h('span', { class: 'stepper-unit', text: unit }) : null, inc);
  el.set = (v) => commit(Number(v), false);
  el.input = input;
  return el;
}

export function Slider({ value, min = 0, max = 100, step = 1, label, onInput, onChange }) {
  const input = h('input', { class: 'slider', type: 'range', min, max, step, value: String(value), 'aria-label': label || null });
  const paint = () => input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
  input.addEventListener('input', () => { paint(); if (onInput) onInput(Number(input.value)); });
  input.addEventListener('change', () => { if (onChange) onChange(Number(input.value)); });
  input.set = (v) => { input.value = String(v); paint(); };
  paint();
  return input;
}

/** 24-hour time entry (HH:MM) that looks the same on every system locale. `el.value` reads and writes "HH:MM". */
export function TimeField({ value, label, onChange }) {
  const pad2 = (n) => String(n).padStart(2, '0');
  const parse = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? [Number(m[1]), Number(m[2])] : null; };
  let [hh, mm] = parse(value) || [12, 0];
  let last = `${pad2(hh)}:${pad2(mm)}`;
  const name = label || 'Time';
  const hEl = h('input', { class: 'tf-part', type: 'text', inputmode: 'numeric', maxlength: 2, 'aria-label': `${name}, hours` });
  const mEl = h('input', { class: 'tf-part', type: 'text', inputmode: 'numeric', maxlength: 2, 'aria-label': `${name}, minutes` });
  const el = h('div', { class: 'timefield', role: 'group', 'aria-label': name }, hEl, h('span', { class: 'tf-colon', text: ':' }), mEl);
  const paint = () => { hEl.value = pad2(hh); mEl.value = pad2(mm); };
  const emit = () => { const v = `${pad2(hh)}:${pad2(mm)}`; if (v !== last) { last = v; if (onChange) onChange(v); } };
  const bind = (input, get, set, max, next, prev) => {
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      const t = input.value.replace(/\D/g, '').slice(0, 2);
      input.value = t;
      if (t === '') return;
      set(Math.min(max, Number(t)));
      if (t.length === 2 || Number(t) * 10 > max) { paint(); if (next) next.focus(); else input.select(); emit(); }
    });
    input.addEventListener('blur', () => { paint(); emit(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') { e.preventDefault(); set((get() + 1) % (max + 1)); paint(); input.select(); emit(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); set((get() + max) % (max + 1)); paint(); input.select(); emit(); }
      else if ((e.key === 'ArrowRight' || e.key === ':') && next) { e.preventDefault(); next.focus(); }
      else if (e.key === 'ArrowLeft' && prev) { e.preventDefault(); prev.focus(); }
      else if (e.key === 'Backspace' && prev && input.value === '') { e.preventDefault(); prev.focus(); }
    });
  };
  bind(hEl, () => hh, (v) => { hh = v; }, 23, mEl, null);
  bind(mEl, () => mm, (v) => { mm = v; }, 59, null, hEl);
  Object.defineProperty(el, 'value', {
    get: () => `${pad2(hh)}:${pad2(mm)}`,
    set: (v) => { const p = parse(v); if (p) { [hh, mm] = p; last = `${pad2(hh)}:${pad2(mm)}`; paint(); } }
  });
  paint();
  return el;
}

export function Button({ label, icon: ic, kind = 'soft', onClick, title, small = false, type = 'button' }) {
  const el = h('button', { class: `sbtn sbtn-${kind}${small ? ' sbtn-small' : ''}`, type, title: title || null },
    ic ? h('span', { class: 'sbtn-ic', html: icon(ic, small ? 15 : 17, 1.9) }) : null,
    label ? h('span', { class: 'sbtn-label', text: label }) : null);
  if (!label) el.classList.add('sbtn-icon');
  if (onClick) el.addEventListener('click', onClick);
  el.setLabel = (t) => { const s = el.querySelector('.sbtn-label'); if (s) s.textContent = t; };
  return el;
}

// ---- dialogs and toasts -----------------------------------------------------------------------

let dialogOpen = false;
export function confirmDialog({ title, text, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, iconName = 'warning' }) {
  if (dialogOpen) return Promise.resolve(false);
  dialogOpen = true;
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const cancel = Button({ label: cancelLabel, kind: 'quiet' });
    const ok = Button({ label: confirmLabel, kind: danger ? 'danger' : 'primary' });
    const card = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: `dialog-icon${danger ? ' is-danger' : ''}`, html: icon(iconName, 22, 1.9) }),
      h('h2', { class: 'dialog-title', text: title }),
      h('p', { class: 'dialog-text', text }),
      h('div', { class: 'dialog-actions' }, cancel, ok));
    const scrim = h('div', { class: 'scrim' }, card);
    const close = (result) => {
      document.removeEventListener('keydown', onKey, true);
      scrim.classList.add('is-closing');
      setTimeout(() => scrim.remove(), 160);
      dialogOpen = false;
      if (prev && prev.focus) prev.focus();
      resolve(result);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === ok ? cancel : ok).focus();
      }
    };
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(false); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(scrim);
    (danger ? cancel : ok).focus();
  });
}

let toastHost = null;
export function toast(text, tone = 'neutral') {
  if (!toastHost) { toastHost = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(toastHost); }
  const ic = tone === 'good' ? 'check' : tone === 'warn' ? 'info' : tone === 'bad' ? 'warning' : 'info';
  const el = h('div', { class: `toast toast-${tone}` }, h('span', { class: 'toast-ic', html: icon(ic, 16, 2) }), h('span', { text }));
  toastHost.appendChild(el);
  setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, 2600);
}

/** Popover menu anchored to a button. items: [{ label, icon?, onSelect, danger? }] */
export function openMenu(anchor, items, { placement = 'bottom-end' } = {}) {
  closeMenus();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    const b = h('button', { class: `menu-item${it.danger ? ' is-danger' : ''}`, type: 'button', role: 'menuitem' },
      it.icon ? h('span', { class: 'menu-ic', html: icon(it.icon, 16, 1.9) }) : null, h('span', { text: it.label }));
    b.addEventListener('click', () => { closeMenus(); it.onSelect(); });
    menu.appendChild(b);
  }
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth; const mh = menu.offsetHeight;
  let x = placement.endsWith('end') ? r.right - mw : r.left;
  let y = placement.startsWith('top') ? r.top - mh - 6 : r.bottom + 6;
  x = Math.max(8, Math.min(window.innerWidth - mw - 8, x));
  if (y + mh > window.innerHeight - 8) y = r.top - mh - 6;
  if (y < 8) y = 8;
  menu.style.left = `${Math.round(x)}px`;
  menu.style.top = `${Math.round(y)}px`;
  menu.dataset.placement = placement.startsWith('top') ? 'top' : 'bottom';
  anchor.setAttribute('aria-expanded', 'true');
  const first = menu.querySelector('button');
  if (first) first.focus();
  const onDown = (e) => { if (!menu.contains(e.target)) closeMenus(); };
  const onKey = (e) => {
    const list = [...menu.querySelectorAll('button')];
    const i = list.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenus(); anchor.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
    if (e.key === 'Tab') closeMenus();
  };
  setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeMenus);
  activeMenu = { menu, anchor, off: () => {
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', closeMenus);
  } };
}
let activeMenu = null;
export function closeMenus() {
  if (!activeMenu) return;
  const { menu, anchor, off } = activeMenu;
  activeMenu = null;
  off();
  menu.remove();
  anchor.removeAttribute('aria-expanded');
}

// ---- formatting -------------------------------------------------------------------------------

export function formatCountdown(ms) {
  if (ms <= 0) return 'now';
  const s = Math.ceil(ms / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const hh = Math.floor(s / 3600); const mm = Math.round((s % 3600) / 60);
  if (hh >= 24) { const d = Math.floor(hh / 24); return `${d} d ${hh % 24} h`; }
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export function formatIn(ms) {
  if (ms <= 0) return 'due now';
  const m = Math.ceil(ms / 60000);
  if (m < 60) return `in ${m} min`;
  const hh = Math.floor(m / 60); const mm = m % 60;
  if (hh >= 24) return `in ${Math.floor(hh / 24)} d ${hh % 24} h`;
  return mm ? `in ${hh} h ${mm} min` : `in ${hh} h`;
}

export function formatClock(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
