// Tests for src/shared/validate.js. Every broken file is generated here, in a
// temporary folder that is removed afterwards.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  LIMITS,
  SUPPORTED_GLTF_EXTENSIONS,
  classifyUri,
  parseGlb,
  checkGltfJson,
  checkFbx,
  inspectModelFile,
} from '../src/shared/validate.js';

// Optional folder of real downloaded models; those tests are skipped when it is not set.
const REAL_MODELS = process.env.RB_REAL_MODELS || '';
const haveRealModels = fs.existsSync(REAL_MODELS);

let dir;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-validate-'));
});
after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

function triangleBin() {
  const bin = Buffer.alloc(44);
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  positions.forEach((v, i) => bin.writeFloatLE(v, i * 4));
  [0, 1, 2].forEach((v, i) => bin.writeUInt16LE(v, 36 + i * 2));
  return bin;
}

function triangleJson(overrides = {}) {
  return {
    asset: { version: '2.0', generator: 'reminder-buddy-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'Tri' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    ...overrides,
  };
}

function makeGlb(json, bin = triangleBin(), { version = 2 } = {}) {
  let jsonBytes = Buffer.from(typeof json === 'string' ? json : JSON.stringify(json), 'utf8');
  if (jsonBytes.length % 4) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(4 - (jsonBytes.length % 4), 0x20)]);
  let binBytes = bin;
  if (binBytes && binBytes.length % 4) binBytes = Buffer.concat([binBytes, Buffer.alloc(4 - (binBytes.length % 4))]);
  const total = 12 + 8 + jsonBytes.length + (binBytes ? 8 + binBytes.length : 0);
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'latin1');
  out.writeUInt32LE(version, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBytes.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBytes.copy(out, 20);
  if (binBytes) {
    const at = 20 + jsonBytes.length;
    out.writeUInt32LE(binBytes.length, at);
    out.writeUInt32LE(0x004e4942, at + 4);
    binBytes.copy(out, at + 8);
  }
  return out;
}

function pngHeader(width, height) {
  const out = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(out, 0);
  out.writeUInt32BE(13, 8);
  out.write('IHDR', 12, 'latin1');
  out.writeUInt32BE(width, 16);
  out.writeUInt32BE(height, 20);
  out[24] = 8;
  out[25] = 6;
  return out;
}

function fbxBinary(version, extra = Buffer.alloc(0)) {
  const head = Buffer.alloc(27);
  head.write('Kaydara FBX Binary  ', 0, 'latin1');
  head[20] = 0x00;
  head[21] = 0x1a;
  head[22] = 0x00;
  head.writeUInt32LE(version, 23);
  return Buffer.concat([head, extra]);
}

function fbxString(text) {
  const body = Buffer.from(text, 'utf8');
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length, 0);
  return Buffer.concat([Buffer.from('S', 'latin1'), len, body, Buffer.from([0x13, 0x41, 0x00, 0x00])]);
}

let counter = 0;
function write(name, data) {
  const folder = path.join(dir, `case-${(counter += 1)}`);
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
}

