// OS-specific code lives here and only here.
// Windows: what is in front of the user right now, through shell32/user32/kernel32 (koffi).
//   Everything here is a read-only query about the foreground window. Nothing is injected into,
//   hooked in, or written to another process, so it is safe next to anti-cheat software.
// macOS: no documented API for another app's fullscreen state, so we never guess there
// (the in-app Do Not Disturb covers it). Untested on a real Mac.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let win32 = null;
let win32Failed = false;

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

function loadWin32() {
  if (win32 || win32Failed) return win32;
  try {
    const koffi = require('koffi');
    const shell32 = koffi.load('shell32.dll');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const RECT = koffi.struct('RB_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
    const MONITORINFO = koffi.struct('RB_MONITORINFO', {
      cbSize: 'uint32', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32'
    });
    win32 = {
      monitorInfoSize: koffi.sizeof(MONITORINFO),
      queryState: shell32.func('long __stdcall SHQueryUserNotificationState(_Out_ int *state)'),
      getForegroundWindow: user32.func('void * __stdcall GetForegroundWindow()'),
      getWindowRect: user32.func('bool __stdcall GetWindowRect(void *hwnd, _Out_ RB_RECT *rect)'),
      monitorFromWindow: user32.func('void * __stdcall MonitorFromWindow(void *hwnd, uint32 flags)'),
      getMonitorInfo: user32.func('bool __stdcall GetMonitorInfoW(void *hmon, _Inout_ RB_MONITORINFO *info)'),
      getClassName: user32.func('int __stdcall GetClassNameA(void *hwnd, _Out_ uint8_t *buf, int max)'),
      getWindowPid: user32.func('uint32 __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32 *pid)'),
      openProcess: kernel32.func('void * __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
      queryImageName: kernel32.func('bool __stdcall QueryFullProcessImageNameW(void *process, uint32 flags, _Out_ uint16_t *name, _Inout_ uint32 *size)'),
      closeHandle: kernel32.func('bool __stdcall CloseHandle(void *handle)')
    };
  } catch (err) {
    win32Failed = true;
    console.warn('[platform] fullscreen detection unavailable:', err.message);
  }
  return win32;
}

// Window classes that cover the whole screen but are the desktop or the shell.
const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'ForegroundStaging']);

/** Lowercase file name of the program that owns a process, or '' when it cannot be read. */
function imageName(api, pid) {
  if (!pid) return '';
  let handle = null;
  try {
    handle = api.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (!handle) return '';                       // elevated or protected process: we simply do not know
    const buf = Buffer.alloc(1040);               // 520 UTF-16 units
    const size = [520];
    if (!api.queryImageName(handle, 0, buf, size)) return '';
    const full = buf.toString('utf16le', 0, Math.min(520, size[0]) * 2);
    return full.split(/[\\/]/).pop().toLowerCase();
  } catch {
    return '';
  } finally {
    if (handle) { try { api.closeHandle(handle); } catch { /* nothing to do */ } }
  }
}

export function emptyAttention() {
  return { fullscreen: false, exclusive: false, presentation: false, exe: '', away: false, reason: '' };
}

/**
 * What has the user's attention.
 *   fullscreen    a fullscreen app, game or presentation is in front
 *   exclusive     Direct3D exclusive fullscreen: showing any window could minimise the game
 *   presentation  Windows presentation mode
 *   exe           lowercase file name of the foreground program ('' when unknown)
 *   away          session locked or screen saver
 * Any failure reports "nothing special", so a reminder is never lost to a detection error.
 * @returns {{ fullscreen: boolean, exclusive: boolean, presentation: boolean, exe: string, away: boolean, reason: string }}
 */
export function queryAttention() {
  const out = emptyAttention();
  if (process.platform !== 'win32') return out;
  const api = loadWin32();
  if (!api) return out;
  try {
    const hwnd = api.getForegroundWindow();
    let pid = 0;
    if (hwnd) {
      const p = [0];
      api.getWindowPid(hwnd, p);
      pid = p[0] >>> 0;
    }
    const own = pid === process.pid;              // our own settings window is never "a game"
    if (pid && !own) out.exe = imageName(api, pid);

    const st = [0];
    const hr = api.queryState(st);
    if (hr === 0) {
      const s = st[0];
      if (s === 1) { out.away = true; out.reason = 'not-present'; return out; }
      if (s === 3) { out.fullscreen = true; out.exclusive = true; out.reason = 'd3d-exclusive-fullscreen'; return out; }
      if (s === 4) { out.fullscreen = true; out.presentation = true; out.reason = 'presentation-mode'; return out; }
      if (s === 2 && !own) { out.fullscreen = true; out.reason = 'busy-fullscreen-app'; return out; }
    }
    // Second check: borderless fullscreen windows are not always reported above.
    if (hwnd && !own) {
      const buf = Buffer.alloc(256);
      const n = api.getClassName(hwnd, buf, 256);
      const cls = buf.toString('latin1', 0, Math.max(0, n));
      if (!SHELL_CLASSES.has(cls)) {
        const rect = {};
        const mon = api.monitorFromWindow(hwnd, 2 /* MONITOR_DEFAULTTONEAREST */);
        const info = { cbSize: api.monitorInfoSize };
        if (mon && api.getWindowRect(hwnd, rect) && api.getMonitorInfo(mon, info)) {
          const m = info.rcMonitor;
          // exact match only: a maximised window overhangs the monitor and is not a fullscreen app
          if (rect.left === m.left && rect.top === m.top && rect.right === m.right && rect.bottom === m.bottom) {
            out.fullscreen = true;
            out.reason = `foreground-covers-monitor:${cls}`;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[platform] attention query failed:', err.message);
  }
  return out;
}

export const isMac = process.platform === 'darwin';
export const isWin = process.platform === 'win32';
