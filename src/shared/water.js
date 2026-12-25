// How much water a day, and how it is spread. Pure: no clock, no Electron.
//
// The goal counts drinks only and is for healthy adults. It depends on optional details (weight, sex, activity,
// heat, pregnancy, breastfeeding), never on BMI or height: no guideline sets water needs by BMI. Without any
// details it is 2000 ml, eight glasses. Someone with a fluid limit gets no computed goal at all.

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const DEFAULT_GOAL_ML = 2000;
export const WATER_LIMITS = { weightKg: [30, 250], exerciseMin: [0, 300], glassMl: [50, 1000], ownGoalMl: [200, 5000] };
/** From this much within an hour the app says to slow down. */
export const FAST_ML = 750;
export const SLOW_DOWN = 'Slow down. Sip over the next hour.';
export const LIMIT_TEXT = "Follow your doctor's fluid limit.";
export const DOCTOR_NOTE = 'Ask your doctor before using a water goal if you have kidney disease or are on dialysis, heart failure, liver disease, low blood sodium, a fluid limit, or take water pills or other medicines that affect fluids.';

export function defaultWater() {
  return {
    weightKg: null, sex: 'unset', exerciseMin: 0, hotClimate: false, pregnant: false, breastfeeding: false,
    restricted: false,            // kidney, heart or another fluid limit: no computed goal
    ownGoalMl: null,              // the limit from the doctor, only used when restricted
    glassMl: 250, start: '08:00', end: '21:00',
    spread: true                  // the reminder interval follows the goal
  };
}

export function sanitizeWater(raw) {
  const d = defaultWater();
  const w = raw && typeof raw === 'object' ? raw : {};
  const optional = (key) => {
    const v = w[key]; const [lo, hi] = WATER_LIMITS[key];
    return v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Math.round(Number(v)) : null;
  };
  const sex = ['female', 'male'].includes(w.sex) ? w.sex : 'unset';
  const out = {
    weightKg: optional('weightKg'), sex,
    exerciseMin: optional('exerciseMin') || 0,
    hotClimate: w.hotClimate === true, pregnant: sex !== 'male' && w.pregnant === true, breastfeeding: sex !== 'male' && w.breastfeeding === true,
    restricted: w.restricted === true, ownGoalMl: optional('ownGoalMl'),
    glassMl: optional('glassMl') || d.glassMl,
    start: HM.test(w.start) ? w.start : d.start, end: HM.test(w.end) ? w.end : d.end,
    spread: typeof w.spread === 'boolean' ? w.spread : d.spread
  };
  if (minutes(out.end) - minutes(out.start) < 60) { out.start = d.start; out.end = d.end; }
  return out;
}

/** Millilitres of drinks a day, or null when a doctor's limit applies and none was entered. */
export function waterGoal(w) {
  if (w.restricted) return w.ownGoalMl || null;
  const i = w.sex === 'female' ? 0 : w.sex === 'male' ? 1 : 2;
  const base = w.weightKg ? clamp(30 * w.weightKg, [1600, 2000, 1800][i], [2500, 3000, 2750][i]) : [1800, 2200, 2000][i];
  const extra = Math.min(1000, (350 * w.exerciseMin) / 30) + (w.hotClimate ? 500 : 0) + (w.pregnant ? 300 : 0) + (w.breastfeeding ? 700 : 0);
  return Math.round(clamp(base + extra, 1500, 3500) / 250) * 250;
}

export const glassesFor = (w) => { const g = waterGoal(w); return g ? Math.max(1, Math.ceil(g / w.glassMl - 0.01)) : null; };

/** Minutes between glasses so that the goal fits the waking day; never closer than 45 minutes. */
export function waterInterval(w) {
  const n = glassesFor(w) || Math.round(DEFAULT_GOAL_ML / 250);
  return clamp(Math.round((minutes(w.end) - minutes(w.start)) / n / 5) * 5, 45, 240);
}

/** When water may be asked about: inside the window of the day. */
export function inWaterWindow(w, now) {
  const d = new Date(now); const m = d.getHours() * 60 + d.getMinutes();
  return m >= minutes(w.start) && m < minutes(w.end);
}
/** The next start of that window after `now`. */
export function nextWaterStart(w, now) {
  const d = new Date(now); const m = minutes(w.start);
  const at = (off) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + off, Math.floor(m / 60), m % 60).getTime();
  return at(0) > now ? at(0) : at(1);
}

// ---- today's log: { day, entries: [{ at, ml }] } ------------------------------------------------------

export function sanitizeWaterLog(raw) {
  const w = raw && typeof raw === 'object' ? raw : {};
  if (typeof w.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(w.day)) return { day: null, entries: [] };
  const entries = (Array.isArray(w.entries) ? w.entries : [])
    .filter((e) => e && Number.isFinite(e.at) && Number.isFinite(e.ml) && e.ml > 0 && e.ml <= 5000)
    .slice(-60).map((e) => ({ at: e.at, ml: Math.round(e.ml) }));
  return { day: w.day, entries };
}

/** Where the day stands. `today` is the local day key of `now`. */
export function waterStatus(w, log, today, now) {
  const entries = log.day === today ? log.entries : [];
  const ml = entries.reduce((sum, e) => sum + e.ml, 0);
  const goalMl = waterGoal(w);
  return {
    ml, glasses: entries.length, goalMl, goalGlasses: glassesFor(w), glassMl: w.glassMl,
    reached: goalMl != null && ml >= goalMl, restricted: w.restricted,
    fast: entries.filter((e) => now - e.at < 3600000 && e.at <= now + 60000).reduce((sum, e) => sum + e.ml, 0) >= FAST_ML
  };
}

/** "3 of 8 glasses today", or millilitres when the glasses logged were of different sizes. */
export function waterText(s) {
  if (!s) return '';
  if (!s.goalMl) return `${s.glasses} ${s.glasses === 1 ? 'glass' : 'glasses'} today`;
  if (s.ml === s.glasses * s.glassMl) return `${s.glasses} of ${s.goalGlasses} glasses today`;
  return `${s.ml} of ${s.goalMl} ml today`;
}
