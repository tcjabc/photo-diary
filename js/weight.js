// Weight data: parsing, validation, formatting, IndexedDB access and the
// 7-day trend maths. No DOM; js/weight-sheet.js and the Home Weight widget
// (js/dashboard.js) own the UI.
//
// Record: { id, takenAt (epoch ms), kg (20-400, at most 1 decimal) }, store
// `weighIns` (index takenAt, DB version 3). The store existed unused since
// version 1 with a `date` index; that index stays and is never used.
//
// Every successful save or delete dispatches WEIGHT_CHANGED on window
// (detail { action: 'save'|'delete'|'import', id }).
//
// Trend rules (the headline is never a single reading):
// - Each local calendar day counts as ONE value: its last reading (latest
//   takenAt), so a morning/evening pair doesn't weigh a day twice.
// - The rolling average for a day is the mean of the daily values in the
//   7 calendar days ending on that day; it needs at least 2 values,
//   otherwise it is null.
// - Headline = the average for today; change = that minus the average for
//   the day 7 days earlier (null when either is null).
// - Days are 'YYYY-MM-DD' keys from js/time.js (calendar maths, DST-safe).
import { STORES, get, put, remove, getAllByIndex, getPageByIndex } from './db.js';
import { dateKey, addDays, dayRange } from './time.js';

export const WEIGHT_CHANGED = 'weight-changed';

export function notifyWeightChanged(detail) {
  window.dispatchEvent(new CustomEvent(WEIGHT_CHANGED, { detail }));
}

export const KG_MIN = 20;
export const KG_MAX = 400;

export const AVERAGE_DAYS = 7;     // rolling window, calendar days
export const MIN_DAYS = 2;         // daily values needed for an average
export const SPARK_DAYS = 28;      // sparkline: rolling averages of the last 28 days

// --- Values -------------------------------------------------------------------------

function hasOneDecimal(kg) {
  return Math.abs(kg * 10 - Math.round(kg * 10)) < 1e-9;
}

export function isValidKg(kg) {
  return typeof kg === 'number' && Number.isFinite(kg) && kg >= KG_MIN && kg <= KG_MAX && hasOneDecimal(kg);
}

// Restore check (and a guard on save).
export function isValidWeighInRecord(r) {
  return r !== null && typeof r === 'object' && !Array.isArray(r)
    && typeof r.id === 'string' && r.id !== ''
    && Number.isFinite(r.takenAt)
    && isValidKg(r.kg);
}

// Text from the weight field -> { value } (null when blank) or { error }.
// Accepts a comma as the decimal separator ("72,4").
export function parseKg(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return { value: null };
  // A trailing separator ("72.", mid-typing) reads as a whole number.
  const match = /^(\d{1,3})(?:[.,](\d*))?$/.exec(trimmed);
  if (!match) return { error: 'Enter the weight as a number, like 72.4.' };
  if (match[2] && match[2].length > 1) return { error: 'Use at most one decimal, like 72.4.' };
  const kg = Number(`${match[1]}.${match[2] || '0'}`);
  if (kg < KG_MIN || kg > KG_MAX) return { error: `Enter a weight from ${KG_MIN} to ${KG_MAX} kg.` };
  return { value: Math.round(kg * 10) / 10 };
}

// "72.4 kg" (always one decimal, a point on every device, like the fixed
// time and ml formats).
export function formatKg(kg) {
  return `${kg.toFixed(1)} kg`;
}

// "−0.4 kg", "+0.3 kg" or null for "no change" (rounds to 0.0).
export function formatKgChange(change) {
  const tenths = Math.round(Math.abs(change) * 10); // half away from zero
  if (tenths === 0) return null;
  return `${change < 0 ? '−' : '+'}${(tenths / 10).toFixed(1)} kg`;
}

// --- Trend maths (pure) -------------------------------------------------------------

// Map dayKey -> { kg, at } with each day's last reading.
function dailyMap(weighIns) {
  const days = new Map();
  for (const w of weighIns) {
    if (!w || !Number.isFinite(w.takenAt) || !Number.isFinite(w.kg)) continue;
    const key = dateKey(w.takenAt);
    const current = days.get(key);
    if (!current || w.takenAt >= current.at) days.set(key, { kg: w.kg, at: w.takenAt });
  }
  return days;
}

