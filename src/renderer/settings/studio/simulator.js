// "Try it": answer a pretend reminder and watch the real reaction logic. It runs on its own Scheduler
// that lives only in memory: it never reads or writes the user's reminders, points, streak or badges.
import { h, icon, Button, Switch } from '../ui.js';
import { Scheduler, MAX_LEVEL, MILESTONES, MILESTONE_BONUS, defaultSchedulerSettings } from '../../../shared/scheduler.js';
import { getActivity, activityYesLine, activityNoLine, quenches } from '../../../shared/activities.js';
import { ANGER_NAMES, askKicker, noLines, snoozeLine, reliefLine, stayLine, stayAgainLine, milestoneLines, badgeInfo } from '../../../shared/copy.js';
import { Meter } from './controls.js';

const MIN = 60000;
const PRETEND = {
  id: 'try-it', title: 'Drink water', message: 'A few sips now.', icon: 'water', enabled: true, type: 'interval', intervalMin: 30,
  times: [], awayPolicy: 'keep', lateSkipMin: 60, breakSec: 0, builtin: false, activity: 'water'
};

/**
 * @param {{ pv: object, play: (row: HTMLElement|null, fn: Function, opts?: object) => Promise<boolean>, stayDefault: boolean }} S
 */
export function createSimulator(S) {
  const pv = S.pv;
  const activity = getActivity(PRETEND.activity);
  let now = Date.now();
  let stayOn = S.stayDefault !== false;
  let sched = null;
  let idleTurn = 0;
  let lastCombo = 0;

  // ---- view ------------------------------------------------------------------------------------
  const meter = Meter({ level: 0 });
  meter.classList.add('meter-big');
  const levelName = h('div', { class: 'sim-level-name' });
  const levelSub = h('div', { class: 'sim-level-sub' });
  const stat = (label) => { const b = h('b'); const s = h('span', { text: label }); const el = h('div', { class: 'sim-stat' }, b, s); return { el, b, s }; };
  const sRun = stat('Run of Yes'); const sPoints = stat('Points'); const sStreak = stat('Daily streak'); const sNext = stat('Milestone');
  const badges = h('div', { class: 'sim-badges' });
  const yesBtn = Button({ label: 'Yes', icon: 'check', kind: 'primary', onClick: () => answer('yes') });
  const noBtn = Button({ label: 'No', icon: 'x', kind: 'quiet', onClick: () => answer('no') });
  const snoozeBtn = Button({ label: 'Snooze', icon: 'clock', kind: 'quiet', onClick: () => answer('snooze') });
  const stayNote = h('p', { class: 'sim-note', hidden: true }, h('span', { html: icon('warning', 15, 1.9) }),
    h('span', { text: 'Level 6 with "Stay until Yes" on: it stays on screen until you say Yes. Snooze is off, exactly like the real thing.' }));
  const staySwitch = Switch({ checked: stayOn, label: 'Stay until Yes at level 6 (preview only)', onChange: (v) => {
    stayOn = v;
    sched.settings.stayAtMax = v;
    if (!v && sched.active && sched.active.stay) release();
    paint();
  } });
  const resetBtn = Button({ label: 'Reset', icon: 'undo', kind: 'ghost', small: true, title: 'Back to calm, zero points', onClick: () => reset(true) });

  const el = h('div', { class: 'sim' },
    h('div', { class: 'sim-card' },
      h('div', { class: 'sim-level' }, meter, h('div', { class: 'sim-level-text' }, levelName, levelSub), resetBtn),
      h('div', { class: 'sim-stats' }, sRun.el, sPoints.el, sStreak.el, sNext.el),
      badges),
    h('div', { class: 'sim-answers', role: 'group', 'aria-label': 'Answer the pretend reminder' }, yesBtn, noBtn, snoozeBtn),
    stayNote,
    h('div', { class: 'sim-row' },
      h('div', { class: 'sim-row-text' }, 'Stay until Yes at level 6', h('small', { text: 'Preview only. The real switch is under Behaviour.' })), staySwitch),
    h('div', { class: 'sim-how' },
      h('h3', null, h('span', { html: icon('info', 15, 1.9) }), h('span', { text: 'How it works' })),
      h('ul', null,
        h('li', { text: `Every No raises the level by one, up to ${MAX_LEVEL}: ${ANGER_NAMES.slice(1).map((n) => n.toLowerCase()).join(', ')}. One Yes brings it straight back to calm.` }),
        h('li', { text: 'At level 6 the character stays on screen until you say Yes; Snooze and dismiss do nothing then. Switch off "Stay until I say Yes at level 6" under Behaviour and it leaves and comes back later instead, still at level 6.' }),
        h('li', { text: `Runs of ${MILESTONES.join(', ')} Yes answers in a row are milestones: a celebration, a badge and bonus points (${MILESTONES.map((m) => MILESTONE_BONUS[m]).join(', ')}).` }),
        h('li', { text: 'Each Yes is worth 10 points, plus 1 for every day of your daily streak after the first (up to 10 extra).' }),
        h('li', { text: 'A reminder you do not answer never raises the level. It quietly comes back later.' }),
        h('li', { text: 'Medicine, vitamins and eye drops climb the same six levels. They keep their gentle wording and show when you last confirmed.' }))),
    h('p', { class: 'sim-safe' }, h('span', { html: icon('shield', 14, 1.9) }), h('span', { text: 'A practice run. Your real points, streak and reminders are not touched.' })));

  // ---- model -----------------------------------------------------------------------------------
  const level = () => { const it = sched.status(now).items[0]; return it ? it.refusals : 0; };
  const staying = () => !!(sched.active && sched.active.stay);
  function openVisit() { if (!sched.active) sched.triggerNow(PRETEND.id, { now }); }
  function nextVisit(afterMin) {
    sched.visitEnded({ now });
    now += Math.max(1, afterMin || 1) * MIN;
    openVisit();
  }
  /** The stay switch was turned off while it was staying: the visit ends the ordinary way. */
  function release() {
    sched.active.stay = false; sched.active.answered = true;
    nextVisit(sched.settings.askAgainMin);
    pv.performer.calm();
    try { pv.activity.stop(); } catch { /* nothing held */ }
    pv.restMood = `angry${level()}`;
    pv.idle();
    askCaption();
  }

  function pop(s, text) {
    if (s.b.textContent !== text && s.b.textContent !== '') { s.el.classList.remove('is-pop'); void s.el.offsetWidth; s.el.classList.add('is-pop'); }
    s.b.textContent = text;
  }

  function paint(newBadge) {
    const st = sched.status(now);
    const lv = level();
    meter.set(lv);
    meter.setAttribute('aria-label', `Anger level ${lv} of ${MAX_LEVEL}`);
    levelName.textContent = ANGER_NAMES[lv] || 'Calm';
    levelSub.textContent = lv ? (staying() ? `Level ${lv} of ${MAX_LEVEL}, staying` : `Level ${lv} of ${MAX_LEVEL}`) : 'Level 0 of 6';
    pop(sRun, String(st.combo));
    pop(sPoints, String(st.points));
    pop(sStreak, st.streak === 1 ? '1 day' : `${st.streak} days`);
    sNext.b.textContent = st.nextMilestone ? `${st.combo}/${st.nextMilestone}` : 'All 4';
    sNext.s.textContent = st.nextMilestone ? 'Milestone' : 'All reached';
    sNext.el.title = st.nextMilestone ? `${st.nextMilestone - st.combo} more Yes in a row to reach ${st.nextMilestone}` : 'Every milestone reached';
    badges.textContent = '';
    for (const m of MILESTONES) {
      const won = st.badges.some((b) => b.milestone === m);
      const info = badgeInfo(m);
      badges.appendChild(h('span', { class: `sim-badge${won ? ' is-won' : ''}${newBadge === m ? ' is-new' : ''}`, title: won ? `${info.name}: ${m} in a row` : `Say Yes ${m} times in a row` },
        h('span', { html: icon('star', 13, 1.9) }), h('span', { text: won ? info.name : `${m} in a row` })));
    }
    const stay = staying();
    snoozeBtn.disabled = stay;
    snoozeBtn.title = stay ? 'Off while it stays at level 6' : '';
    stayNote.hidden = !stay;
    lastCombo = st.combo;
  }

  function askCaption() {
    const lv = level();
    if (staying()) { pv.setCaption({ tone: 'bad', kicker: 'Level 6: staying', line: stayLine(), follow: 'Only Yes sends it away.' }); return; }
    pv.setCaption({ tone: lv >= 3 ? 'warn' : 'calm', kicker: askKicker(lv) || 'Pretend reminder', line: activity ? activity.title : PRETEND.title,
      follow: lv ? `It came back at level ${lv}. Answer below.` : 'Answer below to see what happens.' });
  }

  async function answer(kind) {
    if (!pv.character) return;
    openVisit();
    const wasStaying = staying();
    const res = sched.answer(kind, { now, snoozeMin: 10, rewardFactor: 1, stay: stayOn });
    if (!res) return;                                   // Snooze while it stays: ignored, like the overlay
    paint(res.badge ? res.milestone : null);

    if (kind === 'yes') {
      try { pv.activity.cheerUp(); } catch { /* no consequence on stage */ }
      nextVisit(PRETEND.intervalMin);
      pv.restMood = 'neutral';
      await S.play(null, async ({ step, wait }) => {
        if (quenches(activity, res.prevLevel)) {
          pv.setCaption({ tone: 'calm', kicker: 'Yes', line: 'Tssss...', follow: 'Cooling down.' });
          await step(pv.performer.quench(pv.activity, res.prevLevel));
        }
        if (res.prevLevel > 0) {
          pv.setCaption({ tone: 'good', kicker: wasStaying ? 'Yes, at last' : 'Yes', line: reliefLine() });
          await step(pv.performer.relief());
        }
        const chips = [{ text: `+${res.pointsAwarded} points`, kind: 'good' }, { text: `Run of ${res.combo}` }];
        if (res.streakGrew) chips.push({ text: `Daily streak ${res.streak}` });
        if (res.milestone) {
          const m = milestoneLines(res.milestone); const b = badgeInfo(res.milestone);
          chips.unshift({ text: `Badge: ${b.name}`, kind: 'accent' });
          pv.setCaption({ tone: 'good', kicker: `Milestone, +${MILESTONE_BONUS[res.milestone]} bonus`, line: m.line, follow: b.line, chips });
        } else {
          pv.setCaption({ tone: 'good', kicker: 'Yes', line: activity ? activityYesLine(activity) : 'Nice one!', chips });
        }
        try { pv.activity.reward(activity); } catch { /* optional flourish */ }
        await step(pv.performer.cheer({ milestone: res.milestone || 0, activity }));
        await wait(res.milestone ? 1.4 : 0.9);
        askCaption();
      }, { keepAnger: res.prevLevel > 0 });
      return;
    }

    if (kind === 'no') {
      const lv = res.level;
      if (wasStaying) {
        const turn = idleTurn++;
        pv.restMood = 'angry6';
        await S.play(null, async ({ step }) => {
          pv.setCaption({ tone: 'bad', kicker: 'Level 6: staying', line: stayAgainLine(), follow: 'Only Yes sends it away.' });
          await step(pv.performer.maxIdle(turn));
        }, { keepAnger: true, keepPlace: true });
        return;
      }
      const lines = noLines(lv, res.againInMin);
      if (!res.stay) nextVisit(sched.settings.askAgainMin);
      pv.restMood = `angry${lv}`;
      idleTurn = 0;
      await S.play(null, async ({ step, wait }) => {
        pv.setCaption({ tone: 'bad', kicker: `No. Level ${lv} of ${MAX_LEVEL}: ${ANGER_NAMES[lv]}`, line: lines.line,
          follow: res.stay ? 'It is not leaving.' : (activity ? activityNoLine(activity) : lines.follow), chips: lv >= MAX_LEVEL && !res.stay ? [{ text: 'Top level' }] : [] });
        try { pv.activity.consequence(activity, lv, { hold: res.stay }); } catch { /* optional cartoon */ }
        await step(pv.performer.anger(lv, { stay: res.stay }));
        await wait(res.stay ? 0.5 : 1.1);
        if (!res.stay) pv.performer.calm();
        askCaption();
      });
      paint();
      return;
    }

    // snooze
    nextVisit(10);
    await S.play(null, async ({ step, wait }) => {
      pv.setCaption({ kicker: 'Snooze', line: snoozeLine(10), follow: 'The level, your run and your streak stay as they are.' });
      await step(pv.performer.snooze());
      await wait(1.1);
      askCaption();
    });
  }

  function reset(show) {
    now = Date.now();
    sched = new Scheduler({ reminders: [PRETEND], settings: { ...defaultSchedulerSettings(), stayAtMax: stayOn }, now });
    idleTurn = 0; lastCombo = 0;
    for (const s of [sRun, sPoints, sStreak]) s.b.textContent = '';
    openVisit();
    paint();
    pv.restMood = 'neutral';
    if (show && pv.character) S.play(null, async ({ ch, step }) => { askCaption(); ch.setMood('greet'); await step(ch.act('greet')); });
  }

  reset(false);

  return {
    el,
    level,
    /** Called when the tab is shown or a new character is on stage. */
    show() { paint(); if (pv.character && !pv.busy) askCaption(); },
    /** Leaves the level-6 hold and returns to the resting look (used when another tab takes the stage). */
    leave() { if (pv.character) { pv.restMood = 'neutral'; } },
    reset
  };
}
