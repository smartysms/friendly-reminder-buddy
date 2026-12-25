// Sandboxed preload for the settings window.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('buddy', {
  role: 'settings',
  getAll: call('app:get-all'),
  saveSettings: call('settings:save'),
  saveReminders: call('reminders:save'),
  resetReminders: call('reminders:reset'),
  getStatus: call('status:get'),
  onStatus: on('status:update'),
  onNavigate: on('settings:navigate'),
  testReminder: call('reminder:test'),
  pause: call('schedule:pause'),
  setDnd: call('schedule:dnd'),
  resetProgress: call('progress:reset'),
  addWater: call('water:add'),
  characters: {
    list: call('characters:list'),
    pick: call('characters:pick'),
    importPath: call('characters:import-path'),
    remove: call('characters:remove'),
    rename: call('characters:rename'),
    setActive: call('characters:set-active'),
    getMapping: call('characters:get-mapping'),
    saveMapping: call('characters:save-mapping'),
    saveThumb: call('characters:save-thumb'),
    onChanged: on('characters:changed')
  },
  store: {
    list: call('store:list'),
    add: call('store:add'),
    remove: call('store:remove')
  },
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  windowControl: (action) => ipcRenderer.send('window:control', action),
  log: (level, msg) => ipcRenderer.send('log', 'settings', level, String(msg).slice(0, 2000))
});
