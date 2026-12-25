// What happens after a Yes: guided full-screen routines, plain timers and short cards. Pure data plus the
// code that fits a routine to the length the user chose. Sources and reasoning: health spec of the project
// (WHO, CDC and NHS hand washing, NHS tooth brushing, AAO eye breaks, AAD skin care, CCOHS workstation stretches).
//
// kind 'screen'  a full-screen routine: the character acts out each step (never during a game)
// kind 'timer'   counts down in the speech bubble, with a line per step
// kind 'card'    a few lines in the speech bubble, no countdown
// Medicine, vitamins and eye drops have no entry on purpose: the app gives no advice about them.
//
// A step runs from `at` to the `at` of the next one, in seconds. `pose` is a body pose of guidePlayer.js,
// `act` a looped piece of an activity animation. Sides in the text are the user's; the character mirrors them.
import { activityFor } from './activities.js';

const STRETCH = [
  { at: 0, name: 'Stand up', text: 'Move gently. Stop if it hurts. Sitting works too.', pose: 'tall' },
  { at: 4, name: 'Neck, right side', text: 'Tilt your head to the right. Shoulders stay down.', pose: 'neckRight' },
  { at: 12, name: 'Neck, left side', text: 'Now tilt it to the left.', pose: 'neckLeft' },
  { at: 20, name: 'Shoulders', text: 'Roll your shoulders back, slowly.', pose: 'shoulders' },
  { at: 28, name: 'Arms and hands', text: 'Reach up tall with both arms. Open your hands.', pose: 'reach' },
  { at: 36, name: 'Back', text: 'Hands on your lower back. Lean back a little.', pose: 'back' },
  { at: 44, name: 'Hips and legs', text: 'Step your left foot back. Press the heel down.', pose: 'legLeft' },
  { at: 52, name: 'Other leg', text: 'Switch. Right foot back, heel down.', pose: 'legRight' }
];

export const GUIDES = {
  stretch: { kind: 'screen', seconds: 60, min: 40, round: 60, kicker: 'Movement break', title: 'Stretch with me', done: 'Well done!', steps: STRETCH },
  eyes: { kind: 'screen', seconds: 20, min: 20, calm: true, kicker: 'Eye break', title: 'A short eye break', done: 'Done. Nicely rested.', steps: [
    { at: 0, name: 'Look far away', text: 'Look at something about 6 metres away.', pose: 'far' },
    { at: 3, name: 'Keep looking far', text: 'Relax your eyes.', pose: 'far' },
    { at: 17, name: 'Blink slowly', text: 'A few times. That is it.', pose: 'blink' }] },
  breathe: { kind: 'screen', seconds: 60, min: 30, cycle: 10, kicker: 'Breathing', title: 'Breathe with me', done: 'Done. Nice and calm.', steps: [
    { at: 0, name: 'Breathe in', text: 'Slowly, through your nose.', pose: 'breatheIn' },
    { at: 4, name: 'Breathe out', text: 'Slowly, through your mouth. Stop if you feel dizzy.', pose: 'breatheOut' }] },
  rest: { kind: 'screen', seconds: 45, min: 20, calm: true, kicker: 'Rest break', title: 'Sit back', done: 'Done. Welcome back.', steps: [
    { at: 0, name: 'Lean back', text: 'Let your feet rest.', pose: 'leanBack' },
    { at: 8, name: 'Drop your shoulders', text: 'Let them get heavy.', pose: 'drop' },
    { at: 18, name: 'Unclench', text: 'Your jaw and your hands.', pose: 'drop' },
    { at: 28, name: 'Breathe slowly', text: 'Close your eyes if you like.', pose: 'sleepy' }] },
  // The whole wash takes 40-60 s (WHO), of which at least 20 s are rubbing (CDC): 25 s of 50 here, still 20 s at
  // the shortest length. Dried with a fresh paper towel or a clean cloth (WHO, NHS): as dry as an air dryer gets
  // them or drier, sooner, and without blowing drops about.
  hands: { kind: 'screen', seconds: 50, min: 40, kicker: 'Clean hands', title: 'Wash your hands', done: 'Squeaky clean.', steps: [
    { at: 0, name: 'Wet', text: 'Clean running water, warm or cold.', act: 'washWet' },
    { at: 4, name: 'Soap', text: 'Enough to cover both hands.', act: 'washSoap' },
    { at: 9, name: 'Palms', text: 'Rub palm to palm.', act: 'washPalms' },
    { at: 14, name: 'Backs', text: 'The back of each hand.', act: 'washBacks' },
    { at: 19, name: 'Between the fingers', text: 'Lace your fingers and slide.', act: 'washBetween' },
    { at: 24, name: 'Thumbs', text: 'Twist around each thumb.', act: 'washThumbs' },
    { at: 29, name: 'Fingertips and nails', text: 'Scrub them in your palm.', act: 'washNails' },
    { at: 34, name: 'Rinse', text: 'Until all the soap is gone.', act: 'washRinse' },
    { at: 41, name: 'Dry', text: 'Fresh paper towel or a clean cloth. Dry completely.', act: 'washDry' }] },
  brush: { kind: 'screen', seconds: 120, min: 120, kicker: 'Two minutes', title: 'Brush your teeth', done: 'Sparkling.', steps: [
    { at: 0, name: 'Get ready', text: 'Fluoride toothpaste. Gentle pressure.', act: 'brush' },
    { at: 5, name: 'Top teeth, outside', text: 'Small, gentle strokes.', act: 'brush' },
    { at: 33, name: 'Top teeth, inside', text: 'And the chewing side.', act: 'brush' },
    { at: 61, name: 'Bottom teeth, outside', text: 'Along the gums too.', act: 'brush' },
    { at: 89, name: 'Bottom teeth, inside', text: 'And the chewing side.', act: 'brush' },
    { at: 117, name: 'Spit', text: "Don't rinse with water.", pose: 'tall' }] },
  washface: { kind: 'screen', seconds: 60, min: 40, optional: true, kicker: 'Fresh face', title: 'Wash your face', done: 'Fresh as a daisy.', steps: [
    { at: 0, name: 'Wet your face', text: 'Lukewarm water.', act: 'splash' },
    { at: 10, name: 'Cleanse', text: "Gentle cleanser, fingertips only. Don't scrub.", act: 'cleanse' },
    { at: 35, name: 'Rinse', text: 'Lukewarm water again.', act: 'splash' },
    { at: 48, name: 'Pat dry', text: 'Soft towel. Moisturise if your skin is dry.', act: 'towel' }] },
  lotion: { kind: 'screen', seconds: 30, min: 20, optional: true, kicker: 'Hand care', title: 'Apply some lotion', done: 'Soft as a cloud.', steps: [
    { at: 0, name: 'Apply', text: 'While your skin is still a little damp.', act: 'pump' },
    { at: 8, name: 'Palms and backs', text: 'Rub it over both hands.', act: 'creamBacks' },
    { at: 18, name: 'Fingers and nails', text: 'Between the fingers and around the nails.', act: 'creamFingers' }] },
  walk: { kind: 'timer', seconds: 180, min: 30, title: 'Take a short walk', done: 'Welcome back.', steps: [
    { at: 0, name: 'Stand up', text: 'Up you get.' },
    { at: 5, name: 'Walk at an easy pace', text: 'No room? March in place with me.' }] },
  posture: { kind: 'card', title: 'Get comfortable', lines: ['Change how you are sitting.', 'Feet flat or comfortable. Shoulders relaxed.', 'Screen at a comfortable height.'] },
  sunscreen: { kind: 'card', title: 'Before you go out', followUpMin: 120, followUp: 'I am outdoors: remind me in 2 hours',
    lines: ['SPF 30 or higher, broad spectrum, 15-30 minutes before.', "Face, ears, neck and other bare skin. Not too thin.", 'Again every 2 hours outdoors, and after sweating or swimming.'] },
  sleep: { kind: 'card', title: 'Winding down', lines: ['Put screens away soon.', 'Dim the lights.', 'Set out what you need for tomorrow.', 'Do something calm.'] }
};
const MEAL = { kind: 'card', title: 'Time for your meal', lines: ['Step away from the screen.', 'Eat at an easy pace.'] };
for (const id of ['breakfast', 'lunch', 'dinner', 'meal']) GUIDES[id] = MEAL;

