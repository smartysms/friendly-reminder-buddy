// Reminders: one card per reminder, with an inline editor. Changes save by themselves.
import { h, icon, clear, Switch, Segmented, Stepper, TimeField, Button, debounce, formatIn } from '../ui.js';
import { ICONS, parseTime, checkTiming, tooFrequent, intervalMessage } from '../../../shared/defaults.js';
import { scheduleText, lastConfirmedText } from '../../../shared/copy.js';
import { ACTIVITIES, getActivity, activityFor } from '../../../shared/activities.js';
import { breakRange } from '../../../shared/guides.js';
import { Select } from '../studio/controls.js';

const ICON_LABEL = {
  eye: 'Eyes', water: 'Water', stretch: 'Stretch', face: 'Face', meal: 'Meal', walk: 'Walk',
  pill: 'Medicine', breath: 'Breathing', sun: 'Daylight', heart: 'Heart', bell: 'Bell', leaf: 'Fresh air'
};
const QUICK_INTERVALS = [20, 30, 45, 60, 90, 120];
const BREAKS = [0, 20, 30, 60, 120, 180, 300];
const BREAK_MAX = 600;
const ANGER = ['disappointed', 'sulking', 'annoyed', 'angry', 'furious', 'maximum'];

const MED_NOTE = 'Works only while this PC is on and Reminder Buddy is running. Do not rely on it as your only reminder for important medicine.';
const NEED_TIME = 'Add a time to turn this on';

const clone = (v) => JSON.parse(JSON.stringify(v));
/** Medicine, vitamins and eye drops chosen as the animation: these run on set times only. */
const timesOnly = (r) => { const a = typeof r.activity === 'string' ? getActivity(r.activity) : null; return !!(a && a.gentle); };
/** Timed-only and still without a time: it cannot be switched on yet. */
const gated = (r) => timesOnly(r) && (!r.times || r.times.length === 0);
/** Any reminder that is treated gently (by its own choice or by its icon). */
const isGentle = (r) => { const a = activityFor(r); return !!(a && a.gentle); };
const breakLabel = (s) => (s === 0 ? 'Off' : s % 60 === 0 ? `${s / 60} min` : `${s} s`);

function validate(r, scheduler, saved) {
  const errors = {};
  if (!String(r.title || '').trim()) errors.title = 'Give it a short title.';
  if (r.type === 'fixed' && (!r.times || r.times.length === 0) && !gated(r)) errors.times = 'Add at least one time.';
  if (r.type === 'interval' && !(r.intervalMin >= 1 && r.intervalMin <= 1440)) errors.interval = 'Use 1 to 1440 minutes.';
  else if (scheduler && tooFrequent(scheduler, [r]).length) {
    // one that was already saved like this may stay until it is edited
    const o = saved.find((x) => x.id === r.id);
    if (!(o && o.enabled && o.type === 'interval' && o.intervalMin <= r.intervalMin)) errors.interval = intervalMessage(scheduler);
  }
  return errors;
}

