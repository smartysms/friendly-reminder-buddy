// Settings window: shell, navigation, live status card. Sections live in ./sections.
import './settings.css';
import './studio.css';
import { h, icon, toast, confirmDialog, Button, openMenu, formatCountdown, formatClock } from './ui.js';
import { createReminders } from './sections/reminders.js';
import { createWater } from './sections/water.js';
import { createPrayer } from './sections/prayer.js';
import { createStore } from './sections/store.js';
import { createCharacter } from './sections/character.js';
import { createBehaviour } from './sections/behaviour.js';
import { createProgress } from './sections/progress.js';
import { createWelcome } from './sections/welcome.js';

const api = window.buddy;
const root = document.getElementById('app');

const NAV = [
  { id: 'reminders', label: 'Reminders', icon: 'bell', create: createReminders },
  { id: 'water', label: 'Water', icon: 'water', create: createWater },
  { id: 'prayer', label: 'Prayer', icon: 'clock', create: createPrayer },
  { id: 'store', label: 'Store', icon: 'bag', create: createStore },
  { id: 'character', label: 'Character', icon: 'smile', create: createCharacter },
  { id: 'behaviour', label: 'Behaviour', icon: 'sliders', create: createBehaviour },
  { id: 'progress', label: 'Progress', icon: 'chart', create: createProgress }
];
const EXTRA_TABS = { welcome: createWelcome };
const ALIAS = { characters: 'character', behavior: 'behaviour', settings: 'behaviour', stats: 'progress', shop: 'store' };

const state = {
  settings: null, status: null, characters: [], activeId: 'pip',
  platform: 'win32', version: '', loginItem: false
};

const BRAND_MARK = `<svg class="brand-mark" width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
  <path d="M16 9.5c-.2-3 .9-4.9 3.3-5.7" fill="none" stroke="#5fae4e" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M19 3.9c2.1-1.3 4.3-.6 5.2 1-1.800 1.500-4 1.300-5.200-1z" fill="#86c96f"/>
  <rect x="3.5" y="8.5" width="25" height="20" rx="8.4" fill="#f6ecdd" stroke="rgba(58,42,52,0.22)" stroke-width="1"/>
  <rect x="7" y="12.3" width="18" height="12.2" rx="5.4" fill="#2c2028"/>
  <rect x="11" y="15.6" width="2.7" height="5.2" rx="1.35" fill="#fff3df"/>
  <rect x="18.3" y="15.6" width="2.7" height="5.2" rx="1.35" fill="#fff3df"/>
  <path d="M14.3 22.1c1 .8 2.400.8 3.400 0" fill="none" stroke="#fff3df" stroke-width="1.1" stroke-linecap="round"/>
</svg>`;

// ---- shell ----------------------------------------------------------------------------------

const els = {};
const sections = new Map();
let currentTab = null;
const mq = window.matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  const t = state.settings ? state.settings.appearance.theme : 'auto';
  return t === 'dark' || (t === 'auto' && mq.matches) ? 'dark' : 'light';
}
function applyTheme() { document.documentElement.dataset.theme = currentTheme(); }

let savedTimer = null;
function setSaveState(kind) {
  const el = els.saved;
  if (!el) return;
  clearTimeout(savedTimer);
  const map = {
    saving: ['', 'Saving'],
    saved: ['check', 'Saved'],
    error: ['warning', 'Not saved yet'],
    failed: ['warning', 'Could not save']
  };
  const [ic, text] = map[kind] || map.saved;
  el.dataset.kind = kind;
  el.innerHTML = '';
  if (ic) el.appendChild(h('span', { class: 'saved-ic', html: icon(ic, 14, 2.3) }));
  el.appendChild(h('span', { text }));
  el.classList.add('is-on');
  if (kind === 'saved') savedTimer = setTimeout(() => el.classList.remove('is-on'), 1700);
}

const ctx = {
  api, state, toast,
  brandMark: BRAND_MARK,
  confirm: confirmDialog,
  theme: currentTheme,
  saveState: setSaveState,
  go: (tab) => navigate(tab),
  /** Opens the preview and expressions studio for one character (used by the Store panel too). */
  openStudio(character) {
    if (!character || !character.id) return;
    navigate('character');
    const sec = sections.get('character');
    if (sec && sec.openStudio) sec.openStudio(character);
  },
  /** Shallow patch: every top-level key must be a complete section object. */
  async saveSettings(patch) {
    setSaveState('saving');
    try {
      const out = await api.saveSettings(patch);
      if (out && typeof out === 'object' && out.appearance) {
        const rejected = out.timingRejected;
        delete out.timingRejected;
        state.settings = out;
        applyTheme();
        notify('onSettings', out);
        if (rejected) { setSaveState('failed'); toast(Object.values(rejected)[0], 'warn'); return null; }
        setSaveState('saved');
        return out;
      }
      setSaveState('failed');
    } catch (err) {
      api.log('error', `saveSettings: ${err && err.message ? err.message : err}`);
      setSaveState('failed');
    }
    return null;
  },
  setStatus(status) {
    if (!status || typeof status !== 'object' || !Array.isArray(status.items)) return;
    state.status = status;
    paintStatus();
    notify('onStatus', status);
  },
  setCharacters(payload) {
    if (!payload) return;
    if (Array.isArray(payload.items)) state.characters = payload.items;
    if (typeof payload.activeId === 'string') state.activeId = payload.activeId;
    notify('onCharacters', state.characters);
  }
};

