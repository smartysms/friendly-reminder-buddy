# Reminder Buddy

A desktop companion for Windows and macOS. A small 3D character walks in from the side of the screen to remind
you to rest your eyes, drink water, stretch, eat and more. Say Yes and it celebrates. Say No and it gets a little
more upset each time.

## Run it

From source (Node 22; run `npm install` first if `node_modules` is missing):

| Command | What it does |
| --- | --- |
| `npm start` | Builds and starts the app. It lives in the tray; Settings opens on start. |
| `npm run remind` | Starts and shows a reminder straight away. |
| `npm test` | Unit tests (scheduler, anger ladder, file checks). |

Show a reminder at once, any time:

- tray icon, **Remind me now**, pick a reminder
- Settings, **Remind me now**, or **Test** on any reminder
- start with `--test-reminder` or `--test-reminder=water` (ids such as `eyes`, `water`, `stretch`, `face`, `meals`).
  If the app is already running, this makes the running app show the reminder.

Other flags: `--hidden` starts in the tray without opening Settings; `--data-dir=<folder>` keeps settings and data
in another folder.

### Windows build

```
npm run dist:win
```

This builds, checks that the app starts, regenerates `CREDITS.md` and writes two things to `release/`:

- `release/win-unpacked/Reminder Buddy.exe`: the app as a folder. **Use this one day to day.** It starts in about
  a second. Copy the whole `win-unpacked` folder wherever you like.
- `release/ReminderBuddy-1.0.0-portable.exe`: the same app as one file, handy for carrying to another PC. It
  unpacks itself to a temporary folder on every start, so it takes much longer to appear (see the note at the end).

The builds are not signed. Windows SmartScreen may warn the first time: choose "More info", then "Run anyway".
`npm run dist:mac` exists for building on a Mac, but see Limits.

### Where settings and data live

`%APPDATA%\Reminder Buddy` on Windows, `~/Library/Application Support/Reminder Buddy` on macOS: `settings.json`
(reminders and options), `state.json` (points, streaks, anger levels, last confirmed times), `characters/` and
`mappings.json` (models you added and their expression mapping), `store.json`, `thumbs/`. Delete the folder to
start fresh.

## What it does

**Reminders.** On by default: rest your eyes (every 20 minutes, with a 20 second break), drink water, stretch
(a guided minute), wash your face, meals. Included but switched off until you want them: brush teeth, lotion, sunscreen,
breakfast, lunch, dinner, short walk, deep breathing, wash hands, wind down for sleep, posture check, medicine,
vitamins, eye drops. Add your own, change intervals or set times and messages, switch any of them off. Only one
reminder shows at a time, so they do not pile up.

**Activities.** Each built-in reminder has its own short animation with a prop (a glass of water, a toothbrush with
foam, a bowl and spoon, a capsule, and so on) and its own playful reaction to a No (a wilting plant, a sad tooth, an
empty plate). A custom reminder can use any of the 20 through **Animation** in its editor. They are authored in the
app and play on any character, including ones you import; no AI service is involved. A character with a human
skeleton brings the prop to its mouth or face with its own hands (anything it normally carries, such as a sword or a
book, is put away meanwhile); other models get floating props with body motion.

**Sounds.** Every character has its own voice and footsteps, every activity its own sounds, and each of the six
anger levels sounds crosser than the last. Volume, mute and a way to listen to all of them are in Settings > Behaviour.

**Answers.** Yes gives a reward: a happy animation, confetti, a soft sound and points. No raises the anger level
and the reminder comes back later. Snooze (5, 10 or 15 minutes) and the close button are always there below
level 6. Not answering never raises the level.

**Six anger levels.** Disappointed, sulking, annoyed, angry, furious, maximum. At level 6 the character stays on
screen until you say Yes: only "Yes" and "Not now" are offered, and "Not now" keeps it at 6. This is the setting
**Stay until I say Yes at level 6** (Settings, Behaviour; on by default). Even then it never takes focus, clicks and
typing pass through everywhere except the character and its bubble, and **Pause**, **Do Not Disturb** and **Quit**
in the tray menu remove it at once. A Yes resets the level to zero.

