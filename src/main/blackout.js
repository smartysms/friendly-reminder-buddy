// Eye-rest blackout: one dim, calm window per display for the length of a timed break.
//
// The user is never trapped. There are four independent ways out, all owned by this process:
//   1. the Skip control (IPC from the page)
//   2. Esc, as a temporary global shortcut (works even when the page hangs)
//   3. the end timer, which runs here and not in the page
//   4. a hard watchdog (break + fades + 5 s) that destroys the windows no matter what
// A page that crashes or stops responding is destroyed at once. The Esc shortcut and the
// display-sleep blocker are always released, whichever way the break ends.
import { BrowserWindow, screen, globalShortcut, powerSaveBlocker, ipcMain } from 'electron';
import { ORIGIN } from './protocol.js';
import { isMac } from './platform.js';

export const FADE_IN_MS = 1600;
export const FADE_OUT_MS = 1000;
const LOAD_LIMIT_MS = 6000;       // the primary page must be up by then or the break is called off
const WATCHDOG_EXTRA_MS = 5000;
const BEAT_LIMIT_MS = 8000;       // no sign of life from the primary page for this long: destroy (first-time 3D setup can stall it for a few seconds)
const MIN_SEC = 3;
const MAX_SEC = 600;

export class Blackout {
  /** @param {{ preload: string, onLog?: (line: string) => void }} opts */
  constructor(opts) {
    this.opts = opts;
    this.session = null;
    this.seq = 0;
    this.last = null;           // how the previous break ended (for tests and diagnostics)
    this.registerIpc();
  }

  get active() { return !!this.session; }

  log(msg) { (this.opts.onLog || console.log)(`[blackout] ${msg}`); }

  entryFor(event) {
    const s = this.session;
    if (!s) return null;
    return s.windows.find((w) => !w.win.isDestroyed() && w.win.webContents === event.sender) || null;
  }

  registerIpc() {
    ipcMain.handle('blackout:get-job', (e) => {
      const w = this.entryFor(e);
      if (!w) return null;
      const s = this.session;
      return {
        ...s.job, primary: w.primary, index: w.index, displays: s.windows.length,
        startedAt: s.startedAt, endsAt: s.endsAt, fadeInMs: FADE_IN_MS, fadeOutMs: FADE_OUT_MS, now: Date.now()
      };
    });
    ipcMain.on('blackout:skip', (e) => { if (this.entryFor(e)) this.finish('skip'); });
    ipcMain.on('blackout:ended', (e) => {
      const w = this.entryFor(e);
      if (w && w.primary && this.session.state === 'ending') this.destroyAll(this.session.reason);
    });
    ipcMain.on('blackout:beat', (e) => {
      const w = this.entryFor(e);
      if (w && w.primary) this.session.lastBeat = Date.now();
    });
  }

  state() {
    const s = this.session;
    if (!s) return { active: false, last: this.last };
    return {
      active: true, id: s.id, state: s.state, seconds: s.job.seconds, startedAt: s.startedAt, endsAt: s.endsAt,
      remainingMs: s.endsAt ? Math.max(0, s.endsAt - Date.now()) : null,
      windows: s.windows.map((w) => ({ index: w.index, primary: w.primary, alive: !w.win.isDestroyed(),
        visible: !w.win.isDestroyed() && w.win.isVisible(), focused: !w.win.isDestroyed() && w.win.isFocused(),
        bounds: w.win.isDestroyed() ? null : w.win.getBounds() })),
      escRegistered: s.escRegistered, blocker: s.blockerId != null && powerSaveBlocker.isStarted(s.blockerId),
      beatAgeMs: Date.now() - s.lastBeat, last: this.last
    };
  }

  window(index = 0) {
    const s = this.session;
    const w = s && s.windows.find((x) => x.index === index);
    return w && !w.win.isDestroyed() ? w.win : null;
  }