export function createReminders(ctx) {
  const { api, state } = ctx;
  let list = clone(state.settings.reminders || []);
  let openId = null;
  let editSeq = 0;
  let saveSeq = 0;
  const rows = new Map();   // id -> { el, refs, r }
  const wantOn = new Set(); // reminders that were on when they lost their last time: they come back on with the next one

  const addBtn = Button({ label: 'Add reminder', icon: 'plus', kind: 'primary', onClick: addReminder });
  const listEl = h('div', { class: 'rlist' });
  const empty = h('div', { class: 'empty', hidden: true },
    h('div', { class: 'empty-ic', html: icon('bell', 26, 1.6) }),
    h('p', { class: 'empty-title', text: 'No reminders yet' }),
    h('p', { class: 'empty-text', text: 'Add one, or bring the suggested set back.' }));
  const closeNote = h('p', { class: 'group-note', hidden: true }, h('span', { html: icon('info', 16, 1.8) }), h('span'));
  const restoreBtn = Button({ label: 'Restore defaults', icon: 'undo', kind: 'ghost', small: true, onClick: restoreDefaults });
  const el = h('section', { class: 'section' },
    h('header', { class: 'section-head' },
      h('div', null,
        h('h1', { class: 'section-title', text: 'Reminders' }),
        h('p', { class: 'section-sub', text: 'Gentle nudges, spaced out so they never pile up.' })),
      h('div', { class: 'section-actions' }, addBtn)),
    closeNote, listEl, empty,
    h('div', { class: 'section-foot' },
      h('span', { class: 'foot-note' }, h('span', { html: icon('info', 15, 1.9) }), h('span', { text: 'Changes are saved as you make them.' })),
      restoreBtn));

  const check = (r) => validate(r, state.settings.scheduler, state.settings.reminders || []);
  /** Set times that are too close to each other still work, one after the other. Say so. */
  function paintClose() {
    const { warnings } = checkTiming({ ...state.settings.scheduler, askAgainMin: 240, timeoutAgainMin: 240 }, list);
    closeNote.lastChild.textContent = warnings.join(' ');
    closeNote.hidden = warnings.length === 0;
  }

  // ---- saving ----
  const save = debounce(doSave, 450);
  function touch(immediate = false) {
    editSeq += 1;
    if (immediate) { save.cancel(); doSave(); } else save();
  }

  async function doSave() {
    let bad = false;
    paintClose();
    for (const r of list) {
      const errors = check(r);
      paintErrors(r, errors);
      if (Object.keys(errors).length) bad = true;
      if (errors.interval && openId !== r.id) ctx.toast(`"${r.title}": ${errors.interval}`, 'warn');      // its editor is closed
    }
    if (bad) { ctx.saveState('error'); return; }
    const seq = ++saveSeq; const edit = editSeq;
    ctx.saveState('saving');
    try {
      const out = await api.saveReminders(clone(list));
      if (seq !== saveSeq) return;
      if (!Array.isArray(out)) { ctx.saveState('failed'); if (out && out.error) ctx.toast(out.error, 'warn'); return; }
      const rhythm = (l) => { const r = l.find((x) => x.id === 'water'); return r ? `${r.type} ${r.intervalMin}` : ''; };
      if (state.settings.water && rhythm(state.settings.reminders) !== rhythm(out)) state.settings.water.spread = false;      // as the engine does
      state.settings.reminders = out;
      if (edit === editSeq && out.length === list.length) {
        // adopt the cleaned values (ids, trimmed text) without touching fields the user is typing in
        out.forEach((clean, i) => {
          const r = list[i]; const oldId = r.id;
          Object.assign(r, clone(clean));
          if (oldId !== r.id) { const row = rows.get(oldId); rows.delete(oldId); if (row) { rows.set(r.id, row); row.el.dataset.id = r.id; } if (openId === oldId) openId = r.id; }
        });
      }
      ctx.saveState('saved');
    } catch (err) {
      api.log('error', `saveReminders: ${err && err.message ? err.message : err}`);
      ctx.saveState('failed');
    }
  }

  function paintErrors(r, errors) {
    const row = rows.get(r.id);
    if (!row) return;
    row.el.classList.toggle('has-error', Object.keys(errors).length > 0);
    const { refs } = row;
    if (!refs.body) return;
    for (const key of ['title', 'times', 'interval']) {
      const slot = refs[`err_${key}`];
      if (slot) { slot.textContent = errors[key] || ''; slot.hidden = !errors[key]; }
    }
    if (refs.title) refs.title.classList.toggle('is-invalid', !!errors.title);
  }

  // ---- rows ----
  function nextText(r) {
    if (gated(r)) return '';
    if (!r.enabled) return 'Off';
    const st = state.status;
    const it = st && st.items.find((i) => i.id === r.id);
    if (st && st.activeReminderId === r.id) return 'on screen now';
    if (!it || it.nextDue == null) return '';
    if (st.paused) return 'paused';
    return `next ${formatIn(it.nextDue - Date.now())}`;
  }

  function paintHead(r) {
    const row = rows.get(r.id);
    if (!row) return;
    const { refs } = row;
    refs.icon.innerHTML = icon(r.icon, 21, 1.8);
    refs.name.textContent = String(r.title || '').trim() || 'Untitled reminder';
    refs.sched.textContent = scheduleText(r) || 'No times set';
    const nt = nextText(r);
    refs.next.textContent = nt;
    refs.dot.hidden = !nt;
    row.el.classList.toggle('is-off', !r.enabled);
    const lock = gated(r);
    refs.need.hidden = !lock;
    refs.sw.disabled = lock;
    refs.sw.title = lock ? NEED_TIME : '';
    refs.sw.set(r.enabled && !lock);
    paintAnger(r, refs);
    if (refs.paintMed) refs.paintMed();
  }

  /** Keeps a set-times-only reminder off while it has no time, and brings it back when it gets one. */
  function applyGate(r) {
    if (gated(r)) {
      if (r.enabled) wantOn.add(r.id);
      r.enabled = false;
    } else if (wantOn.has(r.id)) {
      wantOn.delete(r.id);
      if (timesOnly(r)) r.enabled = true;
    }
  }

  /** A small six-step meter: how grumpy the buddy is about this reminder (one step per No, reset by a Yes). */
  function paintAnger(r, refs) {
    const st = state.status;
    const it = st && Array.isArray(st.items) ? st.items.find((i) => i.id === r.id) : null;
    const level = r.enabled ? Math.max(0, Math.min(ANGER.length, Math.round(Number(it && it.refusals) || 0))) : 0;
    if (refs.angerLevel === level) return;
    refs.angerLevel = level;
    refs.anger.hidden = level === 0;
    if (!level) return;
    refs.anger.dataset.level = String(level);
    refs.anger.title = `Grumpiness level ${level} of ${ANGER.length}: ${ANGER[level - 1]}. One Yes brings it back to calm.`;
    refs.anger.setAttribute('aria-label', refs.anger.title);
    [...refs.angerBars.children].forEach((b, i) => b.classList.toggle('on', i < level));
    refs.angerName.textContent = ANGER[level - 1];
  }

  function buildRow(r) {
    const refs = {};
    refs.icon = h('div', { class: 'rcard-icon' });
    refs.name = h('div', { class: 'rcard-title' });
    refs.sched = h('span', { class: 'rcard-sched' });
    refs.dot = h('span', { class: 'rcard-dot' });
    refs.next = h('span', { class: 'rcard-next' });
    refs.angerBars = h('span', { class: 'anger-bars' }, ANGER.map(() => h('i')));
    refs.angerName = h('span', { class: 'anger-name' });
    refs.anger = h('span', { class: 'anger', role: 'img', hidden: true }, refs.angerBars, refs.angerName);
    refs.need = h('span', { class: 'rcard-need', hidden: true }, h('span', { html: icon('clock', 13, 2) }), h('span', { text: NEED_TIME }));
    refs.test = Button({ label: 'Test', icon: 'play', kind: 'ghost', small: true, title: 'Show this reminder now',
      onClick: (e) => { e.stopPropagation(); testReminder(r); } });
    refs.sw = Switch({ checked: r.enabled, label: `Turn ${r.title} on or off`, onChange: (v) => { r.enabled = v && !gated(r); wantOn.delete(r.id); paintHead(r); touch(true); } });
    refs.chev = h('button', { class: 'rcard-chev', type: 'button', 'aria-expanded': 'false', 'aria-label': 'Edit reminder',
      html: icon('chevronDown', 18, 2) });
    const head = h('div', { class: 'rcard-head' }, refs.icon,
      h('div', { class: 'rcard-main' }, refs.name, h('div', { class: 'rcard-meta' }, refs.sched, refs.dot, refs.next, refs.need, refs.anger)),
      refs.test, refs.sw, refs.chev);
    head.addEventListener('click', (e) => {
      if (e.target.closest('.switch, .sbtn')) return;
      toggle(r.id);
    });
    refs.bodyInner = h('div', { class: 'rcard-inner' });
    refs.bodyWrap = h('div', { class: 'rcard-body' }, refs.bodyInner);
    refs.bodyWrap.inert = true;
    const card = h('article', { class: 'rcard', dataset: { id: r.id } }, head, refs.bodyWrap);
    rows.set(r.id, { el: card, refs, r });
    paintHead(r);
    return card;
  }

  function toggle(id) {
    const prev = openId;
    openId = prev === id ? null : id;
    for (const [rid, row] of rows) {
      const open = rid === openId;
      row.el.classList.toggle('is-open', open);
      row.refs.chev.setAttribute('aria-expanded', String(open));
      if (open && !row.refs.body) buildEditor(row.r, row.refs);
      row.refs.bodyWrap.inert = !open;     // a collapsed editor must not be reachable with Tab
    }
  }

  function field(label, control, { hint, error, wide = false, id } = {}) {
    const wrap = h('div', { class: `fld${wide ? ' fld-wide' : ''}` });
    wrap.appendChild(h('label', { class: 'fld-label', text: label, for: id || null }));
    wrap.appendChild(control);
    if (hint) wrap.appendChild(h('div', { class: 'fld-hint', text: hint }));
    if (error) wrap.appendChild(error);
    return wrap;
  }

  function buildEditor(r, refs) {
    refs.body = true;
    const uid = `r-${r.id}`;

    refs.title = h('input', { class: 'field', type: 'text', id: `${uid}-title`, maxlength: 60, value: r.title, placeholder: 'For example: Water the plants' });
    refs.title.addEventListener('input', () => { r.title = refs.title.value; paintHead(r); touch(); });
    refs.err_title = h('div', { class: 'fld-error', hidden: true });

    refs.count = h('span', { class: 'fld-count', text: `${(r.message || '').length}/160` });
    refs.message = h('textarea', { class: 'field field-area', id: `${uid}-msg`, maxlength: 160, rows: 2,
      placeholder: 'What should your buddy say?' });
    refs.message.value = r.message || '';
    refs.message.addEventListener('input', () => { r.message = refs.message.value; refs.count.textContent = `${r.message.length}/160`; touch(); });

    // icon picker
    refs.icons = h('div', { class: 'iconpick', role: 'radiogroup', 'aria-label': 'Icon' });
    const paintIcons = () => { for (const b of refs.icons.children) { const on = b.dataset.icon === r.icon; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; } };
    ICONS.forEach((name, idx) => {
      const b = h('button', { class: 'iconpick-item', type: 'button', role: 'radio', title: ICON_LABEL[name] || name,
        'aria-label': ICON_LABEL[name] || name, dataset: { icon: name }, html: icon(name, 19, 1.8) });
      b.addEventListener('click', () => { r.icon = name; paintIcons(); buildBreak(); paintHead(r); touch(true); });
      b.addEventListener('keydown', (e) => {
        let j = -1;
        if (e.key === 'ArrowRight') j = (idx + 1) % ICONS.length;
        if (e.key === 'ArrowLeft') j = (idx - 1 + ICONS.length) % ICONS.length;
        if (j >= 0) { e.preventDefault(); refs.icons.children[j].focus(); refs.icons.children[j].click(); }
      });
      refs.icons.appendChild(b);
    });
    paintIcons();

    // schedule
    refs.schedPanel = h('div', { class: 'sched-panel' });
    refs.err_times = h('div', { class: 'fld-error', hidden: true });
    refs.err_interval = h('div', { class: 'fld-error', hidden: true });
    const typeSeg = Segmented({ value: r.type, label: 'Schedule type', options: [
      { value: 'interval', label: 'Every so often', icon: 'refresh' },
      { value: 'fixed', label: 'At set times', icon: 'clock' }
    ], onChange: (v) => { r.type = v; if (v === 'fixed' && !r.lateSkipMin) r.lateSkipMin = 60; paintSchedule(); paintHead(r); touch(true); } });
    const typeFixed = h('span', { class: 'fld-count', text: 'Set times only', hidden: true });

    function paintSchedule() {
      const only = timesOnly(r);
      if (only && r.type !== 'fixed') { r.type = 'fixed'; if (!r.lateSkipMin) r.lateSkipMin = 60; }
      typeSeg.set(r.type);
      typeSeg.hidden = only; typeFixed.hidden = !only;
      clear(refs.schedPanel);
      if (r.type === 'interval') {
        const stepper = Stepper({ value: r.intervalMin, min: 1, max: 1440, step: 5, unit: 'min', label: 'Minutes between reminders', width: 52,
          onChange: (v) => { r.intervalMin = v; paintQuick(); paintHead(r); touch(); } });
        const quick = h('div', { class: 'chips' });
        const paintQuick = () => { for (const c of quick.children) c.setAttribute('aria-pressed', String(Number(c.dataset.v) === r.intervalMin)); };
        for (const m of QUICK_INTERVALS) {
          const c = h('button', { class: 'chipbtn', type: 'button', dataset: { v: String(m) }, text: m % 60 === 0 ? `${m / 60} h` : `${m} min` });
          c.addEventListener('click', () => { r.intervalMin = m; stepper.set(m); paintQuick(); paintHead(r); touch(true); });
          quick.appendChild(c);
        }
        paintQuick();
        const policy = Segmented({ value: r.awayPolicy || 'keep', label: 'After time away', compact: true, options: [
          { value: 'reset', label: 'Start the timer again' }, { value: 'keep', label: 'Keep counting' }
        ], onChange: (v) => { r.awayPolicy = v; touch(true); } });
        refs.schedPanel.append(
          h('div', { class: 'sched-line' }, h('span', { class: 'sched-word', text: 'Every' }), stepper, quick),
          refs.err_interval,
          h('div', { class: 'sched-line sched-sub' }, h('span', { class: 'sched-word', text: 'After you have been away' }), policy));
      } else {
        const chips = h('div', { class: 'chips times' });
        const paintTimes = () => {
          clear(chips);
          for (const t of r.times) {
            const x = h('button', { class: 'time-x', type: 'button', 'aria-label': `Remove ${t}`, html: icon('x', 13, 2.3) });
            x.addEventListener('click', () => { r.times = r.times.filter((v) => v !== t); applyGate(r); paintTimes(); paintHead(r); touch(true); });
            chips.appendChild(h('span', { class: 'timechip' }, h('span', { text: t }), x));
          }
          if (!r.times.length) chips.appendChild(h('span', { class: 'times-empty', text: timesOnly(r) ? `No times yet. ${NEED_TIME}.` : 'No times yet' }));
        };
        const timeInput = TimeField({ value: '12:00', label: 'New time' });
        const addTime = () => {
          const t = parseTime(timeInput.value);
          if (!t) return;
          if (r.times.length >= 12) { ctx.toast('Twelve times is the most one reminder can have.', 'warn'); return; }
          if (!r.times.includes(t)) r.times = [...r.times, t].sort();
          applyGate(r);
          paintTimes(); paintHead(r); touch(true);
        };
        timeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTime(); } });
        const late = Stepper({ value: r.lateSkipMin || 60, min: 5, max: 720, step: 5, unit: 'min', label: 'Skip when later than', width: 46,
          onChange: (v) => { r.lateSkipMin = v; touch(); } });
        paintTimes();
        refs.schedPanel.append(
          chips,
          h('div', { class: 'sched-line' }, timeInput, Button({ label: 'Add time', icon: 'plus', kind: 'soft', small: true, onClick: addTime })),
          refs.err_times,
          h('div', { class: 'sched-line sched-sub' }, h('span', { class: 'sched-word', text: 'After time away, skip it when it is more than' }), late, h('span', { class: 'sched-word', text: 'late' })));
      }
    }
    paintSchedule();

    // timed break: quick picks plus a custom length; a routine brings its own length and never runs shorter than it can
    const breakLine = h('div', { class: 'break-line' });
    const buildBreak = () => {
      const range = breakRange(r); const least = (range && range.min) || 5;
      if (r.breakSec > 0 && r.breakSec < least) r.breakSec = least;
      const picks = [...new Set([...BREAKS, ...(range ? [range.seconds] : [])])].filter((s) => !s || s >= least).sort((a, b) => a - b);
      let customBreak = !picks.includes(r.breakSec || 0);
      const breakChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Timed break length' });
      const breakStep = Stepper({ value: customBreak ? r.breakSec : Math.max(45, least), min: least, max: BREAK_MAX, step: 5, unit: 'sec', label: 'Break length in seconds', width: 44,
        onChange: (v) => { if (customBreak) { r.breakSec = v; touch(); } } });
      const breakCustom = h('div', { class: 'break-custom', hidden: true }, breakStep, h('span', { class: 'sched-word', text: least > 5 ? `From ${breakLabel(least)}, the shortest that does the job, up to 10 minutes.` : 'Any length up to 10 minutes.' }));
      const paintBreak = () => {
        for (const c of breakChips.children) {
          const on = c.dataset.v === 'custom' ? customBreak : (!customBreak && Number(c.dataset.v) === (r.breakSec || 0));
          c.setAttribute('aria-pressed', String(on));
        }
        breakCustom.hidden = !customBreak;
      };
      for (const sec of picks) {
        const c = h('button', { class: 'chipbtn', type: 'button', dataset: { v: String(sec) }, text: breakLabel(sec) });
        c.addEventListener('click', () => { customBreak = false; r.breakSec = sec; paintBreak(); touch(true); });
        breakChips.appendChild(c);
      }
      const customChip = h('button', { class: 'chipbtn', type: 'button', dataset: { v: 'custom' }, text: 'Custom' });
      customChip.addEventListener('click', () => {
        if (customBreak) return;
        customBreak = true;
        const typed = Number(breakStep.input.value);
        r.breakSec = typed >= least && typed <= BREAK_MAX ? typed : Math.max(45, least);
        breakStep.set(r.breakSec);
        paintBreak(); touch(true);
        breakStep.input.focus(); breakStep.input.select();
      });
      breakChips.appendChild(customChip);
      paintBreak();
      breakLine.replaceChildren(breakChips, breakCustom);
    };
    buildBreak();

    // which animation acts the reminder out
    const animDoing = h('span', { class: 'anim-doing' });
    const paintAnim = () => {
      const a = activityFor(r);
      animDoing.textContent = r.activity === 'none' ? 'Just your buddy and the message.'
        : a ? (r.activity ? a.doing : `By icon: ${a.doing.charAt(0).toLowerCase()}${a.doing.slice(1)}`) : 'This icon has no animation of its own.';
    };
    const animSel = Select({ value: r.activity || '', label: 'Animation', id: `${uid}-anim`, options: [
      { value: '', label: 'Automatic (by icon)' }, { value: 'none', label: 'None' },
      ...ACTIVITIES.map((a) => ({ value: a.id, label: a.name, group: 'Activities' }))
    ], onChange: (v) => {
      if (v) r.activity = v; else delete r.activity;
      applyGate(r);
      paintAnim(); buildBreak(); paintSchedule(); paintHead(r); touch(true);
    } });

    // medicine, vitamins and eye drops: when it was last confirmed, and an honest note about what this app can promise
    const medLast = h('div', { class: 'med-last' }, h('span', { html: icon('check', 15, 2.3) }), h('span'));
    const medNeed = h('div', { class: 'med-need', hidden: true }, h('span', { html: icon('clock', 14, 2) }), h('span', { text: `${NEED_TIME}.` }));
    const medBox = h('div', { class: 'med-box', hidden: true }, medLast, medNeed,
      h('div', { class: 'med-note' }, h('span', { html: icon('info', 14, 1.9) }), h('span', { text: MED_NOTE })));
    refs.paintMed = () => {
      const show = isGentle(r);
      medBox.hidden = !show;
      if (!show) return;
      const st = state.status;
      const it = st && Array.isArray(st.items) ? st.items.find((i) => i.id === r.id) : null;
      const ts = it && Number.isFinite(it.lastYesAt) ? it.lastYesAt : null;
      medLast.lastChild.textContent = lastConfirmedText(ts);
      medLast.classList.toggle('is-none', !ts);
      medLast.firstChild.innerHTML = icon(ts ? 'check' : 'clock', 15, ts ? 2.3 : 1.9);
      medNeed.hidden = !gated(r);
    };
    paintAnim();
    refs.paintMed();

    const footer = h('div', { class: 'rcard-foot' });
    if (!r.builtin) {
      footer.appendChild(Button({ label: 'Delete reminder', icon: 'trash', kind: 'ghost-danger', small: true, onClick: () => removeReminder(r) }));
    } else {
      footer.appendChild(h('span', { class: 'foot-note', text: 'This one comes with the app. Switch it off if you do not want it.' }));
    }

    refs.bodyInner.append(
      h('div', { class: 'editor' },
        field('Title', refs.title, { error: refs.err_title, id: `${uid}-title` }),
        field('Icon', refs.icons),
        h('div', { class: 'fld fld-wide' },
          h('div', { class: 'fld-labelrow' }, h('label', { class: 'fld-label', text: 'Message', for: `${uid}-msg` }), refs.count),
          refs.message),
        h('div', { class: 'fld fld-wide' },
          h('label', { class: 'fld-label', text: 'Animation', for: `${uid}-anim` }),
          h('div', { class: 'anim-line' }, animSel, animDoing),
          medBox),
        h('div', { class: 'fld fld-wide' }, h('div', { class: 'fld-labelrow' }, h('span', { class: 'fld-label', text: 'When' }), typeSeg, typeFixed), refs.schedPanel),
        h('div', { class: 'fld fld-wide' },
          h('div', { class: 'fld-labelrow' }, h('span', { class: 'fld-label', text: 'Timed break after Yes' }),
            h('span', { class: 'fld-count', text: 'Your buddy does it with you, step by step where it can' })),
          breakLine)),
      footer);
    paintErrors(r, check(r));
  }

  function renderAll() {
    rows.clear();
    clear(listEl);
    for (const r of list) listEl.appendChild(buildRow(r));
    empty.hidden = list.length > 0;
    if (openId && rows.has(openId)) { const keep = openId; openId = null; toggle(keep); } else openId = null;
  }

  // ---- actions ----
  async function testReminder(r) {
    save.flush();
    try {
      const res = await api.testReminder(r.id);
      if (res && res.ok) ctx.toast(`Showing "${r.title}" now.`, 'good');
      else if (res && res.reason === 'busy') ctx.toast('A reminder is already on screen.', 'warn');
      else ctx.toast('That reminder could not be shown.', 'warn');
    } catch { ctx.toast('That reminder could not be shown.', 'bad'); }
  }

  function addReminder() {
    if (list.length >= 40) { ctx.toast('That is the most reminders the app can hold.', 'warn'); return; }
    const r = {
      id: `custom-${Date.now().toString(36)}`, title: 'New reminder', message: '', icon: 'bell', enabled: true,
      type: 'interval', intervalMin: 60, times: [], awayPolicy: 'keep', lateSkipMin: 60, breakSec: 0, builtin: false
    };
    list.push(r);
    listEl.appendChild(buildRow(r));
    empty.hidden = true;
    if (openId !== r.id) toggle(r.id);
    touch(true);
    const row = rows.get(r.id);
    requestAnimationFrame(() => {
      row.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      row.refs.title.focus(); row.refs.title.select();
    });
  }

  async function removeReminder(r) {
    const ok = await ctx.confirm({ title: 'Delete this reminder?', text: `"${String(r.title).trim() || 'Untitled reminder'}" will be removed. Your points and streak stay.`,
      confirmLabel: 'Delete', danger: true, iconName: 'trash' });
    if (!ok) return;
    list = list.filter((x) => x !== r);
    const row = rows.get(r.id);
    if (row) row.el.remove();
    rows.delete(r.id);
    if (openId === r.id) openId = null;
    empty.hidden = list.length > 0;
    touch(true);
  }

  async function restoreDefaults() {
    const ok = await ctx.confirm({ title: 'Restore the default reminders?', text: 'Your own reminders and any edits will be replaced by the five suggested ones.',
      confirmLabel: 'Restore', danger: true, iconName: 'undo' });
    if (!ok) return;
    save.cancel(); editSeq += 1; saveSeq += 1;
    try {
      const out = await api.resetReminders();
      if (Array.isArray(out)) {
        list = clone(out);
        state.settings.reminders = out;
        if (state.settings.water) state.settings.water.spread = true;
        openId = null;
        renderAll();
        ctx.saveState('saved');
        paintClose();
        ctx.toast('Default reminders are back.', 'good');
      } else ctx.toast((out && out.error) || 'The defaults could not be restored.', 'warn');
    } catch { ctx.toast('The defaults could not be restored.', 'bad'); }
  }

  renderAll();
  paintClose();

  return {
    el,
    onSettings(next) {
      // the water goal sets the rhythm of the water reminder
      const mine = list.find((r) => r.id === 'water'); const now = (next && next.reminders || []).find((r) => r.id === 'water');
      if (mine && now && mine.intervalMin !== now.intervalMin) { mine.intervalMin = now.intervalMin; renderAll(); }
      paintClose();
    },
    tick() { for (const r of list) { const row = rows.get(r.id); if (row) { const nt = nextText(r); row.refs.next.textContent = nt; row.refs.dot.hidden = !nt; } } },
    onStatus() { for (const r of list) paintHead(r); },
    onHide() { save.flush(); }
  };
}