function notify(method, arg) {
  for (const s of sections.values()) {
    if (!s[method]) continue;
    try { s[method](arg); } catch (err) { api.log('error', `${method}: ${err && err.stack ? err.stack : err}`); }
  }
}

function buildShell() {
  els.saved = h('div', { class: 'saved', 'aria-live': 'polite' });
  els.titlebar = h('div', { class: 'titlebar' }, els.saved);

  els.nav = h('nav', { class: 'nav', 'aria-label': 'Sections' });
  for (const n of NAV) {
    const b = h('button', { class: 'nav-item', type: 'button', dataset: { tab: n.id } },
      h('span', { class: 'nav-ic', html: icon(n.icon, 19, 1.8) }), h('span', { text: n.label }));
    b.addEventListener('click', () => navigate(n.id));
    els.nav.appendChild(b);
  }

  els.status = buildStatusCard();
  els.version = h('div', { class: 'version', text: state.version ? `Version ${state.version}` : '' });
  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('span', { class: 'brand-logo', html: BRAND_MARK }), h('span', { class: 'brand-name', text: 'Reminder Buddy' })),
    els.nav, h('div', { class: 'sidebar-spacer' }), els.status, els.version);

  els.main = h('main', { class: 'main' });
  root.appendChild(h('div', { class: 'app' }, sidebar, els.main));
  root.appendChild(els.titlebar);
  document.body.classList.toggle('is-mac', state.platform === 'darwin');
}