// A failure must carry copy that can be shown to an end user as it is.
function assertFriendly(result, code) {
  assert.equal(result.ok, false, `expected a failure, got ${JSON.stringify(result).slice(0, 200)}`);
  if (code) assert.equal(result.code, code, `message was: ${result.message}`);
  assert.equal(typeof result.message, 'string');
  assert.ok(result.message.length >= 12, 'message is too short to be helpful');
  assert.ok(result.message.length <= 260, 'message is too long for a dialog');
  assert.ok(!/\n/.test(result.message), 'message has a line break');
  assert.ok(!/\bat\s+\S+\s+\(|\bError:|ENOENT|EACCES|undefined|\[object|node:|\.js:\d+/.test(result.message), 'message leaks internals');
  assert.ok(/^[\x20-\x7e]+$/.test(result.message), 'message is not plain ASCII');
  assert.ok(/[.!?]$/.test(result.message), 'message does not end as a sentence');
  assert.equal(typeof result.detail, 'string');
}

// ---------------------------------------------------------------------------
// classifyUri
// ---------------------------------------------------------------------------

describe('classifyUri', () => {
  const cases = [
    ['data:application/octet-stream;base64,AAAA', 'data'],
    ['DATA:image/png;base64,AAAA', 'data'],
    ['body.bin', 'relative'],
    ['textures/skin color.png', 'relative'],
    ['textures/skin%20color.png', 'relative'],
    ['./body.bin', 'relative'],
    ['a..b/file.bin', 'relative'],
    ['http://example.com/a.bin', 'remote'],
    ['https://example.com/a.bin', 'remote'],
    ['HTTPS://EXAMPLE.COM/a.bin', 'remote'],
    ['ftp://example.com/a.bin', 'remote'],
    ['ws://example.com/a', 'remote'],
    ['//example.com/a.bin', 'remote'],
    ['\\\\server\\share\\a.bin', 'remote'],
    ['blob:https://example.com/123', 'remote'],
    ['javascript:alert(1)', 'remote'],
    ['http%3A%2F%2Fexample.com/a.bin', 'remote'],
    ['file:///C:/Windows/a.bin', 'absolute'],
    ['C:/Windows/a.bin', 'absolute'],
    ['C:\\Windows\\a.bin', 'absolute'],
    ['/etc/passwd', 'absolute'],
    ['\\Windows\\a.bin', 'absolute'],
    ['../secret.bin', 'traversal'],
    ['..\\secret.bin', 'traversal'],
    ['textures/../../secret.bin', 'traversal'],
    ['..%2Fsecret.bin', 'traversal'],
    ['%2e%2e/secret.bin', 'traversal'],
    ['%252e%252e%252Fsecret.bin', 'traversal'],
    ['textures/..', 'traversal'],
    ['body.bin:hidden', 'remote'],
    ['textures/a:b.png', 'traversal'],
    ['bad\u0000name.bin', 'traversal'],
    ['', 'empty'],
    ['   ', 'empty'],
    [undefined, 'empty'],
    [42, 'empty'],
  ];
  for (const [uri, expected] of cases) {
    test(`${JSON.stringify(uri)} is ${expected}`, () => {
      assert.equal(classifyUri(uri), expected);
    });
  }
});

// ---------------------------------------------------------------------------
// parseGlb
// ---------------------------------------------------------------------------

describe('parseGlb', () => {
  test('accepts a minimal GLB', () => {
    const result = parseGlb(makeGlb(triangleJson()));
    assert.equal(result.ok, true);
    assert.equal(result.json.asset.version, '2.0');
    assert.equal(result.binLength, 44);
  });

  test('accepts a Uint8Array and a GLB with no binary chunk', () => {
    const glb = makeGlb(triangleJson(), null);
    const result = parseGlb(new Uint8Array(glb));
    assert.equal(result.ok, true);
    assert.equal(result.binLength, 0);
  });

  test('refuses a short file', () => {
    assertFriendly(parseGlb(Buffer.from('glTF\u0002\u0000\u0000\u0000', 'latin1')), 'truncated');
  });

  test('refuses text', () => {
    assertFriendly(parseGlb(Buffer.from('hello, this is my shopping list\n')), 'not-a-model');
  });

  test('refuses version 1', () => {
    assertFriendly(parseGlb(makeGlb(triangleJson(), triangleBin(), { version: 1 })), 'bad-version');
  });

  test('refuses a declared length larger than the data', () => {
    const glb = makeGlb(triangleJson());
    assertFriendly(parseGlb(glb.subarray(0, glb.length - 30)), 'truncated');
  });

  test('refuses a declared length smaller than the data', () => {
    const glb = makeGlb(triangleJson());
    glb.writeUInt32LE(glb.length - 8, 8);
    assertFriendly(parseGlb(glb), 'bad-header');
  });

  test('refuses a chunk that runs past the end', () => {
    const glb = makeGlb(triangleJson());
    glb.writeUInt32LE(glb.length * 2, 12);
    assertFriendly(parseGlb(glb), 'bad-header');
  });

  test('refuses a first chunk that is not JSON', () => {
    const glb = makeGlb(triangleJson());
    glb.writeUInt32LE(0x004e4942, 16);
    assertFriendly(parseGlb(glb), 'bad-header');
  });

  test('refuses broken JSON and JSON that is not an object', () => {
    assertFriendly(parseGlb(makeGlb('{"asset": {"version": "2.0"', null)), 'bad-json');
    assertFriendly(parseGlb(makeGlb('[1, 2, 3]', null)), 'bad-json');
  });

  test('refuses an empty buffer', () => {
    assertFriendly(parseGlb(Buffer.alloc(0)), 'empty');
  });
});

// ---------------------------------------------------------------------------
// checkGltfJson
// ---------------------------------------------------------------------------

describe('checkGltfJson', () => {
  test('accepts the triangle and counts it', () => {
    const result = checkGltfJson(triangleJson());
    assert.equal(result.ok, true);
    assert.deepEqual(result.stats, { meshes: 1, nodes: 1, skins: 0, animations: 0, morphTargets: 0, triangles: 1, images: 0 });
    assert.deepEqual(result.externalUris, []);
    assert.equal(result.vrm, null);
    assert.deepEqual(result.warnings, []);
  });

  test('lists external files once each and ignores data URIs', () => {
    const json = triangleJson({
      buffers: [{ byteLength: 44, uri: 'tri.bin' }],
      images: [{ uri: 'tex/a.png' }, { uri: 'tex/a.png' }, { uri: 'data:image/png;base64,AAAA' }],
    });
    const result = checkGltfJson(json);
    assert.equal(result.ok, true);
    assert.deepEqual(result.externalUris, ['tri.bin', 'tex/a.png']);
    assert.equal(result.stats.images, 3);
  });

  test('detects VRM 0.x and VRM 1.0', () => {
    assert.equal(checkGltfJson(triangleJson({ extensions: { VRM: {} } })).vrm, '0');
    assert.equal(checkGltfJson(triangleJson({ extensions: { VRMC_vrm: {} } })).vrm, '1');
  });

  test('counts morph targets', () => {
    const json = triangleJson();
    json.meshes[0].primitives[0].targets = [{ POSITION: 0 }, { POSITION: 0 }];
    assert.equal(checkGltfJson(json).stats.morphTargets, 2);
  });

  test('refuses glTF 1.0 and a missing version', () => {
    assertFriendly(checkGltfJson(triangleJson({ asset: { version: '1.0' } })), 'bad-version');
    assertFriendly(checkGltfJson(triangleJson({ asset: {} })), 'bad-version');
    assertFriendly(checkGltfJson(triangleJson({ asset: undefined })), 'bad-version');
  });

  test('names an unsupported required extension', () => {
    const result = checkGltfJson(triangleJson({ extensionsRequired: ['KHR_draco_mesh_compression', 'ACME_secret_sauce'] }));
    assertFriendly(result, 'unsupported-extension');
    assert.match(result.message, /ACME_secret_sauce/);
  });

  test('accepts every supported extension as required', () => {
    const result = checkGltfJson(triangleJson({ extensionsRequired: [...SUPPORTED_GLTF_EXTENSIONS] }));
    assert.equal(result.ok, true);
  });

  test('the supported list matches the installed loaders', () => {
    for (const name of ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'EXT_meshopt_compression', 'KHR_materials_unlit', 'VRM', 'VRMC_vrm', 'VRMC_springBone', 'VRMC_materials_mtoon']) {
      assert.ok(SUPPORTED_GLTF_EXTENSIONS.includes(name), name);
    }
    assert.ok(!SUPPORTED_GLTF_EXTENSIONS.includes('KHR_materials_pbrSpecularGlossiness'));
    assert.ok(!SUPPORTED_GLTF_EXTENSIONS.includes('KHR_binary_glTF'));
  });

  test('refuses remote, absolute and escaping URIs', () => {
    assertFriendly(checkGltfJson(triangleJson({ buffers: [{ byteLength: 44, uri: 'https://example.com/tri.bin' }] })), 'remote-uri');
    assertFriendly(checkGltfJson(triangleJson({ images: [{ uri: 'http://example.com/skin.png' }] })), 'remote-uri');
    assertFriendly(checkGltfJson(triangleJson({ images: [{ uri: '//example.com/skin.png' }] })), 'remote-uri');
    assertFriendly(checkGltfJson(triangleJson({ buffers: [{ byteLength: 44, uri: 'C:/Users/someone/tri.bin' }] })), 'unsafe-path');
    assertFriendly(checkGltfJson(triangleJson({ buffers: [{ byteLength: 44, uri: 'file:///etc/passwd' }] })), 'unsafe-path');
    assertFriendly(checkGltfJson(triangleJson({ buffers: [{ byteLength: 44, uri: '../tri.bin' }] })), 'unsafe-path');
    assertFriendly(checkGltfJson(triangleJson({ images: [{ uri: 'tex/..%2F..%2Fskin.png' }] })), 'unsafe-path');
  });

  test('refuses a remote URI hidden in an extension, but not one in extras', () => {
    const hidden = triangleJson({ extensions: { ACME_audio: { clips: [{ uri: 'https://example.com/a.mp3' }] } } });
    assertFriendly(checkGltfJson(hidden), 'remote-uri');
    const extras = triangleJson({ extras: { source: { uri: 'https://example.com/page' } } });
    assert.equal(checkGltfJson(extras).ok, true);
  });

  test('refuses an empty scene with the exact copy', () => {
    const empty = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }] };
    const result = checkGltfJson(empty);
    assertFriendly(result, 'no-model');
    assert.equal(result.message, 'This file has no 3D model in it.');
    // Nodes that draw nothing, and a mesh that no scene reaches, are also empty.
    assertFriendly(checkGltfJson({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ name: 'Empty' }] }), 'no-model');
    assertFriendly(checkGltfJson(triangleJson({ scenes: [{ nodes: [] }] })), 'no-model');
  });

  test('survives a node cycle and bad indices', () => {
    const json = triangleJson({
      scenes: [{ nodes: [0, 99, -1, 'x'] }],
      nodes: [{ children: [1] }, { children: [0], mesh: 0 }],
    });
    assert.equal(checkGltfJson(json).ok, true);
  });

  test('refuses an absurd triangle count and warns on a high one', () => {
    const huge = triangleJson();
    huge.accessors[1].count = 9_000_000;
    assertFriendly(checkGltfJson(huge), 'too-complex');
    const absurd = triangleJson();
    absurd.accessors[1].count = 1e15;
    assertFriendly(checkGltfJson(absurd), 'too-complex');
    const heavy = triangleJson();
    heavy.accessors[1].count = 1_200_000;
    const result = checkGltfJson(heavy);
    assert.equal(result.ok, true);
    assert.equal(result.stats.triangles, 400_000);
    assert.equal(result.warnings.length, 1);
  });

  test('refuses junk instead of throwing', () => {
    for (const junk of [null, undefined, 7, 'text', [], { asset: { version: '2.0' }, nodes: 'nope' }]) {
      assertFriendly(checkGltfJson(junk));
    }
  });
});

