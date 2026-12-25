import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.TZ = 'Asia/Kolkata';
const { sanitizePrayer, windowsFor, planFor, isDue, duePrayer, prayerReady, pickHadith, hadithCard, jumuahRejected, prayerDay, prayerCard, CITIES, METHODS } = await import('../src/shared/prayer.js');
const { PrayerDesk } = await import('../src/main/prayer.js');

const ist = (d, h, m) => Date.UTC(2026, 11, d, h, m) - 330 * 60000;
const hm = (t) => new Date(t + 330 * 60000).toISOString().slice(11, 16);
const day = new Date(ist(25, 12, 0));                                    // a Friday
const delhi = { name: 'Delhi', lat: 28.6139, lon: 77.209 };
const cfg = (x = {}) => sanitizePrayer({ enabled: true, city: delhi, ...x });
const win = (p, name, d = day) => windowsFor(p, d).find((w) => w.name === name);
const hadith = JSON.parse(fs.readFileSync(new URL('../assets/prayer/hadith.json', import.meta.url), 'utf8'));

test('prayer: off by default, and off until a place or a time is set', () => {
  assert.equal(sanitizePrayer(null).enabled, false);
  assert.equal(sanitizePrayer(null).method, 'Karachi');
  assert.equal(sanitizePrayer(null).madhab, 'Hanafi');
  const none = sanitizePrayer({ enabled: true });
  assert.equal(prayerReady(none), false);
  for (let h = 0; h < 24; h++) assert.equal(duePrayer(none, ist(25, h, 0)), null);
  assert.equal(duePrayer(sanitizePrayer({ city: delhi }), ist(25, 6, 0)), null);
});

test('prayer: the windows of a day in Delhi', () => {
  const got = Object.fromEntries(windowsFor(cfg({ jumuah: true }), day).map((w) => [w.name, [w.start, w.lastReminderAt, w.end].map(hm).join(' ')]));
  assert.deepEqual(got, { fajr: '05:48 07:02 07:12', jumuah: '12:23 15:03 15:55', asr: '15:55 17:01 17:31', maghrib: '17:31 18:22 18:56', isha: '18:56 23:30 05:48' });
});

test('prayer: nothing is due outside a window or after its last moment', () => {
  const p = cfg();
  assert.equal(duePrayer(p, ist(25, 5, 47)), null);
  assert.equal(duePrayer(p, ist(25, 5, 48)).name, 'fajr');
  assert.equal(duePrayer(p, ist(25, 7, 3)), null);
  assert.equal(duePrayer(p, ist(25, 9, 0)), null);
  assert.equal(duePrayer(p, ist(25, 17, 2)), null);
  assert.equal(duePrayer(p, ist(26, 0, 30)), null);
  for (let m = 0; m < 1440; m++) {
    const now = ist(25, 0, m); const due = duePrayer(p, now);
    if (due) assert.ok(windowsFor(p, day).some((w) => w.name === due.name && now >= w.start && now < w.end));
  }
});

test('prayer: each prayer comes once, later waits, and one switched off never comes', () => {
  const p = cfg(); const now = ist(25, 16, 0); const { key } = duePrayer(p, now);
  assert.equal(duePrayer(p, now, { done: [key] }), null);
  assert.equal(duePrayer(p, now, { later: { key, at: now + 1 } }), null);
  assert.equal(duePrayer(p, now + 1, { later: { key, at: now + 1 } }).key, key);
  assert.equal(duePrayer(cfg({ prayers: { asr: { on: false } } }), now), null);
  assert.equal(duePrayer(cfg({ pausedUntil: now + 1 }), now), null);
});

test("prayer: Jumu'ah takes the place of Friday's Dhuhr and is never announced after its time", () => {
  const p = cfg({ jumuah: true, jumuahTime: '13:15' });
  const plan = planFor(p, win(p, 'jumuah'), day);
  assert.equal(hm(plan.at), '12:30');
  assert.ok(isDue(plan, ist(25, 13, 15)));
  assert.ok(!isDue(plan, ist(25, 13, 16)));
  assert.equal(win(p, 'dhuhr'), undefined);
  assert.ok(win(p, 'dhuhr', new Date(ist(26, 12, 0))));
  assert.equal(jumuahRejected(p, ist(23, 9, 0)), false);
  assert.equal(jumuahRejected(cfg({ jumuah: true, jumuahTime: '18:00' }), ist(23, 9, 0)), true);
});

test('prayer: a mosque time leads the reminder, stays in the window, and is ignored outside it', () => {
  const at = (t, extra = {}) => { const p = cfg({ prayers: { asr: { mosqueTime: t } }, ...extra }); return hm(planFor(p, win(p, 'asr'), day).at); };
  assert.equal(at('16:30'), '16:15');
  assert.equal(at('16:00'), '15:55');
  assert.equal(at('19:00'), '15:55');
  assert.equal(prayerDay(cfg({ prayers: { asr: { mosqueTime: '19:00' } } }), +day).find((r) => r.prayer === 'asr').mosqueRejected, true);
  const night = cfg({ city: CITIES.find((c) => c.name === 'London'), prayers: { isha: { mosqueTime: '00:05' } } });
  for (const w of windowsFor(night, day)) { const plan = planFor(night, w, day); assert.ok(plan.at >= w.start && plan.deadline < w.end); }
});

