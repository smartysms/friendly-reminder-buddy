// Sandboxed preload for the hidden trial-load window used during import.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('buddy', {
  role: 'trial',
  getJob: () => ipcRenderer.invoke('trial:get-job'),
  result: (payload) => ipcRenderer.send('trial:result', payload),
  log: (level, msg) => ipcRenderer.send('log', 'trial', level, String(msg).slice(0, 2000))
});
