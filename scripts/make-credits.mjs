// Writes CREDITS.md from what actually ships: the store catalog (assets/store/catalog.json), the license
// files next to it, the bundled fonts and the libraries in node_modules. Re-run after changing the catalog:
//   node scripts/make-credits.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));
const pkg = (name) => JSON.parse(read(`node_modules/${name}/package.json`));
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

const LICENSE_URL = [
  [/CC0/i, 'https://creativecommons.org/publicdomain/zero/1.0/'],
  [/CC BY 4/i, 'https://creativecommons.org/licenses/by/4.0/'],
  [/MIT/i, 'https://opensource.org/license/mit']
];
const licenseLinks = (text) => LICENSE_URL.filter(([re]) => re.test(text)).map(([, url]) => url);

const out = [];
const p = (...lines) => out.push(...lines);

p('# Credits', '',
  'Reminder Buddy is a personal, non-commercial project.', '',
  'Pip (the default character), every prop, effect and icon in the app, and all sounds (synthesised while the app runs,',
  'there are no audio files) are original work made for this app.', '');

// ---- characters ---------------------------------------------------------------------------
const storeDir = 'assets/store';
let characters = [];
if (exists(`${storeDir}/catalog.json`)) characters = JSON.parse(read(`${storeDir}/catalog.json`)).characters || [];
const problems = [];

p('## Bundled characters (Store)', '');
if (!characters.length) p('No characters are bundled in this build.', '');
else {
  p(`${characters.length} characters ship inside the app, so the Store works offline and nothing is downloaded at run time.`,
    'Each file is shipped exactly as it was obtained from the source listed; the SHA-256 identifies it.',
    'Only licenses that allow redistribution are used: CC0, MIT, and CC BY with the credit shown here and in the app.', '');
  for (const c of characters) {
    const rel = `${storeDir}/${c.source || c.id}/${path.basename(c.file)}`;   // an entry may reuse another entry's file (a dressed variant)
    let sha = c.sha256;
    if (exists(rel)) {
      const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
      if (actual !== c.sha256) { problems.push(`${rel}: file does not match the catalog hash`); sha = actual; }
    } else problems.push(`${rel}: listed in the catalog but missing`);
    p(`### ${c.name}`, '',
      `- File: \`${rel}\` (${String(c.format || '').toUpperCase()}, ${mb(c.bytes || 0)})${c.source ? `, the same file as another entry; the ${c.outfit || 'extra'} outfit is drawn by this app's own code and no model file was altered` : ''}`,
      `- License: ${c.license}${c.creditRequired ? ' (credit required)' : ''}${licenseLinks(c.license).map((u) => ` <${u}>`).join('')}`,
      `- Credit: ${c.credit || 'none stated'}`,
      `- Source: <${c.sourceUrl}>`,
      `- SHA-256: \`${sha}\``, '');
  }

  const required = characters.filter((c) => c.creditRequired);
  if (required.length) {
    p('### Required notices', '',
      'These characters need their credit or license notice to travel with the app. The credit is also shown on their Store card.', '');
    for (const c of required) p(`- **${c.name}**: ${c.credit}`);
    p('');
    if (required.some((c) => /Rocketbox/i.test(c.credit)) && exists(`${storeDir}/licenses/Microsoft-Rocketbox-LICENSE.md`)) {
      p('Microsoft Rocketbox Avatar Library license (<https://github.com/microsoft/Microsoft-Rocketbox>):', '',
        '```', read(`${storeDir}/licenses/Microsoft-Rocketbox-LICENSE.md`).trim(), '```', '');
      if (exists(`${storeDir}/licenses/isharati-signs-LICENSE.txt`)) {
        const first = read(`${storeDir}/licenses/isharati-signs-LICENSE.txt`).split(/\r?\n/).find((l) => /^Copyright/i.test(l.trim()));
        p(`The VRM conversions come from the isharati-signs project (MIT License${first ? `, ${first.trim()}` : ''}).`,
          `Its license and third-party notices are in \`${storeDir}/licenses/isharati-signs-LICENSE.txt\` and`,
          `\`${storeDir}/licenses/isharati-signs-THIRD_PARTY_NOTICES.md\`.`, '');
      }
    }
  }
  if (exists(`${storeDir}/licenses`)) {
    p('### License files shipped with the app', '', `Folder \`${storeDir}/licenses/\`:`, '');
    for (const f of fs.readdirSync(path.join(root, storeDir, 'licenses')).sort()) p(`- \`${f}\``);
    p('');
  }
}

