// First-run welcome. Shown once; opening it marks the first run as done.
import { h, icon, Button } from '../ui.js';

export function createWelcome(ctx) {
  const { api, state } = ctx;
  const point = (ic, title, text) => h('li', { class: 'wpoint' },
    h('span', { class: 'wpoint-ic', html: icon(ic, 20, 1.8) }),
    h('div', null, h('strong', { text: title }), h('p', { text })));

  const show = Button({ label: 'Show me a reminder now', icon: 'play', kind: 'primary', onClick: async () => {
    try {
      const res = await api.testReminder(null);
      if (res && res.ok) ctx.toast('Here it comes. Look at the corner of your screen.', 'good');
      else if (res && res.reason === 'busy') ctx.toast('A reminder is already on screen.', 'warn');
      else ctx.toast('There is no reminder to show yet.', 'warn');
    } catch { ctx.toast('The reminder could not be started.', 'bad'); }
  } });
  show.classList.add('sbtn-large');
  const setup = Button({ label: 'Set up my reminders', icon: 'chevronRight', kind: 'quiet', onClick: () => ctx.go('reminders') });
  setup.classList.add('sbtn-large', 'sbtn-trail');

  const mac = state.platform === 'darwin';
  const el = h('section', { class: 'section section-welcome' },
    h('div', { class: 'welcome' },
      h('div', { class: 'welcome-mark', html: ctx.brandMark }),
      h('p', { class: 'welcome-kicker', text: 'Welcome' }),
      h('h1', { class: 'welcome-title', text: 'Meet your reminder buddy' }),
      h('p', { class: 'welcome-lead', text: 'A small character who strolls onto your screen when it is time to rest your eyes, drink some water, stretch or eat.' }),
      h('ul', { class: 'wpoints' },
        point('smile', 'Say yes and it celebrates', 'You earn points and build a daily streak. Its sprout grows with you.'),
        point('bolt', 'Say not now and it sulks', 'Each No makes it one step grumpier, up to six. One Yes makes peace again, and snoozing never counts against you.'),
        point('moon', 'It knows when to stay away', 'Reminders never pile up, and they hold back while you are away or in the middle of a game.'),
        point('monitor', mac ? 'It lives in the menu bar' : 'It lives in the tray, next to the clock',
          mac ? 'Click its icon to pause, pick a reminder or quit.' : 'Right-click its icon to pause, pick a reminder or quit. Closing this window keeps it running.')),
      h('div', { class: 'welcome-actions' }, show, setup)));

  let marked = false;
  return {
    el,
    onShow() {
      if (marked || state.settings.firstRunDone) return;
      marked = true;
      api.saveSettings({ firstRunDone: true }).then((out) => { if (out && out.appearance) state.settings = out; }).catch(() => {});
    }
  };
}
