// Draws the app and tray icons from SVG and writes PNG and ICO files. No external tools.
// Run with the project's Electron:  node_modules/electron/dist/electron scripts/make-icons.mjs [--preview=<file.png>]
// Output: build/icon.ico, build/icon.png, assets/icons/app.png, tray*.png, trayTemplate*.png
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const previewArg = process.argv.find((a) => a.startsWith('--preview='));
// A throwaway profile folder, so the real app's data is never touched. Chromium still holds files in it while
// this process exits, so a folder left by an earlier run is swept here, at the start of the next one.
for (const name of fs.readdirSync(os.tmpdir())) {
  if (!/^rb-icons-[A-Za-z0-9]{6}$/.test(name)) continue;
  try { fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); } catch { /* still in use */ }
}
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-icons-'));
app.setPath('userData', scratch);
app.commandLine.appendSwitch('disable-http-cache');

const CORAL_TOP = '#f6855c'; const CORAL_BOTTOM = '#de4f2b';
const CREAM_TOP = '#fdf6ea'; const CREAM_BOTTOM = '#ead8c0';
const VISOR_TOP = '#33242c'; const VISOR_BOTTOM = '#150f13';
const EYE = '#fff3da'; const LEAF = '#8fd476'; const LEAF_DARK = '#5fa84e';

/** Full drawing for 64 px and up (256 grid). */
function large() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CORAL_TOP}"/><stop offset="1" stop-color="${CORAL_BOTTOM}"/></linearGradient>
    <radialGradient id="sheen" cx="0.28" cy="0.16" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="0.34"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CREAM_TOP}"/><stop offset="1" stop-color="${CREAM_BOTTOM}"/></linearGradient>
    <linearGradient id="visor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${VISOR_TOP}"/><stop offset="1" stop-color="${VISOR_BOTTOM}"/></linearGradient>
    <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b4ec9c"/><stop offset="1" stop-color="${LEAF}"/></linearGradient>
    <filter id="glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="7"/></filter>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
    <clipPath id="tile"><rect x="10" y="10" width="236" height="236" rx="58"/></clipPath>
  </defs>
  <rect x="10" y="10" width="236" height="236" rx="58" fill="url(#bg)"/>
  <rect x="10" y="10" width="236" height="236" rx="58" fill="url(#sheen)"/>
  <rect x="11.5" y="11.5" width="233" height="233" rx="56.5" fill="none" stroke="#fff" stroke-opacity="0.22" stroke-width="3"/>
  <g clip-path="url(#tile)">
    <ellipse cx="128" cy="216" rx="78" ry="13" fill="#7a2410" opacity="0.34" filter="url(#soft)"/>
    <!-- ear caps -->
    <rect x="35" y="124" width="26" height="46" rx="11" fill="#b93f20"/>
    <rect x="195" y="124" width="26" height="46" rx="11" fill="#b93f20"/>
    <!-- sprout -->
    <path d="M128 88 C127 70 129 58 134 46" fill="none" stroke="${LEAF_DARK}" stroke-width="7" stroke-linecap="round"/>
    <path d="M134 47 C118 44 104 34 98 22 C116 20 131 30 134 47 Z" fill="url(#leaf)"/>
    <path d="M134 47 C142 34 156 28 172 31 C166 45 151 52 134 47 Z" fill="${LEAF}"/>
    <!-- head -->
    <rect x="46" y="82" width="164" height="132" rx="54" fill="url(#head)"/>
    <rect x="46" y="82" width="164" height="132" rx="54" fill="none" stroke="#c9b299" stroke-opacity="0.55" stroke-width="2"/>
    <path d="M70 100 C92 88 140 86 176 94" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="6" stroke-linecap="round"/>
    <!-- visor -->
    <rect x="66" y="104" width="124" height="90" rx="36" fill="#b5a593"/>
    <rect x="71" y="109" width="114" height="80" rx="31" fill="url(#visor)"/>
    <path d="M150 119 C162 120 171 126 175 136" fill="none" stroke="#fff" stroke-opacity="0.28" stroke-width="5" stroke-linecap="round"/>
    <!-- face -->
    <g fill="${EYE}" opacity="0.6" filter="url(#glow)">
      <rect x="97" y="126" width="18" height="34" rx="9"/><rect x="141" y="126" width="18" height="34" rx="9"/>
    </g>
    <rect x="97" y="126" width="18" height="34" rx="9" fill="${EYE}"/>
    <rect x="141" y="126" width="18" height="34" rx="9" fill="${EYE}"/>
    <path d="M118 169 Q128 178 138 169" fill="none" stroke="${EYE}" stroke-width="6" stroke-linecap="round"/>
  </g>