function navigate(tab) {
  let id = ALIAS[tab] || tab;
  if (!NAV.some((n) => n.id === id) && !EXTRA_TABS[id]) id = 'reminders';
  if (id === currentTab) return;
  const prev = sections.get(currentTab);
  if (prev) { prev.el.hidden = true; if (prev.onHide) prev.onHide(); }
  currentTab = id;
  let sec = sections.get(id);
  if (!sec) {
    const create = EXTRA_TABS[id] || NAV.find((n) => n.id === id).create;
    sec = create(ctx);
    sec.el.dataset.section = id;
    sections.set(id, sec);
    els.main.appendChild(sec.el);
  }
  sec.el.hidden = false;
  sec.el.scrollTop = 0;
  if (sec.onShow) sec.onShow();
  for (const b of els.nav.children) {
    if (b.dataset.tab === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}

// ---- status card ------------------------------------------------------------------------------

const HOLD_TEXT = {
  gap: 'Coming up in a moment',
  fullscreen: 'Waiting for your fullscreen app',
  game: 'Waiting until your game is over',
  away: 'Waiting until you are back',
  hours: 'Outside your active hours',
  active: 'On screen now'
};

function buildStatusCard() {
  const s = {};
  s.kicker = h('div', { class: 'status-kicker', text: 'Next up' });
  s.icon = h('div', { class: 'status-icon' });
  s.title = h('div', { class: 'status-title' });
  s.time = h('div', { class: 'status-time' });
  s.remind = Button({ label: 'Remind me now', icon: 'play', kind: 'primary', onClick: remindNow });
  s.remind.classList.add('status-remind');
  s.pause = Button({ label: 'Pause', icon: 'pause', kind: 'quiet', small: true, onClick: onPauseClick });
  s.pause.classList.add('status-pause');
  s.pause.setAttribute('aria-haspopup', 'menu');
  s.dnd = h('button', { class: 'dnd', type: 'button', 'aria-pressed': 'false', title: 'Do Not Disturb' },
    h('span', { html: icon('moon', 15, 1.9) }), h('span', { class: 'dnd-label', text: 'Quiet' }));
  s.dnd.addEventListener('click', async () => {
    const on = s.dnd.getAttribute('aria-pressed') !== 'true';
    s.dnd.setAttribute('aria-pressed', String(on));
    try { ctx.setStatus(await api.setDnd(on)); } catch { /* the next status push corrects it */ }
    toast(on ? 'Do Not Disturb is on. No reminders until you turn it off.' : 'Do Not Disturb is off.', 'neutral');
  });
  els.s = s;
  return h('section', { class: 'status', 'aria-label': 'Status' },
    s.kicker,
    h('div', { class: 'status-row' }, s.icon, h('div', { class: 'status-text' }, s.title, s.time)),
    s.remind,
    h('div', { class: 'status-actions' }, s.pause, s.dnd));
}

async function remindNow() {
  try {
    const res = await api.testReminder(null);
    if (res && res.ok) toast('On its way. Look at the corner of your screen.', 'good');
    else if (res && res.reason === 'busy') toast('A reminder is already on screen.', 'warn');
    else toast('There is no reminder to show. Turn one on first.', 'warn');
  } catch { toast('The reminder could not be started.', 'bad'); }
}

function onPauseClick() {
  const st = state.status;
  if (st && st.paused) { setPause(null); return; }
  openMenu(els.s.pause, [
    { label: 'For 30 minutes', icon: 'clock', onSelect: () => setPause(30) },
    { label: 'For 1 hour', icon: 'clock', onSelect: () => setPause(60) },
    { label: 'Until tomorrow', icon: 'moon', onSelect: () => setPause('tomorrow') }
  ], { placement: 'top-start' });
}

async function setPause(value) {
  try {
    const st = await api.pause(value);
    ctx.setStatus(st);
    toast(value == null ? 'Reminders are back on.' : `Paused until ${formatClock((st && st.pausedUntil) || Date.now())}.`, 'neutral');
  } catch { toast('That did not work. Please try again.', 'bad'); }
}

function nextUp() {
  const st = state.status;
  if (!st) return null;
  const items = st.items.filter((i) => i.enabled && i.nextDue != null).sort((a, b) => a.nextDue - b.nextDue);
  if (!items.length) return null;
  const def = (state.settings.reminders || []).find((r) => r.id === items[0].id);
  return def ? { item: items[0], def } : null;
}

function paintStatus() {
  const s = els.s; const st = state.status;
  if (!s || !st) return;
  const now = Date.now();
  const reminders = state.settings.reminders || [];
  const active = st.activeReminderId ? reminders.find((r) => r.id === st.activeReminderId) : null;
  const next = nextUp();
  let mode = 'next';
  if (active) mode = 'active'; else if (st.paused) mode = 'paused'; else if (st.dnd) mode = 'dnd'; else if (!next) mode = 'none';
  els.status.dataset.mode = mode;

  s.dnd.setAttribute('aria-pressed', String(!!st.dnd));
  const pauseLabel = st.paused ? 'Resume' : 'Pause';
  if (s.pause.dataset.label !== pauseLabel) {
    s.pause.dataset.label = pauseLabel;
    s.pause.setLabel(pauseLabel);
    s.pause.querySelector('.sbtn-ic').innerHTML = icon(st.paused ? 'play' : 'pause', 15, 1.9);
  }

  let ic; let title; let time; let kicker = 'Next up'; let counting = false;
  if (mode === 'active') { kicker = 'On screen now'; ic = active.icon; title = active.title; time = 'Waiting for your answer'; }
  else if (mode === 'paused') { kicker = 'Paused'; ic = 'pause'; title = 'Taking a break'; time = `Back at ${formatClock(st.pausedUntil)}`; }
  else if (mode === 'dnd') { kicker = 'Do Not Disturb'; ic = 'moon'; title = 'Reminders are quiet'; time = 'Until you turn it off'; }
  else if (mode === 'none') { ic = 'bellOff'; title = 'Nothing scheduled'; time = 'All reminders are off'; }
  else {
    const left = next.item.nextDue - now;
    ic = next.def.icon; title = next.def.title;
    counting = left > 0;
    time = counting ? `in ${formatCountdown(left)}` : (HOLD_TEXT[st.hold] || 'Any moment now');
  }
  s.kicker.textContent = kicker;
  if (s.icon.dataset.ic !== ic) { s.icon.dataset.ic = ic; s.icon.innerHTML = icon(ic, 19, 1.8); }
  s.title.textContent = title;
  s.time.textContent = time;
  s.time.classList.toggle('is-count', counting);
}

// ---- boot -------------------------------------------------------------------------------------

async function boot() {
  const all = await api.getAll();
  if (!all || !all.settings) throw new Error('settings are not available');
  Object.assign(state, {
    settings: all.settings, status: all.status, characters: all.characters || [],
    activeId: all.settings.character.activeId, platform: all.platform, version: all.version, loginItem: !!all.loginItem
  });
  applyTheme();
  mq.addEventListener('change', () => { applyTheme(); notify('onTheme', currentTheme()); });
  buildShell();
  paintStatus();

  api.onStatus((st) => ctx.setStatus(st));
  api.onNavigate((p) => { if (p && p.tab) navigate(p.tab); });
  api.characters.onChanged((p) => ctx.setCharacters(p));

  const tab = new URLSearchParams(location.search).get('tab');
  navigate(tab || 'reminders');

  setInterval(() => {
    paintStatus();
    const sec = sections.get(currentTab);
    if (sec && sec.tick) sec.tick(Date.now());
  }, 1000);
  setInterval(async () => { try { ctx.setStatus(await api.getStatus()); } catch { /* keep the last one */ } }, 20000);

  // A dropped file must never navigate the window away.
  for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());

  for (const n of (state.status && state.status.notices) || []) toast(n, 'warn');
  requestAnimationFrame(() => document.body.classList.add('is-ready'));
}

boot().catch((err) => {
  api.log('error', `settings boot: ${err && err.stack ? err.stack : err}`);
  document.documentElement.dataset.theme = mq.matches ? 'dark' : 'light';
  root.appendChild(h('div', { class: 'fatal' },
    h('h1', { text: 'Settings could not be opened' }),
    h('p', { text: 'Close this window and open it again from the tray icon. Your reminders keep running.' })));
  document.body.classList.add('is-ready');
});
