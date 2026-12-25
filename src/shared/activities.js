// Predefined activities: what a reminder asks for, which animation and prop act it out, and what the
// character says. Everything is authored here once and plays on any character, with no AI service
// involved. Wording is playful and kind: never about the user's body or worth, and no medical claims.

/**
 * prop: main prop of the "doing it" animation (see renderer/three/props.js); variant picks a look.
 * consequence: the little cartoon shown after a No, with its line. Gentle for anything health related.
 */
export const ACTIVITIES = [
  { id: 'eyes', name: 'Rest your eyes', icon: 'eye', prop: 'none', consequence: 'eyeTired',
    title: 'Rest your eyes', message: 'Sit back and look at something far away for 20 seconds.',
    doing: 'Looks far into the distance', yes: ['Your eyes say thanks.', 'Far away things miss you too.'],
    no: ['Tired eyes incoming.', 'Your eyes just sighed a little.'] },
  { id: 'rest', name: 'Sit back and relax', icon: 'heart', prop: 'none', consequence: 'eyeTired',
    title: 'Sit back and relax', message: 'Lean back, drop your shoulders and take a slow breath.',
    doing: 'Leans back with closed eyes', yes: ['Aaah. That is better.', 'Shoulders down. Lovely.'],
    no: ['Still all wound up, then.', 'The chair was ready for you.'] },
  { id: 'water', name: 'Drink water', icon: 'water', prop: 'glass', consequence: 'plant',
    title: 'Drink some water', message: 'Your glass is feeling ignored. Take a few sips.',
    doing: 'Drinks a glass of water', yes: ['Cheers to that.', 'Glug glug. Lovely.'],
    no: ['This little plant knows how that feels.', 'Feeling a bit wilted over here.'] },
  { id: 'washface', name: 'Wash your face', icon: 'face', prop: 'towel', consequence: 'cloudGrey',
    title: 'Wash your face', message: 'A splash of lukewarm water works wonders.',
    doing: 'Splashes and pats dry', yes: ['Fresh as a daisy.', 'Splash. Much better.'],
    no: ['A small grey cloud of meh remains.', 'The splash will have to wait.'] },
  { id: 'brush', name: 'Brush your teeth', icon: 'tooth', prop: 'toothbrush', consequence: 'toothSad',
    title: 'Brush your teeth', message: 'Two gentle minutes with fluoride toothpaste.',
    doing: 'Brushes with lots of foam', yes: ['Sparkle, sparkle.', 'Minty fresh.'],
    no: ['Somewhere, a tooth is feeling left out.', 'This tooth was looking forward to it.'] },
  { id: 'lotion', name: 'Apply lotion', icon: 'bottle', prop: 'bottle', consequence: 'cactus',
    title: 'Apply some lotion', message: 'A little lotion keeps your hands happy.',
    doing: 'Pumps lotion and rubs it in', yes: ['Soft as a cloud.', 'Smooth move.'],
    no: ['Dry as a cactus, then.', 'The cactus says hello.'] },
  { id: 'sunscreen', name: 'Put on sunscreen', icon: 'sun', prop: 'tube', consequence: 'sun',
    title: 'Put on sunscreen', message: 'Going out? Put it on 15-30 minutes before.',
    doing: 'Dabs sunscreen on nose and cheeks', yes: ['Sun, you may shine now.', 'Protected and glowing.'],
    no: ['The sun is giving you a look.', 'Rosy cheeks ahead.'] },
  { id: 'medicine', name: 'Medicine time', icon: 'pill', prop: 'capsule', consequence: 'clock', gentle: true,
    title: 'Medicine time', message: 'Time for your medicine, if it is due.',
    doing: 'Takes a capsule with water', yes: ['Done. I noted the time for you.', 'All taken care of.'],
    no: ['Okay. I will check with you again soon.', 'No problem. I will ask again shortly.'] },
  { id: 'vitamins', name: 'Vitamins', icon: 'pill', prop: 'tablet', consequence: 'clock', gentle: true,
    title: 'Vitamins', message: 'Time for your vitamins, if you take them.',
    doing: 'Takes a vitamin with water', yes: ['Done and noted.', 'Nice. One less thing to remember.'],
    no: ['Okay. I will ask again in a bit.', 'No rush. I will come back.'] },
  { id: 'eyedrops', name: 'Eye drops', icon: 'eye', prop: 'dropper', consequence: 'clock', gentle: true,
    title: 'Eye drops', message: 'Time for your eye drops, if they are due.',
    doing: 'Tilts back for a drop in each eye', yes: ['Blink, blink. Done.', 'Fresh eyes. Noted.'],
    no: ['Okay. I will ask again soon.', 'No problem. Back in a bit.'] },
  { id: 'breakfast', name: 'Breakfast', icon: 'meal', prop: 'bowl', variant: 'breakfast', consequence: 'plateEmpty',
    title: 'Breakfast time', message: 'Start the day with something good.',
    doing: 'Enjoys a bowl of breakfast', yes: ['Best start to the day.', 'Fuel on board.'],
    no: ['A lonely bowl waits.', 'Rumble, rumble. That was me.'] },
  { id: 'lunch', name: 'Lunch', icon: 'meal', prop: 'bowl', variant: 'lunch', consequence: 'plateEmpty',
    title: 'Lunch time', message: 'Step away for a proper lunch.',
    doing: 'Eats lunch', yes: ['Enjoy every bite.', 'Good. Food first, then the world.'],
    no: ['The plate stays empty, then.', 'Rumble, rumble. That was me.'] },
  { id: 'dinner', name: 'Dinner', icon: 'meal', prop: 'bowl', variant: 'dinner', consequence: 'plateEmpty',
    title: 'Dinner time', message: 'Wrap up and have dinner.',
    doing: 'Eats dinner', yes: ['Enjoy your dinner.', 'A good end to the day.'],
    no: ['Dinner is getting cold feet.', 'The plate looks lonely.'] },
  { id: 'meal', name: 'Eat something', icon: 'meal', prop: 'bowl', variant: 'snack', consequence: 'plateEmpty',
    title: 'Time to eat', message: 'Have a proper bite. You have earned it.',
    doing: 'Has a few spoonfuls', yes: ['Enjoy every bite.', 'Good. Food first, then the world.'],
    no: ['The plate stays empty, then.', 'Rumble, rumble. That was me.'] },
  { id: 'stretch', name: 'Stretch', icon: 'stretch', prop: 'none', consequence: 'knot',
    title: 'Stretch a little', message: 'Stand up and stretch with me for one minute.',
    doing: 'Reaches up and leans side to side', yes: ['Looking limber already.', 'That is one happy spine.'],
    no: ['All knotted up, then.', 'This knot is not going anywhere.'] },
  { id: 'posture', name: 'Check your posture', icon: 'posture', prop: 'none', consequence: 'knot',
    title: 'Posture check', message: 'Change position and relax your shoulders.',
    doing: 'Slumps, then shifts and relaxes', yes: ['Comfy. Lovely.', 'A fresh position. Nice.'],
    no: ['Slouch mode stays on.', 'The knot in your shoulders waves hello.'] },
  { id: 'walk', name: 'Short walk', icon: 'walk', prop: 'none', consequence: 'knot',
    title: 'Take a short walk', message: 'A few minutes on your feet clears the head.',
    doing: 'Marches on the spot', yes: ['Off you go. I will hold the fort.', 'Step, step, step.'],
    no: ['The chair wins this round.', 'My legs wanted to go.'] },
  { id: 'breathe', name: 'Deep breathing', icon: 'breath', prop: 'none', consequence: 'cloudGrey',
    title: 'Breathe slowly', message: 'In through the nose, out slowly through the mouth. One calm minute.',
    doing: 'Breathes in and out slowly', yes: ['In... and out. Nice.', 'Calm looks good on you.'],
    no: ['The little cloud of fuss stays.', 'Still a bit stormy in here.'] },
  { id: 'hands', name: 'Wash your hands', icon: 'hands', prop: 'soap', consequence: 'germ',
    title: 'Wash your hands', message: 'Soap, twenty seconds of rubbing, rinse and dry.',
    doing: 'Lathers up with bubbles', yes: ['Squeaky clean.', 'Bubbles everywhere. Perfect.'],
    no: ['This little germ is throwing a party.', 'The germ says thanks.'] },
  { id: 'sleep', name: 'Wind down for sleep', icon: 'moon', prop: 'moon', consequence: 'eyeTired',
    title: 'Time to wind down', message: 'Screens off soon. Tomorrow will thank you.',
    doing: 'Yawns under the moon', yes: ['Sweet dreams soon.', 'Good night, almost.'],
    no: ['Tomorrow might be a yawny one.', 'The moon is tapping its watch.'] }
];

export const ACTIVITY_IDS = ACTIVITIES.map((a) => a.id);
const BY_ID = new Map(ACTIVITIES.map((a) => [a.id, a]));
const BY_ICON = { eye: 'eyes', water: 'water', stretch: 'stretch', face: 'washface', meal: 'meal', walk: 'walk', pill: 'medicine', breath: 'breathe', sun: 'sunscreen', heart: 'rest', moon: 'sleep', tooth: 'brush', bottle: 'lotion', hands: 'hands', posture: 'posture' };

export function getActivity(id) { return BY_ID.get(id) || null; }

/** The activity a reminder plays: its own choice, or one that fits its icon; null for plain reminders. */
export function activityFor(reminder) {
  if (!reminder) return null;
  if (reminder.activity === 'none') return null;
  return BY_ID.get(reminder.activity) || BY_ID.get(BY_ICON[reminder.icon]) || null;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const activityYesLine = (a) => pick(a.yes);
export const activityNoLine = (a) => pick(a.no);

/** Water on something hot: after more than three refusals a Yes to water cools the character down first. */
export const quenches = (activity, level) => !!activity && activity.id === 'water' && level > 3;
