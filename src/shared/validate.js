// Reminder Buddy: checks on a 3D model file before any parser sees it.
//
// Imported files are untrusted. This module only ever reads them as data:
// header bytes, a JSON table, and file names. It never evaluates anything and
// never follows a link out of the folder the model sits in.
//
// Every failure comes back as { ok: false, code, message, detail } where
// `message` is short copy for an end user and `detail` is for the log.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const LIMITS = Object.freeze({
  warnBytes: 150 * 1024 * 1024,
  maxBytes: 400 * 1024 * 1024,
  maxTriangles: 2_000_000,
  warnTriangles: 300_000,
  maxTextureDim: 8192,
  maxResourceFiles: 64,
});

// What the loader stack really handles: the EXTENSIONS table of the installed
// three r188 GLTFLoader (minus KHR_binary_glTF, which is glTF 1.0), plus the
// extensions that @pixiv/three-vrm 3.7 registers plugins for.
export const SUPPORTED_GLTF_EXTENSIONS = Object.freeze([
  'KHR_draco_mesh_compression',
  'KHR_lights_punctual',
  'KHR_materials_clearcoat',
  'KHR_materials_diffuse_roughness',
  'KHR_materials_dispersion',
  'KHR_materials_ior',
  'KHR_materials_sheen',
  'KHR_materials_specular',
  'KHR_materials_transmission',
  'KHR_materials_iridescence',
  'KHR_materials_anisotropy',
  'KHR_materials_unlit',
  'KHR_materials_volume',
  'KHR_texture_basisu',
  'KHR_texture_transform',
  'KHR_mesh_quantization',
  'KHR_materials_emissive_strength',
  'EXT_materials_bump',
  'EXT_texture_webp',
  'EXT_texture_avif',
  'EXT_meshopt_compression',
  'KHR_meshopt_compression',
  'EXT_mesh_gpu_instancing',
  'VRM',
  'VRMC_vrm',
  'VRMC_springBone',
  'VRMC_springBone_extended_collider',
  'VRMC_springBone_limit',
  'VRMC_node_constraint',
  'VRMC_materials_mtoon',
  'VRMC_materials_hdr_emissiveMultiplier',
]);

const SUPPORTED_SET = new Set(SUPPORTED_GLTF_EXTENSIONS);
const MODEL_EXTENSIONS = ['.glb', '.gltf', '.vrm', '.fbx'];
const MAX_JSON_BYTES = 128 * 1024 * 1024;
const MAX_GLB_CHUNKS = 64;
const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const FBX_BINARY_MAGIC = 'Kaydara FBX Binary  \0';
const IMAGE_SNIFF_BYTES = 64 * 1024;
const IMAGE_SNIFF_BYTES_JPEG = 512 * 1024;
const WARN_TEXTURE_DIM = 4096;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function fail(code, message, detail = '') {
  return { ok: false, code, message, detail: detail == null ? '' : String(detail).slice(0, 400) };
}

function formatBytes(n) {
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} bytes`;
}

function formatCount(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} million`;
  if (n >= 1000) return `${Math.round(n / 1000)},000`;
  return String(n);
}

