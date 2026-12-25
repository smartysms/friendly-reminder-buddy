// Behaviour: where the buddy appears, sound, motion, timing, game mode, rest breaks, start-up.
import { Sound } from '../../overlay/audio.js';
import { ACTIVITIES } from '../../../shared/activities.js';
import { ANGER_NAMES } from '../../../shared/copy.js';
import { Select } from '../studio/controls.js';
import { h, icon, clear, Switch, Segmented, Stepper, Slider, TimeField, Button, debounce } from '../ui.js';
import { parseHotkey, sanitizeAppName, DEFAULT_HOTKEYS, MAX_GAME_APPS, TIMING_LIMITS, checkTiming } from '../../../shared/defaults.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

// Used until the main process knows these sections (and as a base for partly filled ones).
const GAME_DEFAULTS = {
  mode: 'small', corner: 'bottom-right', chime: true, retryMin: 10, apps: [],
  hotkeys: { ...DEFAULT_HOTKEYS }
};
const REST_DEFAULTS = { blackout: true, tips: true };
const MODE_HINT = {
  small: 'A small card slides into a corner. It never takes the keyboard or mouse away from the game.',
  sound: 'Nothing is shown. You hear a soft chime and the reminder waits until you leave the game.',
  wait: 'Nothing is shown. The reminder waits until you leave the game.'
};
const CORNERS = [
  { value: 'top-left', label: 'Top left' }, { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }
];
const HOTKEYS = [{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'Not now' }, { key: 'snooze', label: 'Snooze' }];

function mergeGame(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    mode: ['small', 'sound', 'wait'].includes(g.mode) ? g.mode : GAME_DEFAULTS.mode,
    corner: CORNERS.some((c) => c.value === g.corner) ? g.corner : GAME_DEFAULTS.corner,
    chime: typeof g.chime === 'boolean' ? g.chime : GAME_DEFAULTS.chime,
    retryMin: Number.isFinite(Number(g.retryMin)) && Number(g.retryMin) > 0 ? Number(g.retryMin) : GAME_DEFAULTS.retryMin,
    apps: Array.isArray(g.apps) ? g.apps.filter((a) => typeof a === 'string' && a.trim()).slice(0, MAX_GAME_APPS) : [],
    hotkeys: { ...GAME_DEFAULTS.hotkeys, ...(g.hotkeys && typeof g.hotkeys === 'object' ? g.hotkeys : {}) }
  };
}
function mergeRest(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    blackout: typeof r.blackout === 'boolean' ? r.blackout : REST_DEFAULTS.blackout,
    tips: typeof r.tips === 'boolean' ? r.tips : REST_DEFAULTS.tips
  };
}

// ---- keyboard shortcuts (Electron accelerator strings, checked by the shared parseHotkey) ---------
const CODE_KEYS = {
  Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert'
};
const MODIFIER_KEYS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS'];
function keyFromEvent(e) {
  const c = e.code || '';
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^F([1-9]|1\d|2[0-4])$/.test(c)) return c;
  if (/^Numpad\d$/.test(c)) return `num${c.slice(6)}`;
  return CODE_KEYS[c] || null;
}
function acceleratorFromEvent(e) {
  if (MODIFIER_KEYS.includes(e.key)) return { pending: true };
  const key = keyFromEvent(e);
  if (!key) return { error: 'That key cannot be used. Try a letter, a number or a function key.' };
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return { error: 'Hold Ctrl or Alt together with the key, so it never clashes with a game.' };
  const mods = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const accelerator = parseHotkey([...mods, key].join('+'));
  if (!accelerator) return { error: 'That combination cannot be used. Try Ctrl and Alt with a letter.' };
  return { accelerator };
}
function prettyKey(part, mac) {
  const map = mac
    ? { Control: 'Ctrl', CommandOrControl: 'Cmd', Command: 'Cmd', Cmd: 'Cmd', Super: 'Cmd', Meta: 'Cmd', Alt: 'Option', Option: 'Option' }
    : { Control: 'Ctrl', CommandOrControl: 'Ctrl', Command: 'Win', Cmd: 'Win', Super: 'Win', Meta: 'Win', Option: 'Alt' };
  if (map[part]) return map[part];
  if (/^num\d$/.test(part)) return `Num ${part.slice(3)}`;
  return part;
}