p('### Characters you import yourself', '',
  'Models you add through "Add character" stay on your computer in the app\'s data folder. They are not part of this',
  'project and keep their own licenses.', '');

// ---- fonts --------------------------------------------------------------------------------
p('## Fonts', '', 'Bundled with the app, SIL Open Font License 1.1 (<https://openfontlicense.org>):', '');
for (const name of ['@fontsource-variable/figtree', '@fontsource-variable/bricolage-grotesque']) {
  if (!exists(`node_modules/${name}/package.json`)) { problems.push(`${name}: not installed`); continue; }
  const j = pkg(name);
  const lic = exists(`node_modules/${name}/LICENSE`) ? read(`node_modules/${name}/LICENSE`) : '';
  const m = /Copyright[^\n]*?Project Authors \([^)]*\)/.exec(lic);
  const family = j.fontName || name.split('/')[1].split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  p(`- **${family}**: ${m ? m[0] : 'see the package LICENSE'}. Packaged by Fontsource (${j.name} ${j.version}, ${j.license}).`);
}
p('');

// ---- hadith -------------------------------------------------------------------------------
p('## Hadith', '',
  'Hadith text and translation: HadeethEnc.com, under its terms of use. Not covered by the MIT license.', '',
  `\`assets/prayer/hadith.json\` holds ${JSON.parse(read('assets/prayer/hadith.json')).length} hadiths that are in both Sahih al-Bukhari and Sahih Muslim, copied unchanged with their references.`,
  'Terms (<https://hadeethenc.com/en/api-docs>): keep the text and translation unaltered, credit HadeethEnc.com, and show no',
  'inappropriate advertising beside them. The credit is also shown on the card in the app.', '');

// ---- libraries ----------------------------------------------------------------------------
p('## Libraries', '');
const libs = [
  ['electron', 'application shell (includes Chromium and Node.js; their notices ship as LICENSES.chromium.html and LICENSE.electron.txt in packaged builds)'],
  ['three', '3D rendering and the GLTF, FBX, Draco, KTX2 and Meshopt loaders'],
  ['@pixiv/three-vrm', 'VRM avatars: humanoid, expressions, spring bones'],
  ['adhan', 'prayer times, calculated on this computer'],
  ['koffi', 'read-only Windows calls that tell whether a fullscreen app or game is in front'],
  ['esbuild', 'build tool (not shipped)'],
  ['electron-builder', 'packaging tool (not shipped)']
];
for (const [name, what] of libs) {
  if (!exists(`node_modules/${name}/package.json`)) { problems.push(`${name}: not installed`); continue; }
  const j = pkg(name);
  const author = j.author ? (typeof j.author === 'string' ? j.author : j.author.name) : '';
  p(`- **${j.name}** ${j.version}, ${j.license}${author ? `, ${String(author).replace(/\s*<[^>]*>/, '')}` : ''}: ${what}.`);
}
p('',
  'Decoders copied from three.js into the app (used only for compressed models you import):', '',
  '- **Draco** decoder, Apache License 2.0, Google (<https://github.com/google/draco>).',
  '- **Basis Universal** transcoder, Apache License 2.0, Binomial LLC (<https://github.com/BinomialLLC/basis_universal>).',
  '- **meshoptimizer** decoder, MIT License, Arseny Kapoulkine (<https://github.com/zeux/meshoptimizer>).', '');

fs.writeFileSync(path.join(root, 'CREDITS.md'), `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`);
console.log(`[credits] CREDITS.md written: ${characters.length} characters, ${characters.filter((c) => c.creditRequired).length} with required credit`);
if (problems.length) {
  for (const m of problems) console.error(`[credits] PROBLEM ${m}`);
  process.exitCode = 1;
}
