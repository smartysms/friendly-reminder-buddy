// Storage helper tests. Every test works in its own temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJsonSafe, writeJsonAtomic } from '../src/shared/jsonfile.js';
import { Scheduler, defaultReminders, SCHEMA_VERSION } from '../src/shared/scheduler.js';

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reminder-buddy-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a missing file is not an error', (t) => {
  const file = path.join(tmpDir(t), 'state.json');
  assert.deepEqual(readJsonSafe(file), { data: null, existed: false, corrupt: false, backupPath: null });
  assert.equal(fs.existsSync(file), false); // reading creates nothing
});

test('write then read returns the same data', (t) => {
  const file = path.join(tmpDir(t), 'state.json');
  const data = { schemaVersion: 1, points: 30, nested: { list: [1, 2, 3], text: 'ok' }, nothing: null };
  writeJsonAtomic(file, data);
  const r = readJsonSafe(file);
  assert.deepEqual(r, { data, existed: true, corrupt: false, backupPath: null });
});

test('writing creates missing folders and leaves no temporary file behind', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'a', 'b', 'state.json');
  writeJsonAtomic(file, { v: 1 });
  writeJsonAtomic(file, { v: 2 }); // overwrite an existing file
  assert.deepEqual(readJsonSafe(file).data, { v: 2 });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
});

test('a file with a byte order mark still loads', (t) => {
  const file = path.join(tmpDir(t), 'state.json');
  fs.writeFileSync(file, '\uFEFF{"points": 5}', 'utf8');
  assert.deepEqual(readJsonSafe(file).data, { points: 5 });
});

test('a corrupt file is backed up, not deleted, and reported', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'state.json');
  const broken = '{"schemaVersion":1,"points":120,"remind';  // cut off mid-write
  fs.writeFileSync(file, broken, 'utf8');
  const r = readJsonSafe(file);
  assert.equal(r.data, null);
  assert.equal(r.existed, true);
  assert.equal(r.corrupt, true);
  assert.ok(r.backupPath.startsWith(file + '.corrupt-'));
  assert.ok(r.backupPath.endsWith('.bak'));
  assert.equal(fs.readFileSync(r.backupPath, 'utf8'), broken); // nothing lost
  assert.equal(fs.readFileSync(file, 'utf8'), broken);         // original untouched
});

test('valid JSON that is not an object counts as corrupt', (t) => {
  const dir = tmpDir(t);
  for (const [name, text] of [['arr.json', '[1,2,3]'], ['num.json', '42'], ['null.json', 'null'],
    ['str.json', '"hello"'], ['empty.json', ''], ['bin.json', '\u0000\u0001\u0002']]) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text, 'utf8');
    const r = readJsonSafe(file);
    assert.equal(r.data, null, name);
    assert.equal(r.corrupt, true, name);
    assert.equal(r.existed, true, name);
    assert.equal(fs.readFileSync(r.backupPath, 'utf8'), text, name);
  }
});

test('a folder where the file should be is reported, not thrown', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'state.json');
  fs.mkdirSync(file);
  const r = readJsonSafe(file);
  assert.deepEqual([r.data, r.existed, r.corrupt], [null, true, true]);
});

test('a corrupt state file is replaced by defaults and the app keeps working', (t) => {
  const dir = tmpDir(t);
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, 'this was once a state file', 'utf8');
  const now = new Date(2026, 5, 10, 9, 0).getTime();

  const loaded = readJsonSafe(file);
  assert.equal(loaded.corrupt, true);
  const s = new Scheduler({ reminders: defaultReminders(), state: loaded.data, now });
  assert.equal(s.tick({ now: now + 20 * 60000 }).show.reminderId, 'eyes');
  s.answer('yes', { now: now + 20 * 60000 });
  s.visitEnded({ now: now + 20 * 60000 });

  writeJsonAtomic(file, s.getState());
  const again = readJsonSafe(file);
  assert.equal(again.corrupt, false);
  assert.equal(again.data.schemaVersion, SCHEMA_VERSION);
  assert.equal(again.data.points, 10);
  assert.ok(fs.existsSync(loaded.backupPath)); // the damaged copy is still there
});

test('scheduler state survives a real save and load', (t) => {
  const file = path.join(tmpDir(t), 'data', 'state.json');
  const now = new Date(2026, 5, 10, 9, 0).getTime();
  const s1 = new Scheduler({ reminders: defaultReminders(), state: null, now });
  s1.triggerNow('water', { now });
  s1.answer('no', { now });
  s1.visitEnded({ now });
  s1.tick({ now: now + 5000 });
  writeJsonAtomic(file, s1.getState());
  const s2 = new Scheduler({ reminders: defaultReminders(), state: readJsonSafe(file).data, now: now + 10000 });
  assert.deepEqual(s2.getState(), s1.getState());
  assert.equal(s2.getState().reminders.water.refusals, 1);
});
