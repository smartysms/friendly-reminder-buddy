// Sandboxed preload for the overlay stage. Exposes a tiny, fixed API; no Node access in the page.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

// Sign of life. If the page hangs this stops, and the main process removes a character that
// would otherwise be frozen on screen.
setInterval(() => ipcRenderer.send('overlay:beat'), 2000);

contextBridge.exposeInMainWorld('buddy', {
  role: 'overlay',
  onVisit: on('visit:start'),
  onCancel: on('visit:cancel'),
  // Game mode: a global hotkey was pressed. cb({ kind: 'yes' | 'no' | 'snooze' }); answer as if clicked.
  onHotkey: on('visit:hotkey'),
  // Main asks for a sound while no visit shows. cb({ name: 'chime' })
  onSound: on('sound:play'),
  // Timed break with the screen dimmed. Use instead of answer('yes') when visit.rest.blackout is true.
  // Resolves { completed, skipped, result, reason } where result is the scheduler answer (points and so on),
  // or { unavailable: 'game' | 'off' | 'none' } when the dimmed break cannot run and answer('yes') should be used.
  takeBreak: () => ipcRenderer.invoke('visit:break'),
  // "Remind me again in 2 hours" on the sunscreen card
  followUp: () => ipcRenderer.invoke('visit:follow-up'),
  onCursor: on('overlay:cursor'),
  onConfig: on('overlay:config'),
  onRelease: on('overlay:release'),
  getConfig: () => ipcRenderer.invoke('overlay:get-config'),
  ready: (info) => ipcRenderer.send('overlay:ready', info),
  setInteractive: (flag) => ipcRenderer.send('overlay:interactive', !!flag),
  answer: (kind, extra) => ipcRenderer.invoke('visit:answer', kind, extra || {}),
  visitDone: (info) => ipcRenderer.send('visit:done', info || {}),
  characterFailed: (info) => ipcRenderer.send('overlay:character-failed', info || {}),
  log: (level, msg) => ipcRenderer.send('log', 'overlay', level, String(msg).slice(0, 2000))
});
