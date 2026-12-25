// Reminder Buddy: main process entry.
import { app, ipcMain, dialog, nativeTheme, screen, nativeImage, globalShortcut, BrowserWindow, webContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerScheme, installProtocol } from './protocol.js';
import { Overlay } from './overlay.js';
import { Engine } from './engine.js';
import { Blackout } from './blackout.js';
import { Characters } from './characters.js';
import { SettingsWindow } from './settingsWindow.js';
import { createTray } from './tray.js';
import { startDevControl } from './devcontrol.js';
import { isMac } from './platform.js';
import { getActivity } from '../shared/activities.js';
import { guideFor } from '../shared/guides.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..', '..');

// ---- command line -----------------------------------------------------------------------
const argv = process.argv.slice(1);
function flag(name) {
  for (const a of argv) {
    if (a === `--${name}`) return true;
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return undefined;
}
const dataDirFlag = flag('data-dir');
if (typeof dataDirFlag === 'string' && dataDirFlag) {
  const dir = path.resolve(dataDirFlag);
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
}
const devControlDir = typeof flag('dev-control') === 'string' ? path.resolve(flag('dev-control')) : null;
const startHidden = !!flag('autostart') || !!flag('hidden');
const testReminder = flag('test-reminder');

registerScheme();
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('app.reminderbuddy.desktop');

let engine = null;
let overlay = null;
let blackout = null;
let characters = null;
let settingsWindow = null;
let trayHandle = null;
let quitting = false;
let netLock = null;

const preload = (name) => path.join(appRoot, 'src', 'preload', `${name}.cjs`);
const iconDir = path.join(appRoot, 'assets', 'icons');

function openSettings(tab, dev) {
  if (!settingsWindow) return;
  settingsWindow.open(tab, dev);
  characters.ensureThumbs().catch((err) => console.error('[thumbs]', err));
}

function broadcastStatus() {
  if (trayHandle) trayHandle.refresh();
  if (settingsWindow && engine) settingsWindow.send('status:update', engine.status());
}

function applyLoginItem(enabled) {
  // Only ever called from the user's own toggle in settings.
  try {
    const opts = { openAtLogin: !!enabled, args: ['--autostart'] };
    if (process.env.PORTABLE_EXECUTABLE_FILE) opts.path = process.env.PORTABLE_EXECUTABLE_FILE;
    if (!app.isPackaged) { opts.path = process.execPath; opts.args = [appRoot, '--autostart']; }
    app.setLoginItemSettings(opts);
    return true;
  } catch (err) {
    console.error('[autostart]', err);
    return false;
  }
}

function fromWindow(event, which) {
  const wc = event.sender;
  if (which === 'overlay') return overlay && overlay.win && !overlay.win.isDestroyed() && overlay.win.webContents === wc;
  if (which === 'settings') return settingsWindow && settingsWindow.win && !settingsWindow.win.isDestroyed() && settingsWindow.win.webContents === wc;
  return false;
}

function registerIpc() {
  ipcMain.on('log', (_e, who, level, msg) => {
    const line = `[${who}] ${msg}`;
    if (level === 'error') console.error(line); else if (level === 'warn') console.warn(line); else console.log(line);
  });

  // ---- overlay ----
  ipcMain.handle('overlay:get-config', (e) => (fromWindow(e, 'overlay') ? engine.overlayConfig() : null));
  ipcMain.on('overlay:ready', (e, info) => { if (fromWindow(e, 'overlay')) overlay.markReady(info); });
  ipcMain.on('overlay:interactive', (e, on) => { if (fromWindow(e, 'overlay')) overlay.setInteractive(!!on); });
  ipcMain.handle('visit:answer', (e, kind, extra) => (fromWindow(e, 'overlay') ? engine.answer(kind, extra) : null));
  ipcMain.on('visit:done', (e) => { if (fromWindow(e, 'overlay')) engine.visitDone(); });
  // Timed break with the screen dimmed. Resolves when the break is over: { completed, skipped, result, reason }.
  ipcMain.handle('visit:break', (e) => (fromWindow(e, 'overlay') ? engine.takeBreak() : null));
  ipcMain.handle('visit:follow-up', (e) => (fromWindow(e, 'overlay') ? engine.followUp() : false));
  ipcMain.on('overlay:beat', (e) => { if (fromWindow(e, 'overlay')) overlay.beat(); });
  ipcMain.on('overlay:character-failed', (e, info) => {
    if (!fromWindow(e, 'overlay')) return;
    characters.lastError = { id: String(info.id || ''), message: String(info.message || 'This character could not be loaded.').slice(0, 300) };
    broadcastStatus();
  });

  // ---- settings ----
  const guard = (fn) => (e, ...args) => (fromWindow(e, 'settings') ? fn(...args) : null);
  ipcMain.handle('app:get-all', guard(() => ({
    settings: engine.settings,
    status: engine.status(),
    characters: characters.list(),
    platform: process.platform,
    version: app.getVersion(),
    packaged: app.isPackaged,
    dark: nativeTheme.shouldUseDarkColors,
    loginItem: (() => { try { return app.getLoginItemSettings().openAtLogin; } catch { return false; } })()
  })));
  ipcMain.handle('settings:save', guard((patch) => {
    const before = engine.settings.behaviour.openAtLogin;
    const s = engine.applySettings(patch && typeof patch === 'object' ? patch : {});
    if (s.behaviour.openAtLogin !== before) applyLoginItem(s.behaviour.openAtLogin);
    settingsWindow.refreshTheme();
    return engine.timingRejected ? { ...s, timingRejected: engine.timingRejected } : s;
  }));
  ipcMain.handle('reminders:save', guard((list) => engine.applyReminders(list)));
  ipcMain.handle('reminders:reset', guard(async () => {
    const { defaultReminders } = await import('../shared/scheduler.js');
    return engine.resetReminders(defaultReminders());
  }));
  ipcMain.handle('status:get', guard(() => engine.status()));
  ipcMain.handle('reminder:test', guard((id) => engine.testReminder(typeof id === 'string' ? id : null)));
  ipcMain.handle('schedule:pause', guard((minutes) => { engine.pause(minutes); return engine.status(); }));
  ipcMain.handle('schedule:dnd', guard((on) => { engine.setDnd(!!on); return engine.status(); }));
  ipcMain.handle('progress:reset', guard(() => { engine.resetProgress(); return engine.status(); }));

  ipcMain.handle('water:add', guard((count) => { engine.addWater(count); return engine.status(); }));

  ipcMain.handle('characters:list', guard(() => ({ items: characters.list(), activeId: engine.settings.character.activeId })));
  ipcMain.handle('characters:pick', guard(async () => {
    const res = await dialog.showOpenDialog(settingsWindow.win, {
      title: 'Add a 3D character',
      properties: ['openFile'],
      filters: [{ name: '3D characters', extensions: ['glb', 'gltf', 'vrm', 'fbx'] }]
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, cancelled: true };
    return characters.importFile(res.filePaths[0]);
  }));
  ipcMain.handle('characters:import-path', guard((p) => characters.importFile(String(p || ''))));
  ipcMain.handle('characters:remove', guard((id) => {
    const ok = characters.remove(String(id));
    if (ok && engine.settings.character.activeId === id) engine.setActiveCharacter('pip');
    return ok;
  }));
  ipcMain.handle('characters:rename', guard((id, name) => characters.rename(String(id), name)));
  ipcMain.handle('store:list', guard(() => ({ items: characters.storeList(), activeId: engine.settings.character.activeId })));
  ipcMain.handle('store:add', guard(async (id, use) => {
    const res = await characters.storeAdd(String(id));
    if (res.ok && use) engine.setActiveCharacter(res.character.id);
    return res;
  }));
  ipcMain.handle('store:remove', guard((id) => {
    const full = `store-${String(id)}`;
    const ok = characters.storeRemove(String(id));
    if (ok && engine.settings.character.activeId === full) engine.setActiveCharacter('pip');
    return ok;
  }));
  ipcMain.handle('characters:set-active', guard((id) => engine.setActiveCharacter(String(id))));
  ipcMain.handle('characters:get-mapping', guard((id) => characters.getMapping(String(id))));
  ipcMain.handle('characters:save-mapping', guard((id, mapping) => {
    const ok = characters.saveMapping(String(id), mapping);
    if (ok) overlay.send('overlay:config', engine.overlayConfig());
    return ok;
  }));
  ipcMain.handle('characters:save-thumb', guard((id, dataUrl) => {
    const ok = characters.saveThumb(String(id), dataUrl);
    if (ok) settingsWindow.send('characters:changed', { items: characters.list(), activeId: engine.settings.character.activeId });
    return ok;
  }));
  ipcMain.on('window:control', (e, action) => {
    if (!fromWindow(e, 'settings')) return;
    if (action === 'close') settingsWindow.close();
    if (action === 'minimize' && settingsWindow.win) settingsWindow.win.minimize();
  });
}

function devHandlers() {
  const targetWin = (t) => {
    // 'blackout' is the primary rest-break window, 'blackout:1' the first secondary one
    const w = String(t || '').startsWith('blackout') ? blackout.window(Number(String(t).split(':')[1] || 0))
      : t === 'settings' ? settingsWindow.win : overlay.win;
    if (!w || w.isDestroyed()) throw new Error(`${t || 'overlay'} window is not open`);
    return w;
  };
  return {
    ping: () => 'pong',
    state: () => ({ status: engine.status(), visit: engine.visit, attention: engine.lastAttention,
      overlay: { visible: overlay.visible, interactive: overlay.interactive, bounds: overlay.bounds,
        open: !!(overlay.win && !overlay.win.isDestroyed()) },
      blocked: netLock ? netLock.blocked : [], settings: engine.settings }),
    trigger: ({ id }) => engine.testReminder(id || null),
    eval: async ({ target, js }) => targetWin(target).webContents.executeJavaScript(js, true),
    capture: async ({ target, file, crop }) => {
      let img = await targetWin(target).webContents.capturePage();
      if (crop) img = img.crop(crop);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, img.toPNG());
      return { file, size: img.getSize() };
    },
    burst: async ({ target, dir, prefix, count, intervalMs }) => {
      const wc = targetWin(target).webContents;
      fs.mkdirSync(dir, { recursive: true });
      const files = [];
      for (let i = 0; i < (count || 6); i++) {
        const img = await wc.capturePage();
        const file = path.join(dir, `${prefix || 'f'}-${String(i).padStart(2, '0')}.png`);
        fs.writeFileSync(file, img.toPNG());
        files.push(file);
        await new Promise((r) => setTimeout(r, intervalMs || 150));
      }
      return files;
    },
    // contact sheet: several frames of one window, cropped and tiled into a single PNG
    sheet: async ({ target, file, count = 8, intervalMs = 120, crop, scale = 1, cols = 4, before, bg, steps }) => {
      if (Array.isArray(steps)) count = steps.length;       // one script per frame: run it, wait for its promise, capture
      const wc = targetWin(target).webContents;
      if (before) await wc.executeJavaScript(before, true);
      const frames = [];
      for (let i = 0; i < count; i++) {
        if (steps) await wc.executeJavaScript(String(steps[i]), true);
        let img = await wc.capturePage();
        if (crop) img = img.crop(crop);
        if (scale !== 1) { const sz = img.getSize(); img = img.resize({ width: Math.round(sz.width * scale), height: Math.round(sz.height * scale), quality: 'best' }); }
        frames.push(img);
        if (!steps) await new Promise((r) => setTimeout(r, intervalMs));
      }
      const { width: fw, height: fh } = frames[0].getSize();
      const rows = Math.ceil(count / cols);
      const W = fw * cols; const H = fh * rows;
      const out = Buffer.alloc(W * H * 4, 255);
      frames.forEach((img, i) => {
        const bmp = img.toBitmap();
        const ox = (i % cols) * fw; const oy = Math.floor(i / cols) * fh;
        for (let y = 0; y < fh; y++) bmp.copy(out, ((oy + y) * W + ox) * 4, y * fw * 4, (y + 1) * fw * 4);
      });
      // Judging a transparent window needs a backdrop. It is composited here, in the saved file only: nothing is
      // ever painted behind the character on the real screen. `bg` is [r, g, b] top and optional [r, g, b] bottom.
      if (bg) {
        const top = bg[0]; const bot = bg[1] || bg[0];
        for (let y = 0; y < H; y++) {
          const k = (y % fh) / Math.max(1, fh - 1);
          const r = top[0] + (bot[0] - top[0]) * k; const g = top[1] + (bot[1] - top[1]) * k; const b = top[2] + (bot[2] - top[2]) * k;
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4; const ia = 1 - out[i + 3] / 255;      // bitmap is premultiplied BGRA
            out[i] = Math.min(255, out[i] + b * ia); out[i + 1] = Math.min(255, out[i + 1] + g * ia); out[i + 2] = Math.min(255, out[i + 2] + r * ia); out[i + 3] = 255;
          }
        }
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, nativeImage.createFromBitmap(out, { width: W, height: H }).toPNG());
      return { file, width: W, height: H };
    },
    click: async ({ target, x, y }) => {
      const wc = targetWin(target).webContents;
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      return true;
    },
    showOverlay: async (a) => {
      await overlay.ensure();
      const b = overlay.computeBounds();
      overlay.bounds = b;
      // { offscreen: true } parks the stage outside every display, so test captures never appear on the live screen
      overlay.win.setBounds({ x: a && a.offscreen ? -4000 : b.x, y: a && a.offscreen ? -4000 : b.y, width: b.width, height: b.height });
      overlay.win.showInactive();
      overlay.visible = true;
      return b;
    },
    hideOverlay: () => { overlay.hide(); return true; },
    // real visits, but shown far off the desktop: nothing appears on the screen in use
    parkOverlay: ({ on }) => { overlay.parkX = on ? 12000 : 0; overlay.reposition(); return overlay.parkX; },
    keepOverlay: ({ on }) => { overlay.debugKeepOpen = !!on; return overlay.debugKeepOpen; },
    openSettings: ({ tab, offscreen }) => { openSettings(tab, { offscreen: !!offscreen }); return true; },
    closeSettings: () => { settingsWindow.close(); return true; },
    resizeSettings: ({ width, height }) => { targetWin('settings').setSize(width, height); return true; },
    import: ({ file }) => characters.importFile(file),
    setActive: ({ id }) => engine.setActiveCharacter(id),
    settings: ({ patch }) => engine.applySettings(patch),
    reminders: ({ list }) => engine.applyReminders(list),
    characters: () => characters.list(),
    thumbs: async () => { await characters.ensureThumbs(); return characters.list().map((c) => [c.id, !!c.thumbUrl]); },
    hwnd: ({ target }) => targetWin(target).getNativeWindowHandle().readBigUInt64LE(0).toString(),
    // ---- game mode and rest breaks ----
    // pretend a game is in front: { fullscreen, exclusive, presentation, exe } or null for the real thing
    fakeAttention: (a) => {
      engine.fakeAttention = a && Object.keys(a).length ? { fullscreen: !!a.fullscreen, exclusive: !!a.exclusive,
        presentation: !!a.presentation, exe: String(a.exe || '').toLowerCase() } : null;
      return engine.fakeAttention;
    },
    attention: () => ({ real: engine.fakeAttention ? null : engine.attention(), fake: engine.fakeAttention, game: engine.observe().game }),
    tick: () => { engine.tick(); return engine.status().visit; },
    pressHotkey: ({ kind }) => engine.hotkey(kind),             // the same handler the real key calls
    hotkeys: () => ({ registered: [...engine.hotkeysOn],
      system: Object.fromEntries(Object.values(engine.settings.game.hotkeys).map((k) => [k, globalShortcut.isRegistered(k)])),
      escape: globalShortcut.isRegistered('Escape') }),
    // a prayer card now, whatever the clock says: { name, inMin } (tests)
    prayer: ({ name = 'asr' }) => { const now = Date.now(); engine.beginPrayer({ key: `test:${now}`, name, start: now, mosque: null, at: now, deadline: now + 1800000 }, engine.observe().game); return true; },
    setLevel: ({ id, level }) => engine.setLevel(id, level),
    due: ({ id, inMs }) => {                                     // make a reminder come due (tests)
      const e = engine.scheduler.state.reminders[id];
      if (!e) return false;
      e.nextDue = Date.now() + (inMs || 0);
      engine.scheduler.state.lastVisitEnd = null;
      engine.scheduler.state.returnedAt = null;
      return true;
    },
    answer: ({ kind, extra }) => engine.answer(kind, extra),    // what the overlay page sends
    visitDone: () => { engine.visitDone(); return engine.status().visit; },
    engineState: () => ({ visit: engine.status().visit, game: engine.lastGame, hold: engine.lastHold, lastEvent: engine.lastEvent,
      owed: [...engine.owedBreaks], overlay: { visible: overlay.visible, compact: overlay.compact, interactive: overlay.interactive,
        bounds: overlay.bounds, cursorFeed: !!overlay.cursorTimer, focused: !!(overlay.win && !overlay.win.isDestroyed() && overlay.win.isFocused()),
        open: !!(overlay.win && !overlay.win.isDestroyed()), beatAgeMs: Date.now() - overlay.lastBeat },
      level: Object.fromEntries(engine.status().items.map((i) => [i.id, i.refusals])),
      paused: engine.status().paused, dnd: engine.status().dnd, combo: engine.status().combo, points: engine.status().points }),
    pause: ({ minutes }) => { engine.pause(minutes == null ? null : minutes); return engine.status().paused; },
    dnd: ({ on }) => { engine.setDnd(!!on); return engine.status().dnd; },
    blackout: () => blackout.state(),
    blackoutDev: (opts) => { engine.blackoutDev = opts && Object.keys(opts).length ? opts : null; return engine.blackoutDev; },
    pressEscape: () => blackout.escape(),                       // the same handler the real Esc key calls
    // the rest-break window on its own, without a visit; not awaited (the break runs for `seconds`)
    blackoutRun: ({ seconds = 6, id, activity, ...dev } = {}) => {
      const guide = activity ? guideFor({ activity, breakSec: seconds }) : null;
      blackout.run({
        seconds: guide ? guide.seconds : seconds, guide, sound: { ...engine.settings.sound }, icon: getActivity(activity)?.icon || 'eye', title: 'Rest your eyes', text: '', done: 'Welcome back', tip: 'Look at something far away.',
        ui: { skip: 'Skip', skipKey: 'Esc', seconds: 'seconds', second: 'second', done: 'Welcome back', kicker: 'Rest break' },
        reducedMotion: engine.settings.behaviour.reducedMotion,
        character: characters.descriptor(id || engine.settings.character.activeId)
      }, dev).then((out) => console.log(`[dev] blackoutRun ended: ${JSON.stringify(out)}`));
      return true;
    },
    // freeze the rest-break page on purpose; not awaited, because it never returns
    hangBlackout: () => { targetWin('blackout').webContents.executeJavaScript('while (true) {}', true).catch(() => {}); return true; },
    hangOverlay: () => { targetWin('overlay').webContents.executeJavaScript('while (true) {}', true).catch(() => {}); return true; },
    displays: () => screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor })),
    ensureOverlay: async () => overlay.ensureHidden(),          // the page exists, hidden, never shown
    lastPayload: () => overlay.lastSent || null,              // the last 'visit:start' the overlay was sent
    realBounds: ({ target }) => { const w = targetWin(target); return { bounds: w.getBounds(), visible: w.isVisible(), focused: w.isFocused(), focusable: w.isFocusable(), onTop: w.isAlwaysOnTop() }; },
    pid: () => process.pid,
    // every window and page that is alive right now (to check that nothing is left open while idle)
    windows: () => ({
      windows: BrowserWindow.getAllWindows().map((w) => ({ id: w.id, url: w.webContents.getURL(), visible: w.isVisible(), bounds: w.getBounds() })),
      pages: webContents.getAllWebContents().map((c) => ({ id: c.id, type: c.getType(), url: c.getURL(), pid: c.getOSProcessId() }))
    }),
    quit: () => { setTimeout(() => { quitting = true; app.quit(); }, 50); return true; }
  };
}

