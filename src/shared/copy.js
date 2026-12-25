// What the character says. Playful, never about the user's body, weight or worth. No medical claims.

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const mins = (n) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

const YES_BY_ICON = {
  water: ['Cheers to that.', 'Glug glug. Lovely.'],
  eye: ['Your eyes say thanks.', 'Far away things miss you too.'],
  stretch: ['Looking limber already.', 'That is one happy spine.'],
  meal: ['Enjoy every bite.', 'Good. Food first, then the world.'],
  face: ['Fresh as a daisy.', 'Splash. Much better.'],
  walk: ['Off you go. I will hold the fort.'],
  breath: ['In... and out. Nice.']
};
const YES = ['Nice one.', 'That is the spirit.', 'Lovely. Thank you.', 'You make this easy.'];

const NO = {
  1: ['Oh. Okay then.', 'Noted. With a tiny frown.', 'Hm. I was hoping for a yes.'],
  2: ['Hmph. Fine.', 'I am not looking at you right now.', 'Arms crossed. Officially sulking.'],
  3: ['Really? That is three.', 'Tap. Tap. Tap. That is my foot.', 'You. Yes, you. Come on.'],
  4: ['This is me stomping. Stomp. Stomp.', 'I am officially not amused.', 'Steam. Actual steam.'],
  5: ['That does it. I am coming closer.', 'Five times! I counted.', 'I am very cross right now.'],
  6: ['I brought a storm cloud.', 'Six. That is the top of my ladder.', 'Right. Maximum grump reached.']
};
const NO_BACK = {
  1: (m) => `I will ask again in ${mins(m)}.`,
  2: (m) => `Back in ${mins(m)}.`,
  3: (m) => `Back in ${mins(m)}. Be ready.`,
  4: (m) => `Back in ${mins(m)}. Stomping all the way.`,
  5: (m) => `I will be back in ${mins(m)}. With reinforcements.`,
  6: (m) => `Back in ${mins(m)}. With the cloud.`
};
const STAY = ['I am staying right here until you say yes.', 'I live here now. One yes and I am gone.'];
const STAY_AGAIN = ['Still no? I can wait all day.', 'Nope. Not leaving.', 'The cloud and I have plenty of time.', 'One little yes and I am gone.'];
const RELIEF = ['Phew. Thank you.', 'Finally! Storm cancelled.', 'There it is. All is forgiven.'];
export const ANGER_NAMES = ['Calm', 'Disappointed', 'Sulking', 'Annoyed', 'Angry', 'Furious', 'Maximum'];
export const stayLine = () => pick(STAY);
export const stayAgainLine = () => pick(STAY_AGAIN);
export const reliefLine = () => pick(RELIEF);
export function milestoneLines(n) {
  return { line: `${n} in a row!`, follow: n >= 10 ? 'New badge. You are unstoppable.' : 'New badge unlocked.' };
}

export const BUTTONS = { yes: 'Yes, on it', no: 'Not now', snooze: 'Snooze' };

export function askKicker(level) {
  return ['', 'Me again', 'Asking nicely, again', 'Third time lucky?', 'Still here. Still asking.', 'Fifth time. Please?', 'Not leaving without a yes'][Math.min(6, Math.max(0, level || 0))];
}

export function yesLine(icon) {
  const own = YES_BY_ICON[icon];
  return own && Math.random() < 0.7 ? pick(own) : pick(YES);
}

export function noLines(level, againMin) {
  const l = Math.min(6, Math.max(1, level || 1));
  return { line: pick(NO[l]), follow: againMin ? NO_BACK[l](againMin) : '' };
}

export function snoozeLine(m) {
  return pick([`Okay, ${mins(m)} more.`, `Snoozed. See you in ${mins(m)}.`, `Deal. ${mins(m)}, then I am back.`]);
}

export function dismissLine() {
  return pick(['No problem. Next time.', 'All right, carry on.', 'Okay. Catch you later.']);
}

export function timeoutLine(m) {
  return m ? `You look busy. I will check back in ${mins(m)}.` : 'You look busy. I will check back later.';
}