test('prayer: an offset moves the start and never makes the window before it longer', () => {
  const p = cfg({ prayers: { asr: { offsetMin: 10 } } });
  assert.equal(win(p, 'asr').start - win(cfg(), 'asr').start, 600000);
  assert.equal(win(p, 'dhuhr').end, win(cfg(), 'dhuhr').end);
  assert.equal(win(p, 'dhuhr').lastReminderAt, win(cfg(), 'dhuhr').lastReminderAt);
});

test('prayer: typed times alone work, and nothing comes after the time', () => {
  const p = sanitizePrayer({ enabled: true, prayers: { asr: { mosqueTime: '16:30' } } });
  assert.equal(duePrayer(p, ist(25, 16, 14)), null);
  assert.equal(duePrayer(p, ist(25, 16, 15)).name, 'asr');
  assert.ok(duePrayer(p, ist(25, 16, 30)));
  assert.equal(duePrayer(p, ist(25, 16, 31)), null);
  assert.equal(prayerCard(duePrayer(p, ist(25, 16, 20)), ist(25, 16, 20)).title, 'Asr at 16:30');
});

test('prayer: every city and method all year: reminders stay inside their window', () => {
  for (const c of CITIES) for (const [method] of METHODS) for (const month of [0, 5, 9]) {
    const d = new Date(2026, month, 21, 12); const p = cfg({ city: c, method });
    for (const w of windowsFor(p, d)) { const plan = planFor(p, w, d); assert.ok(plan.at >= w.start && plan.deadline >= plan.at && plan.deadline < w.end, `${c.name} ${method} ${w.name}`); }
  }
  assert.doesNotThrow(() => windowsFor(cfg({ city: { name: 'x', lat: 89, lon: 0 } }), new Date(2026, 5, 21, 12)));
});

test('prayer: damaged settings are repaired', () => {
  const p = sanitizePrayer({ enabled: 1, city: { lat: 200, lon: 0 }, method: 'nope', prayers: { asr: { offsetMin: 900, mosqueTime: '25:00' } }, leadMin: 'x' });
  assert.equal(p.city, null); assert.equal(p.method, 'Karachi'); assert.equal(p.enabled, false);
  assert.equal(p.prayers.asr.offsetMin, 30); assert.equal(p.prayers.asr.mosqueTime, null); assert.equal(p.leadMin, 15);
});

test('hadith: all are in both collections and are shown word for word with their source', () => {
  assert.equal(hadith.length, 15);
  for (const e of hadith) {
    const names = e.all_numbers.map((n) => n.collection);
    assert.ok(names.includes('Sahih al-Bukhari') && names.includes('Sahih Muslim'), e.id);
    const c = hadithCard(e);
    assert.equal(c.arabic, e.arabic); assert.equal(c.english, e.english);
    assert.match(c.reference, /Sahih al-Bukhari \d+, Sahih Muslim \d+/); assert.match(c.credit, /HadeethEnc\.com/);
  }
});

test('hadith: random, none twice until all were shown, and only those meant for reminders', () => {
  const list = [...hadith, { ...hadith[0], id: 'hidden', show_as_reminder: false }];
  let shown = []; let last = null;
  for (let round = 0; round < 3; round++) {
    const seen = new Set();
    for (let i = 0; i < hadith.length; i++) {
      const r = pickHadith(list, shown); shown = r.shown;
      assert.notEqual(r.entry.id, 'hidden'); assert.notEqual(r.entry.id, last);
      last = r.entry.id; seen.add(last);
    }
    assert.equal(seen.size, hadith.length);
  }
});

test('prayer desk: remembers answers across a restart, and later never passes the last moment', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-prayer-'));
  try {
    const p = cfg(); const a = new PrayerDesk(dir); a.load();
    const now = ist(25, 16, 0); const plan = a.due(p, now);
    a.answer(plan, 'later', now);
    assert.equal(a.due(p, now + 60000), null);
    assert.ok(a.due(p, now + 15 * 60000));
    a.answer(plan, 'going', now);
    assert.equal(a.holdUntil, now + 15 * 60000);
    const h = a.nextHadith(); assert.ok(h.arabic);
    const b = new PrayerDesk(dir); b.load();
    assert.equal(b.due(p, now + 20 * 60000), null);
    assert.deepEqual(b.log.shownHadith, [h.id]);
    const late = ist(25, 18, 15); const m = b.due(p, late); b.answer(m, 'later', late);
    assert.equal(b.log.later, null); assert.ok(b.log.done.includes(m.key));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
