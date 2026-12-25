// The "States" tab of the character studio: every moment a character can be in, with a play button,
// one line about when it happens, and whether the model shows it itself or the app simulates it.
import { h, icon } from '../ui.js';
import { ANGER_NAMES, milestoneLines, badgeInfo, reliefLine, snoozeLine, stayLine } from '../../../shared/copy.js';
import { Badge, Meter } from './controls.js';

const ANGER_WHEN = [
  '',
  'First No. A small pout, then it leaves and asks again later.',
  'Second No in a row. Arms crossed, turns away.',
  'Third No. Taps its foot, with an anger mark.',
  'Fourth No. Stomps hard enough to shake the bubble.',
  'Fifth No. Steam, a red glow, and it comes closer.',
  'Sixth No. A storm cloud. With "Stay until Yes" on, it does not leave.'
];

const anger = (level) => ({
  id: `anger${level}`, level, name: ANGER_NAMES[level], when: ANGER_WHEN[level],
  source: { emotion: level <= 2 ? 'angry1' : level <= 4 ? 'angry2' : 'angry3' },
  play: (pv) => async ({ step, wait }) => {
    pv.setCaption({ tone: 'bad', kicker: `Level ${level} of 6`, line: ANGER_NAMES[level], follow: level === 6 ? stayLine() : '' });
    await step(pv.performer.anger(level));
    await wait(level >= 5 ? 1.3 : 0.7);
    pv.performer.calm();
  }
});

export const STATE_GROUPS = [
  { title: 'Arriving', items: [
    { id: 'walkin', name: 'Walk in', when: 'A reminder is due: it walks in from the side of the screen.', source: { slot: 'walk' },
      play: (pv) => async ({ ch, step, wait }) => {
        ch.place(pv.offstage(1), -Math.PI / 2);
        ch.setMood('neutral');
        await wait(0.15);
        await step(ch.walkTo(0, 'normal'));
        await step(ch.turnTo((ch.standTurn || 0) * ch.pointDir));
        await wait(0.3);
      } },
    { id: 'greet', name: 'Greet', when: 'Right after it arrives, before it asks.', source: { emotion: 'greet' },
      play: (pv) => async ({ ch, step, wait }) => { ch.setMood('greet'); await step(ch.act('greet')); await wait(0.2); } },
    { id: 'ask', name: 'Asking', when: 'While it waits for your answer. It watches the cursor.', source: { slot: 'idle' },
      play: (pv) => async ({ ch, step, wait }) => {
        pv.setCaption({ kicker: 'Drink water', line: 'Time for some water?', follow: 'Move the mouse over the stage: it follows you.', chips: [{ text: 'Yes' }, { text: 'Not now' }, { text: 'Snooze' }] });
        ch.setMood('neutral');
        await step(ch.act('nod'));
        await wait(3.2);
      } }
  ] },
  { title: 'When you say Yes', items: [
    { id: 'happy', name: 'Happy', when: 'You answered Yes.', source: { emotion: 'happy' },
      play: (pv) => async ({ step, wait }) => {
        pv.setCaption({ tone: 'good', kicker: 'Yes', line: 'Nice one!', chips: [{ text: '+10 points', kind: 'good' }] });
        await step(pv.performer.cheer());
        await wait(0.6);
      } },
    { id: 'milestone', name: 'Milestone celebration', when: 'Runs of 3, 5, 10 and 25 Yes answers in a row.', source: { emotion: 'happy' },
      play: (pv) => async ({ step, wait }) => {
        const m = milestoneLines(5); const b = badgeInfo(5);
        pv.setCaption({ tone: 'good', kicker: 'Milestone', line: m.line, follow: m.follow, chips: [{ text: `Badge: ${b.name}`, kind: 'accent' }, { text: '+25 bonus', kind: 'good' }] });
        await step(pv.performer.cheer({ milestone: 5 }));
        await wait(0.8);
      } },
    { id: 'relief', name: 'Relief', when: 'Yes after one or more refusals: it breathes out, then cheers.', source: { emotion: 'happy' },
      play: (pv) => async ({ ch, step, wait }) => {
        ch.setMood('angry3'); pv.stage.setMood('angry3');
        await wait(0.7);
        pv.setCaption({ tone: 'good', kicker: 'Yes, at last', line: reliefLine() });
        await step(pv.performer.relief());
        await step(pv.performer.cheer());
        await wait(0.4);
      } }
  ] },
  { title: 'When you say No', items: [1, 2, 3, 4, 5, 6].map(anger) },
  { title: 'Other moments', items: [
    { id: 'sad', name: 'Sad', when: 'A reminder went unanswered and it gives up for now.', source: { emotion: 'sad' },
      play: (pv) => async ({ step, wait }) => {
        pv.setCaption({ kicker: 'No answer', line: 'I will come back later.' });
        await step(pv.performer.sad());
        await wait(0.6);
      } },
    { id: 'snooze', name: 'Snooze', when: 'You asked for a few more minutes. A nod, no anger.', source: { slot: 'nod' },
      play: (pv) => async ({ step, wait }) => {
        pv.setCaption({ kicker: 'Snooze', line: snoozeLine(10) });
        await step(pv.performer.snooze());
        await wait(0.9);
      } },
    { id: 'rest', name: 'Eye rest', when: 'During a timed break, while the screen is dimmed.', source: { slot: 'idle' },
      play: (pv) => async ({ ch, wait }) => {
        pv.setCaption({ kicker: 'Rest break', line: 'Look at something far away.', follow: 'The screen dims and it rests with you until the break ends.' });
        pv.setDim(true);
        ch.setMood('rest'); pv.stage.setMood('calm');
        await wait(4.2);
        pv.setDim(false);
        ch.setMood('happy'); pv.stage.setMood('happy');
        await wait(0.9);
      } },
    { id: 'game', name: 'Game mode', when: 'A game or fullscreen app is in front: a small corner view that never takes the keyboard.', source: { emotion: 'greet' },
      play: (pv) => async ({ ch, step, wait }) => {
        pv.baseScale = 0.55;
        pv.setCaption({ kicker: 'Small corner view', line: 'Water break?', follow: 'Answer with the keys, without leaving the game.', keys: ['Ctrl+Alt+Y', 'Ctrl+Alt+N', 'Ctrl+Alt+S'] });
        const corner = pv.offstage(1) * 0.42;
        ch.place(pv.offstage(1), -Math.PI / 2);
        ch.setMood('neutral');
        await wait(0.3);
        await step(ch.walkTo(corner, 'normal'));
        await step(ch.turnTo((ch.standTurn || 0) * ch.pointDir));
        ch.setMood('greet');
        await step(ch.act('greet'));
        await wait(1.6);
        await step(ch.turnTo(Math.PI / 2, 0.4));
        await step(ch.walkTo(pv.offstage(1), 'normal'));
        pv.baseScale = 1;
        ch.place(0, (ch.standTurn || 0) * ch.pointDir);
      } },
    { id: 'walkout', name: 'Walk out', when: 'After your answer it waves and leaves the way it came.', source: { slot: 'walk' },
      play: (pv) => async ({ ch, step, wait }) => {
        ch.setMood('content');
        await step(ch.act('waveBye'));
        await step(ch.turnTo(Math.PI / 2, 0.4));
        await step(ch.walkTo(pv.offstage(1), 'happy'));
        await wait(0.7);
        ch.setMood('neutral');
        await step(ch.walkTo(0, 'normal'));
        await step(ch.turnTo((ch.standTurn || 0) * ch.pointDir));
      } }
  ] }
];

