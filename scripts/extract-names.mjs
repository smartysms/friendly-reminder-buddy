// Builds test/fixtures/model-names.json: the bone, node, morph, clip and VRM
// expression names of the real test models, so the name-matching tests do not
// need the model files themselves.
//
// Usage: node scripts/extract-names.mjs <folder with the downloaded models> [output.json]
//
// The models are untrusted downloads. They are read as data only: the GLB JSON
// table directly, and FBX through three's FBXLoader parser.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseGlb } from '../src/shared/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2];
const output = path.resolve(process.argv[3] || path.join(root, 'test', 'fixtures', 'model-names.json'));
if (!source || !fs.existsSync(source)) {
  console.error('Usage: node scripts/extract-names.mjs <folder with the downloaded models> [output.json]');
  process.exit(1);
}

const GLB_MODELS = [
  'kaykit/Mage.glb',
  'three/RobotExpressive.glb',
  'khronos/Fox.glb',
  'khronos/Avocado.glb',
  'vrm/Sendagaya_Shino.vrm',
  'vrm/VRM1_Constraint_Twist_Sample.vrm',
];
const FBX_MODELS = ['rocketbox/Female_Adult_01/Export/Female_Adult_01_facial.fbx'];

const round = (n) => Math.round(n * 1000) / 1000;

function fromGlb(file) {
  const parsed = parseGlb(fs.readFileSync(file));
  if (!parsed.ok) throw new Error(`${path.basename(file)}: ${parsed.message}`);
  const json = parsed.json;
  const nodes = json.nodes || [];
  const nameOf = (i) => (nodes[i] && typeof nodes[i].name === 'string' ? nodes[i].name : `node_${i}`);

  const joints = new Set();
  for (const skin of json.skins || []) for (const j of skin.joints || []) joints.add(j);
  const bones = [...joints].sort((a, b) => a - b).map(nameOf);

  const morphs = [];
  const seenMorphs = new Set();
  const addMorph = (name) => {
    if (typeof name === 'string' && !seenMorphs.has(name)) {
      seenMorphs.add(name);
      morphs.push(name);
    }
  };
  for (const mesh of json.meshes || []) {
    for (const name of (mesh.extras && mesh.extras.targetNames) || []) addMorph(name);
    for (const primitive of mesh.primitives || []) {
      for (const name of (primitive.extras && primitive.extras.targetNames) || []) addMorph(name);
    }
  }

  const accessors = json.accessors || [];
  const clips = (json.animations || []).map((animation, i) => {
    let duration = 0;
    for (const sampler of animation.samplers || []) {
      const input = accessors[sampler.input];
      if (input && Array.isArray(input.max) && Number.isFinite(input.max[0])) duration = Math.max(duration, input.max[0]);
    }
    return { name: typeof animation.name === 'string' ? animation.name : `animation_${i}`, duration: round(duration) };
  });

  const vrmExpressions = [];
  const humanBones = [];
  const ext = json.extensions || {};
  if (ext.VRM) {
    for (const group of (ext.VRM.blendShapeMaster && ext.VRM.blendShapeMaster.blendShapeGroups) || []) {
      vrmExpressions.push({ name: group.name, preset: group.presetName });
    }
    for (const entry of (ext.VRM.humanoid && ext.VRM.humanoid.humanBones) || []) {
      humanBones.push({ bone: entry.bone, node: nameOf(entry.node) });
    }
  }
  if (ext.VRMC_vrm) {
    const expressions = ext.VRMC_vrm.expressions || {};
    for (const key of Object.keys(expressions.preset || {})) vrmExpressions.push({ name: key, preset: key });
    for (const key of Object.keys(expressions.custom || {})) vrmExpressions.push({ name: key, preset: 'custom' });
    const map = (ext.VRMC_vrm.humanoid && ext.VRMC_vrm.humanoid.humanBones) || {};
    for (const bone of Object.keys(map)) humanBones.push({ bone, node: nameOf(map[bone].node) });
  }

  const entry = {
    format: ext.VRMC_vrm ? 'vrm1' : ext.VRM ? 'vrm0' : 'glb',
    bones,
    nodes: nodes.map((n, i) => nameOf(i)),
    morphs,
    clips,
    vrmExpressions,
  };
  if (humanBones.length > 0) entry.humanBones = humanBones;
  return entry;
}

async function fromFbx(file) {
  const three = pathToFileURL(path.join(root, 'node_modules', 'three') + path.sep).href;
  // FBXLoader only needs these for textures, which are not loaded here.
  globalThis.self ??= globalThis;
  globalThis.document ??= {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }),
    createElement: () => ({}),
  };
  const { FBXLoader } = await import(`${three}examples/jsm/loaders/FBXLoader.js`);
  const data = fs.readFileSync(file);
  const warn = console.warn;
  console.warn = () => {};
  let object;
  try {
    object = new FBXLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  } finally {
    console.warn = warn;
  }
  const bones = [];
  const bonesOriginal = [];
  const nodes = [];
  const morphs = [];
  const seenMorphs = new Set();
  object.traverse((node) => {
    if (node === object) return;
    nodes.push(node.name);
    if (node.isBone) {
      bones.push(node.name);
      const original = node.userData && node.userData.originalName;
      bonesOriginal.push(typeof original === 'string' ? original : node.name);
    }
    if (node.morphTargetDictionary) {
      for (const name of Object.keys(node.morphTargetDictionary)) {
        if (!seenMorphs.has(name)) {
          seenMorphs.add(name);
          morphs.push(name);
        }
      }
    }
  });
  const entry = {
    format: 'fbx',
    bones,
    nodes,
    morphs,
    clips: object.animations.map((clip) => ({ name: clip.name, duration: round(clip.duration) })),
    vrmExpressions: [],
  };
  if (bonesOriginal.some((name, i) => name !== bones[i])) entry.bonesOriginal = bonesOriginal;
  return entry;
}

const fixture = {};
for (const rel of GLB_MODELS) {
  const file = path.join(source, ...rel.split('/'));
  if (!fs.existsSync(file)) {
    console.warn(`skipped, not found: ${rel}`);
    continue;
  }
  fixture[path.basename(file)] = fromGlb(file);
}
for (const rel of FBX_MODELS) {
  const file = path.join(source, ...rel.split('/'));
  if (!fs.existsSync(file)) {
    console.warn(`skipped, not found: ${rel}`);
    continue;
  }
  fixture[path.basename(file)] = await fromFbx(file);
}

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(fixture, null, 1)}\n`);
for (const [name, entry] of Object.entries(fixture)) {
  console.log(
    `${name}: ${entry.bones.length} bones, ${entry.nodes.length} nodes, ${entry.morphs.length} morphs, ${entry.clips.length} clips, ${entry.vrmExpressions.length} expressions`,
  );
}
console.log(`wrote ${output}`);
