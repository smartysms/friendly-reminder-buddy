// The settings window. Created on demand, destroyed when closed.
import { BrowserWindow, nativeTheme } from 'electron';
import { ORIGIN } from './protocol.js';
import { isMac } from './platform.js';

export class SettingsWindow {
  constructor({ preload, getTheme, icon }) {
    this.preload = preload;
    this.getTheme = getTheme;
    this.icon = icon;
    this.win = null;
  }

  colors() {
    const theme = this.getTheme();
    const dark = theme === 'dark' || (theme === 'auto' && nativeTheme.shouldUseDarkColors);
    return dark
      ? { bg: '#17131a', symbol: '#e9e2ea', dark: true }
      : { bg: '#f6f1ea', symbol: '#3a2f36', dark: false };
  }

  /** @param {string} [tab] @param {{ offscreen?: boolean }} [dev] tests open it off the desktop and never give it focus */
  open(tab, dev = {}) {
    if (this.win && !this.win.isDestroyed()) {
      if (!dev.offscreen) {
        if (this.win.isMinimized()) this.win.restore();
        this.win.show();
        this.win.focus();
      }
      if (tab) this.win.webContents.send('settings:navigate', { tab });
      return this.win;
    }
    const c = this.colors();
    const win = new BrowserWindow({
      width: 1080, height: 740, minWidth: 920, minHeight: 620,
      ...(dev.offscreen ? { x: -6000, y: 120 } : {}),
      show: false, backgroundColor: c.bg, title: 'Reminder Buddy',
      icon: this.icon || undefined,
      titleBarStyle: 'hidden',
      titleBarOverlay: isMac ? undefined : { color: '#00000000', symbolColor: c.symbol, height: 44 },
      trafficLightPosition: isMac ? { x: 16, y: 15 } : undefined,
      autoHideMenuBar: true,
      webPreferences: {
        preload: this.preload, contextIsolation: true, sandbox: true, nodeIntegration: false,
        spellcheck: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
      }
    });
    this.win = win;
    win.setMenu(null);
    win.once('ready-to-show', () => { if (dev.offscreen) win.showInactive(); else win.show(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    const q = tab ? `?tab=${encodeURIComponent(tab)}` : '';
    win.loadURL(`${ORIGIN}/settings.html${q}`);
    return win;
  }

  refreshTheme() {
    if (!this.win || this.win.isDestroyed()) return;
    const c = this.colors();
    this.win.setBackgroundColor(c.bg);
    if (!isMac) { try { this.win.setTitleBarOverlay({ color: '#00000000', symbolColor: c.symbol, height: 44 }); } catch { /* not supported */ } }
  }

  send(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.close();
  }
}