// ---------------------------------------------------------------------------
// checkFbx
// ---------------------------------------------------------------------------

describe('checkFbx', () => {
  test('accepts binary 7400 and reads the version', () => {
    assert.deepEqual(checkFbx(fbxBinary(7400)), { ok: true, version: 7400, ascii: false });
    assert.equal(checkFbx(fbxBinary(6400)).ok, true);
  });

  test('refuses binary older than 6400', () => {
    const result = checkFbx(fbxBinary(6100));
    assertFriendly(result, 'fbx-version');
    assert.match(result.message, /6\.1/);
  });

  test('accepts ASCII 7.x and refuses ASCII 6.x', () => {
    const ascii = (v) => Buffer.from(`; FBX project file\nFBXHeaderExtension:  {\n\tFBXHeaderVersion: 1003\n\tFBXVersion: ${v}\n}\n`);
    assert.deepEqual(checkFbx(ascii(7300)), { ok: true, version: 7300, ascii: true });
    assertFriendly(checkFbx(ascii(6100)), 'fbx-version');
  });

  test('refuses text with no FBX header, and binary junk', () => {
    assertFriendly(checkFbx(Buffer.from('just some notes\n'.repeat(10))), 'not-a-model');
    assertFriendly(checkFbx(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])), 'not-a-model');
  });

  test('refuses a cut binary header', () => {
    assertFriendly(checkFbx(fbxBinary(7400).subarray(0, 24)), 'truncated');
  });
});

