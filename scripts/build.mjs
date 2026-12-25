// Bundles the renderer code (overlay, settings, trial loader) into dist/.
// Nothing in dist/ loads from the network: fonts, decoders and wasm are copied locally.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const outName = outArg ? outArg.slice(6) : 'dist';   // --out is a development aid for parallel work
const dist = path.join(root, outName);
const minify = process.argv.includes('--minify');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const names = onlyArg ? onlyArg.slice(7).split(',') : ['overlay', 'settings', 'trial', 'blackout'];
const t0 = Date.now();
await build({
  absWorkingDir: root,
  entryPoints: Object.fromEntries(names.map((n) => [n, `src/renderer/${n}/main.js`])),
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: outName,
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  loader: { '.woff2': 'file', '.svg': 'text', '.glsl': 'text' },
  target: 'es2022',
  minify,
  legalComments: 'none',
  logLevel: 'warning'
});

for (const name of names) {
  fs.copyFileSync(path.join(root, 'src', 'renderer', name, 'index.html'), path.join(dist, `${name}.html`));
}

// Decoders used by GLTFLoader for compressed models. Served from buddy://app/libs/.
const libs = path.join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs');
const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) {
    const src = path.join(from, f);
    if (fs.statSync(src).isFile() && !/readme/i.test(f)) fs.copyFileSync(src, path.join(to, f));
  }
};
copyDir(path.join(libs, 'draco', 'gltf'), path.join(dist, 'libs', 'draco'));
copyDir(path.join(libs, 'basis'), path.join(dist, 'libs', 'basis'));

console.log(`[build] ${outName} ready in ${Date.now() - t0} ms${minify ? ' (minified)' : ''}`);