/** Does the model show this itself (its own face shapes or clips), or does the app simulate it? */
export function sourceOf(ch, source) {
  if (!ch || ch.kind !== 'model') return { native: true, text: 'Pip has its own face and motion for this.' };
  const m = ch.mapping || {};
  if (source.emotion) {
    const l = (ch.labels && ch.labels[source.emotion]) || {};
    return { native: l.face === 'native' || l.body === 'clip', text: l.text || '' };
  }
  const clip = m[source.slot] && m[source.slot].clip;
  if (clip) return { native: true, text: `Its own animation: ${clip}` };
  const builtin = ch.activityTier === 'hands' || !!(ch.rig && ch.useBuiltin);
  if (source.slot === 'walk') return { native: false, text: builtin ? 'Built-in walk cycle on its skeleton' : 'Simulated: it hops and glides along' };
  if (source.slot === 'nod') return { native: false, text: builtin ? 'Built-in nod' : 'Simulated with a small bow' };
  return { native: false, text: builtin ? 'Built-in breathing and sway' : 'Simulated with a gentle bob' };
}

export const TIER_TEXT = {
  hands: { title: 'Hands reach for props', text: 'It has arms the app can move, so it holds the glass, the toothbrush and the rest.', icon: 'hand' },
  floating: { title: 'Props float beside it', text: 'It has no arms the app can move, or they are too short to reach its face, so props float to the right place while the body leans and bobs.', icon: 'sparkle' }
};

export function tierLine(ch) {
  const t = TIER_TEXT[(ch && ch.activityTier) || 'floating'];
  return h('div', { class: 'tierline' }, h('span', { class: 'tier-ic', html: icon(t.icon, 16, 1.9) }),
    h('div', null, h('strong', { text: t.title }), h('span', { text: t.text })));
}

/**
 * @param {{ pv: object, play: (row: HTMLElement, fn: Function, opts?: object) => Promise<boolean> }} S
 * @returns {{ el: HTMLElement, refresh: () => void }}
 */
export function createStates(S) {
  const el = h('div', { class: 'st' });
  const rows = [];

  function build() {
    el.textContent = '';
    rows.length = 0;
    const ch = S.pv.character;
    el.appendChild(h('p', { class: 'st-intro', text: 'Every moment your buddy can be in. Press play to watch it here; nothing is saved or counted.' }));
    for (const group of STATE_GROUPS) {
      el.appendChild(h('h3', { class: 'st-group', text: group.title }));
      for (const st of group.items) {
        const src = sourceOf(ch, st.source);
        const badge = Badge(src.native ? 'Native' : 'Simulated', src.native ? 'good' : '', src.text);
        const btn = h('button', { class: 'st-play', type: 'button', 'aria-label': `Play ${st.name}`, title: `Play ${st.name}`, html: icon('play', 14, 2.2) });
        const name = h('div', { class: 'st-name' }, h('span', { text: st.level ? `${st.level}. ${st.name}` : st.name }));
        if (st.level) { const m = Meter({ level: st.level }); name.appendChild(m); }
        const row = h('div', { class: 'strow', dataset: { state: st.id } }, btn,
          h('div', { class: 'st-text' }, name, h('div', { class: 'st-when', text: st.when })), badge);
        const go = () => S.play(row, st.play(S.pv));
        btn.addEventListener('click', go);
        row.addEventListener('dblclick', (e) => { if (e.target !== btn) go(); });
        rows.push({ st, badge });
        el.appendChild(row);
      }
    }
  }

  build();
  return {
    el,
    /** Labels follow the character and its expression mapping. */
    refresh() {
      const ch = S.pv.character;
      for (const r of rows) {
        const src = sourceOf(ch, r.st.source);
        r.badge.textContent = src.native ? 'Native' : 'Simulated';
        r.badge.className = `sbadge${src.native ? ' sbadge-good' : ''}`;
        r.badge.title = src.text;
      }
    }
  };
}