export function createBehaviour(ctx) {
  const { state } = ctx;
  const mac = state.platform === 'darwin';
  // local working copy; every save sends complete sections because the main process merges shallowly
  let s = clone(state.settings);
  s.game = mergeGame(s.game);
  s.rest = mergeRest(s.rest);
  if (typeof s.behaviour.stayAtMax !== 'boolean') s.behaviour.stayAtMax = true;

  const pending = new Set();
  const flush = debounce(async () => {
    const patch = {};
    for (const key of pending) patch[key] = clone(s[key]);
    pending.clear();
    await ctx.saveSettings(patch);
  }, 350);
  const change = (section, immediate = false) => { pending.add(section); flush(); if (immediate) flush.flush(); };

  const row = (label, hint, control, { stack = false } = {}) => {
    const hintEl = hint instanceof Node ? hint : (hint ? h('div', { class: 'row-hint', text: hint }) : null);
    return h('div', { class: `row${stack ? ' row-stack' : ''}` },
      h('div', { class: 'row-text' }, h('div', { class: 'row-label', text: label }), hintEl),
      h('div', { class: 'row-control' }, control));
  };
  const group = (title, ...rows) => h('div', { class: 'group-wrap' }, h('h2', { class: 'group-title', text: title }), h('div', { class: 'group' }, rows));
  const note = (text, ic = 'info') => h('p', { class: 'group-note' }, h('span', { html: icon(ic, 16, 1.8) }), h('span', { text }));

  // ---- appearance ----
  const side = Segmented({ value: s.appearance.side, label: 'Side of the screen', options: [
    { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }
  ], onChange: (v) => { s.appearance.side = v; change('appearance', true); } });
  const size = Segmented({ value: s.appearance.size, label: 'Character size', options: [
    { value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }
  ], onChange: (v) => { s.appearance.size = v; change('appearance', true); } });
  const theme = Segmented({ value: s.appearance.theme, label: 'Theme', options: [
    { value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }
  ], onChange: (v) => { s.appearance.theme = v; change('appearance', true); } });
  const display = Segmented({ value: s.appearance.display, label: 'Screen', options: [
    { value: 'cursor', label: 'Where my cursor is' }, { value: 'primary', label: 'Main screen' }
  ], onChange: (v) => { s.appearance.display = v; change('appearance', true); } });

  // ---- sound ----
  const preview = new Sound();
  preview.configure(s.sound);
  /** Plays one sound the way the active character would, at the chosen volume; the one before it stops. */
  const hear = (fn) => {
    const c = (state.characters || []).find((x) => x.id === state.activeId) || { id: state.activeId || 'pip' };
    preview.configure(s.sound);
    preview.setCharacter(c, c.mapping && c.mapping.style);
    preview.stopAll();
    fn(preview);
  };
  const levelBtns = h('div', { class: 'hear' }, ANGER_NAMES.slice(1).map((name, i) =>
    Button({ label: String(i + 1), small: true, title: `Hear level ${i + 1}: ${name}`, onClick: () => hear((snd) => snd.anger(i + 1)) })));
  let hearId = 'water';
  const hearPick = Select({ value: hearId, label: 'Activity to listen to', small: true, options: ACTIVITIES.map((a) => ({ value: a.id, label: a.name })), onChange: (v) => { hearId = v; } });
  const activityBtns = h('div', { class: 'hear' }, hearPick,
    [['Arrives', 'arrive'], ['Doing it', 'doing'], ['Yes', 'yes']].map(([label, part]) =>
      Button({ label, small: true, title: `Hear it: ${label.toLowerCase()}`, onClick: () => hear((snd) => snd[part](hearId)) })));
  const levelRow = row('Hear the anger levels', 'From disappointed to maximum, in the voice of your buddy.', levelBtns);
  const activityRow = row('Hear an activity', 'Every activity has its own sounds.', activityBtns);
  const paintSound = () => { for (const r of [volumeRow, levelRow, activityRow]) r.classList.toggle('is-disabled', !s.sound.enabled); };
  const volValue = h('span', { class: 'slider-value', text: `${Math.round(s.sound.volume * 100)}%` });
  const volume = Slider({ value: Math.round(s.sound.volume * 100), min: 0, max: 100, step: 1, label: 'Volume',
    onInput: (v) => { volValue.textContent = `${v}%`; s.sound.volume = v / 100; preview.configure(s.sound); change('sound'); },
    onChange: () => { change('sound', true); hear((snd) => snd.arrive('water')); } });       // let go: this is how loud it is now
  const volumeWrap = h('div', { class: 'slider-wrap' }, h('span', { class: 'slider-ic', html: icon('volume', 17, 1.8) }), volume, volValue);
  const soundOn = Switch({ checked: s.sound.enabled, label: 'Sounds', onChange: (v) => { s.sound.enabled = v; preview.configure(s.sound); paintSound(); change('sound', true); } });
  const volumeRow = row('Volume', 'Louder or quieter, for every sound of the app. 0 is silent.', volumeWrap);
  paintSound();

  // ---- motion and mood ----
  const reduced = Segmented({ value: s.behaviour.reducedMotion, label: 'Reduced motion', options: [
    { value: 'auto', label: 'Follow system' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }
  ], onChange: (v) => { s.behaviour.reducedMotion = v; change('behaviour', true); } });
  const follow = Switch({ checked: s.behaviour.followCursor, label: 'Character follows the cursor', onChange: (v) => { s.behaviour.followCursor = v; change('behaviour', true); } });
  const stay = Switch({ checked: s.behaviour.stayAtMax, label: 'Stay until I say Yes at level 6', onChange: (v) => { s.behaviour.stayAtMax = v; change('behaviour', true); } });

  // ---- timing ----
  const snooze = Segmented({ value: s.behaviour.snoozeMin, label: 'Default snooze', options: [
    { value: 5, label: '5 min' }, { value: 10, label: '10 min' }, { value: 15, label: '15 min' }
  ], onChange: (v) => { s.behaviour.snoozeMin = Number(v); change('behaviour', true); } });
  const awayAfter = Stepper({ value: s.scheduler.awayAfterMin, min: 1, max: 120, step: 1, unit: 'min', label: 'Away after idle minutes', width: 44,
    onChange: (v) => { s.scheduler.awayAfterMin = v; saveTiming(); } });
  const timingCtl = {};
  const timingErr = {};
  const typedBad = {};
  const timingWarn = h('div', { class: 'group-note', hidden: true }, h('span', { html: icon('info', 16, 1.8) }), h('span'));
  /** Shows what is wrong next to the field; returns whether the timings may be saved. */
  function paintTiming() {
    const { errors, warnings } = checkTiming(s.scheduler, state.settings.reminders);
    for (const [key, l] of Object.entries(TIMING_LIMITS)) {
      const text = typedBad[key] ? `Use ${l.min} to ${l.max} ${l.unit}.` : (errors[key] || '');
      timingErr[key].textContent = text;
      timingErr[key].hidden = !text;
    }
    timingWarn.lastChild.textContent = warnings.join(' ');
    timingWarn.hidden = warnings.length === 0;
    return Object.keys(errors).length === 0;
  }
  function saveTiming(immediate = false) {
    if (paintTiming()) change('scheduler', immediate);
    else { pending.delete('scheduler'); ctx.saveState('error'); }
  }
  const timingRow = (key, step, unit, label, title, hint) => {
    const l = TIMING_LIMITS[key];
    timingErr[key] = h('div', { class: 'fld-error', role: 'alert', hidden: true });
    timingCtl[key] = Stepper({ value: s.scheduler[key], min: l.min, max: l.max, step, unit, label, width: 44,
      onChange: (v) => { s.scheduler[key] = v; saveTiming(); },
      onInvalid: (bad) => { if (!!typedBad[key] !== bad) { typedBad[key] = bad; paintTiming(); } } });
    return row(title, h('div', null, hint ? h('div', { class: 'row-hint', text: hint }) : null, timingErr[key]), timingCtl[key]);
  };
  const timingRows = [
    timingRow('noAnswerSec', 5, 'sec', 'Seconds to wait for an answer', 'Wait for an answer', 'Then your buddy leaves quietly and tries later. 30 to 600 seconds.'),
    timingRow('minGapMin', 1, 'min', 'Minimum gap between reminders', 'Gap between reminders', 'Two reminders never arrive closer together than this. Others wait their turn.'),
    timingRow('askAgainMin', 1, 'min', 'Ask again after Not now', 'Ask again after Not now', null),
    timingRow('timeoutAgainMin', 1, 'min', 'Ask again after no answer', 'Ask again after no answer', null)
  ];
  paintTiming();

  // ---- quiet times ----
  const hoursStart = TimeField({ value: s.scheduler.activeHours.start, label: 'Active hours start', onChange: (v) => { if (v) { s.scheduler.activeHours.start = v; saveTiming(true); } } });
  const hoursEnd = TimeField({ value: s.scheduler.activeHours.end, label: 'Active hours end', onChange: (v) => { if (v) { s.scheduler.activeHours.end = v; saveTiming(true); } } });
  const hoursRange = h('div', { class: 'range' }, hoursStart, h('span', { class: 'range-to', text: 'to' }), hoursEnd);
  const hoursOn = Switch({ checked: s.scheduler.activeHours.enabled, label: 'Only during active hours',
    onChange: (v) => { s.scheduler.activeHours.enabled = v; hoursRow.classList.toggle('is-disabled', !v); saveTiming(true); } });
  const hoursRow = row('Active hours', 'Outside these hours your buddy stays away.', hoursRange);
  hoursRow.classList.toggle('is-disabled', !s.scheduler.activeHours.enabled);

  // ---- game mode ----
  const modeHint = h('div', { class: 'row-hint', text: MODE_HINT[s.game.mode] });
  const mode = Segmented({ value: s.game.mode, label: 'During games', options: [
    { value: 'small', label: 'Show small' }, { value: 'sound', label: 'Sound only' }, { value: 'wait', label: 'Wait until I finish' }
  ], onChange: (v) => { s.game.mode = v; paintGame(); change('game', true); } });

  const cornerName = h('span', { class: 'corner-name' });
  const cornerPad = h('div', { class: 'corner-pad', role: 'radiogroup', 'aria-label': 'Corner for the small card' });
  const cornerButtons = CORNERS.map((c, idx) => {
    const b = h('button', { class: `corner-dot corner-${c.value}`, type: 'button', role: 'radio', 'aria-label': c.label, title: c.label });
    b.addEventListener('click', () => { s.game.corner = c.value; paintGame(); change('game', true); });
    b.addEventListener('keydown', (e) => {
      const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 };
      if (!(e.key in moves)) return;
      e.preventDefault();
      const j = Math.min(3, Math.max(0, idx + moves[e.key]));
      cornerButtons[j].focus(); cornerButtons[j].click();
    });
    cornerPad.appendChild(b);
    return b;
  });
  const cornerRow = row('Corner', 'Where the small card appears.', h('div', { class: 'corner-wrap' }, cornerName, cornerPad));

  const chime = Switch({ checked: s.game.chime, label: 'Chime during games', onChange: (v) => { s.game.chime = v; change('game', true); } });
  const retry = Stepper({ value: s.game.retryMin, min: 1, max: 240, step: 1, unit: 'min', label: 'Minutes before it comes back', width: 44,
    onChange: (v) => { s.game.retryMin = v; change('game'); } });

  // answer keys
  const hotkeyError = h('div', { class: 'fld-error', hidden: true });
  const hotkeyFields = {};
  let recording = null;
  const paintHotkey = (key) => {
    const f = hotkeyFields[key];
    clear(f.keys);
    if (recording === key) { f.keys.appendChild(h('span', { class: 'hk-rec', text: 'Press the keys' })); f.btn.classList.add('is-recording'); return; }
    f.btn.classList.remove('is-recording');
    String(s.game.hotkeys[key] || '').split('+').filter(Boolean).forEach((part, i) => {
      if (i) f.keys.appendChild(h('span', { class: 'hk-plus', text: '+' }));
      f.keys.appendChild(h('kbd', { text: prettyKey(part, mac) }));
    });
    f.btn.setAttribute('aria-label', `${f.label} key: ${String(s.game.hotkeys[key]).split('+').map((p) => prettyKey(p, mac)).join(' plus ')}. Press Enter to change.`);
  };
  const stopRecording = () => { const k = recording; recording = null; if (k) paintHotkey(k); };
  const hotkeyList = h('div', { class: 'hotkeys' });
  for (const hk of HOTKEYS) {
    const keys = h('span', { class: 'hk-keys' });
    const btn = h('button', { class: 'hotkey', type: 'button' }, keys);
    hotkeyFields[hk.key] = { keys, btn, label: hk.label };
    btn.addEventListener('click', () => {
      const was = recording === hk.key;
      stopRecording();
      hotkeyError.hidden = true;
      if (!was) { recording = hk.key; paintHotkey(hk.key); }
    });
    btn.addEventListener('blur', () => { if (recording === hk.key) stopRecording(); });
    btn.addEventListener('keydown', (e) => {
      if (recording !== hk.key) return;
      if (e.key === 'Tab') { stopRecording(); return; }
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;                 // the key that started recording is still held down
      if (e.key === 'Escape') { stopRecording(); return; }
      const res = acceleratorFromEvent(e);
      if (res.pending) return;
      if (res.error) { hotkeyError.textContent = res.error; hotkeyError.hidden = false; return; }
      const clash = HOTKEYS.find((o) => o.key !== hk.key && String(s.game.hotkeys[o.key]).toLowerCase() === res.accelerator.toLowerCase());
      if (clash) { hotkeyError.textContent = `That combination is already used for ${clash.label}.`; hotkeyError.hidden = false; return; }
      hotkeyError.hidden = true;
      s.game.hotkeys[hk.key] = res.accelerator;
      stopRecording();
      change('game', true);
    });
    hotkeyList.appendChild(h('div', { class: 'hotkey-item' }, h('span', { class: 'hotkey-label', text: hk.label }), btn));
  }
  const resetKeys = Button({ label: 'Reset keys', icon: 'undo', kind: 'ghost', small: true, onClick: () => {
    stopRecording(); hotkeyError.hidden = true;
    s.game.hotkeys = { ...GAME_DEFAULTS.hotkeys };
    HOTKEYS.forEach((hk) => paintHotkey(hk.key));
    change('game', true);
  } });
  const hotkeyRow = row('Answer keys', 'Answer from the keyboard without leaving the game. Click a shortcut, then press the new keys.',
    h('div', { class: 'hotkey-wrap' }, hotkeyList, resetKeys, hotkeyError), { stack: true });

  // extra games
  const appChips = h('div', { class: 'chips' });
  const appError = h('div', { class: 'fld-error', hidden: true });
  const appInput = h('input', { class: 'field app-input', type: 'text', maxlength: 64, placeholder: 'For example: valorant.exe', 'aria-label': 'Program name', spellcheck: 'false' });
  const paintApps = () => {
    clear(appChips);
    for (const name of s.game.apps) {
      const x = h('button', { class: 'time-x', type: 'button', 'aria-label': `Remove ${name}`, html: icon('x', 13, 2.3) });
      x.addEventListener('click', () => { s.game.apps = s.game.apps.filter((a) => a !== name); paintApps(); change('game', true); });
      appChips.appendChild(h('span', { class: 'timechip appchip' }, h('span', { text: name }), x));
    }
    appChips.hidden = s.game.apps.length === 0;
  };
  const addApp = () => {
    const fail = (t) => { appError.textContent = t; appError.hidden = false; };
    if (!appInput.value.trim()) { fail('Type the program name first.'); return; }
    const name = sanitizeAppName(appInput.value);
    if (!name) { fail('Use just the program name, such as game.exe.'); return; }
    if (s.game.apps.some((a) => a.toLowerCase() === name)) { fail('That one is already on the list.'); return; }
    if (s.game.apps.length >= MAX_GAME_APPS) { fail('The list is full. Remove one first.'); return; }
    appError.hidden = true;
    s.game.apps = [...s.game.apps, name];
    appInput.value = '';
    paintApps();
    change('game', true);
  };
  appInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addApp(); } });
  appInput.addEventListener('input', () => { appError.hidden = true; });
  const appsRow = row('Extra games', 'Fullscreen games are noticed automatically. Add a program here when one is missed, or runs in a window.',
    h('div', { class: 'apps-wrap' }, appChips,
      h('div', { class: 'apps-add' }, appInput, Button({ label: 'Add', icon: 'plus', kind: 'soft', small: true, onClick: addApp })), appError), { stack: true });

  function paintGame() {
    mode.set(s.game.mode);
    modeHint.textContent = MODE_HINT[s.game.mode];
    cornerButtons.forEach((b, i) => {
      const on = CORNERS[i].value === s.game.corner;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    cornerName.textContent = (CORNERS.find((c) => c.value === s.game.corner) || CORNERS[3]).label;
    cornerRow.classList.toggle('is-disabled', s.game.mode !== 'small');
    chime.set(s.game.chime);
    HOTKEYS.forEach((hk) => paintHotkey(hk.key));
    paintApps();
  }
  paintGame();

  // ---- rest breaks ----
  const blackout = Switch({ checked: s.rest.blackout, label: 'Full-screen breaks', onChange: (v) => { s.rest.blackout = v; change('rest', true); } });
  const tips = Switch({ checked: s.rest.tips, label: 'Break tips', onChange: (v) => { s.rest.tips = v; change('rest', true); } });

  // ---- start-up ----
  const login = Switch({ checked: s.behaviour.openAtLogin, label: 'Open at login', onChange: (v) => { s.behaviour.openAtLogin = v; change('behaviour', true); } });

  const el = h('section', { class: 'section' },
    h('header', { class: 'section-head' },
      h('div', null,
        h('h1', { class: 'section-title', text: 'Behaviour' }),
        h('p', { class: 'section-sub', text: 'How your buddy looks, sounds and keeps time.' }))),
    group('Appearance',
      row('Side of the screen', 'Where your buddy walks in from.', side),
      row('Size', null, size),
      row('Theme', 'For this window and the speech bubble.', theme),
      row('Screen', 'Only matters with more than one monitor.', display)),
    group('Sound',
      row('Sounds', 'Footsteps, a sound for each activity, and a voice that gets crosser with every No.', soundOn),
      volumeRow, levelRow, activityRow),
    group('Motion and mood',
      row('Reduced motion', 'Calmer entrances, no shaking and no confetti.', reduced),
      row('Follow the cursor', 'Your buddy looks at your pointer while it waits.', follow),
      row('Stay until I say Yes at level 6', 'At the top anger level your buddy stays on screen and only Yes sends it away. Tray Pause, Do Not Disturb and Quit still remove it at once, and clicks pass through everywhere else.', stay)),
    group('Timing',
      row('Default snooze', null, snooze),
      ...timingRows,
      row('Count me as away after', 'No mouse or keyboard for this long pauses the timers.', awayAfter)),
    timingWarn,
    group('Game mode',
      row('During games and fullscreen apps', modeHint, mode),
      cornerRow,
      row('Chime', 'A soft sound when a reminder is waiting for you.', chime),
      row('Come back after', 'When a reminder goes unanswered during a game.', retry),
      hotkeyRow,
      appsRow),
    note('In exclusive fullscreen games no window is shown, because that could minimise the game. You hear a soft chime and the reminder waits until you are done.'),
    group('Breaks',
      row('Full-screen breaks', 'Stretching, eye rest, breathing and other guided routines fill the screen. Esc or Skip always ends it, and it never runs during a game. Off: the steps count down in the speech bubble.', blackout),
      row('Break tips', 'A short suggestion during the calm eye and rest breaks.', tips)),
    group('Quiet times',
      row('Only during active hours', null, hoursOn),
      hoursRow),
    group('Start-up',
      row('Open at login', 'Starts quietly in the tray when you sign in. Off unless you turn it on.', login)),
    h('p', { class: 'safe-note' }, h('span', { html: icon('shield', 16, 1.8) }),
      h('span', { text: 'Everything stays on this computer. The app never goes online.' })));

  return {
    el,
    onShow() { paintTiming(); },              // the reminders may have changed meanwhile
    onHide() {
      preview.dispose();
      stopRecording(); flush.flush();
      if (Object.keys(checkTiming(s.scheduler, state.settings.reminders).errors).length) {
        s.scheduler = clone(state.settings.scheduler);        // never saved, so do not leave it on show
        for (const [key, ctl] of Object.entries(timingCtl)) ctl.set(s.scheduler[key]);
        awayAfter.set(s.scheduler.awayAfterMin);
      }
    },
    onSettings(next) {
      if (pending.size) return;           // the user is mid-change; the next save brings us in line
      const keepGame = s.game; const keepRest = s.rest; const keepStay = s.behaviour.stayAtMax;
      s = clone(next);
      // Until the main process stores these, keep what the user chose in this window.
      s.game = next.game ? mergeGame(next.game) : keepGame;
      s.rest = next.rest ? mergeRest(next.rest) : keepRest;
      if (typeof s.behaviour.stayAtMax !== 'boolean') s.behaviour.stayAtMax = keepStay;
      side.set(s.appearance.side); size.set(s.appearance.size); theme.set(s.appearance.theme); display.set(s.appearance.display);
      soundOn.set(s.sound.enabled); volume.set(Math.round(s.sound.volume * 100)); volValue.textContent = `${Math.round(s.sound.volume * 100)}%`;
      preview.configure(s.sound); paintSound();
      reduced.set(s.behaviour.reducedMotion); follow.set(s.behaviour.followCursor); snooze.set(s.behaviour.snoozeMin);
      stay.set(s.behaviour.stayAtMax); login.set(s.behaviour.openAtLogin);
      hoursOn.set(s.scheduler.activeHours.enabled); hoursRow.classList.toggle('is-disabled', !s.scheduler.activeHours.enabled);
      if (!hoursStart.contains(document.activeElement)) hoursStart.value = s.scheduler.activeHours.start;
      if (!hoursEnd.contains(document.activeElement)) hoursEnd.value = s.scheduler.activeHours.end;
      for (const [key, ctl] of [...Object.entries(timingCtl), ['awayAfterMin', awayAfter]]) {
        if (document.activeElement !== ctl.input) ctl.set(s.scheduler[key]);
      }
      paintTiming();
      if (document.activeElement !== retry.input) retry.set(s.game.retryMin);
      blackout.set(s.rest.blackout); tips.set(s.rest.tips);
      if (!recording) paintGame();
    }
  };
}