</svg>`;
}

/** Simplified drawing for 32 and 48 px (32 grid): fewer, bolder shapes. */
function small() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CORAL_TOP}"/><stop offset="1" stop-color="${CORAL_BOTTOM}"/></linearGradient>
    <linearGradient id="head" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CREAM_TOP}"/><stop offset="1" stop-color="${CREAM_BOTTOM}"/></linearGradient>
  </defs>
  <rect x="1" y="1" width="30" height="30" rx="7.5" fill="url(#bg)"/>
  <path d="M16 10.5 C16 8 16.3 6.6 17 5.2" fill="none" stroke="${LEAF_DARK}" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M17 5.6 C14.6 5.4 12.6 4.2 11.8 2.6 C14.4 2.2 16.6 3.4 17 5.6 Z" fill="${LEAF}"/>
  <path d="M17 5.6 C18 3.8 20 3 22.2 3.4 C21.4 5.4 19.4 6.4 17 5.6 Z" fill="${LEAF}"/>
  <rect x="4" y="9" width="24" height="19" rx="8" fill="url(#head)"/>
  <rect x="7" y="12.5" width="18" height="12.5" rx="5" fill="${VISOR_BOTTOM}"/>
  <rect x="11" y="15.5" width="3" height="6" rx="1.5" fill="${EYE}"/>
  <rect x="18" y="15.5" width="3" height="6" rx="1.5" fill="${EYE}"/>
</svg>`;
}

/** Pixel-fitted drawing for 16 to 24 px (16 grid). */
function tiny() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${CORAL_TOP}"/><stop offset="1" stop-color="${CORAL_BOTTOM}"/></linearGradient></defs>
  <rect x="0" y="0" width="16" height="16" rx="3.6" fill="url(#bg)"/>
  <path d="M8.4 4.4 C7 4 6 3.2 5.6 1.9 C7.3 1.7 8.4 2.6 8.4 4.4 Z M8.4 4.4 C9 2.8 10.2 2.1 11.6 2.3 C11.2 3.8 10 4.6 8.4 4.4 Z" fill="#b9f0a2"/>
  <rect x="2" y="4.5" width="12" height="10" rx="4" fill="${CREAM_TOP}"/>
  <rect x="3.5" y="6.5" width="9" height="6" rx="2.4" fill="${VISOR_BOTTOM}"/>
  <rect x="5" y="8" width="2" height="3" rx="1" fill="${EYE}"/>
  <rect x="9" y="8" width="2" height="3" rx="1" fill="${EYE}"/>
</svg>`;
}

/** macOS menu bar template: black and alpha only (18 grid). */
function template() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18">
  <path fill="#000" fill-rule="evenodd" d="M6.5 5 h5 a4.5 4.5 0 0 1 4.5 4.5 v2 a4.5 4.5 0 0 1 -4.5 4.5 h-5 a4.5 4.5 0 0 1 -4.5 -4.5 v-2 a4.5 4.5 0 0 1 4.5 -4.5 Z
    M6.6 7.4 a2.4 2.4 0 0 0 -2.4 2.4 v1.4 a2.4 2.4 0 0 0 2.4 2.4 h4.8 a2.4 2.4 0 0 0 2.4 -2.4 v-1.4 a2.4 2.4 0 0 0 -2.4 -2.4 Z"/>
  <rect x="6.2" y="9" width="1.9" height="3" rx="0.95" fill="#000"/>
  <rect x="9.9" y="9" width="1.9" height="3" rx="0.95" fill="#000"/>
  <path fill="#000" d="M9.3 4.6 C8 4.3 7 3.5 6.6 2.2 C8.3 2 9.3 2.9 9.3 4.6 Z M9.3 4.6 C9.8 3 11 2.4 12.4 2.6 C12 4.1 10.9 4.8 9.3 4.6 Z"/>
</svg>`;
}

