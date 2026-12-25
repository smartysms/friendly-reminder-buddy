// The "Activities" tab: every predefined activity, acted out on the character on stage.
import { h, icon, Button } from '../ui.js';
import { ACTIVITIES, activityNoLine } from '../../../shared/activities.js';
import { ANGER_NAMES } from '../../../shared/copy.js';
import { Badge, drawable } from './controls.js';
import { tierLine } from './states.js';

/**
 * @param {{ pv: object, play: (row: HTMLElement|null, fn: Function, opts?: object) => Promise<boolean>, level: () => number }} S
 */
export function createActivities(S) {
  const pv = S.pv;
  const tierHost = h('div');
  const list = h('div', { class: 'act-list' });
  const el = h('div', { class: 'act' },
    h('p', { class: 'st-intro', text: 'What your buddy acts out when a reminder uses one of these. "If No" shows the little consequence at the level the Try it tab is on.' }),
    tierHost, h('h3', { class: 'st-group', text: 'Activities' }), list);

  for (const a of ACTIVITIES) {
    const row = h('div', { class: 'actrow', dataset: { activity: a.id } });
    const doIt = Button({ label: 'Do it', icon: 'play', kind: 'soft', small: true, title: `${a.name}: play the animation`, onClick: () => S.play(row, async ({ ch, step, wait }) => {
      pv.setCaption({ kicker: a.name, line: pv.activity.can(a) ? a.doing : 'This one needs hands, so this character skips it.', follow: a.gentle ? 'Gentle wording, set times only, and it shows when you last confirmed.' : '' });
      ch.setMood('happy');
      const done = await step(pv.activity.perform(a));
      if (done) { ch.setMood('content'); await wait(0.5); }
    }) });
    const ifNo = Button({ label: 'If No', icon: 'x', kind: 'quiet', small: true, title: `${a.name}: what a No looks like`, onClick: () => {
      const lv = Math.min(6, Math.max(1, S.level()));
      return S.play(row, async ({ ch, step, wait }) => {
        pv.setCaption({ tone: 'bad', kicker: `If you say No (level ${lv}: ${ANGER_NAMES[lv]})`, line: activityNoLine(a) });
        pv.activity.consequence(a, lv).catch(() => {});
        await step(pv.performer.anger(lv));
        await wait(1.2);
        pv.performer.calm();
        ch.setMood('neutral');
      });
    } });
    row.append(
      h('span', { class: 'act-ic', html: icon(drawable(a.icon), 17, 1.8) }),
      h('div', { class: 'st-text' },
        h('div', { class: 'st-name' }, h('span', { text: a.name }), a.gentle ? Badge('Gentle', 'accent', 'Gentle wording, set times only, shows when you last confirmed') : null),
        h('div', { class: 'st-when', text: a.doing })),
      h('div', { class: 'act-btns' }, doIt, ifNo));
    list.appendChild(row);
  }

  function refresh() {
    tierHost.textContent = '';
    if (pv.character) tierHost.appendChild(tierLine(pv.character));
  }
  refresh();
  return { el, refresh };
}