**Rewards.** 10 points per Yes, a daily streak, and a run of Yes answers in a row with milestones at 3, 5, 10 and
25 (bonus points and a badge each).

## Game mode

When a fullscreen app or game is in front, or a program from your own list (Settings, Behaviour, Game mode), a
reminder still arrives but does not get in the way:

- It shows as a small card with the character in a corner you choose. The card is fully click-through, never takes
  focus and never resizes or minimises the game.
- You answer with global hotkeys shown on the card: Ctrl+Alt+Y (Yes), Ctrl+Alt+N (No), Ctrl+Alt+S (Snooze) by
  default, changeable in Settings. They are registered only while a reminder is visible.
- No answer during a game is not a No. The reminder simply comes back later.
- Choose between the small card, sound only, or waiting silently until the game is over.
- Exclusive fullscreen and Windows presentation mode: no window is shown at all, because showing one could
  minimise the game. You can have a soft chime instead; the reminder is held and shown after the game.
- Full-screen breaks never run during a game. They are offered afterwards.

Detection only asks Windows which window is in front. Nothing is injected into or hooked in any game.

## Water goal

**Settings > Water** shows today's glasses. Each Yes to a water reminder adds one (so does the tray menu), and once the
goal is reached there are no more water reminders, and no anger about water, until the next day. The goal is 2000 ml
(8 glasses). Optional details adjust it: weight, sex, exercise, hot climate, pregnancy, breastfeeding. BMI and height are
not asked, because no guideline sets water needs by them. With **I have a fluid limit** (kidney or heart disease,
dialysis) nothing is calculated; you can enter the amount your doctor gave you. It is a guide for healthy adults, not
medical advice. The reminders are spread over your day (about every 1 h 40 min by default) until you pick your own interval.

## Prayer times

Settings, **Prayer**. Off until you switch it on and set a city, coordinates or your mosque's times. Times are calculated
on this computer (method: Karachi, Asr: Hanafi, both can be changed) and can be corrected by up to 30 minutes per prayer.
Compare them with your mosque's timetable once.

- One reminder per prayer, only inside its time and a while before it ends. One that could not be shown in time is dropped.
- The character walks in, greets, points at a plain card and leaves. No anger levels, points or streaks, and never full screen.
- **Going to pray** also holds the other reminders for 15 minutes. **Remind me later** comes back after 15 minutes if there is still time.
- With **I attend Jumu'ah** on, Friday's Dhuhr is replaced by your mosque's Jumu'ah time.
- The card can show a hadith, picked at random, none twice until all 15 were shown. All are in both Sahih al-Bukhari and Sahih
  Muslim; text and translation are from HadeethEnc.com, unchanged. The small game view leaves the hadith out rather than shorten it.

## Full-screen breaks

A Yes to one of these fades every screen to near-black and runs a routine, step by step, with a timer. The character
does it with you; small or non-human ones tip, stretch and bob as far as their body allows.

| Routine | Length | Steps |
|---|---|---|
| Stretch | 1 min | neck (both sides), shoulders, arms and hands, back, hips and legs (both sides) |
| Rest your eyes | 20 s | look far away, blink |
| Deep breathing | 1 min | in for 4 s, out for 6 s |
| Wash hands | 50 s, never under 40 s | wet, soap, 25 s of rubbing (palms, backs, between, thumbs, nails), rinse, dry with a fresh towel |
| Brush teeth | 2 min | the usual steps |
| Sit back, wash face, lotion | only if you give them a break length | |

A walk counts down in the speech bubble. Posture, sunscreen, sleep and meals show a short card. Medicine, vitamins and
eye drops never get advice. Lengths are editable per reminder.

**Esc** or **Skip** ends a routine
at any moment, and a timer in the main process removes the overlay even if its page stops responding. The
display is kept awake meanwhile. A finished break gives the full reward, a skipped one half. With **Full-screen
breaks** switched off (Settings, Behaviour) the steps count down in the speech bubble.

## Characters

