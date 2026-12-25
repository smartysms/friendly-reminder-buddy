// Progress: points, streaks, the run of Yes with its medals, today's answers and the last two weeks.
import { h, icon, clear, Button } from '../ui.js';

const DAYS = 14;
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DEFAULT_MILESTONES = [3, 5, 10, 25];
const LEVELS = ['disappointed', 'sulking', 'annoyed', 'angry', 'furious', 'maximum'];
const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const whole = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

/** A medal drawn in SVG. `n` is always a whole number made here, never text from outside. */
function medalSvg(n, tier, earned) {
  const size = n > 99 ? 11 : n > 9 ? 13.5 : 15.5;
  return `<svg class="medal-svg medal-t${tier}${earned ? ' is-earned' : ''}" width="52" height="60" viewBox="0 0 52 60" aria-hidden="true">`
    + '<path class="m-ribbon" d="M16.5 31.5L11 56.5l8.2-4.4 4.3 6.4 4-21.5z"/>'
    + '<path class="m-ribbon m-ribbon-2" d="M35.5 31.5L41 56.5l-8.2-4.4-4.3 6.4-4-21.5z"/>'
    + '<circle class="m-rim" cx="26" cy="22" r="19.5"/>'
    + '<circle class="m-face" cx="26" cy="22" r="15.2"/>'
    + '<path class="m-shine" d="M15.5 17.5a11.5 11.5 0 0 1 9.5-6.8"/>'
    + `<text class="m-num" x="26" y="22" font-size="${size}" text-anchor="middle" dominant-baseline="central">${n}</text>`
    + '</svg>';
}