  /**
   * Runs one break. Resolves when every window is gone.
   * @param {{ seconds: number, title?: string, text?: string, tip?: string, done?: string, icon?: string,
   *           theme?: string, reducedMotion?: string, character?: object, near?: { x: number, y: number } }} job
   * @param {{ noEndTimer?: boolean, noBeatCheck?: boolean, offscreen?: boolean }} [dev] test switches, only reachable through dev control
   * @returns {Promise<{ completed: boolean, skipped: boolean, reason: string }>}
   */
  run(job, dev = {}) {
    if (this.session) return Promise.resolve({ completed: false, skipped: false, reason: 'busy' });
    const seconds = Math.min(MAX_SEC, Math.max(MIN_SEC, Math.round(Number(job.seconds) || 0)));
    return new Promise((resolve) => {
      const s = {
        id: ++this.seq, job: { ...job, seconds }, dev: dev || {}, windows: [], state: 'loading', reason: null,
        startedAt: null, endsAt: null, lastBeat: Date.now(), escRegistered: false, blockerId: null,
        timers: {}, resolve
      };
      delete s.job.near;
      this.session = s;
      try {
        const displays = screen.getAllDisplays();
        const main = job.near ? screen.getDisplayNearestPoint(job.near) : screen.getPrimaryDisplay();
        let index = 1;
        for (const d of displays) {
          const primary = d.id === main.id;
          s.windows.push(this.createWindow(s, d, primary, primary ? 0 : index++));
        }
        if (!s.windows.some((w) => w.primary)) throw new Error('no primary display');
      } catch (err) {
        this.log(`could not open: ${err && err.message ? err.message : err}`);
        this.destroyAll('failed');
        return;
      }
      // The page did not come up: call the break off before anything was dimmed.
      s.timers.load = setTimeout(() => { if (s.state === 'loading') this.destroyAll('failed'); }, LOAD_LIMIT_MS);
    });
  }

