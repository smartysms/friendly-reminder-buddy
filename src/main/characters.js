// Character library: bundled characters, imported ones, per-character mappings and thumbnails.
// Imported files are untrusted data: validated, copied, then trial-loaded in a hidden sandboxed
// window before they are ever used on the overlay.
import { BrowserWindow, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { inspectModelFile } from '../shared/validate.js';
import { readJsonSafe, writeJsonAtomic } from '../shared/jsonfile.js';
import { ORIGIN } from './protocol.js';

const TRIAL_TIMEOUT_MS = 25000;

export const BUILTINS = [
  { id: 'pip', name: 'Pip', kind: 'pip', format: 'built-in', builtin: true,
    note: 'Original character. Full expressions.' }
];

const STORE_PREFIX = 'store-';
/** A store entry may reuse the model file of another entry (same file, different outfit). */
const storeFolder = (c) => (/^[a-z0-9-]+$/.test(String(c.source || '')) ? c.source : c.id);
const sha256File = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});

const cleanName = (s, fallback) => {
  const t = String(s || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return t || fallback;
};

export class Characters {
  constructor({ userDir, builtinDir, storeDir, trialPreload, onChanged }) {
    this.userDir = userDir;
    this.builtinDir = builtinDir;
    this.storeDir = storeDir;                 // bundled catalog: works offline, nothing is ever downloaded
    this.storeFile = path.join(userDir, 'store.json');
    this.catalog = [];
    this.storeAdded = [];
    this.trialPreload = trialPreload;
    this.onChanged = onChanged || (() => {});
    this.dir = path.join(userDir, 'characters');
    this.pendingDir = path.join(userDir, 'pending');
    this.thumbDir = path.join(userDir, 'thumbs');
    this.mappingFile = path.join(userDir, 'mappings.json');
    this.mappings = {};
    this.user = [];
    this.trialJobs = new Map();   // webContents id -> job
    this.thumbBusy = false;
    this.lastError = null;        // { id, message } when the active character failed on the overlay
  }

  init() {
    for (const d of [this.dir, this.thumbDir]) fs.mkdirSync(d, { recursive: true });
    fs.rmSync(this.pendingDir, { recursive: true, force: true });   // leftovers from a crash mid-import
    const m = readJsonSafe(this.mappingFile);
    this.mappings = m.data && typeof m.data === 'object' ? m.data : {};
    this.user = [];
    for (const name of fs.readdirSync(this.dir)) {
      const folder = path.join(this.dir, name);
      const meta = readJsonSafe(path.join(folder, 'character.json'));
      if (!meta.data || meta.data.id !== name || typeof meta.data.file !== 'string') continue;
      if (!fs.existsSync(path.join(folder, path.basename(meta.data.file)))) continue;
      this.user.push(meta.data);
    }
    this.user.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    this.loadStore();

    ipcMain.handle('trial:get-job', (event) => {
      const job = this.trialJobs.get(event.sender.id);
      return job ? job.descriptor : null;
    });
    ipcMain.on('trial:result', (event, payload) => {
      const job = this.trialJobs.get(event.sender.id);
      if (job) job.finish(payload);
    });
  }

  // ---- store ------------------------------------------------------------------------------

  loadStore() {
    const cat = this.storeDir ? readJsonSafe(path.join(this.storeDir, 'catalog.json')) : { data: null };
    const list = cat.data && Array.isArray(cat.data.characters) ? cat.data.characters : [];
    this.catalog = list.filter((c) => c && /^[a-z0-9-]{1,40}$/.test(String(c.id)) && typeof c.file === 'string' && !c.file.includes('..')
      && /^[0-9a-f]{64}$/.test(String(c.sha256)) && fs.existsSync(path.join(this.storeDir, storeFolder(c), path.basename(c.file))));
    const st = readJsonSafe(this.storeFile);
    const added = st.data && Array.isArray(st.data.added) ? st.data.added : [];
    this.storeAdded = added.filter((id) => this.catalog.some((c) => c.id === id));
  }

  storeUrl(c) { return `${ORIGIN}/store/${storeFolder(c)}/${encodeURIComponent(path.basename(c.file))}`; }
  storeThumb(c) {
    // a picture re-rendered after the user tuned the character wins over the shipped one
    const own = this.mappings[STORE_PREFIX + c.id] ? this.thumbUrl(STORE_PREFIX + c.id) : null;
    if (own) return own;
    return fs.existsSync(path.join(this.storeDir, 'thumbs', `${c.id}.png`)) ? `${ORIGIN}/store/thumbs/${c.id}.png` : this.thumbUrl(STORE_PREFIX + c.id);
  }
  storeItem(c) {
    return {
      id: STORE_PREFIX + c.id, storeId: c.id, name: c.name, kind: 'model', format: c.format, builtin: false, store: true,
      category: c.category || 'Character', style: c.style || null, tagline: c.tagline || '', license: c.license, credit: c.credit || '',
      creditRequired: !!c.creditRequired, sourceUrl: c.sourceUrl || '', bytes: c.bytes || 0, expressions: c.expressions || '',
      url: this.storeUrl(c), thumbUrl: this.storeThumb(c), added: this.storeAdded.includes(c.id), outfit: c.outfit || null, turn: Number(c.turn) || 0,
      note: `${c.category || 'Character'}. ${c.license}.`, mapping: this.mappings[STORE_PREFIX + c.id] || c.mapping || null,
      hasMapping: !!this.mappings[STORE_PREFIX + c.id]
    };
  }
  storeList() { return this.catalog.map((c) => this.storeItem(c)); }

  /** Adds a bundled store character to the library after checking the file is the one the catalog describes. */
  async storeAdd(storeId) {
    const c = this.catalog.find((x) => x.id === String(storeId));
    if (!c) return { ok: false, message: 'That character is not in the store.' };
    const file = path.join(this.storeDir, storeFolder(c), path.basename(c.file));
    try {
      if ((await sha256File(file)) !== c.sha256) return { ok: false, message: 'This store file is damaged, so it was not added. Reinstalling the app restores it.' };
      const check = await inspectModelFile(file);       // the same checks an imported file gets
      if (!check.ok) return { ok: false, code: check.code, message: check.message };
    } catch {
      return { ok: false, message: 'This store file could not be read, so it was not added.' };
    }
    if (!this.storeAdded.includes(c.id)) {
      this.storeAdded.push(c.id);
      writeJsonAtomic(this.storeFile, { added: this.storeAdded });
    }
    this.onChanged();
    return { ok: true, character: this.list().find((x) => x.id === STORE_PREFIX + c.id) };
  }

  storeRemove(storeId) {
    const i = this.storeAdded.indexOf(String(storeId));
    if (i < 0) return false;
    this.storeAdded.splice(i, 1);
    writeJsonAtomic(this.storeFile, { added: this.storeAdded });
    // the saved expression mapping stays: the model ships with the app, so adding it again brings the tuning back
    this.onChanged();
    return true;
  }

  builtinAvailable(b) {
    return b.kind === 'pip' || fs.existsSync(path.join(this.builtinDir, b.file));
  }

  has(id) {
    return BUILTINS.some((b) => b.id === id && this.builtinAvailable(b)) || this.user.some((u) => u.id === id)
      || (String(id).startsWith(STORE_PREFIX) && this.catalog.some((c) => STORE_PREFIX + c.id === id));
  }

  thumbUrl(id) {
    const f = path.join(this.thumbDir, `${id}.png`);
    try {
      const st = fs.statSync(f);
      return `${ORIGIN}/thumb/${id}.png?v=${Math.round(st.mtimeMs)}`;
    } catch { return null; }
  }

  list() {
    const out = [];
    for (const b of BUILTINS) {
      if (!this.builtinAvailable(b)) continue;
      out.push({ ...b, url: b.file ? `${ORIGIN}/builtin/${encodeURIComponent(b.file)}` : null,
        thumbUrl: this.thumbUrl(b.id), hasMapping: !!this.mappings[b.id] });
    }
    for (const id of this.storeAdded) {
      const c = this.catalog.find((x) => x.id === id);
      if (c) out.push(this.storeItem(c));
    }
    for (const u of this.user) {
      out.push({ id: u.id, name: u.name, kind: 'model', format: u.format, builtin: false,
        url: `${ORIGIN}/character/${u.id}/${encodeURIComponent(u.file)}`,
        thumbUrl: this.thumbUrl(u.id), stats: u.stats, warnings: u.warnings || [], summary: u.summary || null,
        addedAt: u.addedAt, hasMapping: !!this.mappings[u.id] });
    }
    return out;
  }

  /** What a renderer needs to load a character. Falls back to Pip for unknown ids. */
  descriptor(id) {
    const item = this.list().find((c) => c.id === id) || this.storeList().find((c) => c.id === id) || this.list()[0];
    return { id: item.id, name: item.name, kind: item.kind, format: item.format, url: item.url, style: item.style || null, outfit: item.outfit || null, turn: item.turn || 0,
      builtin: item.builtin, mapping: this.mappings[item.id] || item.mapping || null };
  }

  getMapping(id) { return this.mappings[id] || null; }

  saveMapping(id, mapping) {
    if (!this.has(id)) return false;
    if (mapping === null) delete this.mappings[id];
    else {
      const text = JSON.stringify(mapping);
      if (text.length > 200000) return false;
      this.mappings[id] = JSON.parse(text);
    }
    writeJsonAtomic(this.mappingFile, this.mappings);
    this.onChanged();
    return true;
  }

  saveThumb(id, dataUrl) {
    if (!this.has(id)) return false;
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) return false;
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length < 64 || buf.length > 2 * 1024 * 1024) return false;
    if (buf.readUInt32BE(0) !== 0x89504e47) return false;
    fs.mkdirSync(this.thumbDir, { recursive: true });
    fs.writeFileSync(path.join(this.thumbDir, `${id}.png`), buf);
    return true;
  }

  rename(id, name) {
    const u = this.user.find((c) => c.id === id);
    if (!u) return false;
    u.name = cleanName(name, u.name);
    writeJsonAtomic(path.join(this.dir, id, 'character.json'), u);
    this.onChanged();
    return true;
  }

  remove(id) {
    if (String(id).startsWith(STORE_PREFIX)) return this.storeRemove(String(id).slice(STORE_PREFIX.length));
    const i = this.user.findIndex((c) => c.id === id);
    if (i < 0) return false;
    this.user.splice(i, 1);
    fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
    fs.rmSync(path.join(this.thumbDir, `${id}.png`), { force: true });
    delete this.mappings[id];
    writeJsonAtomic(this.mappingFile, this.mappings);
    this.onChanged();
    return true;
  }

  /**
   * Validates, copies and trial-loads a model file.
   * @returns {Promise<{ ok: true, character: object, warnings: string[] } | { ok: false, message: string, code?: string }>}
   */
  async importFile(filePath) {
    let pendingFolder = null;
    try {
      const check = await inspectModelFile(String(filePath || ''));
      if (!check.ok) return { ok: false, code: check.code, message: check.message };

      const id = `c-${crypto.randomUUID()}`;
      pendingFolder = path.join(this.pendingDir, id);
      fs.mkdirSync(pendingFolder, { recursive: true });
      for (const f of check.files) {
        const rel = String(f.rel).replace(/\\/g, '/');
        const dest = path.resolve(pendingFolder, rel);
        if (!dest.startsWith(path.resolve(pendingFolder) + path.sep)) {
          throw Object.assign(new Error('unsafe path'), { friendly: 'This model points to files outside its own folder, so it was not added.' });
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await fs.promises.copyFile(f.abs, dest);
      }
      const mainFile = String(check.files[0].rel).replace(/\\/g, '/');
      const baseName = path.basename(filePath).replace(/\.[^.]+$/, '');
      const descriptor = {
        id, name: cleanName(baseName, 'Character'), kind: 'model', format: check.format, builtin: false,
        url: `${ORIGIN}/pending/${id}/${mainFile.split('/').map(encodeURIComponent).join('/')}`, mapping: null
      };

      const trial = await this.runTrial(descriptor);
      if (!trial.ok) {
        fs.rmSync(pendingFolder, { recursive: true, force: true });
        return { ok: false, code: trial.code || 'trial-failed', message: trial.message };
      }

      const meta = {
        id, name: descriptor.name, format: check.format, file: mainFile, addedAt: Date.now(),
        stats: check.stats, warnings: [...(check.warnings || []), ...(trial.warnings || [])],
        summary: trial.summary || null, vrm: check.vrm || null
      };
      writeJsonAtomic(path.join(pendingFolder, 'character.json'), meta);
      fs.renameSync(pendingFolder, path.join(this.dir, id));   // atomic: a crash leaves no half import
      pendingFolder = null;
      this.user.push(meta);
      if (trial.thumb) this.saveThumb(id, trial.thumb);
      this.onChanged();
      return { ok: true, character: this.list().find((c) => c.id === id), warnings: meta.warnings };
    } catch (err) {
      console.error('[import]', err);
      if (pendingFolder) fs.rmSync(pendingFolder, { recursive: true, force: true });
      return { ok: false, code: 'import-error',
        message: err.friendly || 'Something went wrong while adding this model. The file was not added and nothing else changed.' };
    }
  }

  /** Loads a character in a hidden sandboxed window. Never throws. */
  runTrial(descriptor) {
    return new Promise((resolve) => {
      let done = false;
      let win = null;
      const finish = (result) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (win) {
          this.trialJobs.delete(wcId);
          if (!win.isDestroyed()) win.destroy();
        }
        resolve(result);
      };
      const timer = setTimeout(() => finish({ ok: false, code: 'timeout',
        message: 'This model took too long to load, so it was not added. It may be too heavy for a desktop companion.' }),
      TRIAL_TIMEOUT_MS);
      win = new BrowserWindow({
        width: 512, height: 512, show: false, frame: false, transparent: true, skipTaskbar: true, focusable: false,
        webPreferences: { preload: this.trialPreload, contextIsolation: true, sandbox: true, nodeIntegration: false,
          backgroundThrottling: false, spellcheck: false, offscreen: false }
      });
      const wcId = win.webContents.id;
      this.trialJobs.set(wcId, {
        descriptor,
        finish: (payload) => {
          if (payload && payload.ok) {
            finish({ ok: true, summary: payload.summary || null, thumb: payload.thumb || null, warnings: payload.warnings || [] });
          } else {
            finish({ ok: false, code: 'load-failed',
              message: String((payload && payload.message) || 'This model could not be loaded.').slice(0, 400) });
          }
        }
      });
      win.webContents.on('render-process-gone', () => finish({ ok: false, code: 'crashed',
        message: 'This model made the 3D loader crash, so it was not added. The app itself is fine.' }));
      win.loadURL(`${ORIGIN}/trial.html`).catch(() => finish({ ok: false, code: 'load-failed', message: 'The model could not be opened for a test load.' }));
    });
  }

  /** Renders thumbnails that are missing (bundled characters on first run). One at a time. */
  async ensureThumbs() {
    if (this.thumbBusy) return;
    this.thumbBusy = true;
    try {
      for (const c of this.list()) {
        if (c.thumbUrl) continue;
        const res = await this.runTrial({ id: c.id, name: c.name, kind: c.kind, format: c.format, url: c.url,
          builtin: c.builtin, mapping: this.mappings[c.id] || null });
        if (res.ok && res.thumb) { this.saveThumb(c.id, res.thumb); this.onChanged(); }
      }
      for (const c of this.storeList()) {           // store cards without a shipped picture
        if (c.thumbUrl) continue;
        const res = await this.runTrial({ id: c.id, name: c.name, kind: c.kind, format: c.format, url: c.url, style: c.style, outfit: c.outfit || null, turn: c.turn || 0, mapping: c.mapping });
        if (res.ok && res.thumb) { this.saveThumb(c.id, res.thumb); this.onChanged(); }
      }
    } finally { this.thumbBusy = false; }
  }
}