// ---------------------------------------------------------------------------
// inspectModelFile: valid files
// ---------------------------------------------------------------------------

describe('inspectModelFile accepts', () => {
  test('a minimal GLB', async () => {
    const file = write('tri.glb', makeGlb(triangleJson()));
    const result = await inspectModelFile(file);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.format, 'glb');
    assert.equal(result.vrm, null);
    assert.equal(result.stats.triangles, 1);
    assert.equal(result.stats.bytes, fs.statSync(file).size);
    assert.deepEqual(result.files, [{ abs: file, rel: 'tri.glb' }]);
    assert.deepEqual(result.warnings, []);
  });

  test('a minimal .gltf with a .bin and a texture in a sub-folder', async () => {
    const json = triangleJson({
      buffers: [{ byteLength: 44, uri: 'tri.bin' }],
      images: [{ uri: 'textures/skin%20color.png' }, { uri: 'data:image/png;base64,' + pngHeader(4, 4).toString('base64') }],
    });
    const file = write('tri.gltf', JSON.stringify(json));
    fs.writeFileSync(path.join(path.dirname(file), 'tri.bin'), triangleBin());
    fs.mkdirSync(path.join(path.dirname(file), 'textures'));
    fs.writeFileSync(path.join(path.dirname(file), 'textures', 'skin color.png'), pngHeader(64, 32));
    const result = await inspectModelFile(file);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.format, 'gltf');
    assert.deepEqual(result.files.map((f) => f.rel), ['tri.gltf', 'tri.bin', 'textures/skin color.png']);
    for (const f of result.files) assert.ok(fs.existsSync(f.abs), f.abs);
    assert.equal(result.stats.maxTextureDim, 64);
    assert.equal(result.stats.bytes, fs.statSync(file).size + 44 + 33);
  });

  test('a .gltf with a UTF-8 byte order mark', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'data:application/octet-stream;base64,' + triangleBin().toString('base64') }] });
    const file = write('bom.gltf', '\uFEFF' + JSON.stringify(json));
    const result = await inspectModelFile(file);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.files.length, 1);
  });

  test('a VRM in a .vrm file, and VRM data in a .glb file', async () => {
    const vrm1 = await inspectModelFile(write('a.vrm', makeGlb(triangleJson({ extensions: { VRMC_vrm: {} } }))));
    assert.equal(vrm1.ok, true, vrm1.message);
    assert.equal(vrm1.format, 'vrm');
    assert.equal(vrm1.vrm, '1');
    const vrm0 = await inspectModelFile(write('b.glb', makeGlb(triangleJson({ extensions: { VRM: {} } }))));
    assert.equal(vrm0.format, 'vrm');
    assert.equal(vrm0.vrm, '0');
    const plain = await inspectModelFile(write('c.vrm', makeGlb(triangleJson())));
    assert.equal(plain.ok, true);
    assert.equal(plain.format, 'glb');
    assert.equal(plain.warnings.length, 1);
  });

  test('a binary FBX and finds its textures by base name', async () => {
    const body = Buffer.concat([
      fbxString('C:\\Users\\artist\\project\\tex\\body_color.tga'),
      fbxString('..\\Textures\\body_color.tga'),
      fbxString('head.png'),
      fbxString('lost_normal.jpg'),
    ]);
    const file = write('Export/hero.fbx', fbxBinary(7400, body));
    const exportDir = path.dirname(file);
    fs.mkdirSync(path.join(exportDir, '..', 'Textures'));
    fs.mkdirSync(path.join(exportDir, 'textures'));
    const tga = Buffer.alloc(18);
    tga.writeUInt16LE(2048, 12);
    tga.writeUInt16LE(1024, 14);
    fs.writeFileSync(path.join(exportDir, '..', 'Textures', 'body_color.tga'), tga);
    fs.writeFileSync(path.join(exportDir, 'textures', 'head.png'), pngHeader(512, 512));
    const result = await inspectModelFile(file);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.format, 'fbx');
    assert.equal(result.vrm, null);
    assert.equal(result.stats.fbxVersion, 7400);
    assert.deepEqual(result.files.map((f) => f.rel).sort(), ['body_color.tga', 'head.png', 'hero.fbx']);
    assert.equal(result.files[0].rel, 'hero.fbx');
    for (const f of result.files) assert.ok(fs.existsSync(f.abs), f.abs);
    assert.equal(result.stats.maxTextureDim, 2048);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /lost_normal\.jpg/);
  });

  test('a large file with a warning', async () => {
    const file = write('tri.glb', makeGlb(triangleJson()));
    const result = await inspectModelFile(file, { ...LIMITS, warnBytes: 100 });
    assert.equal(result.ok, true);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /large/);
  });
});

