// Sends one command to a running app started with --dev-control=<dir> and prints the answer.
// usage: node scripts/devctl.mjs <dir> <cmd> [json-args] [timeoutMs]
import fs from 'node:fs';
import path from 'node:path';

const [dir, cmd, argText, timeoutText] = process.argv.slice(2);
if (!dir || !cmd) { console.error('usage: devctl <dir> <cmd> [json-args] [timeoutMs]'); process.exit(2); }
let args = {};
if (argText) {
  if (argText.startsWith('@')) args = JSON.parse(fs.readFileSync(argText.slice(1), 'utf8'));
  else args = JSON.parse(argText);
}
const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const cmdFile = path.join(dir, `${name}.cmd.json`);
const resFile = path.join(dir, `${name}.res.json`);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(`${cmdFile}.tmp`, JSON.stringify({ cmd, args }));
fs.renameSync(`${cmdFile}.tmp`, cmdFile);
const deadline = Date.now() + Number(timeoutText || 30000);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
while (Date.now() < deadline) {
  if (fs.existsSync(resFile)) {
    const text = fs.readFileSync(resFile, 'utf8');
    fs.rmSync(resFile, { force: true });
    const res = JSON.parse(text);
    console.log(typeof res.value === 'string' ? res.value : JSON.stringify(res.ok ? res.value : res, null, 1));
    process.exit(res.ok ? 0 : 1);
  }
  await wait(60);
}
fs.rmSync(cmdFile, { force: true });
console.error('timeout waiting for', cmd);
process.exit(3);