export function createProgress(ctx) {
  const { api, state } = ctx;

  const stat = (ic, label, tone) => {
    const num = h('div', { class: 'stat-num', text: '0' });
    const sub = h('div', { class: 'stat-sub' });
    const node = h('div', { class: `stat stat-${tone}` },
      h('div', { class: 'stat-ic', html: icon(ic, 19, 1.9) }),
      h('div', { class: 'stat-label', text: label }), num, sub);
    return { node, num, sub };
  };
  const points = stat('sparkle', 'Points', 'accent');
  const streak = stat('flame', 'Daily streak', 'warm');
  const best = stat('star', 'Best streak', 'plain');
  const total = stat('check', 'Times you said yes', 'good');

  // run of Yes: current run, next milestone, medals
  const runNum = h('div', { class: 'run-num', text: '0' });
  const runSub = h('div', { class: 'run-sub' });
  const runNextLabel = h('div', { class: 'run-next-label' });
  const runFill = h('div', { class: 'run-fill' });
  const runBar = h('div', { class: 'run-bar', role: 'progressbar', 'aria-valuemin': '0' }, runFill);
  const runNextSub = h('div', { class: 'run-next-sub' });
  const medals = h('div', { class: 'medals' });
  const runTitle = h('h2', { class: 'group-title', text: 'Yes in a row' });
  const runCard = h('div', { class: 'run-card' },
    h('div', { class: 'run-now' }, h('div', { class: 'run-ic', html: icon('bolt', 20, 1.9) }), h('div', null, runNum, runSub)),
    h('div', { class: 'run-next' }, runNextLabel, runBar, runNextSub),
    medals);

  const today = h('div', { class: 'today' });
  const chart = h('div', { class: 'chart', role: 'img' });
  const chartEmpty = h('p', { class: 'chart-empty', text: 'Nothing yet. Your first Yes starts the chart.', hidden: true });
  const legend = h('div', { class: 'legend' },
    h('span', { class: 'legend-item' }, h('i', { class: 'sw sw-yes' }), 'Yes'),
    h('span', { class: 'legend-item' }, h('i', { class: 'sw sw-snooze' }), 'Snoozed'),
    h('span', { class: 'legend-item' }, h('i', { class: 'sw sw-no' }), 'Not now'));

  const rule = (ic, tone, text) => h('li', { class: `rule rule-${tone}` }, h('span', { class: 'rule-ic', html: icon(ic, 16, 2) }), h('span', { text }));
  const rules = h('div', { class: 'rules' },
    h('ul', { class: 'rule-list' },
      rule('check', 'good', 'Every Yes adds points and extends your run.'),
      rule('x', 'bad', 'A No ends the run.'),
      rule('clock', 'calm', 'Snooze, dismiss and unanswered reminders never break a run or a daily streak.'),
      rule('flame', 'warm', 'A daily streak grows on each day with at least one Yes.')),
    h('div', { class: 'ladder-wrap' },
      h('p', { class: 'ladder-text', text: 'Each No makes your buddy one step grumpier, up to level 6: disappointed, sulking, annoyed, angry, furious, maximum. Snooze, dismiss and unanswered reminders never raise it. One Yes brings relief and resets it to calm.' }),
      h('ol', { class: 'ladder', 'aria-hidden': 'true' }, LEVELS.map((name, i) => h('li', { class: `ladder-step l${i + 1}` }, h('b', { text: String(i + 1) }), h('span', { text: name }))))));

  const resetBtn = Button({ label: 'Reset progress', icon: 'undo', kind: 'ghost-danger', small: true, onClick: reset });

  const el = h('section', { class: 'section' },
    h('header', { class: 'section-head' },
      h('div', null,
        h('h1', { class: 'section-title', text: 'Progress' }),
        h('p', { class: 'section-sub', text: 'Every Yes earns points. One Yes a day keeps your streak alive.' }))),
    h('div', { class: 'stats' }, points.node, streak.node, best.node, total.node),
    runTitle, runCard,
    h('h2', { class: 'group-title', text: 'Today' }), today,
    h('div', { class: 'chart-head' }, h('h2', { class: 'group-title', text: 'Last 14 days' }), legend),
    h('div', { class: 'chart-card' }, chart, chartEmpty),
    h('h2', { class: 'group-title', text: 'How it works' }), rules,
    h('div', { class: 'section-foot' },
      h('span', { class: 'foot-note' }, h('span', { html: icon('info', 15, 1.9) }), h('span', { text: 'Progress is stored only on this computer.' })),
      resetBtn));

  function paintRun(st) {
    // these fields arrive with newer versions of the main process; without them the card stays away
    const known = st.combo !== undefined || st.bestCombo !== undefined || Array.isArray(st.badges) || st.nextMilestone !== undefined;
    runTitle.hidden = !known; runCard.hidden = !known;
    if (!known) return;
    const combo = whole(st.combo);
    const bestCombo = Math.max(combo, whole(st.bestCombo));
    const badges = Array.isArray(st.badges) ? st.badges.filter((b) => b && whole(b.milestone) > 0) : [];
    const listed = Array.isArray(st.milestones) && st.milestones.length ? st.milestones.map(whole).filter(Boolean) : DEFAULT_MILESTONES;
    const milestones = [...new Set([...listed, ...badges.map((b) => whole(b.milestone))])].sort((a, b) => a - b).slice(0, 8);
    const next = whole(st.nextMilestone);

    runNum.textContent = String(combo);
    runSub.textContent = bestCombo > 0 ? `Your best run is ${bestCombo}` : 'Say Yes to start a run';
    if (next > 0) {
      const left = Math.max(0, next - combo);
      runNextLabel.textContent = `Next milestone: ${next} in a row`;
      runNextSub.textContent = left === 0 ? 'Reached' : `${plural(left, 'more Yes', 'more Yes')} to go`;
      runFill.style.width = `${Math.min(100, Math.max(0, (combo / next) * 100))}%`;
      runBar.setAttribute('aria-valuemax', String(next));
      runBar.setAttribute('aria-valuenow', String(Math.min(combo, next)));
      runBar.setAttribute('aria-label', `${combo} of ${next} Yes answers in a row`);
    } else {
      runNextLabel.textContent = 'Every milestone reached';
      runNextSub.textContent = 'Keep the run going as long as you like.';
      runFill.style.width = '100%';
      runBar.setAttribute('aria-valuemax', '1'); runBar.setAttribute('aria-valuenow', '1');
      runBar.setAttribute('aria-label', 'Every milestone reached');
    }

    clear(medals);
    milestones.forEach((m, i) => {
      const badge = badges.find((b) => whole(b.milestone) === m);
      const when = badge && Number.isFinite(Number(badge.at)) ? new Date(Number(badge.at)) : null;
      const date = when && !Number.isNaN(when.getTime()) ? `${when.getDate()} ${MONTH[when.getMonth()]}` : '';
      const tip = badge ? `${m} Yes in a row${date ? `, earned on ${date}` : ', earned'}` : `Say Yes ${m} times in a row to earn this medal`;
      medals.appendChild(h('div', { class: `medal${badge ? ' is-earned' : ''}`, title: tip, role: 'img', 'aria-label': tip },
        h('span', { class: 'medal-art', html: medalSvg(m, Math.min(4, i + 1), !!badge) }),
        h('span', { class: 'medal-cap', text: badge ? (date || 'Earned') : `${m} in a row` })));
    });
  }

  function paint() {
    const st = state.status;
    if (!st) return;
    points.num.textContent = String(st.points || 0);
    points.sub.textContent = `${(state.settings.scheduler.pointsPerYes || 10)} or more per Yes`;
    streak.num.textContent = String(st.streak || 0);
    streak.sub.textContent = st.streak > 0 ? plural(st.streak, 'day in a row', 'days in a row') : 'Say Yes today to start one';
    best.num.textContent = String(st.bestStreak || 0);
    best.sub.textContent = st.bestStreak > 0 ? plural(st.bestStreak, 'day', 'days') : 'Not set yet';
    total.num.textContent = String(st.totalYes || 0);
    total.sub.textContent = 'Since you started';

    paintRun(st);

    const t = st.today || { yes: 0, no: 0, snooze: 0 };
    clear(today);
    const pill = (ic, n, label, tone) => h('div', { class: `pill pill-${tone}` },
      h('span', { class: 'pill-ic', html: icon(ic, 17, 2) }), h('strong', { text: String(n) }), h('span', { text: label }));
    today.append(pill('check', t.yes, 'yes', 'good'), pill('clock', t.snooze, 'snoozed', 'calm'), pill('x', t.no, 'not now', 'bad'));

    const history = st.history || {};
    const days = [];
    const base = new Date(); base.setHours(12, 0, 0, 0);
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, 12);
      const v = history[dayKey(d)] || { yes: 0, no: 0, snooze: 0 };
      days.push({ d, yes: v.yes || 0, no: v.no || 0, snooze: v.snooze || 0, today: i === 0 });
    }
    const max = Math.max(1, ...days.map((x) => x.yes + x.no + x.snooze));
    const any = days.some((x) => x.yes + x.no + x.snooze > 0);
    clear(chart);
    chart.setAttribute('aria-label', any
      ? `Answers for the last ${DAYS} days. Today: ${t.yes} yes, ${t.snooze} snoozed, ${t.no} not now.`
      : 'No answers in the last 14 days yet.');
    for (const x of days) {
      const sum = x.yes + x.no + x.snooze;
      const seg = (n, cls) => (n > 0 ? h('i', { class: `seg-bar ${cls}`, style: `height:${(n / max) * 100}%` }) : null);
      const col = h('div', { class: `col${x.today ? ' is-today' : ''}`,
        title: `${WEEKDAY[x.d.getDay()]} ${x.d.getDate()}: ${x.yes} yes, ${x.snooze} snoozed, ${x.no} not now` },
        h('div', { class: 'col-count', text: sum ? String(sum) : '' }),
        h('div', { class: 'col-bar' }, seg(x.no, 'b-no'), seg(x.snooze, 'b-snooze'), seg(x.yes, 'b-yes')),
        h('div', { class: 'col-day', text: x.today ? 'Today' : WEEKDAY[x.d.getDay()].slice(0, 2) }),
        h('div', { class: 'col-date', text: String(x.d.getDate()) }));
      chart.appendChild(col);
    }
    chartEmpty.hidden = any;
    chart.classList.toggle('is-empty', !any);
  }

  async function reset() {
    const ok = await ctx.confirm({ title: 'Reset your progress?', text: 'Points, streaks, medals and the history chart go back to zero. Your reminders and characters stay.',
      confirmLabel: 'Reset', danger: true, iconName: 'undo' });
    if (!ok) return;
    try { ctx.setStatus(await api.resetProgress()); ctx.toast('Progress was reset.', 'neutral'); }
    catch { ctx.toast('Progress could not be reset.', 'bad'); }
  }

  paint();
  return { el, onShow: paint, onStatus: paint };
}
