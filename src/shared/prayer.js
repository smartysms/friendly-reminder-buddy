// Prayer times and when one calm reminder may be shown. Pure: the caller passes the clock, and everything is
// calculated on this computer (adhan). Each prayer has a window; a reminder is only ever due inside it and a while
// before it closes, and one that was not shown in time is dropped without a word.
import * as adhan from 'adhan';

const MIN = 60000;
export const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const PRAYER_NAMES = { fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha', jumuah: "Jumu'ah" };
export const METHODS = [
  ['Karachi', 'University of Islamic Sciences, Karachi'], ['MuslimWorldLeague', 'Muslim World League'],
  ['UmmAlQura', 'Umm al-Qura, Makkah'], ['Egyptian', 'Egyptian General Authority'], ['NorthAmerica', 'North America (ISNA)'],
  ['MoonsightingCommittee', 'Moonsighting Committee'], ['Dubai', 'Dubai'], ['Kuwait', 'Kuwait'], ['Qatar', 'Qatar'],
  ['Singapore', 'Singapore'], ['Tehran', 'Tehran'], ['Turkey', 'Turkey']
];
export const OFFSET_LIMIT = 30;
export const SNOOZE_MIN = 15;              // "Remind me later"
export const HOLD_MIN = 15;                // other reminders wait this long after "Going to pray"

/** The last reminder comes this many minutes before the time it must not pass. */
const STOP_BEFORE = { fajr: 10, dhuhr: 10, asr: 30, maghrib: 5, isha: 10 };
const RED_TWILIGHT_ANGLE = 12;

// Approximate city centres. Other places are entered as coordinates.
export const CITIES = [
  ['India', [['Ahmedabad', 23.03, 72.58], ['Aligarh', 27.88, 78.08], ['Bengaluru', 12.97, 77.59], ['Bhopal', 23.26, 77.41], ['Chennai', 13.08, 80.27], ['Delhi', 28.6139, 77.209], ['Hyderabad (India)', 17.39, 78.49], ['Jaipur', 26.91, 75.79], ['Kochi', 9.93, 76.27], ['Kolkata', 22.57, 88.36], ['Kozhikode', 11.26, 75.78], ['Lucknow', 26.85, 80.95], ['Mumbai', 19.08, 72.88], ['Nagpur', 21.15, 79.09], ['Patna', 25.59, 85.14], ['Pune', 18.52, 73.86], ['Srinagar', 34.08, 74.80], ['Surat', 21.17, 72.83]]],
  ['Pakistan', [['Faisalabad', 31.42, 73.08], ['Hyderabad (Pakistan)', 25.40, 68.36], ['Islamabad', 33.68, 73.05], ['Karachi', 24.86, 67.00], ['Lahore', 31.55, 74.34], ['Multan', 30.16, 71.52], ['Peshawar', 34.01, 71.58], ['Quetta', 30.18, 67.00], ['Rawalpindi', 33.57, 73.02]]],
  ['South and Southeast Asia', [['Chittagong', 22.36, 91.78], ['Colombo', 6.93, 79.85], ['Dhaka', 23.81, 90.41], ['Jakarta', -6.21, 106.85], ['Kabul', 34.56, 69.21], ['Kathmandu', 27.72, 85.32], ['Kuala Lumpur', 3.14, 101.69], ['Male', 4.18, 73.51], ['Singapore', 1.35, 103.82], ['Sylhet', 24.89, 91.87]]],
  ['Middle East', [['Abu Dhabi', 24.45, 54.38], ['Amman', 31.95, 35.93], ['Baghdad', 33.31, 44.36], ['Doha', 25.29, 51.53], ['Dubai', 25.20, 55.27], ['Istanbul', 41.01, 28.98], ['Jeddah', 21.49, 39.19], ['Jerusalem', 31.78, 35.22], ['Kuwait City', 29.38, 47.99], ['Madinah', 24.47, 39.61], ['Makkah', 21.42, 39.83], ['Manama', 26.23, 50.59], ['Muscat', 23.59, 58.41], ['Riyadh', 24.71, 46.68], ['Tehran', 35.69, 51.39]]],
  ['Africa', [['Cairo', 30.04, 31.24], ['Cape Town', -33.92, 18.42], ['Casablanca', 33.57, -7.59], ['Johannesburg', -26.20, 28.05], ['Khartoum', 15.50, 32.56], ['Lagos', 6.52, 3.38], ['Nairobi', -1.29, 36.82], ['Tunis', 36.81, 10.18]]],
  ['Europe', [['Amsterdam', 52.37, 4.90], ['Berlin', 52.52, 13.41], ['Birmingham', 52.49, -1.89], ['Bradford', 53.80, -1.76], ['Brussels', 50.85, 4.35], ['London', 51.51, -0.13], ['Manchester', 53.48, -2.24], ['Paris', 48.86, 2.35], ['Sarajevo', 43.86, 18.41], ['Stockholm', 59.33, 18.07]]],
  ['Americas and Oceania', [['Chicago', 41.88, -87.63], ['Dallas', 32.78, -96.80], ['Houston', 29.76, -95.37], ['Los Angeles', 34.05, -118.24], ['Melbourne', -37.81, 144.96], ['New York', 40.71, -74.01], ['Sydney', -33.87, 151.21], ['Toronto', 43.65, -79.38]]]
].flatMap(([group, list]) => list.map(([name, lat, lon]) => ({ name, lat, lon, group })));

// ---- settings -------------------------------------------------------------------------------

export function defaultPrayer() {
  return {
    enabled: false,
    city: null,                               // { name, lat, lon }
    method: 'Karachi', madhab: 'Hanafi',
    prayers: Object.fromEntries(PRAYERS.map((k) => [k, { on: true, offsetMin: 0, mosqueTime: null }])),
    jumuah: false, jumuahTime: null,
    leadMin: 15, jumuahLeadMin: 45,
    showHadith: true, chime: true, style: 'character',
    pausedUntil: null
  };
}

const obj = (v) => (v && typeof v === 'object' ? v : {});
const whole = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
/** "5:07" or "05:07" to "05:07"; anything else is null. */
export function parseClock(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

export function sanitizePrayer(raw) {
  const s = obj(raw); const d = defaultPrayer(); const c = obj(s.city);
  const place = typeof c.lat === 'number' && typeof c.lon === 'number' && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180;
  return {
    enabled: bool(s.enabled, false),
    city: place ? { name: String(c.name || 'My location').slice(0, 60), lat: c.lat, lon: c.lon } : null,
    method: METHODS.some(([id]) => id === s.method) ? s.method : d.method,
    madhab: s.madhab === 'Shafi' ? 'Shafi' : 'Hanafi',
    prayers: Object.fromEntries(PRAYERS.map((k) => {
      const p = obj(obj(s.prayers)[k]);
      return [k, { on: bool(p.on, true), offsetMin: whole(p.offsetMin, -OFFSET_LIMIT, OFFSET_LIMIT, 0), mosqueTime: parseClock(p.mosqueTime) }];
    })),
    jumuah: bool(s.jumuah, false), jumuahTime: parseClock(s.jumuahTime),
    leadMin: whole(s.leadMin, 0, 60, d.leadMin), jumuahLeadMin: whole(s.jumuahLeadMin, 0, 120, d.jumuahLeadMin),
    showHadith: bool(s.showHadith, true), chime: bool(s.chime, true), style: s.style === 'card' ? 'card' : 'character',
    pausedUntil: typeof s.pausedUntil === 'number' && Number.isFinite(s.pausedUntil) ? s.pausedUntil : null
  };
}

/** Something to go by: a place, or at least one time typed in. */
export function prayerReady(p) {
  return !!p.city || PRAYERS.some((k) => p.prayers[k].on && p.prayers[k].mosqueTime) || !!(p.jumuah && p.jumuahTime);
}

// ---- windows --------------------------------------------------------------------------------

const midday = (day, shift = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift, 12);
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clockText = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function params(p, coords, offsets, { madhab = p.madhab, ishaAngle = 0 } = {}) {
  const out = adhan.CalculationMethod[p.method]();
  out.madhab = adhan.Madhab[madhab];
  out.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  out.rounding = adhan.Rounding.Up;
  out.adjustments = { ...out.adjustments, ...offsets };
  if (ishaAngle) { out.ishaAngle = ishaAngle; out.ishaInterval = 0; }
  return out;
}

/** Per prayer: [start, end, the end that is safe for every school]. */
function rows(p, day, offsets) {
  const coords = new adhan.Coordinates(p.city.lat, p.city.lon);
  const times = (d, opts) => new adhan.PrayerTimes(coords, d, params(p, coords, offsets, opts));
  const t = times(day); const red = times(day, { ishaAngle: RED_TWILIGHT_ANGLE }); const shafi = times(day, { madhab: 'Shafi' });
  let middle = NaN;
  try { middle = +new adhan.SunnahTimes(t).middleOfTheNight; } catch { /* no night to speak of near the poles */ }
  return {
    fajr: [+t.fajr, +t.sunrise, +t.sunrise],
    dhuhr: [+t.dhuhr, +t.asr, +shafi.asr],
    asr: [+t.asr, +t.maghrib, +t.maghrib],
    maghrib: [+t.maghrib, +t.isha, Math.min(+red.isha, +t.isha)],
    isha: [+t.isha, +times(midday(day, 1)).fajr, middle]
  };
}

/** The windows of one day. A time that does not exist there (far north or south) is left out. */
export function windowsFor(p, day) {
  if (!p.city) return [];
  const offsets = Object.fromEntries(PRAYERS.map((k) => [k, p.prayers[k].offsetMin]));
  const plain = rows(p, day, {}); const tuned = rows(p, day, offsets);
  const out = [];
  for (const key of PRAYERS) {
    const start = tuned[key][0];
    const end = Math.min(plain[key][1], tuned[key][1]);              // an offset never makes a window longer
    let safe = Math.min(plain[key][2], tuned[key][2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    if (!Number.isFinite(safe)) safe = end;
    let last = safe - STOP_BEFORE[key] * MIN;
    if (last < start) last = Math.min(start + 10 * MIN, (start + end) / 2);   // very short window: right at its start
    out.push({ prayer: key, name: key === 'dhuhr' && p.jumuah && day.getDay() === 5 ? 'jumuah' : key, date: dateKey(day), start, end, lastReminderAt: last });
  }
  return out;
}

const clockOn = (day, hhmm, shift = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  return +new Date(day.getFullYear(), day.getMonth(), day.getDate() + shift, h, m);
};

/** The mosque's time as an instant inside the window, or null when it does not fit there. Isha may be after midnight. */
export function mosqueInstant(w, day, hhmm) {
  if (!hhmm) return null;
  for (const shift of w.prayer === 'isha' ? [0, 1] : [0]) {
    const at = clockOn(day, hhmm, shift);
    if (at >= w.start && at <= w.lastReminderAt) return at;
  }
  return null;
}

/** When to remind for one window: from `at`, never after `deadline`. */
export function planFor(p, w, day) {
  const friday = w.name === 'jumuah';
  const mosque = mosqueInstant(w, day, friday ? p.jumuahTime : p.prayers[w.prayer].mosqueTime);
  const base = { key: `${w.name}:${w.date}`, name: w.name, start: w.start, mosque };
  if (mosque == null) return { ...base, at: w.start, deadline: w.lastReminderAt };
  const at = Math.max(w.start - (friday ? 60 * MIN : 0), mosque - (friday ? p.jumuahLeadMin : p.leadMin) * MIN);
  return { ...base, at, deadline: friday ? mosque : w.lastReminderAt };
}

/** Only typed times, no place: the windows are unknown, so nothing is shown after the time itself. */
function manualPlans(p, day) {
  const friday = p.jumuah && day.getDay() === 5;
  return PRAYERS.flatMap((key) => {
    const name = key === 'dhuhr' && friday ? 'jumuah' : key;
    const time = name === 'jumuah' ? p.jumuahTime : p.prayers[key].mosqueTime;
    if (!time) return [];
    const mosque = clockOn(day, time);
    return [{ prayer: key, key: `${name}:${dateKey(day)}`, name, start: null, mosque, at: mosque - (name === 'jumuah' ? p.jumuahLeadMin : p.leadMin) * MIN, deadline: mosque }];
  });
}

export function plansFor(p, day) {
  const on = (key) => p.prayers[key].on;
  if (!p.city) return manualPlans(p, day).filter((x) => on(x.prayer));
  return windowsFor(p, day).filter((w) => on(w.prayer)).map((w) => planFor(p, w, day));
}

export const isDue = (plan, now) => now >= plan.at && now <= plan.deadline;

/**
 * The prayer to remind about at this moment, or null. Yesterday and tomorrow are looked at too: Isha runs past midnight.
 * @param {{ done?: string[], later?: { key: string, at: number } | null }} log prayers already dealt with
 */
export function duePrayer(p, now, log = {}) {
  if (!p.enabled || !prayerReady(p) || (p.pausedUntil && now < p.pausedUntil)) return null;
  const done = log.done || []; const later = log.later;
  let best = null;
  for (const shift of [-1, 0, 1]) {
    for (const plan of plansFor(p, midday(new Date(now), shift))) {
      if (!isDue(plan, now) || done.includes(plan.key)) continue;
      if (later && later.key === plan.key && now < later.at) continue;
      if (!best || plan.at > best.at) best = plan;
    }
  }
  return best;
}

/** What the settings page shows for a day. */
export function prayerDay(p, now) {
  const day = midday(new Date(now));
  const windows = windowsFor(p, day);
  return PRAYERS.map((prayer) => {
    const w = windows.find((x) => x.prayer === prayer);
    const time = p.prayers[prayer].mosqueTime;
    return { prayer, start: w ? w.start : null, missing: !!p.city && !w, mosqueRejected: !!(w && w.name !== 'jumuah' && time && mosqueInstant(w, day, time) == null) };
  });
}

/** Friday's own time is checked against the coming Friday. */
export function jumuahRejected(p, now) {
  if (!p.city || !p.jumuah || !p.jumuahTime) return false;
  const today = new Date(now); const day = midday(today, (5 - today.getDay() + 7) % 7);
  const w = windowsFor(p, day).find((x) => x.name === 'jumuah');
  return !!w && mosqueInstant(w, day, p.jumuahTime) == null;
}

// ---- words on the card and the hadith ---------------------------------------------------------

export function prayerCard(plan, now) {
  const name = PRAYER_NAMES[plan.name];
  if (plan.mosque != null && now <= plan.mosque) return { title: `${name} at ${clockText(plan.mosque)}`, sub: plan.start == null ? 'The time you set' : 'At your mosque' };
  return { title: `Time for ${name}`, sub: plan.start == null ? '' : clockText(plan.start) };
}

/** Random, and none comes twice until every one was shown. Returns the entry and the new list of shown ids. */
export function pickHadith(list, shown = [], rand = Math.random) {
  const pool = list.filter((e) => e.show_as_reminder === true);
  if (!pool.length) return { entry: null, shown: [] };
  let seen = shown.filter((id) => pool.some((e) => e.id === id));
  let left = pool.filter((e) => !seen.includes(e.id));
  if (!left.length) {
    const last = seen[seen.length - 1];
    seen = [];
    left = pool.length > 1 ? pool.filter((e) => e.id !== last) : pool;     // a new round does not open with the one just seen
  }
  const entry = left[Math.min(left.length - 1, Math.floor(rand() * left.length))];
  return { entry, shown: [...seen, entry.id] };
}

/** The source text is passed on exactly as it is stored. */
export function hadithCard(e) {
  return { id: e.id, arabic: e.arabic, english: e.english, reference: e.all_numbers.map((n) => `${n.collection} ${n.number}`).join(', '), credit: 'Source: HadeethEnc.com', url: e.url };
}
