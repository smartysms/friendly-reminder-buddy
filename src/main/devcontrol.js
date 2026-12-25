// Development and test control channel, enabled only with --dev-control=<folder>.
// Drop "<name>.cmd.json" ({ cmd, args }) into the folder; the answer appears as "<name>.res.json".
// Local files only; nothing listens on a port.
import fs from 'node:fs';
import path from 'node:path';

export function startDevControl(dir, handlers) {
  fs.mkdirSync(dir, { recursive: true });
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    let names;
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.cmd.json')).sort(); } catch { return; }
    if (!names.length) return;
    busy = true;
    for (const name of names) {
      const file = path.join(dir, name);
      const resFile = path.join(dir, name.replace(/\.cmd\.json$/, '.res.json'));
      let result;
      try {
        const { cmd, args } = JSON.parse(fs.readFileSync(file, 'utf8'));
        const fn = handlers[cmd];
        if (!fn) throw new Error(`unknown command: ${cmd}`);
        result = { ok: true, value: await fn(args || {}) };
      } catch (err) {
        result = { ok: false, error: String(err && err.stack ? err.stack : err).slice(0, 4000) };
      }
      try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
      try {
        fs.writeFileSync(`${resFile}.tmp`, JSON.stringify(result, null, 1));
        fs.renameSync(`${resFile}.tmp`, resFile);
      } catch { /* ignore */ }
    }
    busy = false;
  }, 100);
  return () => clearInterval(timer);
}