const pickArt = (px) => (px <= 24 ? tiny() : px <= 48 ? small() : large());

/** ICO container with PNG entries (valid since Windows Vista). */
function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach((e, i) => {
    const p = 6 + i * 16;
    head.writeUInt8(e.size >= 256 ? 0 : e.size, p);
    head.writeUInt8(e.size >= 256 ? 0 : e.size, p + 1);
    head.writeUInt8(0, p + 2); head.writeUInt8(0, p + 3);
    head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6);
    head.writeUInt32LE(e.png.length, p + 8); head.writeUInt32LE(offset, p + 12);
    offset += e.png.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.png)]);
}

async function main() {
  await app.whenReady();
  const win = new BrowserWindow({ show: false, width: 300, height: 300, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('data:text/html,<!doctype html><meta charset="utf-8"><body></body>');
  const raster = async (svg, px) => {
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = ${px}; c.height = ${px};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, ${px}, ${px});
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('svg failed to load'));
      img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svg).toString('base64'))};
    })`, true);
    return Buffer.from(dataUrl.split(',')[1], 'base64');
  };
  const out = (rel, buf) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, buf);
    console.log(`${rel}  ${buf.length} bytes`);
  };

  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = {};
  for (const s of [...sizes, 20, 1024]) pngs[s] = await raster(pickArt(s), s);
  out('build/icon.ico', ico(sizes.map((s) => ({ size: s, png: pngs[s] }))));
  out('build/icon.png', pngs[1024]);
  out('assets/icons/app.png', pngs[256]);
  out('assets/icons/tray.png', pngs[16]);
  out('assets/icons/tray@1.25x.png', pngs[20]);
  out('assets/icons/tray@1.5x.png', pngs[24]);
  out('assets/icons/tray@2x.png', pngs[32]);
  out('assets/icons/tray@3x.png', pngs[48]);
  out('assets/icons/trayTemplate.png', await raster(template(), 18));
  out('assets/icons/trayTemplate@2x.png', await raster(template(), 36));

  if (previewArg) {
    // one sheet to look at: every size on a light and a dark strip, small ones also enlarged
    const items = [16, 24, 32, 48, 64, 128, 256].map((s) => ({ s, url: `data:image/png;base64,${pngs[s].toString('base64')}` }));
    const tpl = `data:image/png;base64,${(await raster(template(), 36)).toString('base64')}`;
    const dataUrl = await win.webContents.executeJavaScript(`(async () => {
      const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; });
      const items = ${JSON.stringify(items)};
      const c = document.createElement('canvas'); c.width = 1180; c.height = 640;
      const g = c.getContext('2d');
      g.fillStyle = '#f3efe9'; g.fillRect(0, 0, 1180, 320); g.fillStyle = '#1c1f26'; g.fillRect(0, 320, 1180, 320);
      for (const row of [0, 1]) {
        let x = 20; const y0 = row * 320 + 20;
        for (const it of items) { const im = await load(it.url); g.imageSmoothingEnabled = false; g.drawImage(im, x, y0); x += it.s + 16; }
        g.imageSmoothingEnabled = false;
        const a = await load(items[0].url); g.drawImage(a, 620, y0, 128, 128);
        const b = await load(items[1].url); g.drawImage(b, 770, y0, 144, 144);
        const d = await load(items[2].url); g.drawImage(d, 940, y0, 192, 192);
        const t = await load(${JSON.stringify(tpl)});
        if (row === 0) { g.drawImage(t, 20, y0 + 200, 36, 36); g.drawImage(t, 80, y0 + 200, 18, 18); g.drawImage(t, 120, y0 + 170, 108, 108); }
      }
      return c.toDataURL('image/png');
    })()`, true);
    fs.writeFileSync(previewArg.slice(10), Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log(`preview  ${previewArg.slice(10)}`);
  }
  win.destroy();
}

main().then(() => app.quit(), (err) => { console.error(err); app.exit(1); });
process.on('exit', () => {
  try { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 120 }); } catch { /* swept by the next run */ }
});
