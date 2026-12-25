// The stage window's life cycle, with Electron replaced by a stand-in.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const made = [];
class FakeWindow {
  constructor() {
    this.gone = false; this.shows = 0; this.hides = 0; this.sent = [];
    this.webContents = { on() {}, isCrashed: () => false, send: (ch) => this.sent.push(ch) };
    made.push(this);
  }
  on() {}
  isDestroyed() { return this.gone; }
  destroy() { this.gone = true; }
  loadURL() { return Promise.resolve(); }
  showInactive() { this.shows += 1; }
  hide() { this.hides += 1; }
  setAlwaysOnTop() {} setIgnoreMouseEvents() {} setMenu() {} setBounds() {} setVisibleOnAllWorkspaces() {}
}
const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };
const electron = {
  BrowserWindow: FakeWindow,
  screen: { getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
  protocol: {}, net: {}, session: {}, app: {}
};
const opts = { [Number(process.versions.node.split('.')[0]) >= 25 ? 'exports' : 'namedExports']: electron };

test('a stage window that was taken down is never shown again', { skip: !mock.module && 'needs --experimental-test-module-mocks' }, async () => {
  mock.module('electron', opts);
  const { Overlay } = await import('../src/main/overlay.js');
  const o = new Overlay({ preload: '', getSide: () => 'right', getDisplayMode: () => 'primary', onCrashed() {} });
  const visit = async () => { const p = o.show({}, null); o.markReady({}); assert.equal(await p, true); };
  try {
    await visit();
    o.hide();
    await visit();                         // straight away, well inside the old 15 s
    assert.equal(made.length, 2);
    assert.deepEqual(made.map((w) => w.shows), [1, 1]);
    assert.ok(made[0].sent.includes('overlay:release'));
    assert.equal(o.win, made[1]);
    assert.equal(o.visible, true);
  } finally { o.hide(); }
});
