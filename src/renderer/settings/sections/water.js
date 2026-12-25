// Water: today's glasses, the optional details behind the daily goal, and how the glasses are spread.
// Everything entered here is saved in the settings file on this computer and nowhere else.
import { h, icon, Switch, Segmented, Stepper, TimeField, Button, debounce } from '../ui.js';
import { sanitizeWater, waterGoal, glassesFor, waterInterval, waterText, WATER_LIMITS, DOCTOR_NOTE, LIMIT_TEXT, SLOW_DOWN } from '../../../shared/water.js';

const every = (min) => (min % 60 === 0 ? `${min / 60} h` : min > 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

export function createWater(ctx) {
  const { api, state } = ctx;
  let w = sanitizeWater(state.settings.water);

  const row = (label, hint, control) => h('div', { class: 'row' },
    h('div', { class: 'row-text' }, h('div', { class: 'row-label', text: label }), hint instanceof Node ? hint : hint ? h('div', { class: 'row-hint', text: hint }) : null),
    h('div', { class: 'row-control' }, control));
  const group = (title, ...rows) => h('div', { class: 'group-wrap' }, h('h2', { class: 'group-title', text: title }), h('div', { class: 'group' }, rows));

  let dirty = false;
  const save = debounce(async () => { dirty = false; await ctx.saveSettings({ water: { ...w } }); }, 350);
  const change = (patch) => { Object.assign(w, patch); w = sanitizeWater(w); dirty = true; paint(); save(); };

  // ---- today ----
  const big = h('div', { class: 'run-num' });
  const sub = h('div', { class: 'run-sub' });
  const fill = h('div', { class: 'run-fill water-fill' });
  const bar = h('div', { class: 'run-bar', role: 'progressbar', 'aria-label': 'Water today', 'aria-valuemin': '0' }, fill);
  const goalText = h('div', { class: 'run-next-label' });
  const goalSub = h('div', { class: 'run-next-sub' });
  const count = async (n) => { try { ctx.setStatus(await api.addWater(n)); } catch { ctx.toast('Could not count that glass.', 'warn'); } };
  const less = Button({ label: 'Take one back', icon: 'minus', kind: 'quiet', small: true, onClick: () => count(-1) });
  const more = Button({ label: 'I drank a glass', icon: 'plus', kind: 'primary', small: true, onClick: () => count(1) });
  const card = h('div', { class: 'run-card water-card' },
    h('div', { class: 'run-now' }, h('div', { class: 'run-ic water-ic', html: icon('water', 20, 1.9) }), h('div', null, big, sub)),
    h('div', { class: 'run-next' }, goalText, bar, goalSub),
    h('div', { class: 'water-actions' }, less, more));

  // ---- details ----
  const optional = (key, label, unit) => {
    const [lo, hi] = WATER_LIMITS[key];
    const err = h('div', { class: 'fld-error', role: 'alert', hidden: true, text: `Use ${lo} to ${hi} ${unit}, or leave it empty.` });
    const input = h('input', { class: 'field water-num', type: 'text', inputmode: 'numeric', maxlength: 4, placeholder: 'Optional', 'aria-label': label, value: w[key] == null ? '' : String(w[key]) });
    input.addEventListener('input', () => {
      const t = input.value.trim(); const ok = t === '' || (/^\d{1,4}$/.test(t) && Number(t) >= lo && Number(t) <= hi);
      err.hidden = ok; input.classList.toggle('is-invalid', !ok);
      if (ok) change({ [key]: t === '' ? null : Number(t) });
    });
    input.set = (v) => { if (document.activeElement !== input) { input.value = v == null ? '' : String(v); err.hidden = true; input.classList.remove('is-invalid'); } };
    return { input, err, node: h('div', { class: 'water-numwrap' }, h('div', { class: 'water-numline' }, input, h('span', { class: 'sched-word', text: unit })), err) };
  };
  const weight = optional('weightKg', 'Weight in kilograms', 'kg');
  const own = optional('ownGoalMl', 'Your own daily amount in millilitres', 'ml');
  const sex = Segmented({ value: w.sex, label: 'Sex', options: [{ value: 'unset', label: 'Not set' }, { value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }], onChange: (v) => change({ sex: v }) });
  const exercise = Stepper({ value: w.exerciseMin, min: 0, max: 300, step: 15, unit: 'min', label: 'Minutes of exercise a day', width: 44, onChange: (v) => change({ exerciseMin: v }) });
  const flag = (key, label) => Switch({ checked: w[key], label, onChange: (v) => change({ [key]: v }) });
  const hot = flag('hotClimate', 'Hot climate'); const pregnant = flag('pregnant', 'Pregnant'); const feeding = flag('breastfeeding', 'Breastfeeding');
  const restricted = flag('restricted', 'I have a fluid limit');
  const pregnantRow = row('Pregnant', null, pregnant); const feedingRow = row('Breastfeeding', null, feeding);
  const ownRow = row('My own daily amount', 'The amount your doctor gave you. Empty means no goal, just a count.', own.node);
  const details = group('About you (all optional)',
    row('Weight', null, weight.node), row('Sex', null, sex),
    row('Exercise on a usual day', null, exercise),
    row('Hot climate', 'Most of your day is spent in the heat.', hot), pregnantRow, feedingRow);

  // ---- rhythm ----
  const glass = Stepper({ value: w.glassMl, min: 50, max: 1000, step: 50, unit: 'ml', label: 'Glass size', width: 44, onChange: (v) => change({ glassMl: v }) });
  const from = TimeField({ value: w.start, label: 'First glass', onChange: (v) => change({ start: v }) });
  const to = TimeField({ value: w.end, label: 'Last glass', onChange: (v) => change({ end: v }) });
  const spreadHint = h('div', { class: 'row-hint' });
  const spread = Switch({ checked: w.spread, label: 'Spread the glasses over the day', onChange: (v) => change({ spread: v }) });

  const el = h('section', { class: 'section' },
    h('header', { class: 'section-head' }, h('div', null,
      h('h1', { class: 'section-title', text: 'Water' }),
      h('p', { class: 'section-sub', text: 'Every Yes to a water reminder counts one glass.' }))),
    card,
    group('Health', row('I have a fluid limit', 'Kidney or heart disease, dialysis, or your doctor told you how much to drink. The app then calculates no goal.', restricted), ownRow),
    details,
    group('Rhythm',
      row('Glass size', null, glass),
      row('Between', 'No water reminders outside these hours.', h('div', { class: 'range' }, from, h('span', { class: 'range-to', text: 'to' }), to)),
      row('Spread the glasses over the day', spreadHint, spread)),
    h('p', { class: 'group-note' }, h('span', { html: icon('info', 16, 1.8) }), h('span', { text: `A guide for healthy adults, counting drinks only. ${DOCTOR_NOTE}` })),
    h('p', { class: 'safe-note' }, h('span', { html: icon('shield', 16, 1.8) }), h('span', { text: 'These details stay on this computer.' })));

  function paint() {
    const goal = waterGoal(w); const glasses = glassesFor(w);
    const log = (state.status && state.status.water) || { ml: 0, glasses: 0, fast: false };
    const st = { ...log, goalMl: goal, goalGlasses: glasses, glassMl: w.glassMl };
    big.textContent = String(log.glasses);
    sub.textContent = log.glasses === 1 ? 'glass today' : 'glasses today';
    const k = goal ? Math.min(1, log.ml / goal) : 0;
    bar.hidden = !goal; fill.style.width = `${Math.round(k * 100)}%`;
    bar.setAttribute('aria-valuemax', String(goal || 0)); bar.setAttribute('aria-valuenow', String(log.ml));
    goalText.textContent = goal ? `Daily goal: ${goal} ml, about ${glasses} ${glasses === 1 ? 'glass' : 'glasses'}` : 'No goal set';
    goalSub.textContent = log.fast ? SLOW_DOWN : w.restricted ? LIMIT_TEXT : goal && log.ml >= goal ? 'Goal reached. No more water reminders today.' : waterText(st);
    less.disabled = !log.glasses;
    details.hidden = w.restricted; ownRow.hidden = !w.restricted;
    pregnantRow.hidden = feedingRow.hidden = w.sex === 'male';
    spreadHint.textContent = w.spread ? `A reminder about every ${every(waterInterval(w))}.` : 'Off: the water reminder keeps the interval you gave it.';
  }
  function fillIn() {
    w = sanitizeWater(state.settings.water);
    weight.input.set(w.weightKg); own.input.set(w.ownGoalMl); sex.set(w.sex);
    for (const [ctl, key] of [[hot, 'hotClimate'], [pregnant, 'pregnant'], [feeding, 'breastfeeding'], [restricted, 'restricted'], [spread, 'spread']]) ctl.set(w[key]);
    for (const [ctl, key] of [[exercise, 'exerciseMin'], [glass, 'glassMl']]) if (document.activeElement !== ctl.input) ctl.set(w[key]);
    for (const [ctl, key] of [[from, 'start'], [to, 'end']]) if (!ctl.contains(document.activeElement)) ctl.value = w[key];
    paint();
  }
  paint();
  return { el, onShow: fillIn, onHide() { save.flush(); }, onStatus: paint, onSettings() { if (!dirty) fillIn(); } };
}
