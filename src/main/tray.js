// Tray (Windows) or menu bar (macOS) icon. A reference is kept so it is not garbage collected.
import { Tray, Menu, nativeImage, app } from 'electron';
import path from 'node:path';
import { isMac } from './platform.js';
import { waterText } from '../shared/water.js';

let tray = null;

function fmtIn(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'in under a minute';
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60); const m = min % 60;
  return m ? `in ${h} h ${m} min` : `in ${h} h`;
}

export function createTray({ iconDir, engine, openSettings, quit }) {
  const file = isMac ? 'trayTemplate.png' : 'tray.png';
  let image = nativeImage.createFromPath(path.join(iconDir, file));
  if (isMac) image.setTemplateImage(true);
  if (image.isEmpty()) image = nativeImage.createEmpty();
  tray = new Tray(image);

  const build = () => {
    const st = engine.status();
    const reminders = engine.settings.reminders.filter((r) => r.enabled);
    const next = st.items.filter((i) => i.enabled && Number.isFinite(i.nextDue)).sort((a, b) => a.nextDue - b.nextDue)[0];
    const nextRem = next && engine.settings.reminders.find((r) => r.id === next.id);
    let line = 'No reminders are switched on';
    if (st.dnd) line = 'Do Not Disturb is on';
    else if (st.paused) line = `Paused until ${new Date(st.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    else if (nextRem) line = `Next: ${nextRem.title} ${fmtIn(next.nextDue - st.now)}`;
    tray.setToolTip(`Reminder Buddy\n${line}`);
    const menu = Menu.buildFromTemplate([
      { label: line, enabled: false },
      { type: 'separator' },
      { label: 'Remind me now', submenu: reminders.length
        ? reminders.map((r) => ({ label: r.title, click: () => engine.testReminder(r.id) }))
        : [{ label: 'No reminders are switched on', enabled: false }] },
      ...(st.water ? [{ label: `I drank a glass of water (${waterText(st.water)})`, click: () => engine.addWater(1) }] : []),
      { label: 'Pause reminders', submenu: [
        { label: 'For 30 minutes', click: () => engine.pause(30) },
        { label: 'For 1 hour', click: () => engine.pause(60) },
        { label: 'Until tomorrow', click: () => engine.pause('tomorrow') },
        { type: 'separator' },
        { label: 'Resume now', enabled: !!st.paused, click: () => engine.pause(null) }
      ] },
      { label: 'Do Not Disturb', type: 'checkbox', checked: !!st.dnd, click: (item) => engine.setDnd(item.checked) },
      { type: 'separator' },
      { label: 'Settings...', click: () => openSettings() },
      { label: 'Quit Reminder Buddy', click: () => quit() }
    ]);
    tray.setContextMenu(menu);
  };

  tray.on('click', () => { if (!isMac) openSettings(); });
  tray.on('double-click', () => openSettings());
  build();
  return { refresh: build, destroy: () => { if (tray) { tray.destroy(); tray = null; } } };
}