// [{ day, kg }] oldest first: one value per local day (its last reading).
export function dailyValues(weighIns) {
  return [...dailyMap(weighIns)]
    .map(([day, { kg }]) => ({ day, kg }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

// Mean of the daily values in the AVERAGE_DAYS calendar days ending on
// `day` (inclusive), or null with fewer than MIN_DAYS values.
// `daily` is a Map dayKey -> kg (or { kg }), or an array from dailyValues().
export function rollingAverage(daily, day) {
  const map = daily instanceof Map ? daily : new Map(daily.map((d) => [d.day, d.kg]));
  let sum = 0;
  let n = 0;
  for (let i = 0; i < AVERAGE_DAYS; i += 1) {
    const value = map.get(addDays(day, -i));
    if (value === undefined) continue;
    sum += typeof value === 'number' ? value : value.kg;
    n += 1;
  }
  return n >= MIN_DAYS ? sum / n : null;
}

// Everything the Weight widget shows, from the weigh-ins of (at least) the
// last SPARK_DAYS + AVERAGE_DAYS days:
//   average   7-day average ending today, or null
//   previous  7-day average ending 7 days ago, or null
//   change    average - previous, or null
//   latest    the latest reading { kg, takenAt } (secondary text only)
//   points    [{ day, kg }] rolling averages of the last SPARK_DAYS days
//             that have one (oldest first), for the sparkline
export function weightTrend(weighIns, now = Date.now()) {
  const days = dailyMap(weighIns);
  const today = dateKey(now);
  const average = rollingAverage(days, today);
  const previous = rollingAverage(days, addDays(today, -AVERAGE_DAYS));
  let latest = null;
  for (const w of weighIns) {
    if (w && Number.isFinite(w.takenAt) && (!latest || w.takenAt > latest.takenAt)) latest = w;
  }
  const points = [];
  for (let i = SPARK_DAYS - 1; i >= 0; i -= 1) {
    const day = addDays(today, -i);
    const kg = rollingAverage(days, day);
    if (kg !== null) points.push({ day, kg, index: SPARK_DAYS - 1 - i });
  }
  return {
    average,
    previous,
    change: average !== null && previous !== null ? average - previous : null,
    latest: latest ? { kg: latest.kg, takenAt: latest.takenAt } : null,
    points,
  };
}

// [startMs, endMs) covering every reading weightTrend(…, now) can use.
export function trendRange(now = Date.now()) {
  const today = dateKey(now);
  const [start] = dayRange(addDays(today, -(SPARK_DAYS + AVERAGE_DAYS)));
  const [, end] = dayRange(today);
  return [start, end];
}

// --- Data ---------------------------------------------------------------------------

export function getWeighIn(id) {
  return get(STORES.weighIns, id);
}

export async function saveWeighIn(record) {
  if (!isValidWeighInRecord(record)) throw new Error('Invalid weigh-in');
  await put(STORES.weighIns, record);
  notifyWeightChanged({ action: 'save', id: record.id });
}

export async function deleteWeighIn(id) {
  await remove(STORES.weighIns, id);
  notifyWeightChanged({ action: 'delete', id });
}

// Records with startMs <= takenAt < endMs, oldest first.
export function listWeighInsInRange(startMs, endMs) {
  return getAllByIndex(STORES.weighIns, 'takenAt', IDBKeyRange.bound(startMs, endMs, false, true));
}

// The latest weigh-in overall, or null.
export async function latestWeighIn() {
  const [record] = await getPageByIndex(STORES.weighIns, 'takenAt', { direction: 'prev', limit: 1 });
  return record ?? null;
}

// takenAt of the latest record with takenAt < ms, or null (list paging).
export async function latestWeighInBefore(ms) {
  const [record] = await getPageByIndex(STORES.weighIns, 'takenAt', {
    range: IDBKeyRange.upperBound(ms, true),
    direction: 'prev',
    limit: 1,
  });
  return record ? record.takenAt : null;
}