// Keeps a name from an untrusted file short and printable before it is quoted
// in a message.
function cleanName(value, max = 80) {
  let s = '';
  for (const ch of String(value)) {
    const c = ch.codePointAt(0);
    s += c < 0x20 || c === 0x7f ? ' ' : ch;
  }
  s = s.trim();
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

function isIndex(value, length) {
  return Number.isInteger(value) && value >= 0 && value < length;
}

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function looksLikeText(head) {
  if (!head || head.length === 0) return false;
  let printable = 0;
  for (const b of head) {
    if (b === 0) return false;
    if (b === 9 || b === 10 || b === 13 || (b >= 0x20 && b !== 0x7f)) printable += 1;
  }
  return printable / head.length > 0.9;
}

// Says what a file with the wrong contents most likely is.
function notAModel(head, ext) {
  const base = 'This file is not a 3D model we can read.';
  const ascii = head ? head.toString('latin1') : '';
  const trimmed = ascii.replace(/^\uFEFF|^\xEF\xBB\xBF/, '').trimStart();
  let hint;
  if (ascii.startsWith('glTF') && ext !== '.glb' && ext !== '.vrm') {
    hint = `It looks like a .glb model renamed to ${ext}. Rename it to .glb and add it again.`;
  } else if (ascii.startsWith('Kaydara FBX') && ext !== '.fbx') {
    hint = `It looks like an FBX model renamed to ${ext}. Rename it to .fbx and add it again.`;
  } else if (ascii.startsWith('PK\x03\x04')) {
    hint = `It looks like a zip archive renamed to ${ext}. Unzip it and add the model inside.`;
  } else if (ascii.startsWith('\x89PNG') || ascii.startsWith('\xFF\xD8\xFF') || ascii.startsWith('GIF8')) {
    hint = `It looks like a picture renamed to ${ext}.`;
  } else if (/^<(!doctype|html|\?xml)/i.test(trimmed)) {
    hint = 'It looks like a web page saved under a model name. The download may have failed.';
  } else if (trimmed.startsWith('{') && /"asset"/.test(ascii) && ext !== '.gltf') {
    hint = `It looks like a .gltf model renamed to ${ext}. Rename it to .gltf and add it again.`;
  } else if (looksLikeText(head)) {
    hint = `It looks like a text file renamed to ${ext}.`;
  } else {
    hint = `Its contents do not match the ${ext} format.`;
  }
  return fail('not-a-model', `${base} ${hint}`, `signature ${head ? head.subarray(0, 8).toString('hex') : 'none'}`);
}

const MSG = {
  truncated: 'This file is incomplete. The download or export probably stopped early. Try getting it again.',
  badHeader: 'This file is damaged: its header does not match its contents. Try exporting it again.',
  badJson: 'This file is damaged: the model description inside it cannot be read. Try exporting it again.',
  remote: 'This model links to files on the internet. For your safety, only self-contained models can be added.',
  absolute:
    "This model points to a file at a fixed place on someone's computer. Export it again as a single .glb so everything is inside one file.",
  traversal:
    'This model reaches for a file outside its own folder. For your safety it was not added. Export it again as a single .glb.',
  noModel: 'This file has no 3D model in it.',
  unreadable: 'Reminder Buddy could not open this file. Check that it still exists and that you are allowed to read it.',
};

// ---------------------------------------------------------------------------
// URIs
// ---------------------------------------------------------------------------

function decodeOnce(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    // Malformed escapes: decode the well-formed ones and keep the rest.
    return value.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
}

function classifyPlain(value) {
  const s = value.replace(/\\/g, '/');
  if (s.startsWith('//')) return 'remote';
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.\-]*):/.exec(s);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name.length === 1 || name === 'file') return 'absolute';
    return 'remote';
  }
  if (s.startsWith('/')) return 'absolute';
  if (s.split('/').some((part) => part.trim() === '..')) return 'traversal';
  // A colon inside a name is a Windows stream or drive reference, never a plain file.
  if (s.includes(':')) return 'traversal';
  return 'relative';
}

/**
 * Sorts a glTF URI into: 'data' | 'relative' | 'remote' | 'absolute' |
 * 'traversal' | 'empty'. Only 'data' and 'relative' are ever loaded.
 */
export function classifyUri(uri) {
  if (typeof uri !== 'string') return 'empty';
  let current = uri.trim();
  if (current === '') return 'empty';
  if (/^data:/i.test(current)) return 'data';
  // A name with control characters cannot be a real file name.
  if (/[\x00-\x1f]/.test(current)) return 'traversal';
  // Check the raw form and up to three decoded forms, so that neither
  // `..%2F` nor `%252e%252e%252F` slips through.
  for (let round = 0; round < 4; round += 1) {
    const kind = classifyPlain(current);
    if (kind !== 'relative') return kind;
    const decoded = decodeOnce(current);
    if (decoded === current) break;
    if (/[\x00-\x1f]/.test(decoded)) return 'traversal';
    current = decoded;
  }
  return 'relative';
}

function uriProblem(uri) {
  const kind = classifyUri(uri);
  if (kind === 'remote') return fail('remote-uri', MSG.remote, `uri ${cleanName(uri, 120)}`);
  if (kind === 'absolute') return fail('unsafe-path', MSG.absolute, `uri ${cleanName(uri, 120)}`);
  if (kind === 'traversal') return fail('unsafe-path', MSG.traversal, `uri ${cleanName(uri, 120)}`);
  return null;
}

// ---------------------------------------------------------------------------
// GLB container
// ---------------------------------------------------------------------------

// `read(offset, length)` returns a Buffer. It lets the same checks run on a
// buffer in memory and on an open file without loading the whole file.
function scanGlb(read, total, ext = '.glb') {
  if (total < 12) {
    const head = read(0, total);
    if (total < 4 || head.readUInt32LE(0) !== GLB_MAGIC) return notAModel(head, ext);
    return fail('truncated', MSG.truncated, `only ${total} bytes`);
  }
  const header = read(0, 12);
  if (header.readUInt32LE(0) !== GLB_MAGIC) return notAModel(read(0, Math.min(total, 512)), ext);

  const version = header.readUInt32LE(4);
  if (version !== 2) {
    return fail(
      'bad-version',
      `This model is in an old format (GLB version ${version}). Export it again as glTF 2.0, or as a new .glb.`,
      `glb version ${version}`,
    );
  }
  const declared = header.readUInt32LE(8);
  if (declared > total) return fail('truncated', MSG.truncated, `declared ${declared} bytes, file has ${total}`);
  if (declared < total) return fail('bad-header', MSG.badHeader, `declared ${declared} bytes, file has ${total}`);
  if (total < 20) return fail('truncated', MSG.truncated, `only ${total} bytes`);

  let offset = 12;
  let index = 0;
  let json = null;
  let binOffset = -1;
  let binLength = 0;
  while (offset < total) {
    if (index >= MAX_GLB_CHUNKS) return fail('bad-header', MSG.badHeader, 'too many chunks');
    if (offset + 8 > total) return fail('bad-header', MSG.badHeader, `chunk ${index} header runs past the end`);
    const chunk = read(offset, 8);
    const length = chunk.readUInt32LE(0);
    const type = chunk.readUInt32LE(4);
    const start = offset + 8;
    if (start + length > total) return fail('bad-header', MSG.badHeader, `chunk ${index} runs past the end`);
    if (index === 0) {
      if (type !== CHUNK_JSON) return fail('bad-header', MSG.badHeader, 'first chunk is not JSON');
      if (length === 0) return fail('bad-json', MSG.badJson, 'empty JSON chunk');
      if (length > MAX_JSON_BYTES) {
        return fail(
          'too-complex',
          'This model has a description too large for this app to read. Try a simpler version.',
          `json chunk ${length} bytes`,
        );
      }
      try {
        json = JSON.parse(read(start, length).toString('utf8'));
      } catch (err) {
        return fail('bad-json', MSG.badJson, err && err.message);
      }
      if (!json || typeof json !== 'object' || Array.isArray(json)) {
        return fail('bad-json', MSG.badJson, 'JSON chunk is not an object');
      }
    } else if (type === CHUNK_BIN && binOffset < 0) {
      binOffset = start;
      binLength = length;
    }
    offset = start + length;
    index += 1;
  }
  if (!json) return fail('truncated', MSG.truncated, 'no JSON chunk');
  return { ok: true, json, binLength, binOffset };
}

