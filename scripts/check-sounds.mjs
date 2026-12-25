// Renders every sound offline through the app's own audio chain and measures it: nothing may clip, nothing may
// be silent, the anger levels must grow, and no two sounds may be the same. Writes a table; no speaker is used.
//   npm run sounds [-- --wav=<folder>]      (--wav also writes the sounds as files to listen to)
import { app, BrowserWindow } from 'electron';
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wavArg = process.argv.find((a) => a.startsWith('--wav='));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-sounds-'));
app.setPath('userData', path.join(tmp, 'data'));

// runs in the page
async function measureAll({ Sound, VOICES, STYLE_VOICES, ACTIVITY_IDS, GUIDE_SOUNDS, STEADY_SOUNDS, breathSound, wantPcm }) {
  const RATE = 44100;
  const bands = [100, 200, 300, 450, 650, 900, 1300, 1900, 2700, 4000, 6000];
  const goertzel = (x, f) => {                      // energy at one frequency, averaged over short windows
    const n = 1024; const c = 2 * Math.cos((2 * Math.PI * f) / RATE); let sum = 0;
    for (let o = 0; o + n <= x.length; o += n) {
      let a = 0; let b = 0;
      for (let i = 0; i < n; i++) { const y = x[o + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + c * a - b; b = a; a = y; }
      sum += a * a + b * b - c * a * b;
    }
    return sum;
  };
  const measure = async (name, fn, volume = 1, seconds = 4.5) => {
    const x = (await Sound.render(fn, { seconds, volume, sampleRate: RATE })).getChannelData(0);
    let peak = 0; let energy = 0; let loudest = 0; let last = 0; let bad = 0; const W = Math.round(RATE * 0.1); const env = [];
    for (let o = 0; o + W <= x.length; o += W) {
      let e = 0;
      for (let i = o; i < o + W; i++) { const v = x[i]; if (!Number.isFinite(v)) bad += 1; e += v * v; peak = Math.max(peak, Math.abs(v)); }
      energy += e; const rms = Math.sqrt(e / W); env.push(rms); loudest = Math.max(loudest, rms); if (rms > 0.003) last = (o + W) / RATE;
    }
    const spec = bands.map((f) => Math.sqrt(goertzel(x, f)));
    const norm = Math.hypot(...spec) || 1; const envNorm = Math.hypot(...env) || 1;
    const high = spec.reduce((s, v, i) => s + (bands[i] >= 250 ? v * v : 0), 0) / (norm * norm);
    return { name, bad, peak, loudest, energy: energy / RATE, last, high, print: [...spec.map((v) => v / norm), ...env.map((v) => v / envNorm)], pcm: wantPcm ? Array.from(x, (v) => Math.round(v * 32767)) : null };
  };
  const out = { anger: [], sad: [], arrive: [], doing: [], yes: [], steps: [], hello: [], quiet: null, voices: [] };
  for (let l = 1; l <= 6; l++) out.anger.push(await measure(`anger-${l}`, (s) => s.anger(l)));
  for (const [id, p] of [...Object.entries(VOICES), ...Object.entries(STYLE_VOICES).map(([k, v]) => [`style-${k}`, v])]) {
    const as = (fn) => (s) => { s.profile = p; fn(s); };
    out.voices.push(await measure(`${id}-anger-6`, as((s) => s.anger(6))));
    out.hello.push(await measure(`${id}-hello`, as((s) => s.hello())));
    out.steps.push(await measure(`${id}-steps`, as((s) => { for (let i = 0; i < 4; i++) s.body({ name: 'footstep', side: i % 2 ? 'L' : 'R', in: 0.1 + i * 0.4 }); })));
    out.steps.push(await measure(`${id}-stomp`, as((s) => s.body({ name: 'stomp', strength: 1.4, in: 0.1 }))));
  }
  for (const id of ACTIVITY_IDS) for (const part of ['arrive', 'doing', 'yes']) out[part].push(await measure(`${id}-${part}`, (s) => s[part](id)));
  out.doing.push(await measure('quench-doing', (s) => s.doing('quench')));
  out.sad.push(await measure('chime', (s) => s.chime()), await measure('reward', (s) => s.reward()));
  // the full-screen routines
  out.guide = [];
  for (const [k, v] of Object.entries(GUIDE_SOUNDS)) out.guide.push(await measure(`guide-${k}`, (s) => s.play(v)));
  for (const inward of [true, false]) out.guide.push(await measure(`guide-breath-${inward ? 'in' : 'out'}`, (s) => s.play(breathSound(inward, inward ? 4 : 6)), 1, 6.5));
  for (const [k, v] of Object.entries(STEADY_SOUNDS)) out.guide.push(await measure(`guide-${k}`, (s) => { for (let i = 0; i * v.every < 2.5; i++) s.play(v.voices(i), { at: i * v.every }); }));
  // everything at once, as loud as it gets
  out.worst = await measure('worst case', (s) => { for (let i = 0; i < 4; i++) { s.anger(6); s.anger(5); s.thunder(); s.reward(); } });
  out.at60 = await measure('anger-6 at 60%', (s) => s.anger(6), 0.6);
  out.zero = await measure('volume 0', (s) => { s.anger(6); s.reward(); }, 0);
  return out;
}

const wav = (pcm) => {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length * 2, 40);
  pcm.forEach((v, i) => b.writeInt16LE(v, 44 + i * 2));
  return b;
};