- **Pip** is built in and is the default.
- **Store**: 15 characters bundled with the app (anime, robot, fantasy, animal and human). Two wear a hijab:
  **Noor**, a realistic woman in a white hijab and long dress, and **Amira**, an anime-style girl whose lilac hijab
  and long skirt are drawn by the app on top of a public-domain model. Free, works offline, one click to add, with a
  live preview (walk, happy, angry) before you add. Sources and licenses are in `CREDITS.md`, and a credit that a
  license requires is shown on the character's Store card.
- **Preview and expressions** (Character tab, any character): a live 3D stage you can turn and zoom, with four
  tabs. *States* plays every state (walk in, greet, asking, happy, each of the six anger levels, sad, snooze, eye
  rest, game mode, walk out) with one line saying when it happens and whether the model's own face or clip is used
  or the app simulates it. *Activities* plays every activity and its No reaction, and says whether this character
  uses its hands or gets floating props. *Try it* is a simulator with Yes, No and Snooze that runs the real
  reaction rules and shows level, streak and points; it never touches your real progress. *Expressions* is the
  mapping editor.
- **Your own**: add a `.glb`, `.gltf`, `.vrm` or `.fbx` file. The app looks for face shapes, animation clips and a
  skeleton and maps them to greet, happy, the anger levels, sad and surprised. Where a model lacks something it
  falls back on its own: no face shapes means body motion and effects, no clips means built-in motion, no skeleton
  means body language (hops, leans, squash). The mapping can be changed and is saved per character. FBX support
  depends on the file; exporting to GLB usually works better.
- A file that cannot be loaded gives a clear message, is not added, and nothing else changes.
- Models never load remote files. The app blocks every network request, whatever a model file asks for.

## Medicine, vitamins and eye drops

These reminders are off until you set at least one time. They use gentle wording with no medical claims, and
they climb the same six anger levels as every other reminder: at level 6 the character stays until Yes when
**Stay until I say Yes at level 6** is on. Each Yes records the time, and the reminder shows when you last
confirmed, so a dose is not confirmed twice by mistake. Say Yes only once it is really done; to send the
character away without confirming, use **Pause** or **Do Not Disturb** in the tray.

Reminder Buddy works only while this PC is on and the app is running. **Do not rely on it as your only reminder
for important medicine.** It gives no medical advice.

## Privacy

No telemetry, no accounts and no network calls while the app runs: every request that is not one of the app's own
local files is blocked. The water details and your place for prayer times are stored in the settings file on this computer and nowhere else. "Open at login" is off unless you switch it on.

## Limits

- **macOS**: one codebase and a build configuration exist, but the app has never been built or run on a Mac.
- **Unsigned builds** on both systems.
- **Games**: game mode was tested with a fullscreen test window and a simulated exclusive-fullscreen signal, not
  with a real exclusive-fullscreen game.
- **One monitor**: the dimmed break covers every display by design, but only a single-monitor PC was tested.
- **One-file exe**: slow to start (see Build notes). Use the folder build day to day.

## Build notes

Measured on the development PC (Windows 10):

| Build | Size | Launch until the app answers |
| --- | --- | --- |
| `release/win-unpacked/` (folder) | about 430 MB | about 0.6 seconds |
| `release/ReminderBuddy-1.0.0-portable.exe` (one file) | about 180 MB | 12 to 13 seconds |

The one-file exe unpacks the whole app to the temp folder on every start and removes it again when the app quits,
which is where the wait comes from. The very first launch of a freshly built exe can take longer still while
Windows scans it.

- `npm run dist:win` takes about three minutes, most of it compressing the one-file exe. Its first run downloads
  electron-builder's NSIS helper tools once; nothing is ever uploaded.
- `npm run dist:dir` builds only the folder (about 15 seconds).
- Both first run `npm run smoke`, which starts the app hidden on a throwaway data folder and stops the build if
  it does not come up.
- `npm run credits` regenerates `CREDITS.md` from `assets/store/catalog.json`; `npm run icons` redraws the app
  and tray icons (`scripts/make-icons.mjs`).
- `--dev-control=<folder>` is a development and testing aid that lets scripts in that folder drive the app. It
  does nothing unless you pass it.