export const GUIDE_IDS = Object.keys(GUIDES);

/** Steps with an end, laid out over `seconds`. */
function layOut(g, asked) {
  let seconds = Math.min(600, Math.max(g.min || 0, Math.round(asked)));
  const steps = [];
  if (g.cycle) {
    // breathing keeps its rhythm: whole breaths, never a stretched one
    const n = Math.max(1, Math.round(seconds / g.cycle));
    seconds = n * g.cycle;
    for (let c = 0; c < n; c++) for (const s of g.steps) steps.push({ ...s, at: c * g.cycle + s.at });
  } else {
    // long routines go round again rather than holding one position for a long time
    const rounds = g.round ? Math.max(1, Math.round(seconds / g.round)) : 1;
    const k = seconds / rounds / g.seconds;
    for (let r = 0; r < rounds; r++) for (const s of g.steps) steps.push({ ...s, at: (r * seconds) / rounds + s.at * k });
  }
  steps.forEach((s, i) => { s.until = i + 1 < steps.length ? steps[i + 1].at : seconds; });
  return { seconds, steps };
}

/**
 * The routine a reminder runs after a Yes, fitted to its break length; null when it has none.
 * Cards need no length; screens and timers run only when the reminder has a timed break.
 */
export function guideFor(reminder) {
  const a = activityFor(reminder);
  const g = a && !a.gentle ? GUIDES[a.id] : null;
  if (!g) return null;
  const { steps, ...rest } = g;
  if (g.kind === 'card') return { id: a.id, ...rest };
  if (!(reminder.breakSec > 0)) return null;
  return { id: a.id, ...rest, ...layOut(g, reminder.breakSec), rhythm: !!g.cycle };
}

/** What a reminder's routine asks for: its own length and the shortest that still does the job; null without one. */
export function breakRange(reminder) {
  const a = activityFor(reminder);
  const g = a && !a.gentle ? GUIDES[a.id] : null;
  return g && g.seconds ? { seconds: g.seconds, min: g.min || 0 } : null;
}

/** Only guided routines take over the screen; every other timed break counts down in the bubble. */
export function dimsScreen(reminder) {
  const g = guideFor(reminder);
  return !!g && g.kind === 'screen';
}

/** How long a reminder's break really runs. */
export function breakSeconds(reminder) {
  const g = guideFor(reminder);
  return g && g.seconds ? g.seconds : Math.round((reminder && reminder.breakSec) || 0);
}

/** Index of the step at `t` seconds. */
export function stepAt(steps, t) {
  let i = 0;
  while (i + 1 < steps.length && t >= steps[i + 1].at) i += 1;
  return i;
}