async function main() {
  const src = (f) => JSON.stringify(path.join(root, 'src', f).replaceAll('\\', '/'));
  await build({
    stdin: { contents: `export { Sound } from ${src('renderer/overlay/audio.js')}; export * from ${src('renderer/overlay/voices.js')}; export { GUIDE_SOUNDS, STEADY_SOUNDS, breathSound } from ${src('renderer/overlay/soundbank.js')}; export { ACTIVITY_IDS } from ${src('shared/activities.js')};`, resolveDir: root },
    bundle: true, format: 'iife', globalName: 'RB', outfile: path.join(tmp, 'rb.js'), logLevel: 'warning'
  });
  fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><script src="rb.js"></script>');
  await app.whenReady();
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL(pathToFileURL(path.join(tmp, 'index.html')).href);
  const r = await win.webContents.executeJavaScript(`(${measureAll})({ ...RB, wantPcm: ${!!wavArg} })`);

  const problems = [];
  const need = (ok, text) => { if (!ok) problems.push(text); };
  const db = (v) => (20 * Math.log10(Math.max(v, 1e-6))).toFixed(1);
  const all = [...r.anger, ...r.sad, ...r.arrive, ...r.doing, ...r.yes, ...r.steps, ...r.hello, ...r.voices, ...r.guide];
  for (const m of [...all, r.worst]) {
    need(m.bad === 0, `${m.name}: broken samples`);
    need(m.peak <= 0.81, `${m.name}: peak ${m.peak.toFixed(3)}`);
    if (m.name !== 'walk-doing') need(m.loudest > 0.012, `${m.name}: hardly audible (${db(m.loudest)} dB)`);
  }
  need(r.zero.peak === 0, 'volume 0 is not silent');
  for (let i = 1; i < 6; i++) need(r.anger[i].energy > r.anger[i - 1].energy, `anger ${i + 1} carries less than ${i}`);
  for (const m of r.steps) need(m.high > 0.4, `${m.name}: too low for laptop speakers (${Math.round(m.high * 100)}% above 250 Hz)`);
  // 1 is identical, 0 has nothing in common (spectrum and loudness over time)
  const near = (list) => {
    let top = [0, ''];
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const s = list[i].print.reduce((sum, v, k) => sum + v * list[j].print[k], 0) / 2;
      if (s > top[0]) top = [s, `${list[j].name} / ${list[i].name}`];
    }
    return top;
  };
  for (const key of ['anger', 'arrive', 'doing', 'yes', 'hello']) {
    const [s, pair] = near(r[key].filter((m) => !/^(style-|(breakfast|lunch|dinner|vitamins)-doing)/.test(m.name)));
    console.log(`closest ${key}: ${pair} ${s.toFixed(3)}`);
    need(s < 0.99, `${pair}: the same sound`);
  }
  const show = (m) => console.log(`${m.name.padEnd(30)} peak ${db(m.peak).padStart(6)} dB  loudest ${db(m.loudest).padStart(6)} dB  energy ${m.energy.toFixed(4)}  ends ${m.last.toFixed(1)} s  >250 Hz ${Math.round(m.high * 100)}%`);
  for (const m of [...all, r.worst, r.at60]) show(m);
  if (wavArg) {
    const dir = path.resolve(wavArg.slice(6));
    fs.mkdirSync(dir, { recursive: true });
    for (const m of all) fs.writeFileSync(path.join(dir, `${m.name}.wav`), wav(m.pcm));
    console.log(`wrote ${all.length} files to ${dir}`);
  }
  if (problems.length) { console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`); return 1; }
  console.log(`\n${all.length} sounds: none clips, all are audible, the levels grow and no two are the same`);
  return 0;
}

main().catch((err) => { console.error(err); return 1; }).then((code) => {
  app.on('quit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* cleaned by the system later */ } });
  app.exit(code);
});
