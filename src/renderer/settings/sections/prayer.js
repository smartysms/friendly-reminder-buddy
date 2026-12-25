// Prayer: where you are, how the times are calculated, your mosque's own times, and how the reminder looks.
// Everything is calculated and kept on this computer.
import { h, icon, Switch, Segmented, Stepper, Button, debounce } from '../ui.js';
import { Select } from '../studio/controls.js';
import { sanitizePrayer, prayerReady, prayerDay, jumuahRejected, parseClock, clockText, PRAYERS, PRAYER_NAMES, METHODS, CITIES, OFFSET_LIMIT } from '../../../shared/prayer.js';

const DAY = 86400000;
const NO_PLACE = ''; const OWN = 'own';

export function createPrayer(ctx) {
  const { state } = ctx;
  let p = sanitizePrayer(state.settings.prayer);
  let own = false;                                   // "Coordinates" is chosen, though maybe not filled in yet

  const row = (label, hint, control) => h('div', { class: 'row' },
    h('div', { class: 'row-text' }, h('div', { class: 'row-label', text: label }), hint instanceof Node ? hint : hint ? h('div', { class: 'row-hint', text: hint }) : null),
    h('div', { class: 'row-control' }, control));
  const group = (title, ...rows) => h('div', { class: 'group-wrap' }, h('h2', { class: 'group-title', text: title }), h('div', { class: 'group' }, rows));

  let dirty = false;
  const save = debounce(async () => { dirty = false; await ctx.saveSettings({ prayer: p }); }, 350);
  const change = (patch) => { p = sanitizePrayer({ ...p, ...patch }); dirty = true; paint(); save(); };
  const changePrayer = (key, patch) => change({ prayers: { ...p.prayers, [key]: { ...p.prayers[key], ...patch } } });

  /** A small text field: `read` gives the value, or undefined when it is not usable (then nothing is saved). */
  const field = ({ label, placeholder, width, read, show, onValue, maxlength = 6 }) => {
    const input = h('input', { class: 'field field-small prayer-field', type: 'text', maxlength, placeholder, 'aria-label': label, style: `width:${width}px` });
    input.addEventListener('input', () => {
      const v = read(input.value.trim());
      input.classList.toggle('is-invalid', v === undefined);
      if (v !== undefined) onValue(v);
    });
    input.fill = () => { if (document.activeElement !== input) { input.value = show(); input.classList.remove('is-invalid'); } };
    input.addEventListener('blur', () => setTimeout(input.fill));
    return input;
  };
  const timeField = (label, get, onValue) => field({ label, placeholder: '--:--', width: 66, read: (t) => (t === '' ? null : parseClock(t) || undefined), show: () => get() || '', onValue });

  // ---- place ----
  const enabled = Switch({ checked: p.enabled, label: 'Prayer reminders', onChange: (v) => change({ enabled: v }) });
  const statusText = h('div', { class: 'row-hint' });
  const city = Select({ value: NO_PLACE, label: 'City', options: [{ value: NO_PLACE, label: 'Not set' }, { value: OWN, label: 'Enter coordinates' }, ...CITIES.map((c) => ({ value: c.name, label: c.name, group: c.group }))],
    onChange: (v) => {
      own = v === OWN;
      const c = CITIES.find((x) => x.name === v);
      if (own) paint(); else change({ city: c ? { name: c.name, lat: c.lat, lon: c.lon } : null });
    } });
  let typed = { lat: null, lon: null };
  const coord = (key, label, max) => field({ label, placeholder: label, width: 96, maxlength: 9,
    read: (t) => { const n = Number(t); return /^-?\d{1,3}(\.\d+)?$/.test(t) && Math.abs(n) <= max ? n : undefined; },
    show: () => (typed[key] == null ? '' : String(typed[key])),
    onValue: (n) => { typed[key] = n; if (typed.lat != null && typed.lon != null) change({ city: { name: 'My location', ...typed } }); } });
  const lat = coord('lat', 'Latitude', 90); const lon = coord('lon', 'Longitude', 180);
  const coordRow = row('Coordinates', 'Decimal degrees. South and west are negative.', h('div', { class: 'range' }, lat, lon));
  const zone = h('p', { class: 'group-note' }, h('span', { html: icon('warning', 16, 1.8) }), h('span', { text: "This place does not seem to match your computer's time zone. Times below are shown in your computer's time." }));
  const method = Select({ value: p.method, label: 'Calculation method', options: METHODS.map(([value, label]) => ({ value, label })), onChange: (v) => change({ method: v }) });
  const madhab = Segmented({ value: p.madhab, label: 'Asr time', options: [{ value: 'Hanafi', label: 'Hanafi' }, { value: 'Shafi', label: "Shafi'i, Maliki, Hanbali" }], onChange: (v) => change({ madhab: v }) });

  // ---- times ----
  const lines = PRAYERS.map((key) => {
    const name = PRAYER_NAMES[key];
    const on = Switch({ checked: p.prayers[key].on, label: name, onChange: (v) => changePrayer(key, { on: v }) });
    const time = h('span', { class: 'prayer-time' });
    const note = h('div', { class: 'row-hint' });
    const offset = field({ label: `${name}: minutes earlier or later`, placeholder: '0', width: 50, maxlength: 3,
      read: (t) => (t === '' ? 0 : /^[+-]?\d{1,2}$/.test(t) && Math.abs(Number(t)) <= OFFSET_LIMIT ? Number(t) : undefined),
      show: () => String(p.prayers[key].offsetMin), onValue: (n) => changePrayer(key, { offsetMin: n }) });
    const mosque = timeField(`${name}: time at your mosque`, () => p.prayers[key].mosqueTime, (v) => changePrayer(key, { mosqueTime: v }));
    const el = h('div', { class: 'row prayer-row' }, h('div', { class: 'row-text' }, h('div', { class: 'row-label', text: name }), note),
      time, offset, mosque, on);
    return { key, el, on, time, note, offset, mosque };
  });
  const head = h('div', { class: 'row prayer-row prayer-head' }, h('div', { class: 'row-text' }), h('span', { text: 'Today' }), h('span', { text: '+/- min' }), h('span', { text: 'Mosque' }), h('span', { text: 'On' }));
  const lead = Stepper({ value: p.leadMin, min: 0, max: 60, step: 5, unit: 'min', label: 'Minutes before the mosque time', width: 44, onChange: (v) => change({ leadMin: v }) });

  const jumuah = Switch({ checked: p.jumuah, label: "I attend Jumu'ah", onChange: (v) => change({ jumuah: v }) });
  const jumuahTime = timeField("Jumu'ah time at your mosque", () => p.jumuahTime, (v) => change({ jumuahTime: v }));
  const jumuahLead = Stepper({ value: p.jumuahLeadMin, min: 0, max: 120, step: 5, unit: 'min', label: "Minutes before Jumu'ah", width: 44, onChange: (v) => change({ jumuahLeadMin: v }) });
  const jumuahNote = h('div', { class: 'row-hint' });
  const jumuahRows = [row('Time at your mosque', jumuahNote, jumuahTime), row('Remind me before', null, jumuahLead)];

  // ---- card ----
  const hadith = Switch({ checked: p.showHadith, label: 'Show a hadith', onChange: (v) => change({ showHadith: v }) });
  const chime = Switch({ checked: p.chime, label: 'Soft chime', onChange: (v) => change({ chime: v }) });
  const style = Segmented({ value: p.style, label: 'Reminder', options: [{ value: 'character', label: 'Character and card' }, { value: 'card', label: 'Card only' }], onChange: (v) => change({ style: v }) });
  const pauseFor = (days) => Button({ label: `${days} ${days === 1 ? 'day' : 'days'}`, small: true, kind: 'quiet', onClick: () => change({ pausedUntil: Date.now() + days * DAY }) });
  const resume = Button({ label: 'Resume', small: true, onClick: () => change({ pausedUntil: null }) });
  const pauseHint = h('div', { class: 'row-hint' });

  const el = h('section', { class: 'section' },
    h('header', { class: 'section-head' }, h('div', null,
      h('h1', { class: 'section-title', text: 'Prayer' }),
      h('p', { class: 'section-sub', text: 'One calm reminder for each prayer, only while its time is in.' }))),
    group('Reminders', row('Prayer reminders', statusText, enabled), row('Pause', pauseHint, h('div', { class: 'range' }, pauseFor(1), pauseFor(7), resume))),
    group('Place and method', row('City', null, city), coordRow, row('Calculation method', 'Pick the one your mosque uses.', method), row('Asr time', null, madhab)),
    zone,
    group('Times', head, ...lines.map((l) => l.el), row('Before the mosque time', 'Used for prayers that have a mosque time.', lead)),
    h('p', { class: 'group-note' }, h('span', { html: icon('info', 16, 1.8) }), h('span', { text: 'Calculated times can differ from your mosque by a few minutes. Compare them once and correct them with +/- min.' })),
    group("Jumu'ah", row("I attend Jumu'ah", "On Fridays it takes the place of Dhuhr.", jumuah), ...jumuahRows),
    group('Card', row('Show a hadith', 'From both Sahih al-Bukhari and Sahih Muslim. Text: HadeethEnc.com.', hadith), row('Reminder', null, style), row('Soft chime', null, chime)),
    h('p', { class: 'safe-note' }, h('span', { html: icon('shield', 16, 1.8) }), h('span', { text: 'Your place and times stay on this computer. Only the last few reminders are remembered, so that none comes twice.' })));

  function paint() {
    const now = Date.now();
    const ready = prayerReady(p);
    statusText.textContent = !ready ? 'Set a city or a mosque time first. Nothing is shown until then.' : p.enabled ? 'On' : 'Off';
    const paused = !!p.pausedUntil && p.pausedUntil > now;
    pauseHint.textContent = paused ? `Paused until ${new Date(p.pausedUntil).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
    resume.hidden = !paused;
    coordRow.hidden = !own;
    zone.hidden = !p.city || Math.abs(((p.city.lon / 15 + new Date().getTimezoneOffset() / 60 + 36) % 24) - 12) < 3.5;
    const rows = prayerDay(p, now);
    lines.forEach((l, i) => {
      const r = rows[i];
      l.time.textContent = r.start == null ? '--:--' : clockText(r.start);
      l.note.textContent = r.mosqueRejected ? 'The mosque time is outside this prayer\'s time today, so it is not used.' : r.missing ? 'Cannot be calculated here today.' : '';
      l.offset.disabled = !p.city;
    });
    for (const r of jumuahRows) r.hidden = !p.jumuah;
    jumuahNote.textContent = jumuahRejected(p, now) ? "This time is outside Friday's Dhuhr time, so it is not used." : '';
  }
  function fillIn() {
    p = sanitizePrayer(state.settings.prayer);
    const known = p.city && CITIES.some((c) => c.name === p.city.name);
    if (p.city) { own = !known; typed = known ? { lat: null, lon: null } : { lat: p.city.lat, lon: p.city.lon }; }
    city.set(own ? OWN : p.city ? p.city.name : NO_PLACE);
    method.set(p.method); madhab.set(p.madhab); style.set(p.style);
    for (const [ctl, v] of [[enabled, p.enabled], [jumuah, p.jumuah], [hadith, p.showHadith], [chime, p.chime]]) ctl.set(v);
    for (const [ctl, v] of [[lead, p.leadMin], [jumuahLead, p.jumuahLeadMin]]) if (document.activeElement !== ctl.input) ctl.set(v);
    for (const f of [lat, lon, jumuahTime]) f.fill();
    for (const l of lines) { l.on.set(p.prayers[l.key].on); l.offset.fill(); l.mosque.fill(); }
    paint();
  }
  fillIn();
  return { el, onShow: fillIn, onHide() { save.flush(); }, onSettings() { if (!dirty) fillIn(); } };
}