// ---------------------------------------------------------------------------
// inspectModelFile: the broken files of SPEC section 7, row 9, and more
// ---------------------------------------------------------------------------

describe('inspectModelFile refuses', () => {
  test('a truncated GLB', async () => {
    const glb = makeGlb(triangleJson());
    const result = await inspectModelFile(write('cut.glb', glb.subarray(0, Math.floor(glb.length * 0.6))));
    assertFriendly(result, 'truncated');
  });

  test('a text file renamed to .glb, and says so', async () => {
    const result = await inspectModelFile(write('notes.glb', 'Dear diary,\nthis is not a model at all.\n'));
    assertFriendly(result, 'not-a-model');
    assert.match(result.message, /text file renamed to \.glb/);
  });

  test('a GLB with the wrong length in its header', async () => {
    const glb = makeGlb(triangleJson());
    glb.writeUInt32LE(glb.length - 8, 8);
    assertFriendly(await inspectModelFile(write('badlen.glb', glb)), 'bad-header');
  });

  test('a .gltf whose .bin is missing, and names the file', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'body.bin' }] });
    const result = await inspectModelFile(write('nobin.gltf', JSON.stringify(json)));
    assertFriendly(result, 'missing-resource');
    assert.match(result.message, /body\.bin/);
  });

  test('a .gltf with an https:// URI', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'https://example.com/body.bin' }] });
    const result = await inspectModelFile(write('remote.gltf', JSON.stringify(json)));
    assertFriendly(result, 'remote-uri');
    assert.match(result.message, /internet/);
  });

  test('a .gltf with a ../ path, even when the target exists', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: '../secret.bin' }] });
    const file = write('inner/escape.gltf', JSON.stringify(json));
    fs.writeFileSync(path.join(path.dirname(file), '..', 'secret.bin'), triangleBin());
    assertFriendly(await inspectModelFile(file), 'unsafe-path');
    const encoded = triangleJson({ buffers: [{ byteLength: 44, uri: '..%2Fsecret.bin' }] });
    const file2 = write('inner/escape2.gltf', JSON.stringify(encoded));
    fs.writeFileSync(path.join(path.dirname(file2), '..', 'secret.bin'), triangleBin());
    assertFriendly(await inspectModelFile(file2), 'unsafe-path');
  });

  test('a .gltf with an absolute path', async () => {
    const target = write('real.bin', triangleBin());
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: target.replace(/\\/g, '/') }] });
    assertFriendly(await inspectModelFile(write('abs.gltf', JSON.stringify(json))), 'unsafe-path');
  });

  test('a .gltf whose resource is a link out of the folder', async (t) => {
    const outside = write('outside.bin', triangleBin());
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'link.bin' }] });
    const file = write('linked.gltf', JSON.stringify(json));
    try {
      fs.symlinkSync(outside, path.join(path.dirname(file), 'link.bin'), 'file');
    } catch (err) {
      t.skip(`cannot create a symbolic link here (${err.code})`);
      return;
    }
    assertFriendly(await inspectModelFile(file), 'unsafe-path');
  });

  test('an oversized file, using small limits', async () => {
    const file = write('big.glb', makeGlb(triangleJson()));
    const result = await inspectModelFile(file, { ...LIMITS, maxBytes: 100 });
    assertFriendly(result, 'too-large');
    // Resources count toward the limit too.
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'tri.bin' }] });
    const gltf = write('big.gltf', JSON.stringify(json));
    fs.writeFileSync(path.join(path.dirname(gltf), 'tri.bin'), triangleBin());
    const size = fs.statSync(gltf).size;
    assertFriendly(await inspectModelFile(gltf, { ...LIMITS, maxBytes: size + 10 }), 'too-large');
  });

  test('an empty scene', async () => {
    const empty = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }] };
    const glb = await inspectModelFile(write('empty.glb', makeGlb(empty, null)));
    assertFriendly(glb, 'no-model');
    assert.equal(glb.message, 'This file has no 3D model in it.');
    assertFriendly(await inspectModelFile(write('empty.gltf', JSON.stringify(empty))), 'no-model');
  });

  test('a zero-byte file', async () => {
    assertFriendly(await inspectModelFile(write('zero.glb', Buffer.alloc(0))), 'empty');
    assertFriendly(await inspectModelFile(write('zero.gltf', Buffer.alloc(0))), 'empty');
    assertFriendly(await inspectModelFile(write('zero.fbx', Buffer.alloc(0))), 'empty');
  });

  test('a file of the wrong type', async () => {
    const obj = await inspectModelFile(write('model.obj', 'v 0 0 0\n'));
    assertFriendly(obj, 'unsupported-type');
    assert.match(obj.message, /\.obj/);
    assertFriendly(await inspectModelFile(write('model', makeGlb(triangleJson()))), 'unsupported-type');
    assertFriendly(await inspectModelFile(write('archive.zip', 'PK')), 'unsupported-type');
  });

  test('a folder and a missing file', async () => {
    const file = write('folder.glb/inner.txt', 'x');
    assertFriendly(await inspectModelFile(path.dirname(file)), 'unsupported-type');
    assertFriendly(await inspectModelFile(path.join(dir, 'does-not-exist.glb')), 'not-found');
    assertFriendly(await inspectModelFile(''), 'not-found');
    assertFriendly(await inspectModelFile(undefined), 'not-found');
  });

  test('a GLB of version 1', async () => {
    assertFriendly(await inspectModelFile(write('v1.glb', makeGlb(triangleJson(), triangleBin(), { version: 1 }))), 'bad-version');
  });

  test('glTF 1.0 JSON', async () => {
    assertFriendly(await inspectModelFile(write('old.gltf', JSON.stringify(triangleJson({ asset: { version: '1.0' } })))), 'bad-version');
  });

  test('an unknown required extension, and names it', async () => {
    const json = triangleJson({ extensionsUsed: ['ACME_secret_sauce'], extensionsRequired: ['ACME_secret_sauce'] });
    const result = await inspectModelFile(write('ext.glb', makeGlb(json)));
    assertFriendly(result, 'unsupported-extension');
    assert.match(result.message, /ACME_secret_sauce/);
  });

  test('damaged JSON in a GLB and in a .gltf', async () => {
    assertFriendly(await inspectModelFile(write('badjson.glb', makeGlb('{"asset": {"version": "2.0"', null))), 'bad-json');
    assertFriendly(await inspectModelFile(write('badjson.gltf', '{"asset": {"version": "2.0"}, "nodes": [')), 'bad-json');
  });

  test('a GLB whose data is shorter than the model says', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 4096 }] });
    assertFriendly(await inspectModelFile(write('short.glb', makeGlb(json))), 'truncated');
  });

  test('a .gltf whose .bin is cut short', async () => {
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'tri.bin' }] });
    const file = write('cutbin.gltf', JSON.stringify(json));
    fs.writeFileSync(path.join(path.dirname(file), 'tri.bin'), triangleBin().subarray(0, 20));
    assertFriendly(await inspectModelFile(file), 'truncated');
  });

  test('other files wearing a model extension, with a useful hint', async () => {
    const zip = await inspectModelFile(write('pack.glb', Buffer.from('PK\u0003\u0004 and the rest of a zip archive', 'latin1')));
    assertFriendly(zip, 'not-a-model');
    assert.match(zip.message, /zip/);
    const html = await inspectModelFile(write('page.glb', '<!DOCTYPE html><html><body>404 not found</body></html>'));
    assertFriendly(html, 'not-a-model');
    assert.match(html.message, /web page/);
    const gltfAsGlb = await inspectModelFile(write('renamed.glb', JSON.stringify(triangleJson())));
    assertFriendly(gltfAsGlb, 'not-a-model');
    assert.match(gltfAsGlb.message, /\.gltf/);
    const glbAsGltf = await inspectModelFile(write('renamed.gltf', makeGlb(triangleJson())));
    assertFriendly(glbAsGltf, 'not-a-model');
    assert.match(glbAsGltf.message, /\.glb/);
    const textAsGltf = await inspectModelFile(write('notes.gltf', 'not json at all\n'));
    assertFriendly(textAsGltf, 'not-a-model');
    const junk = await inspectModelFile(write('junk.glb', Buffer.from([1, 2, 3, 0, 5, 6, 0, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21])));
    assertFriendly(junk, 'not-a-model');
  });

  test('a model with too many triangles', async () => {
    const json = triangleJson();
    json.accessors[1].count = 9_000_000;
    assertFriendly(await inspectModelFile(write('dense.glb', makeGlb(json))), 'too-complex');
  });

  test('a model with an absurdly large embedded image', async () => {
    const png = pngHeader(16384, 16384);
    const bin = Buffer.concat([triangleBin(), png]);
    const json = triangleJson({
      buffers: [{ byteLength: bin.length }],
      images: [{ bufferView: 2, mimeType: 'image/png' }],
    });
    json.bufferViews.push({ buffer: 0, byteOffset: 44, byteLength: png.length });
    const result = await inspectModelFile(write('hugeimg.glb', makeGlb(json, bin)));
    assertFriendly(result, 'too-complex');
    assert.match(result.message, /16384/);
    // The same image at a sane size passes and is measured.
    const small = pngHeader(1024, 512);
    const bin2 = Buffer.concat([triangleBin(), small]);
    const json2 = triangleJson({ buffers: [{ byteLength: bin2.length }], images: [{ bufferView: 2, mimeType: 'image/png' }] });
    json2.bufferViews.push({ buffer: 0, byteOffset: 44, byteLength: small.length });
    const ok = await inspectModelFile(write('okimg.glb', makeGlb(json2, bin2)));
    assert.equal(ok.ok, true, ok.message);
    assert.equal(ok.stats.maxTextureDim, 1024);
  });

  test('a model spread over too many files', async () => {
    const images = [];
    for (let i = 0; i < 5; i += 1) images.push({ uri: `t${i}.png` });
    const json = triangleJson({ buffers: [{ byteLength: 44, uri: 'data:application/octet-stream;base64,' + triangleBin().toString('base64') }], images });
    const file = write('many.gltf', JSON.stringify(json));
    for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(path.dirname(file), `t${i}.png`), pngHeader(8, 8));
    assertFriendly(await inspectModelFile(file, { ...LIMITS, maxResourceFiles: 4 }), 'too-complex');
    assert.equal((await inspectModelFile(file)).ok, true);
  });

  test('an FBX that is too old, and one that is not FBX', async () => {
    const old = await inspectModelFile(write('old.fbx', fbxBinary(6100, Buffer.alloc(64))));
    assertFriendly(old, 'fbx-version');
    assertFriendly(await inspectModelFile(write('oldascii.fbx', '; FBX 6.1.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 6100\n}\n')), 'fbx-version');
    assertFriendly(await inspectModelFile(write('text.fbx', 'This is a letter, not a model.\n')), 'not-a-model');
    assertFriendly(await inspectModelFile(write('glb.fbx', makeGlb(triangleJson()))), 'not-a-model');
  });
});

