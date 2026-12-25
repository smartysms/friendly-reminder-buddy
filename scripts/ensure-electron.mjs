// Electron 45 does not always fetch its binary during `npm install`.
// This runs after install and fetches it only when it is missing.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'node_modules', 'electron', 'dist');
const installer = path.join(root, 'node_modules', 'electron', 'install.js');
if (!fs.existsSync(path.join(dist, 'version')) && fs.existsSync(installer)) {
  console.log('[reminder-buddy] fetching the Electron binary...');
  const r = spawnSync(process.execPath, [installer], { stdio: 'inherit' });
  process.exit(r.status ?? 0);
}