/**
 * Checks a whole GLB held in memory.
 * Returns { ok: true, json, binLength, binOffset } or { ok: false, code, message, detail }.
 */
export function parseGlb(buffer, ext = '.glb') {
  const buf = toBuffer(buffer);
  if (!buf) return fail('not-a-model', 'This file is not a 3D model we can read.', 'not a buffer');
  if (buf.length === 0) {
    return fail('empty', 'This file is empty. The download or export probably did not finish.', '0 bytes');
  }
  try {
    return scanGlb((offset, length) => buf.subarray(offset, offset + length), buf.length, ext);
  } catch (err) {
    return fail('bad-header', MSG.badHeader, err && err.message);
  }
}

// ---------------------------------------------------------------------------
// glTF JSON
// ---------------------------------------------------------------------------

function listReachableNodes(json) {
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const scenes = Array.isArray(json.scenes) && json.scenes.length > 0 ? json.scenes : null;
  const stack = [];
  if (scenes) {
    for (const scene of scenes) {
      if (scene && Array.isArray(scene.nodes)) for (const n of scene.nodes) stack.push(n);
    }
  } else {
    for (let i = 0; i < nodes.length; i += 1) stack.push(i);
  }
  const seen = new Uint8Array(nodes.length);
  const out = [];
  while (stack.length > 0) {
    const i = stack.pop();
    if (!isIndex(i, nodes.length) || seen[i]) continue;
    seen[i] = 1;
    out.push(i);
    const node = nodes[i];
    if (node && Array.isArray(node.children)) for (const child of node.children) stack.push(child);
  }
  return out;
}

function primitiveTriangles(primitive, accessors) {
  if (!primitive || typeof primitive !== 'object') return 0;
  const mode = primitive.mode === undefined ? 4 : primitive.mode;
  if (mode !== 4 && mode !== 5 && mode !== 6) return 0; // points and lines
  let accessorIndex = primitive.indices;
  if (!isIndex(accessorIndex, accessors.length)) {
    accessorIndex = primitive.attributes && primitive.attributes.POSITION;
  }
  if (!isIndex(accessorIndex, accessors.length)) return 0;
  const accessor = accessors[accessorIndex];
  const count = accessor && Number.isFinite(accessor.count) && accessor.count > 0 ? accessor.count : 0;
  return mode === 4 ? Math.floor(count / 3) : Math.max(0, count - 2);
}

// Finds every string stored under a key named `uri`, anywhere in the file.
// Iterative, so a deeply nested file cannot exhaust the stack.
function collectAllUris(json) {
  const found = [];
  const stack = [json];
  let visited = 0;
  while (stack.length > 0 && visited < 5_000_000) {
    const item = stack.pop();
    visited += 1;
    if (Array.isArray(item)) {
      for (const child of item) if (child && typeof child === 'object') stack.push(child);
    } else if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) {
        const value = item[key];
        if (key === 'uri' && typeof value === 'string') found.push(value);
        // `extras` is free-form application data that no loader fetches.
        else if (key !== 'extras' && value && typeof value === 'object') stack.push(value);
      }
    }
  }
  return found;
}

/**
 * Checks the JSON part of a glTF 2.0 model.
 * Returns { ok: true, stats, externalUris, vrm, warnings } or a failure.
 */
export function checkGltfJson(json, limits = LIMITS) {
  try {
    return checkGltfJsonUnsafe(json, limits);
  } catch (err) {
    return fail('bad-json', MSG.badJson, err && err.message);
  }
}