// ---------------------------------------------------------------------------
// Real models, when the download folder of the research session still exists
// ---------------------------------------------------------------------------

describe('inspectModelFile on real models', { skip: haveRealModels ? false : 'download folder not present' }, () => {
  const real = (...parts) => path.join(REAL_MODELS, ...parts);

  const glbs = [
    ['kaykit/Mage.glb', 'glb', null],
    ['three/RobotExpressive.glb', 'glb', null],
    ['khronos/Fox.glb', 'glb', null],
    ['khronos/Avocado.glb', 'glb', null],
    ['vrm/Sendagaya_Shino.vrm', 'vrm', '0'],
    ['vrm/VRM1_Constraint_Twist_Sample.vrm', 'vrm', '1'],
  ];
  for (const [rel, format, vrm] of glbs) {
    test(rel, async (t) => {
      const file = real(...rel.split('/'));
      if (!fs.existsSync(file)) {
        t.skip('file not present');
        return;
      }
      const result = await inspectModelFile(file);
      assert.equal(result.ok, true, result.message);
      assert.equal(result.format, format);
      assert.equal(result.vrm, vrm);
      assert.equal(result.files.length, 1);
      assert.equal(result.files[0].rel, path.basename(file));
      assert.ok(result.stats.triangles > 0);
      assert.ok(result.stats.meshes > 0);
      assert.equal(result.stats.bytes, fs.statSync(file).size);
    });
  }

  test('real model details', async (t) => {
    const robot = real('three', 'RobotExpressive.glb');
    const mage = real('kaykit', 'Mage.glb');
    const shino = real('vrm', 'Sendagaya_Shino.vrm');
    if (![robot, mage, shino].every((f) => fs.existsSync(f))) {
      t.skip('files not present');
      return;
    }
    const r = await inspectModelFile(robot);
    assert.equal(r.stats.animations, 14);
    assert.ok(r.stats.morphTargets >= 3);
    const m = await inspectModelFile(mage);
    assert.equal(m.stats.animations, 76);
    assert.equal(m.stats.morphTargets, 0);
    const s = await inspectModelFile(shino);
    assert.equal(s.stats.animations, 0);
    assert.ok(s.stats.morphTargets > 0);
    assert.ok(s.stats.maxTextureDim > 0);
  });

  test('rocketbox/Female_Adult_01_facial.fbx finds its TGA textures in ../Textures', async (t) => {
    const file = real('rocketbox', 'Female_Adult_01', 'Export', 'Female_Adult_01_facial.fbx');
    if (!fs.existsSync(file)) {
      t.skip('file not present');
      return;
    }
    const result = await inspectModelFile(file);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.format, 'fbx');
    assert.equal(result.files[0].rel, 'Female_Adult_01_facial.fbx');
    const textures = result.files.slice(1);
    assert.ok(textures.length >= 3, `found ${textures.map((f) => f.rel).join(', ')}`);
    for (const f of textures) {
      assert.match(f.rel, /^f001_.*\.tga$/i);
      assert.ok(!/[\\/]/.test(f.rel), 'rel must be a base name');
      assert.ok(/[\\/]Textures[\\/]/.test(f.abs), f.abs);
      assert.ok(fs.existsSync(f.abs));
    }
    assert.ok(result.stats.maxTextureDim >= 1024);
  });
});