export function breakCopy(icon, seconds) {
  if (icon === 'eye') return { title: 'Look far away', text: `Let your eyes rest on something distant for ${seconds} seconds.`, done: 'Done. Nicely rested.' };
  if (icon === 'stretch') return { title: 'Stretch it out', text: `Stand tall and reach up for ${seconds} seconds.`, done: 'Done. Nice and loose.' };
  if (icon === 'breath') return { title: 'Breathe slowly', text: `In through the nose, out slowly through the mouth, for ${seconds} seconds.`, done: 'Done. Nice and calm.' };
  return { title: 'Take a moment', text: `A short pause for ${seconds} seconds.`, done: 'Done. Welcome back.' };
}

export function streakText(days) {
  if (days <= 0) return '';
  return days === 1 ? '1 day streak' : `${days} day streak`;
}

export function scheduleText(reminder) {
  if (!reminder) return '';
  if (reminder.type === 'fixed') return (reminder.times || []).join('  ');
  const m = reminder.intervalMin;
  if (m % 60 === 0) return m === 60 ? 'Every hour' : `Every ${m / 60} hours`;
  return `Every ${m} min`;
}

// ---- rewards, rest breaks and game mode ----

const BADGES = {
  3: { name: 'Warm-up', line: 'Three in a row!' },
  5: { name: 'On a roll', line: 'Five in a row. Look at you go.' },
  10: { name: 'Unstoppable', line: 'Ten in a row! I am impressed.' },
  25: { name: 'Legend', line: 'Twenty-five in a row. Legendary.' }
};
export function badgeInfo(milestone) {
  const b = BADGES[milestone];
  return b ? { id: `combo-${milestone}`, milestone, name: b.name, line: b.line } : null;
}
export function comboText(n) {
  if (n <= 1) return '';
  return `${n} in a row`;
}

// Rest breaks. Gentle suggestions, no medical claims.
const REST_TIPS = {
  eye: ['Look at something about 6 metres away.', 'Let your gaze drift to the far wall or a window.', 'Blink slowly a few times.', 'Close your eyes and let your shoulders drop.'],
  stretch: ['Roll your shoulders back, slowly.', 'Reach up tall, then let your arms hang.', 'Stand up and shake out your hands.'],
  breath: ['Breathe in slowly, and out even slower.', 'Let your jaw and shoulders go soft.'],
  any: ['Look away from the screen for a moment.', 'Unclench your jaw. Drop your shoulders.', 'Take one slow breath.']
};
export function restTip(icon) {
  return pick(REST_TIPS[icon] || REST_TIPS.any);
}
export const REST_UI = { skip: 'Skip', skipKey: 'Esc', seconds: 'seconds', second: 'second', done: 'Welcome back', kicker: 'Rest break', next: 'Next', step: 'Step', of: 'of' };
export function breakSkippedLine() { return pick(['Short one. Half points, still counts.', 'Skipped the rest, but you started. Good.']); }
export function breakOwedLine(seconds) { return `You owe me ${seconds} seconds of rest. Now is good.`; }

// Game mode. Hotkeys arrive as display strings, e.g. "Ctrl+Alt+Y".
export function gameHint(hotkeys, stay = false) {
  const h = hotkeys || {};
  const parts = [];
  if (h.yes) parts.push(`${h.yes} yes`);
  if (h.no) parts.push(`${h.no} not now`);
  if (!stay && h.snooze) parts.push(`${h.snooze} snooze`);
  return parts.join('   ');
}
export function gameDeferLine(m) { return `Busy game. I will try again in ${mins(m)}.`; }

// Medicine, vitamins and eye drops: when it was last confirmed, so nothing is taken twice.
const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export function lastConfirmedText(ts, now = Date.now()) {
  if (!ts || !Number.isFinite(ts) || ts > now + 60000) return 'Not confirmed yet';
  const a = new Date(ts); const b = new Date(now);
  const days = Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  if (days <= 0) return `Last confirmed today ${hhmm(a)}`;
  if (days === 1) return `Last confirmed yesterday ${hhmm(a)}`;
  return `Last confirmed ${days} days ago`;
}
export function notedLine(now = Date.now()) { return `Noted at ${hhmm(new Date(now))}.`; }
export function keysBusyLine() { return 'The answer keys are taken by another program. I will ask again after your game.'; }
