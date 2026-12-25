// What the prayer reminder has to remember: which prayers were dealt with (two days at most), a "later", the hadiths
// already shown. No history is kept. It lives in its own small file and never touches points, streaks or levels.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonSafe, writeJsonAtomic } from '../shared/jsonfile.js';
import { duePrayer, pickHadith, hadithCard, HOLD_MIN, SNOOZE_MIN } from '../shared/prayer.js';

const HADITH_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'prayer', 'hadith.json');
const MIN = 60000;
const KEEP = 12;                       // two days of prayers

export class PrayerDesk {
  constructor(userDir) {
    this.file = path.join(userDir, 'prayer.json');
    this.log = { done: [], later: null, shownHadith: [] };
    this.holdUntil = 0;                // other reminders wait until then
    this.quietUntil = 0;               // while its settings are being changed
    this.hadith = null;
  }

  load() {
    const { data } = readJsonSafe(this.file);
    const d = data && typeof data === 'object' ? data : {};
    const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    const l = d.later;
    this.log = {
      done: strings(d.done).slice(-KEEP),
      later: l && typeof l.key === 'string' && Number.isFinite(l.at) ? { key: l.key, at: l.at } : null,
      shownHadith: strings(d.shownHadith)
    };
  }

  save() {
    try { writeJsonAtomic(this.file, this.log); } catch (err) { console.error('[prayer] could not save', err); }
  }

  due(settings, now) {
    if (now < this.quietUntil) return null;
    try { return duePrayer(settings, now, this.log); } catch (err) { console.error('[prayer]', err); return null; }
  }

  nextHadith() {
    try {
      if (!this.hadith) this.hadith = JSON.parse(fs.readFileSync(HADITH_FILE, 'utf8'));
      const { entry, shown } = pickHadith(this.hadith, this.log.shownHadith);
      this.log.shownHadith = shown;
      this.save();
      return entry ? hadithCard(entry) : null;
    } catch (err) { console.error('[prayer] hadith', err); return null; }
  }

  /** later: once more in a while if that is still in time; anything else closes this prayer. */
  answer(plan, kind, now) {
    const at = now + SNOOZE_MIN * MIN;
    if (kind === 'later' && at <= plan.deadline) this.log.later = { key: plan.key, at };
    else { this.log.done = [...this.log.done.filter((k) => k !== plan.key), plan.key].slice(-KEEP); this.log.later = null; }
    if (kind === 'going') this.holdUntil = now + HOLD_MIN * MIN;
    this.save();
  }
}