function checkGltfJsonUnsafe(json, limits) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return fail('bad-json', MSG.badJson, 'top level is not an object');
  }
  for (const key of ['scenes', 'nodes', 'meshes', 'accessors', 'bufferViews', 'buffers', 'images', 'skins', 'animations']) {
    if (json[key] !== undefined && !Array.isArray(json[key])) {
      return fail('bad-json', MSG.badJson, `"${key}" is not a list`);
    }
  }

  const version = json.asset && typeof json.asset === 'object' ? json.asset.version : undefined;
  if (typeof version !== 'string' || !/^2\.\d+/.test(version)) {
    const shown = typeof version === 'string' && version.trim() ? `glTF ${cleanName(version, 12)}` : 'not glTF 2.0';
    return fail(
      'bad-version',
      `This model is in a format we cannot read (${shown}). Export it again as glTF 2.0, or as a .glb.`,
      `asset.version ${cleanName(String(version), 20)}`,
    );
  }
  const minVersion = json.asset.minVersion;
  if (typeof minVersion === 'string' && !/^2\.0(\.|$)/.test(minVersion) && !/^[01]\./.test(minVersion)) {
    return fail(
      'bad-version',
      `This model needs a newer reader (glTF ${cleanName(minVersion, 12)}). Export it again as glTF 2.0.`,
      `asset.minVersion ${cleanName(minVersion, 20)}`,
    );
  }

  const required = json.extensionsRequired;
  if (required !== undefined) {
    if (!Array.isArray(required)) return fail('bad-json', MSG.badJson, '"extensionsRequired" is not a list');
    for (const name of required) {
      if (typeof name !== 'string' || !SUPPORTED_SET.has(name)) {
        const shown = cleanName(typeof name === 'string' ? name : 'an unnamed feature', 60);
        return fail(
          'unsupported-extension',
          `This model needs a feature that Reminder Buddy does not support: ${shown}. Export it again without that option.`,
          `extensionsRequired ${shown}`,
        );
      }
    }
  }

  // Any unsafe URI anywhere in the file refuses the model.
  for (const uri of collectAllUris(json)) {
    const problem = uriProblem(uri);
    if (problem) return problem;
  }

  // Only buffers and images are loaded, so only they can be external files.
  const externalUris = [];
  const seenUris = new Set();
  const buffers = json.buffers || [];
  const images = json.images || [];
  for (const entry of [...buffers, ...images]) {
    if (!entry || typeof entry !== 'object' || entry.uri === undefined) continue;
    const kind = classifyUri(entry.uri);
    if (kind === 'empty') {
      return fail(
        'missing-resource',
        'The model refers to a file but does not say which one. Export it again as a single .glb.',
        'empty uri',
      );
    }
    if (kind === 'relative' && !seenUris.has(entry.uri)) {
      seenUris.add(entry.uri);
      externalUris.push(entry.uri);
    }
  }

  const nodes = json.nodes || [];
  const meshes = json.meshes || [];
  const accessors = json.accessors || [];

  let triangles = 0;
  let drawable = 0;
  for (const nodeIndex of listReachableNodes(json)) {
    const node = nodes[nodeIndex];
    if (!node || typeof node !== 'object' || !isIndex(node.mesh, meshes.length)) continue;
    const mesh = meshes[node.mesh];
    const primitives = mesh && Array.isArray(mesh.primitives) ? mesh.primitives : [];
    if (primitives.length === 0) continue;
    drawable += 1;
    for (const primitive of primitives) triangles += primitiveTriangles(primitive, accessors);
  }
  if (drawable === 0) return fail('no-model', MSG.noModel, `${nodes.length} nodes, ${meshes.length} meshes, none drawn`);

  if (triangles > limits.maxTriangles) {
    return fail(
      'too-complex',
      `This model is too detailed to use as a desktop character: about ${formatCount(triangles)} triangles, and the limit is ${formatCount(limits.maxTriangles)}. Try a simpler version.`,
      `${triangles} triangles`,
    );
  }

  const warnings = [];
  if (triangles > limits.warnTriangles) {
    warnings.push(
      `This model is very detailed (about ${formatCount(triangles)} triangles). It may slow the character down on older computers.`,
    );
  }

  let morphTargets = 0;
  for (const mesh of meshes) {
    const primitives = mesh && Array.isArray(mesh.primitives) ? mesh.primitives : [];
    let most = 0;
    for (const primitive of primitives) {
      if (primitive && Array.isArray(primitive.targets)) most = Math.max(most, primitive.targets.length);
    }
    morphTargets += most;
  }

  const extensions = json.extensions && typeof json.extensions === 'object' ? json.extensions : {};
  const vrm = extensions.VRMC_vrm ? '1' : extensions.VRM ? '0' : null;

  return {
    ok: true,
    stats: {
      meshes: meshes.length,
      nodes: nodes.length,
      skins: (json.skins || []).length,
      animations: (json.animations || []).length,
      morphTargets,
      triangles,
      images: images.length,
    },
    externalUris,
    vrm,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// FBX header
// ---------------------------------------------------------------------------

function fbxVersionText(version) {
  return `${Math.floor(version / 1000)}.${Math.floor((version % 1000) / 100)}`;
}

/**
 * Checks the start of an FBX file.
 * Returns { ok: true, version, ascii } or a failure.
 */
export function checkFbx(buffer, ext = '.fbx') {
  const buf = toBuffer(buffer);
  if (!buf) return fail('not-a-model', 'This file is not a 3D model we can read.', 'not a buffer');
  if (buf.length === 0) {
    return fail('empty', 'This file is empty. The download or export probably did not finish.', '0 bytes');
  }
  const magic = buf.subarray(0, FBX_BINARY_MAGIC.length).toString('latin1');
  if (magic === FBX_BINARY_MAGIC) {
    if (buf.length < 27) return fail('truncated', MSG.truncated, `only ${buf.length} bytes`);
    const version = buf.readUInt32LE(23);
    if (version < 6400) {
      return fail(
        'fbx-version',
        `This FBX file uses an old version of the format (${fbxVersionText(version)}). Export it again as FBX 2011 or newer, or as a .glb.`,
        `binary fbx version ${version}`,
      );
    }
    return { ok: true, version, ascii: false };
  }

  const head = buf.subarray(0, Math.min(buf.length, 64 * 1024));
  if (!looksLikeText(head.subarray(0, 512))) return notAModel(head.subarray(0, 512), ext);
  const match = /FBXVersion: (\d+)/.exec(head.toString('latin1'));
  if (!match) return notAModel(head.subarray(0, 512), ext);
  const version = parseInt(match[1], 10);
  if (version < 7000) {
    return fail(
      'fbx-version',
      `This FBX file is a text file in an old version of the format (${fbxVersionText(version)}). Export it again as a binary FBX, or as a .glb.`,
      `ascii fbx version ${version}`,
    );
  }
  return { ok: true, version, ascii: true };
}

// ---------------------------------------------------------------------------
// Image sizes, read from the first bytes only
// ---------------------------------------------------------------------------

function sniffImageSize(buf, ext = '') {
  if (!buf || buf.length < 12) return null;
  // PNG
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.length >= 24) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: 'png' };
  }
  // JPEG: walk the segments to the first start-of-frame marker.
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p + 9 < buf.length) {
      if (buf[p] !== 0xff) {
        p += 1;
        continue;
      }
      const marker = buf[p + 1];
      if (marker === 0xff) {
        p += 1;
        continue;
      }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: buf.readUInt16BE(p + 7), height: buf.readUInt16BE(p + 5), type: 'jpeg' };
      }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        p += 2;
        continue;
      }
      p += 2 + buf.readUInt16BE(p + 2);
    }
    return { width: 0, height: 0, type: 'jpeg', unknown: true };
  }
  const tag = buf.subarray(0, 4).toString('latin1');
  if (tag === 'GIF8') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), type: 'gif' };
  if (tag === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP' && buf.length >= 30) {
    const kind = buf.subarray(12, 16).toString('latin1');
    if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, type: 'webp' };
    if (kind === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, type: 'webp' };
    }
    if (kind === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, type: 'webp' };
  }
  if (buf.subarray(1, 7).toString('latin1') === 'KTX 20' && buf.length >= 28) {
    return { width: buf.readUInt32LE(20), height: buf.readUInt32LE(24), type: 'ktx2' };
  }
  if (tag.startsWith('BM') && buf.length >= 26) {
    return { width: Math.abs(buf.readInt32LE(18)), height: Math.abs(buf.readInt32LE(22)), type: 'bmp' };
  }
  if (ext === '.tga' && buf.length >= 18) {
    return { width: buf.readUInt16LE(12), height: buf.readUInt16LE(14), type: 'tga' };
  }
  return null;
}

