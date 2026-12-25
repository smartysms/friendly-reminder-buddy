// Sandboxed preload for the rest-break windows. A tiny, fixed API; no Node access in the page.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

// Sign of life. If the page hangs this stops, and the main process closes the break.
setInterval(() => ipcRenderer.send('blackout:beat'), 1000);

contextBridge.exposeInMainWorld('buddy', {
  role: 'blackout',
  getJob: () => ipcRenderer.invoke('blackout:get-job'),
  onBegin: on('blackout:begin'),
  onEnd: on('blackout:end'),
  skip: () => ipcRenderer.send('blackout:skip'),
  ended: () => ipcRenderer.send('blackout:ended'),
  log: (level, msg) => ipcRenderer.send('log', 'blackout', level, String(msg).slice(0, 2000))
});
