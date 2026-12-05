// Water data: validation, totals, bottle sizes, the daily goal and
// IndexedDB access. No DOM; js/water-sheet.js, js/water-settings.js and the
// Home water widget (js/dashboard.js) own the UI.
//
// Record: { id, takenAt (epoch ms), ml (integer 1-5000) }, store `water`
// (DB version 2, index takenAt).
//
// Every successful save or delete dispatches WATER_CHANGED on window
// (detail { action: 'save'|'delete'|'import', id }).
//
// Settings: waterBottles (1-8 of { name, ml 50-5000 }, the quick-add sizes)
// and waterGoalMl (integer, 0 = no goal). getBottles()/getWaterGoal() never
// return an invalid value: a broken setting falls back to the default.
import { STORES, get, put, remove, getAllByIndex, getPageByIndex } from './db.js';
import { getSetting, DEFAULTS } from './settings.js';

export const WATER_CHANGED = 'water-changed';

export function notifyWaterChanged(detail) {
  window.dispatchEvent(new CustomEvent(WATER_CHANGED, { detail }));
}

export const ML_MIN = 1;
export const ML_MAX = 5000;

export const BOTTLE_ML_MIN = 50;
export const BOTTLE_ML_MAX = 5000;
export const BOTTLES_MAX = 8;
export const BOTTLE_NAME_MAX = 20;

export const GOAL_MAX = 10000;

export function isValidMl(ml) {
  return Number.isInteger(ml) && ml >= ML_MIN && ml <= ML_MAX;
}

// Restore check (and a guard on save).
export function isValidWaterRecord(r) {
  return r !== null && typeof r === 'object' && !Array.isArray(r)
    && typeof r.id === 'string' && r.id !== ''
    && Number.isFinite(r.takenAt)
    && isValidMl(r.ml);
}

// "1,250 ml". Fixed comma grouping on every device, like the fixed 24-hour
// time format (js/time.js).
const mlFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatMl(ml) {
  return `${mlFormat.format(ml)} ml`;
}

// "1,250" (no unit), for "1,250 / 2,000 ml".
export function formatMlNumber(ml) {
  return mlFormat.format(ml);
}

// --- Settings -----------------------------------------------------------------------

export function isValidBottle(b) {
  return b !== null && typeof b === 'object'
    && typeof b.name === 'string' && b.name.trim().length <= BOTTLE_NAME_MAX
    && Number.isInteger(b.ml) && b.ml >= BOTTLE_ML_MIN && b.ml <= BOTTLE_ML_MAX;
}

export function isValidBottleList(list) {
  return Array.isArray(list) && list.length >= 1 && list.length <= BOTTLES_MAX && list.every(isValidBottle);
}

// The quick-add sizes as fresh { name (trimmed), ml } objects.
export function getBottles() {
  const stored = getSetting('waterBottles');
  const list = isValidBottleList(stored) ? stored : DEFAULTS.waterBottles;
  return list.map((b) => ({ name: b.name.trim(), ml: b.ml }));
}

export function isValidGoal(ml) {
  return Number.isInteger(ml) && ml >= 0 && ml <= GOAL_MAX;
}

// Daily goal in ml; 0 = no goal.
export function getWaterGoal() {
  const goal = getSetting('waterGoalMl');
  return isValidGoal(goal) ? goal : DEFAULTS.waterGoalMl;
}

// --- Data ---------------------------------------------------------------------------

export function getWater(id) {
  return get(STORES.water, id);
}

export async function saveWater(record) {
  if (!isValidWaterRecord(record)) throw new Error('Invalid water record');
  await put(STORES.water, record);
  notifyWaterChanged({ action: 'save', id: record.id });
}

export async function deleteWater(id) {
  await remove(STORES.water, id);
  notifyWaterChanged({ action: 'delete', id });
}

// Records with startMs <= takenAt < endMs, oldest first.
export function listWaterInRange(startMs, endMs) {
  return getAllByIndex(STORES.water, 'takenAt', IDBKeyRange.bound(startMs, endMs, false, true));
}

// Total ml with startMs <= takenAt < endMs.
export async function waterTotal(startMs, endMs) {
  const records = await listWaterInRange(startMs, endMs);
  return records.reduce((sum, r) => sum + r.ml, 0);
}

// takenAt of the latest record with takenAt < ms, or null (list paging).
export async function latestWaterBefore(ms) {
  const [record] = await getPageByIndex(STORES.water, 'takenAt', {
    range: IDBKeyRange.upperBound(ms, true),
    direction: 'prev',
    limit: 1,
  });
  return record ? record.takenAt : null;
}