function readSlice(fd, offset, length) {
  const out = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, out, done, length - done, offset + done);
    if (n <= 0) break;
    done += n;
  }
  return done === length ? out : out.subarray(0, done);
}

function readHeadOfFile(file, length) {
  const fd = fs.openSync(file, 'r');
  try {
    return readSlice(fd, 0, length);
  } finally {
    fs.closeSync(fd);
  }
}

function sniffImageFile(file) {
  const ext = path.extname(file).toLowerCase();
  let size = sniffImageSize(readHeadOfFile(file, IMAGE_SNIFF_BYTES), ext);
  if (size && size.unknown) size = sniffImageSize(readHeadOfFile(file, IMAGE_SNIFF_BYTES_JPEG), ext);
  return size && !size.unknown ? size : null;
}

function textureTooLarge(size, limits) {
  return fail(
    'too-complex',
    `One of this model's images is ${size.width} x ${size.height} pixels, and the limit is ${limits.maxTextureDim}. Try a version with smaller textures.`,
    `${size.type} ${size.width}x${size.height}`,
  );
}

// ---------------------------------------------------------------------------
// Files on disk
// ---------------------------------------------------------------------------

function isInside(parentReal, childReal) {
  const rel = path.relative(parentReal, childReal);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function statOrNull(file) {
  try {
    return await fsp.stat(file);
  } catch {
    return null;
  }
}

async function realOrNull(file) {
  try {
    return await fsp.realpath(file);
  } catch {
    return null;
  }
}

function sizeWarnings(bytes, limits, warnings) {
  if (bytes > limits.warnBytes) {
    warnings.push(`This model is large (${formatBytes(bytes)}). It may take a while to load.`);
  }
}

function tooLarge(bytes, limits) {
  return fail(
    'too-large',
    `This model is ${formatBytes(bytes)}, and the limit is ${formatBytes(limits.maxBytes)}. Try a version with smaller textures.`,
    `${bytes} bytes`,
  );
}

function tooManyFiles(count, limits) {
  return fail(
    'too-complex',
    `This model is spread over more than ${limits.maxResourceFiles} files. Export it as a single .glb.`,
    `${count} resource files`,
  );
}

// Resolves the external files of a glTF model and checks each one.
async function resolveGltfResources(json, externalUris, baseDir, limits) {
  if (externalUris.length > limits.maxResourceFiles) return tooManyFiles(externalUris.length, limits);
  const realBase = await realOrNull(baseDir);
  if (!realBase) return fail('not-found', MSG.unreadable, 'model folder cannot be resolved');

  const files = [];
  const byUri = new Map();
  let bytes = 0;
  for (const uri of externalUris) {
    const rel = path.posix.normalize(decodeOnce(uri).replace(/\\/g, '/')).replace(/^\.\//, '');
    const shown = cleanName(rel);
    if (rel === '' || rel === '.' || rel.startsWith('../') || rel === '..' || rel.startsWith('/')) {
      return fail('unsafe-path', MSG.traversal, `uri ${shown}`);
    }
    const abs = path.resolve(baseDir, rel);
    if (!isInside(path.resolve(baseDir), abs)) return fail('unsafe-path', MSG.traversal, `uri ${shown}`);
    const stat = await statOrNull(abs);
    if (!stat || !stat.isFile()) {
      return fail(
        'missing-resource',
        `The model needs a file that is missing: ${shown}. Put it in the same folder as the model, or export the model as a single .glb.`,
        `missing ${shown}`,
      );
    }
    const real = await realOrNull(abs);
    if (!real || !isInside(realBase, real)) return fail('unsafe-path', MSG.traversal, `link leaves the folder: ${shown}`);
    bytes += stat.size;
    files.push({ abs, rel });
    byUri.set(uri, { abs, size: stat.size });
  }

  // An external buffer shorter than the model says it is means a cut file.
  for (const buffer of json.buffers || []) {
    if (!buffer || typeof buffer !== 'object' || !byUri.has(buffer.uri)) continue;
    const entry = byUri.get(buffer.uri);
    if (Number.isFinite(buffer.byteLength) && entry.size < buffer.byteLength) {
      return fail('truncated', MSG.truncated, `${cleanName(buffer.uri)} has ${entry.size} bytes, needs ${buffer.byteLength}`);
    }
  }
  return { ok: true, files, bytes, byUri };
}

// Reads the pixel size of every image the model carries or points to.
function checkImages(json, { fd = -1, binOffset = -1, binLength = 0, byUri = new Map() }, limits) {
  const images = Array.isArray(json.images) ? json.images : [];
  const views = Array.isArray(json.bufferViews) ? json.bufferViews : [];
  const buffers = Array.isArray(json.buffers) ? json.buffers : [];
  let maxDim = 0;
  for (const image of images.slice(0, 1024)) {
    if (!image || typeof image !== 'object') continue;
    let size = null;
    try {
      if (typeof image.uri === 'string') {
        if (/^data:/i.test(image.uri)) {
          const comma = image.uri.indexOf(',');
          if (comma > 0 && /;base64$/i.test(image.uri.slice(0, comma))) {
            size = sniffImageSize(Buffer.from(image.uri.slice(comma + 1, comma + 1 + 87384), 'base64'));
          }
        } else if (byUri.has(image.uri)) {
          size = sniffImageFile(byUri.get(image.uri).abs);
        }
      } else if (isIndex(image.bufferView, views.length) && fd >= 0 && binOffset >= 0) {
        const view = views[image.bufferView];
        const inGlb = view && view.buffer === 0 && buffers[0] && buffers[0].uri === undefined;
        const start = view && Number.isInteger(view.byteOffset) ? view.byteOffset : 0;
        const length = view && Number.isInteger(view.byteLength) ? view.byteLength : 0;
        if (inGlb && start >= 0 && length > 0 && start + length <= binLength) {
          size = sniffImageSize(readSlice(fd, binOffset + start, Math.min(length, IMAGE_SNIFF_BYTES)));
          if (size && size.unknown) {
            size = sniffImageSize(readSlice(fd, binOffset + start, Math.min(length, IMAGE_SNIFF_BYTES_JPEG)));
          }
        }
      }
    } catch {
      size = null; // An unreadable image is the loader's problem, not a reason to refuse here.
    }
    if (!size || size.unknown) continue;
    if (size.width > limits.maxTextureDim || size.height > limits.maxTextureDim) return textureTooLarge(size, limits);
    maxDim = Math.max(maxDim, size.width, size.height);
  }
  return { ok: true, maxDim };
}

async function inspectGltfFamily(filePath, ext, fileSize, limits) {
  const baseDir = path.dirname(path.resolve(filePath));
  let json;
  let binOffset = -1;
  let binLength = 0;
  let fd = -1;
  try {
    if (ext === '.gltf') {
      if (fileSize > MAX_JSON_BYTES) {
        return fail(
          'too-complex',
          'This .gltf file is too large for this app to read. Export the model as a single .glb.',
          `${fileSize} bytes of JSON`,
        );
      }
      const raw = await fsp.readFile(filePath);
      const head = raw.subarray(0, 512);
      let text = raw.toString('utf8');
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      if (!text.trimStart().startsWith('{')) return notAModel(head, ext);
      try {
        json = JSON.parse(text);
      } catch (err) {
        if (!looksLikeText(head)) return notAModel(head, ext);
        return fail('bad-json', MSG.badJson, err && err.message);
      }
    } else {
      fd = fs.openSync(filePath, 'r');
      const scanned = scanGlb((offset, length) => readSlice(fd, offset, length), fileSize, ext);
      if (!scanned.ok) return scanned;
      ({ json, binOffset, binLength } = scanned);
    }

    const checked = checkGltfJson(json, limits);
    if (!checked.ok) return checked;
    const warnings = [...checked.warnings];

    // The embedded data of a GLB must be at least as long as the model says.
    const firstBuffer = Array.isArray(json.buffers) ? json.buffers[0] : null;
    if (firstBuffer && typeof firstBuffer === 'object' && firstBuffer.uri === undefined) {
      if (ext === '.gltf') {
        return fail(
          'missing-resource',
          'The model refers to data that is not in the file. Export it again as a single .glb.',
          'buffer 0 has no uri in a .gltf file',
        );
      }
      if (Number.isFinite(firstBuffer.byteLength) && firstBuffer.byteLength > binLength) {
        return fail('truncated', MSG.truncated, `buffer needs ${firstBuffer.byteLength} bytes, file carries ${binLength}`);
      }
    }

    const resources = await resolveGltfResources(json, checked.externalUris, baseDir, limits);
    if (!resources.ok) return resources;
    const bytes = fileSize + resources.bytes;
    if (bytes > limits.maxBytes) return tooLarge(bytes, limits);

    const images = checkImages(json, { fd, binOffset, binLength, byUri: resources.byUri }, limits);
    if (!images.ok) return images;
    if (images.maxDim > WARN_TEXTURE_DIM) {
      warnings.push(`This model has very large images (${images.maxDim} pixels wide). It may use a lot of memory.`);
    }
    sizeWarnings(bytes, limits, warnings);

    let format = ext === '.gltf' ? 'gltf' : 'glb';
    if (checked.vrm) format = 'vrm';
    else if (ext === '.vrm') {
      warnings.push('This .vrm file has no VRM avatar data in it. It will be treated as a plain model.');
    }

    return {
      ok: true,
      format,
      vrm: checked.vrm,
      stats: { ...checked.stats, bytes, maxTextureDim: images.maxDim },
      warnings,
      files: [{ abs: path.resolve(filePath), rel: path.basename(filePath) }, ...resources.files],
    };
  } finally {
    if (fd >= 0) fs.closeSync(fd);
  }
}

// Collects the base names of image files mentioned anywhere in an FBX file.
function findFbxTextureNames(buffer) {
  const pattern = /[^\x00-\x1f"<>|*?:\\/]{1,180}\.(?:png|jpe?g|tga|bmp)/gi;
  const names = new Map();
  const CHUNK = 8 * 1024 * 1024;
  const OVERLAP = 256;
  for (let start = 0; start < buffer.length && names.size < 512; start += CHUNK - OVERLAP) {
    const text = buffer.subarray(start, Math.min(buffer.length, start + CHUNK)).toString('latin1');
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null && names.size < 512) {
      // A match at the very start of a later chunk may be the tail of a name
      // that the previous chunk already held in full.
      if (start > 0 && match.index === 0) continue;
      const utf8 = Buffer.from(match[0], 'latin1').toString('utf8');
      const name = (utf8.includes('\uFFFD') ? match[0] : utf8).trim();
      if (name.length < 5 || name.startsWith('.')) continue;
      const key = name.toLowerCase();
      if (!names.has(key)) names.set(key, name);
    }
    if (start + CHUNK >= buffer.length) break;
  }
  return [...names.values()];
}

async function listDirLower(dir) {
  const map = new Map();
  try {
    const real = await fsp.realpath(dir);
    for (const entry of await fsp.readdir(real, { withFileTypes: true })) {
      if (!entry.isDirectory()) map.set(entry.name.toLowerCase(), path.join(real, entry.name));
    }
    return { real, map };
  } catch {
    return null;
  }
}

async function inspectFbx(filePath, ext, fileSize, limits) {
  const buffer = await fsp.readFile(filePath);
  const header = checkFbx(buffer, ext);
  if (!header.ok) return header;

  const baseDir = path.dirname(path.resolve(filePath));
  const stem = path.basename(filePath, path.extname(filePath));
  // The one place a model may reach beside its own folder: a Textures folder
  // next to it. Files are matched by base name only.
  const candidates = [
    baseDir,
    path.join(baseDir, `${stem}.fbm`),
    path.join(baseDir, 'textures'),
    path.join(baseDir, 'Textures'),
    path.join(baseDir, '..', 'Textures'),
    path.join(baseDir, '..', 'textures'),
  ];
  const folders = [];
  const seenFolders = new Set();
  for (const dir of candidates) {
    const listing = await listDirLower(dir);
    if (!listing || seenFolders.has(listing.real.toLowerCase())) continue;
    seenFolders.add(listing.real.toLowerCase());
    folders.push(listing);
  }

  const warnings = [];
  const files = [{ abs: path.resolve(filePath), rel: path.basename(filePath) }];
  const missing = [];
  let bytes = fileSize;
  let maxDim = 0;
  for (const name of findFbxTextureNames(buffer)) {
    let found = null;
    for (const folder of folders) {
      const hit = folder.map.get(name.toLowerCase());
      if (!hit) continue;
      const stat = await statOrNull(hit);
      const real = await realOrNull(hit);
      if (stat && stat.isFile() && real && isInside(folder.real, real)) {
        found = { abs: hit, size: stat.size };
        break;
      }
    }
    if (!found) {
      missing.push(name);
      continue;
    }
    if (files.length - 1 >= limits.maxResourceFiles) return tooManyFiles(files.length, limits);
    let size = null;
    try {
      size = sniffImageFile(found.abs);
    } catch {
      size = null;
    }
    if (size && (size.width > limits.maxTextureDim || size.height > limits.maxTextureDim)) {
      return textureTooLarge(size, limits);
    }
    if (size) maxDim = Math.max(maxDim, size.width, size.height);
    bytes += found.size;
    if (bytes > limits.maxBytes) return tooLarge(bytes, limits);
    files.push({ abs: found.abs, rel: name });
  }

  if (missing.length > 0) {
    const shown = missing.slice(0, 4).map((n) => cleanName(n, 60)).join(', ');
    const more = missing.length > 4 ? ` and ${missing.length - 4} more` : '';
    warnings.push(
      `Some pictures this model uses were not found next to it: ${shown}${more}. Parts of it may look plain.`,
    );
  }
  if (maxDim > WARN_TEXTURE_DIM) {
    warnings.push(`This model has very large images (${maxDim} pixels wide). It may use a lot of memory.`);
  }
  sizeWarnings(bytes, limits, warnings);

  return {
    ok: true,
    format: 'fbx',
    vrm: null,
    stats: {
      meshes: null,
      nodes: null,
      skins: null,
      animations: null,
      morphTargets: null,
      triangles: null,
      images: files.length - 1,
      bytes,
      maxTextureDim: maxDim,
      fbxVersion: header.version,
      fbxAscii: header.ascii,
    },
    warnings,
    files,
  };
}

/**
 * Checks a model file on disk before it is copied or parsed.
 *
 * Success: { ok: true, format: 'glb' | 'gltf' | 'vrm' | 'fbx', vrm, stats,
 *            warnings, files: [{ abs, rel }] } with the model itself first.
 * Failure: { ok: false, code, message, detail }. Never throws.
 */
export async function inspectModelFile(filePath, limits = LIMITS) {
  try {
    if (typeof filePath !== 'string' || filePath.trim() === '') {
      return fail('not-found', 'No file was chosen.', 'empty path');
    }
    const ext = path.extname(filePath).toLowerCase();
    if (!MODEL_EXTENSIONS.includes(ext)) {
      const what = ext ? `a ${cleanName(ext, 12)} file` : 'a file with no extension';
      return fail(
        'unsupported-type',
        `Reminder Buddy can add .glb, .gltf, .vrm and .fbx models. This is ${what}.`,
        `extension "${cleanName(ext, 12)}"`,
      );
    }

    let stat;
    try {
      stat = await fsp.stat(filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return fail('not-found', 'The file could not be found. It may have been moved or deleted.', 'ENOENT');
      }
      return fail('not-found', MSG.unreadable, err && err.code);
    }
    if (stat.isDirectory()) {
      return fail('unsupported-type', 'That is a folder. Choose the model file inside it.', 'path is a directory');
    }
    if (!stat.isFile()) return fail('not-a-model', 'This is not a file that can be read as a 3D model.', 'not a regular file');
    if (stat.size === 0) {
      return fail('empty', 'This file is empty. The download or export probably did not finish.', '0 bytes');
    }
    if (stat.size > limits.maxBytes) return tooLarge(stat.size, limits);

    if (ext === '.fbx') return await inspectFbx(filePath, ext, stat.size, limits);
    return await inspectGltfFamily(filePath, ext, stat.size, limits);
  } catch (err) {
    const code = err && err.code;
    if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY' || code === 'ENOENT') {
      return fail('not-found', MSG.unreadable, code);
    }
    return fail('not-a-model', 'This file could not be read as a 3D model.', err && err.message);
  }
}
