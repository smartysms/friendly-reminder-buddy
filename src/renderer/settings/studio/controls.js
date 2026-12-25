// Small controls shared by the store, the character studio and the reminder editor.
import { h, icon } from '../ui.js';
import { ICON_NAMES } from '../../common/icons.js';

/**
 * A native dropdown in the settings look. options: [{ value, label, group? }]
 * `el.value` reads the choice, `el.set(v)` changes it without calling onChange.
 */
export function Select({ value, options, onChange, label, small = false, id }) {
  const input = h('select', { class: `sel-input${small ? ' sel-small' : ''}`, 'aria-label': label || null, id: id || null });
  const fill = (opts) => {
    input.textContent = '';
    let group = null; let groupEl = null;
    for (const o of opts) {
      const opt = h('option', { value: String(o.value), text: o.label });
      if (o.group) {
        if (o.group !== group) { group = o.group; groupEl = h('optgroup', { label: o.group }); input.appendChild(groupEl); }
        groupEl.appendChild(opt);
      } else { group = null; input.appendChild(opt); }
    }
  };
  fill(options);
  input.value = String(value);
  input.addEventListener('change', () => { if (onChange) onChange(input.value); });
  const el = h('span', { class: `sel${small ? ' sel-s' : ''}` }, input, h('span', { class: 'sel-chev', html: icon('chevronDown', small ? 14 : 16, 2) }));
  el.input = input;
  el.set = (v) => { input.value = String(v); };
  el.setOptions = (opts, v) => { fill(opts); input.value = String(v); };
  Object.defineProperty(el, 'value', { get: () => input.value });
  return el;
}

/** The six-step anger meter. `el.set(level)` paints it. */
export function Meter({ steps = 6, level = 0 } = {}) {
  const el = h('span', { class: 'meter', role: 'img' }, Array.from({ length: steps }, () => h('i')));
  el.set = (v, cap = steps) => {
    el.dataset.level = String(v);
    [...el.children].forEach((b, i) => { b.classList.toggle('on', i < v); b.classList.toggle('capped', i >= cap); });
  };
  el.set(level);
  return el;
}

const ICON_FALLBACK = { tooth: 'smile', bottle: 'sparkle', posture: 'stretch', hands: 'water' };
/** An icon name the app can draw for an activity or reminder icon. */
export function drawable(name) {
  if (ICON_NAMES.includes(name)) return name;
  return ICON_NAMES.includes(ICON_FALLBACK[name]) ? ICON_FALLBACK[name] : 'bell';
}

export function Badge(text, kind = '', title = '') {
  return h('span', { class: `sbadge${kind ? ` sbadge-${kind}` : ''}`, text, title: title || null });
}

/** A calm inline message: tone 'warn' | 'bad' | 'good' | ''. */
export function Notice({ tone = '', title, text, iconName = 'info', onClose } = {}) {
  const x = onClose ? h('button', { class: 'banner-x', type: 'button', 'aria-label': 'Dismiss', html: icon('x', 15, 2.1), onClick: onClose }) : null;
  return h('div', { class: `banner${tone ? ` banner-${tone}` : ''} snotice`, role: 'status' },
    h('span', { class: 'banner-ic', html: icon(iconName, 18, 1.9) }),
    h('div', { class: 'banner-body' }, title ? h('strong', { text: title }) : null, text ? h('p', { text }) : null), x);
}

export function formatBytes(n) {
  const mb = (Number(n) || 0) / (1024 * 1024);
  return mb >= 10 ? `${Math.round(mb)} MB` : mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round((Number(n) || 0) / 1024))} KB`;
}
