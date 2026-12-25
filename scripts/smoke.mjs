// Start-up check used before packaging: syntax-checks the main-process sources, then starts the app hidden
// on a throwaway data folder, waits until it answers, and quits it. Exit code 0 means "it starts".
//   node scripts/smoke.mjs [--syntax-only]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => { console.error(`[smoke] FAILED: ${msg}`); process.exit(1); };

// 1. every main-process, shared and preload file must at least parse
const files = [];
for (const dir of ['src/main', 'src/shared', 'src/preload']) {
  for (const f of fs.readdirSync(path.join(root, dir))) if (/\.(js|cjs|mjs)$/.test(f)) files.push(path.join(dir, f));
}
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', path.join(root, f)], { encoding: 'utf8' });
  if (r.status !== 0) fail(`${f} does not parse\n${(r.stderr || '').split('\n').slice(0, 6).join('\n')}`);
}
console.log(`[smoke] ${files.length} source files parse`);
if (process.argv.includes('--syntax-only')) process.exit(0);

// 2. the app must start and answer (catches missing exports and missing files, which parsing cannot)
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe'
  : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron');
if (!fs.existsSync(electronExe)) fail('Electron is not installed (run npm install)');
if (!fs.existsSync(path.join(root, 'dist', 'overlay.html'))) fail('dist/ is missing (run npm run build first)');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-smoke-'));
const ctl = path.join(tmp, 'ctl');
fs.mkdirSync(ctl, { recursive: true });
const child = spawn(electronExe, [root, `--data-dir=${path.join(tmp, 'data')}`, `--dev-control=${ctl}`, '--hidden'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
let exited = false;
child.on('exit', () => { exited = true; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ask(cmd, timeoutMs) {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const cmdFile = path.join(ctl, `${name}.cmd.json`); const resFile = path.join(ctl, `${name}.res.json`);
  fs.writeFileSync(`${cmdFile}.tmp`, JSON.stringify({ cmd, args: {} }));
  fs.renameSync(`${cmdFile}.tmp`, cmdFile);
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (fs.existsSync(resFile)) { const res = JSON.parse(fs.readFileSync(resFile, 'utf8')); fs.rmSync(resFile, { force: true }); return res; }
    if (exited) return null;
    await sleep(80);
  }
  fs.rmSync(cmdFile, { force: true });
  return null;
}

const t0 = Date.now();
let ok = false;
while (Date.now() - t0 < 25000 && !exited) {
  const res = await ask('ping', 1500);
  if (res && res.ok) { ok = true; break; }
}
const startMs = Date.now() - t0;
if (ok) await ask('quit', 4000);
for (let i = 0; i < 40 && !exited; i++) await sleep(100);
if (!exited) { try { child.kill(); } catch { /* already gone */ } }       // only the process this script started
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* cleaned by the system later */ }
if (!ok) fail(`the app did not start within 25 s\n${log.split('\n').slice(0, 14).join('\n')}`);
console.log(`[smoke] app started and answered in ${startMs} ms, then quit`);
