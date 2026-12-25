// Small, careful JSON file helpers for local storage.
// A damaged file is never thrown away: it is copied aside, and the caller
// gets `data: null` so it can start again from defaults.

import fs from 'node:fs';
import path from 'node:path';

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @returns {{ data: object|null, existed: boolean, corrupt: boolean, backupPath: string|null }}
 */
export function readJsonSafe(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { data: null, existed: false, corrupt: false, backupPath: null };
    }
    // Exists but cannot be read (a folder, no permission, locked).
    return { data: null, existed: true, corrupt: true, backupPath: null };
  }

  try {
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (isPlainObject(data)) {
      return { data, existed: true, corrupt: false, backupPath: null };
    }
  } catch {
    // falls through to the backup below
  }

  let backupPath = null;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupPath = `${file}.corrupt-${stamp}.bak`;
    fs.copyFileSync(file, backupPath);
  } catch {
    backupPath = null;
  }
  return { data: null, existed: true, corrupt: true, backupPath };
}

/** Writes to `<file>.tmp` and renames, so a crash never leaves half a file. */
export function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    // Windows can refuse the rename while another program holds the target
    // open for a moment. Fall back to copy and clean up.
    try {
      fs.copyFileSync(tmp, file);
      fs.unlinkSync(tmp);
    } catch {
      throw err;
    }
  }
}
