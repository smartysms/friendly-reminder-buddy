// The transparent, click-through, never-focused stage in a corner of the screen.
// Two shapes: the normal stage (bottom corner, at most about a third of the screen) and the
// compact game view (small, any corner, permanently click-through).
import { BrowserWindow, screen } from 'electron';
import { ORIGIN } from './protocol.js';
import { isMac } from './platform.js';
import { STAGE, COMPACT, COMPACT_SCALE, fitStage, compactRect } from '../shared/stagefit.js';

export { STAGE, COMPACT, COMPACT_SCALE, fitStage };
const CURSOR_HZ = 30;
const IDLE_DESTROY_MS = 15 * 1000;     // a page created only to play a sound goes after this long (it holds a few hundred MB)
const RELEASE_MS = 1000;               // time for the page to hand its graphics memory back before the window goes

export class Overlay {
  /**
   * @param {{ preload: string, getSide: () => 'left'|'right', getDisplayMode: () => 'cursor'|'primary',
   *           onCrashed: (reason: string) => void }} opts
   */
  constructor(opts) {
    this.opts = opts;
    this.win = null;
    this.ready = null;        // promise resolved when the renderer has loaded its character
    this.resolveReady = null;
    this.visible = false;
    this.interactive = false;
    this.compact = false;     // compact game view: never interactive, no cursor feed
    this.cursorTimer = null;
    this.destroyTimer = null;
    this.bounds = null;
    this.lastBeat = 0;        // last sign of life from the renderer (see preload)
    this.lastSent = null;     // the last visit payload sent to the page (tests)
    this.debugKeepOpen = false;
  }

  /**
   * @param {null | { compact: true, corner: string, fullscreen?: boolean }} [mode]
   */
  computeBounds(mode) {
    const display = this.opts.getDisplayMode() === 'primary'
      ? screen.getPrimaryDisplay()
      : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const wa = display.workArea;
    if (mode && mode.compact) {
      // Over a fullscreen game the taskbar is covered, so the true screen corner is used.
      const area = mode.fullscreen ? display.bounds : wa;
      return { ...compactRect(area, mode.corner), compact: true, scaleFactor: display.scaleFactor };
    }
    const { width, height, fit } = fitStage(wa);
    const side = this.opts.getSide();
    const x = side === 'left' ? wa.x : wa.x + wa.width - width;
    const y = wa.y + wa.height - height;
    return { x, y, width, height, side, compact: false, corner: null, fit, scaleFactor: display.scaleFactor };
  }

