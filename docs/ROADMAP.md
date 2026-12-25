# Roadmap

What is planned after the desktop app. Nothing on this page is built yet.

## Phase 2: link a mobile phone

The desktop app only reminds you while the PC is on and Reminder Buddy is running. A phone link closes that gap.

**Order of work**

1. **Medicine first.** Medicine, vitamins and eye drops are the reminders that matter most when the PC is off.
   The phone shows the same reminder, and a "Yes" on either device records the same "last confirmed" time, so a
   dose is never confirmed twice.
2. **Everything else.** Water, meals, breaks and custom reminders follow, with the same answers, points and streaks
   on both devices.
3. **The character on the phone.** Optional and last: the phone can start with plain notifications.

**What is already in place for it**

- The reminder logic does not depend on the desktop shell. `src/shared/scheduler.js` (what is due, the anger
  levels, snooze, points, streaks, milestones) and `src/shared/defaults.js` (reminder and settings shapes, default
  reminders) contain no Electron code and no file or window access, so the same code can run on a phone or a
  small sync service.
- The predefined activities (`src/shared/activities.js`) are plain data: names, lines and which animation to play.
- Every reminder keeps its own `lastYesAt` time, which is the piece of state a second device needs most.
- State is small JSON (`settings.json`, `state.json`), easy to merge or send.

**Open questions**

- **Sync transport.** Local network only (phone and PC on the same Wi-Fi, no server), a relay the user hosts, or a
  hosted service. Local only keeps the "no network calls" promise but does nothing when the PC is off, which is the
  very case the phone is for. This needs a decision before any code.
- **Privacy.** Medicine names and times are health data. Whatever transport is chosen, they should be encrypted end
  to end and never leave the user's devices in readable form. The desktop app makes no network calls today; the link
  must be opt-in and off by default.
- **Pairing.** A QR code shown in Settings and scanned by the phone is the likely answer: no account, no password.
  How to unpair a lost phone needs to be designed with it.
- **Conflicts.** Two devices answer the same reminder differently or at almost the same time. The first answer should
  win and the other device should show what was recorded.
- **Phone notifications when the app is closed.** Android and iOS differ in what a local app may schedule without a
  push service. This decides whether a server is unavoidable.
- **Which phones.** Android only, or iOS as well (needs a Mac and an Apple developer account to build).

## Smaller ideas for later

- Test and sign the macOS build (it is built from the same code but has never been run on a Mac).
- A real installer and signed Windows build, so SmartScreen stops warning.
- More store characters, and a second free hijabi character in a stylised look.
- Per-reminder choice of character.
- Translations of the built-in lines.