  createWindow(s, display, primary, index) {
    // tests park the windows far off the desktop so nothing is dimmed on the screen in use
    const b = s.dev.offscreen ? { ...display.bounds, x: display.bounds.x - 12000 } : display.bounds;
    const win = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false, transparent: true, resizable: false, movable: false, hasShadow: false,
      minimizable: false, maximizable: false, fullscreenable: false, closable: true,
      focusable: false, skipTaskbar: true, show: false, enableLargerThanScreen: true,
      type: isMac ? 'panel' : undefined,
      backgroundColor: '#00000000',
      title: 'Reminder Buddy rest break',
      webPreferences: {
        preload: this.opts.preload,
        contextIsolation: true, sandbox: true, nodeIntegration: false,
        spellcheck: false, backgroundThrottling: false
      }
    });
    const entry = { win, primary, index, loaded: false, bounds: { x: b.x, y: b.y, width: b.width, height: b.height } };
    win.setBounds(entry.bounds);                         // the whole display, taskbar included
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setMenu(null);
    if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    const gone = (why) => {
      if (this.session !== s) return;
      this.log(`window ${index} ${why}`);
      if (primary) this.destroyAll(why);                 // at once: nobody waits behind a dead page
      else if (!win.isDestroyed()) win.destroy();
    };
    win.webContents.on('render-process-gone', (_e, details) => gone(`crashed (${details.reason})`));
    win.on('unresponsive', () => gone('unresponsive'));
    win.webContents.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => { if (isMainFrame) gone(`load failed (${desc})`); });
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('did-finish-load', () => {
      entry.loaded = true;
      if (this.session !== s) return;
      if (primary && s.state === 'loading') this.begin(s);
      else if (s.state === 'showing') this.reveal(entry);
    });
    win.loadURL(`${ORIGIN}/blackout.html`).catch(() => { /* reported by did-fail-load */ });
    return entry;
  }

  reveal(entry) {
    const win = entry.win;
    if (win.isDestroyed()) return;
    win.setBounds(entry.bounds);
    win.showInactive();                                  // never show() or focus()
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    win.setBounds(entry.bounds);                         // Windows may clamp a hidden window to the work area
  }

  begin(s) {
    clearTimeout(s.timers.load);
    s.state = 'showing';
    s.startedAt = Date.now();
    s.endsAt = s.startedAt + FADE_IN_MS + s.job.seconds * 1000;
    s.lastBeat = Date.now();
    for (const w of s.windows) if (w.loaded) this.reveal(w);
    for (const w of s.windows) {
      if (!w.win.isDestroyed()) w.win.webContents.send('blackout:begin', { startedAt: s.startedAt, endsAt: s.endsAt, now: Date.now() });
    }
    try { s.blockerId = powerSaveBlocker.start('prevent-display-sleep'); } catch { s.blockerId = null; }
    // a test parked off the desktop must not take the key away from whoever is working
    try { s.escRegistered = !s.dev.offscreen && globalShortcut.register('Escape', () => this.escape()); } catch { s.escRegistered = false; }
    if (!s.escRegistered && !s.dev.offscreen) this.log('Esc is taken by another program; Skip and the timers still end the break');
    const total = FADE_IN_MS + s.job.seconds * 1000;
    if (!s.dev.noEndTimer) s.timers.end = setTimeout(() => this.finish('completed'), total);
    s.timers.watchdog = setTimeout(() => {
      if (this.session === s) { this.log('watchdog fired'); this.destroyAll(s.state === 'ending' ? s.reason : 'watchdog'); }
    }, total + FADE_OUT_MS + WATCHDOG_EXTRA_MS);
    if (!s.dev.noBeatCheck) {
      s.timers.beat = setInterval(() => {
        if (this.session === s && Date.now() - s.lastBeat > BEAT_LIMIT_MS) {
          this.log('page stopped responding');
          this.destroyAll(s.state === 'ending' ? s.reason : 'unresponsive');
        }
      }, 1000);
    }
  }

  /** Esc was pressed. Same path for the real key and for tests. */
  escape() {
    const s = this.session;
    if (!s) return false;
    // A page that is not answering cannot fade out: close at once.
    if (Date.now() - s.lastBeat > 2500) { this.destroyAll('esc'); return true; }
    this.finish('esc');
    return true;
  }

  /** Ends the break with a fade. reason: completed | skip | esc */
  finish(reason) {
    const s = this.session;
    if (!s || s.state === 'ending') return;
    if (s.state === 'loading') { this.destroyAll(reason === 'completed' ? 'failed' : reason); return; }
    s.state = 'ending';
    s.reason = reason;
    clearTimeout(s.timers.end);
    for (const w of s.windows) {
      if (!w.win.isDestroyed()) w.win.webContents.send('blackout:end', { reason, fadeOutMs: FADE_OUT_MS });
    }
    s.timers.kill = setTimeout(() => { if (this.session === s) this.destroyAll(reason); }, FADE_OUT_MS + 400);
  }

  /** Forced end from outside (Pause, Do Not Disturb, quit): no fade. */
  cancel(reason = 'forced') {
    if (this.session) this.destroyAll(reason);
  }

  destroyAll(reason) {
    const s = this.session;
    if (!s) return;
    this.session = null;
    for (const t of ['load', 'end', 'kill', 'watchdog']) clearTimeout(s.timers[t]);
    clearInterval(s.timers.beat);
    let escReleased = true;
    if (s.escRegistered) {
      try { globalShortcut.unregister('Escape'); } catch { /* already gone */ }
      escReleased = !globalShortcut.isRegistered('Escape');
    }
    if (s.blockerId != null) {
      try { if (powerSaveBlocker.isStarted(s.blockerId)) powerSaveBlocker.stop(s.blockerId); } catch { /* already stopped */ }
    }
    for (const w of s.windows) {
      try { if (!w.win.isDestroyed()) w.win.destroy(); } catch { /* already gone */ }
    }
    const completed = reason === 'completed';
    this.last = {
      id: s.id, reason, completed, at: Date.now(), ranMs: s.startedAt ? Date.now() - s.startedAt : 0,
      escReleased, blockerStopped: s.blockerId == null || !powerSaveBlocker.isStarted(s.blockerId),
      windowsLeft: s.windows.filter((w) => !w.win.isDestroyed()).length
    };
    this.log(`ended: ${reason}`);
    s.resolve({ completed, skipped: !completed, reason });
  }
}