  ensure() {
    if (this.win && !this.win.isDestroyed()) return this.ready;
    const b = this.computeBounds();
    this.bounds = b;
    const win = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      frame: false, transparent: true, resizable: false, hasShadow: false,
      focusable: false, skipTaskbar: true, show: false,
      fullscreenable: false, minimizable: false, maximizable: false, movable: false,
      type: isMac ? 'panel' : undefined,
      acceptFirstMouse: true,
      backgroundColor: '#00000000',
      title: 'Reminder Buddy',
      webPreferences: {
        preload: this.opts.preload,
        contextIsolation: true, sandbox: true, nodeIntegration: false,
        spellcheck: false, backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required'
      }
    });
    this.win = win;
    this.visible = false;
    this.interactive = false;
    this.compact = false;
    this.lastBeat = Date.now();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true, { forward: true });
    if (isMac) {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    }
    win.setMenu(null);
    this.ready = new Promise((resolve) => { this.resolveReady = resolve; });
    win.webContents.on('render-process-gone', (_e, details) => {
      console.error('[overlay] renderer gone:', details.reason);
      if (this.win !== win) return;            // an old window on its way out, not the one in use
      this.destroy();
      this.opts.onCrashed(details.reason);
    });
    win.on('unresponsive', () => {
      if (this.win !== win || !this.visible) return;
      console.error('[overlay] renderer is not responding');
      this.destroy();
      this.opts.onCrashed('unresponsive');
    });
    win.on('closed', () => {
      if (this.win === win) { this.win = null; this.stopCursor(); this.visible = false; }
    });
    win.loadURL(`${ORIGIN}/overlay.html`).catch((err) => {
      if (this.win !== win) return;
      console.error('[overlay] load failed', err);
      this.opts.onCrashed('load-failed');
    });
    return this.ready;
  }

  /** Makes sure the window exists without ever showing it (used to play a sound while a game runs). */
  async ensureHidden() {
    await this.ensure();
    if (!this.visible && !this.debugKeepOpen) {
      clearTimeout(this.destroyTimer);
      this.destroyTimer = setTimeout(() => this.destroy(), IDLE_DESTROY_MS);
    }
    return !!(this.win && !this.win.isDestroyed());
  }

  markReady(info) {
    this.lastBeat = Date.now();
    if (this.resolveReady) { this.resolveReady(info || {}); this.resolveReady = null; }
  }

  beat() { this.lastBeat = Date.now(); }

  /**
   * Places the stage and shows it without taking focus.
   * Normal view: the cursor feed starts and the renderer may ask for clicks on the character and bubble.
   * Compact view: the window never takes a click and no cursor position is read.
   * @param {object} visitPayload
   * @param {null | { compact: true, corner: string, fullscreen?: boolean }} [mode]
   */
  async show(visitPayload, mode) {
    clearTimeout(this.destroyTimer);
    await this.ensure();
    const win = this.win;
    if (!win || win.isDestroyed()) return false;
    const b = this.computeBounds(mode);
    b.fullscreenArea = !!(mode && mode.fullscreen);
    this.bounds = b;
    this.compact = !!b.compact;
    win.setBounds(this.windowRect(b));
    if (this.compact) win.setIgnoreMouseEvents(true);            // not even hover reaches the page
    else win.setIgnoreMouseEvents(true, { forward: true });
    this.interactive = false;
    win.showInactive();           // never show() or focus()
    win.setAlwaysOnTop(true, 'screen-saver');
    this.visible = true;
    this.lastBeat = Date.now();
    if (this.compact) this.stopCursor(); else this.startCursor();
    this.lastSent = {
      ...visitPayload,
      stage: { width: b.width, height: b.height, side: b.side, compact: b.compact, corner: b.corner, fit: b.fit }
    };
    win.webContents.send('visit:start', this.lastSent);
    return true;
  }

  /** Display changed while showing: keep the window in its corner. */
  reposition() {
    const win = this.win;
    if (!this.visible || !win || win.isDestroyed()) return;
    const prev = this.bounds || {};
    const b = this.computeBounds(prev.compact ? { compact: true, corner: prev.corner, fullscreen: prev.fullscreenArea } : null);
    b.fullscreenArea = prev.fullscreenArea;
    this.bounds = b;
    win.setBounds(this.windowRect(b));
  }

  /** Where the window really goes. Tests set `parkX` so that real visits run far off the desktop. */
  windowRect(b) {
    return { x: b.x - (this.parkX || 0), y: b.y, width: b.width, height: b.height };
  }

  /**
   * Takes the stage down. The window is thrown away, never kept for the next visit: on Windows a
   * non-activating window that was hidden and shown again gets hover and mouse-up but no mouse-down, so
   * every button on the second visit looked alive and did nothing.
   */
  hide() {
    if (!this.debugKeepOpen) { this.destroy(); return; }
    this.stopCursor();
    if (this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(true, { forward: true });
    this.visible = false;
    this.interactive = false;
    this.compact = false;
  }

  send(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  setInteractive(flag) {
    const win = this.win;
    if (!win || win.isDestroyed() || !this.visible) return;
    if (this.compact) return;                 // the game view stays click-through whatever the page asks
    if (flag === this.interactive) return;
    this.interactive = flag;
    win.setIgnoreMouseEvents(!flag, { forward: true });
  }

  startCursor() {
    this.stopCursor();
    let last = '';
    this.cursorTimer = setInterval(() => {
      const win = this.win;
      if (!win || win.isDestroyed() || !this.visible || this.compact) return;
      const p = screen.getCursorScreenPoint();
      const b = this.bounds;
      const x = p.x - b.x; const y = p.y - b.y;
      const key = `${x},${y}`;
      if (key === last) return;
      last = key;
      win.webContents.send('overlay:cursor', { x, y, inside: x >= 0 && y >= 0 && x < b.width && y < b.height });
    }, Math.round(1000 / CURSOR_HZ));
  }

  stopCursor() {
    clearInterval(this.cursorTimer);
    this.cursorTimer = null;
  }

  destroy() {
    clearTimeout(this.destroyTimer);
    this.stopCursor();
    const win = this.win;
    this.win = null;
    this.visible = false;
    this.interactive = false;
    this.compact = false;
    if (this.resolveReady) { this.resolveReady({ destroyed: true }); this.resolveReady = null; }
    if (!win || win.isDestroyed()) return;
    if (win.webContents.isCrashed()) { win.destroy(); return; }
    // destroying at once would leave the memory allocated in the GPU process
    win.hide();
    win.webContents.send('overlay:release');
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, RELEASE_MS);
  }
}