async function start() {
  if (isMac) {
    try { app.setActivationPolicy('accessory'); } catch { /* older macOS */ }
    if (app.dock) app.dock.hide();
  }
  const userDir = app.getPath('userData');
  netLock = installProtocol({
    // --dist is a development aid; it only takes effect together with --dev-control
    distDir: path.join(appRoot, devControlDir && typeof flag('dist') === 'string' && /^[\w-]+$/.test(flag('dist')) ? flag('dist') : 'dist'),
    builtinDir: path.join(appRoot, 'assets', 'characters'),
    storeDir: path.join(appRoot, 'assets', 'store'),
    userDir
  });

  characters = new Characters({
    userDir,
    builtinDir: path.join(appRoot, 'assets', 'characters'),
    storeDir: path.join(appRoot, 'assets', 'store'),
    trialPreload: preload('trial'),
    onChanged: () => {
      if (settingsWindow && engine) {
        settingsWindow.send('characters:changed', { items: characters.list(), activeId: engine.settings.character.activeId });
      }
    }
  });
  characters.init();

  overlay = new Overlay({
    preload: preload('overlay'),
    getSide: () => engine.settings.appearance.side,
    getDisplayMode: () => engine.settings.appearance.display,
    onCrashed: (reason) => engine.overlayCrashed(reason)
  });

  blackout = new Blackout({ preload: preload('blackout') });
  engine = new Engine({ userDir, overlay, characters, blackout, onStatus: broadcastStatus });
  engine.load();

  const iconFile = path.join(iconDir, 'app.png');
  settingsWindow = new SettingsWindow({
    preload: preload('settings'),
    getTheme: () => engine.settings.appearance.theme,
    icon: fs.existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : null
  });

  registerIpc();
  engine.start();
  trayHandle = createTray({ iconDir, engine, openSettings, quit: () => { quitting = true; app.quit(); } });
  setInterval(() => { if (trayHandle) trayHandle.refresh(); }, 60000);

  nativeTheme.on('updated', () => {
    overlay.send('overlay:config', engine.overlayConfig());
    settingsWindow.refreshTheme();
  });
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(ev, () => overlay.reposition());
  }

  if (devControlDir) startDevControl(devControlDir, devHandlers());
  if (!startHidden) openSettings(engine.settings.firstRunDone ? undefined : 'welcome');
  if (testReminder) {
    setTimeout(() => engine.testReminder(typeof testReminder === 'string' ? testReminder : null), 1200);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, secondArgv) => {
    const again = secondArgv.find((a) => a.startsWith('--test-reminder'));
    if (again && engine) {
      const id = again.includes('=') ? again.split('=')[1] : null;
      engine.testReminder(id);
    } else {
      openSettings();
    }
  });
  app.on('window-all-closed', () => { /* stay in the tray */ });
  app.on('before-quit', () => {
    quitting = true;
    if (engine) engine.stop();                 // removes the character and any rest break at once
    if (blackout) blackout.cancel('quit');
    globalShortcut.unregisterAll();            // no shortcut of ours outlives the app
    if (overlay) overlay.destroy();
    if (trayHandle) trayHandle.destroy();
  });
  app.on('activate', () => openSettings());
  app.whenReady().then(start).catch((err) => {
    console.error('[main] failed to start', err);
    dialog.showErrorBox('Reminder Buddy could not start', String(err && err.message ? err.message : err));
    app.exit(1);
  });
}

process.on('uncaughtException', (err) => { console.error('[main] uncaught', err); });
process.on('unhandledRejection', (err) => { console.error('[main] unhandled rejection', err); });
