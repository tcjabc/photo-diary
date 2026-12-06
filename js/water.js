// Water data: validation, derived totals, the daily bottle, quick amounts,
// the daily goal and IndexedDB access. No DOM; js/water-sheet.js,
// js/water-settings.js, js/level-control.js and the Home water widget
// (js/dashboard.js) own the UI. The intake maths is js/water-levels.js.
//
// Record (store `water`, DB version 2, index takenAt):
//   { id, takenAt (epoch ms), kind?, ml?, levelMl?, capacityMl?, mealId?, createdAt? }
//   kind 'amount' or missing  { ml integer 1-5000 } (every record from
//                             before bottle levels: still valid as is)
//   kind 'level'              { levelMl integer 0..capacity }
//   kind 'refill'             no amount: the bottle is full again
//   capacityMl  the bottle size when a level/refill was logged (100-5000)
//   mealId      a meal this level was logged with (js/meal-sheet.js)
//   createdAt   when the record was first saved (orders same-time records)
//
// Every successful save or delete dispatches WATER_CHANGED on window
// (detail { action: 'save'|'delete'|'import'|'unlink', id }).
//
// Settings: dailyBottle ({ name, capacityMl 100-5000 }, the bottle whose
// level is logged), waterBottles (1-8 of { name, ml 50-5000 }, the quick
// amounts in the "Add ml" form) and waterGoalMl (integer, 0 = no goal).
// The getters never return an invalid value: a broken setting falls back
// to the default.
import { STORES, get, put, remove, getAllByIndex, getPageByIndex } from './db.js';
import { getSetting, DEFAULTS } from './settings.js';
import { deriveDay, deriveWater, carryIn, waterKind, KIND_LEVEL, KIND_REFILL } from './water-levels.js';
import { dateKey, dayRange, addDays } from './time.js';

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

export const CAPACITY_MIN = 100;
export const CAPACITY_MAX = 5000;
export const LEVEL_MAX = 5000;     // any bottle (restore check); saves also check the capacity
export const LEVEL_STEP = 10;      // slider and chip steps
export const DAILY_BOTTLE_NAME_MAX = 20;

export function isValidMl(ml) {
  return Number.isInteger(ml) && ml >= ML_MIN && ml <= ML_MAX;
}

export function isValidCapacity(ml) {
  return Number.isInteger(ml) && ml >= CAPACITY_MIN && ml <= CAPACITY_MAX;
}

export function isValidLevel(ml) {
  return Number.isInteger(ml) && ml >= 0 && ml <= LEVEL_MAX;
}

// Restore check (and a guard on save). Records without `kind` are amounts.
export function isValidWaterRecord(r) {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) return false;
  if (typeof r.id !== 'string' || r.id === '' || !Number.isFinite(r.takenAt)) return false;
  if (r.kind !== undefined && !['amount', KIND_LEVEL, KIND_REFILL].includes(r.kind)) return false;
  if (r.mealId !== undefined && (typeof r.mealId !== 'string' || r.mealId === '')) return false;
  if (r.capacityMl !== undefined && !isValidCapacity(r.capacityMl)) return false;
  if (r.createdAt !== undefined && !Number.isFinite(r.createdAt)) return false;
  const kind = waterKind(r);
  if (kind === KIND_LEVEL) return isValidLevel(r.levelMl);
  if (kind === KIND_REFILL) return true;
  return isValidMl(r.ml);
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

export function isValidDailyBottle(b) {
  return b !== null && typeof b === 'object'
    && typeof b.name === 'string' && b.name.trim().length <= DAILY_BOTTLE_NAME_MAX
    && isValidCapacity(b.capacityMl);
}

// The bottle whose level is logged: { name (never empty), capacityMl }.
export function getDailyBottle() {
  const stored = getSetting('dailyBottle');
  const b = isValidDailyBottle(stored) ? stored : DEFAULTS.dailyBottle;
  return { name: b.name.trim() || DEFAULTS.dailyBottle.name, capacityMl: b.capacityMl };
}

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

// --- Derivation with the carry-in (js/water-levels.js) ---------------------------
// A day starts from the previous calendar day's last level-or-refill record,
// so every read below also covers the day before: one range read from that
// day's 00:00 (calendar maths, so DST days are exact), grouped in memory.

// 00:00 of the calendar day before the day containing `ms`.
function carryReadStart(ms) {
  return dayRange(addDays(dateKey(ms), -1))[0];
}

// The day containing `ms`, read up to `endMs` (default: the day's end):
// { records (that day, takenAt < endMs), carry (its carry-in or null),
// capacityMl (the daily bottle) }. `excludeId` leaves one record out of
// both (a record being edited, which may be yesterday's last one).
export async function loadDayWithCarry(ms, { endMs = dayRange(dateKey(ms))[1], excludeId = null } = {}) {
  const [dayStart] = dayRange(dateKey(ms));
  const all = (await listWaterInRange(carryReadStart(ms), endMs)).filter((r) => r.id !== excludeId);
  const { capacityMl } = getDailyBottle();
  return {
    records: all.filter((r) => r.takenAt >= dayStart),
    carry: carryIn(all.filter((r) => r.takenAt < dayStart), capacityMl),
    capacityMl,
  };
}

// Records with startMs <= takenAt < endMs, derived day by day, each day
// with its carry-in: { records, byId, days } (days: Map dayKey -> { total,
// level, full }, only days of the range that have records of their own).
export async function deriveWaterRange(startMs, endMs) {
  const all = await listWaterInRange(carryReadStart(startMs), endMs);
  const derived = deriveWater(all, getDailyBottle().capacityMl, { fromKey: dateKey(startMs) });
  return { records: all.filter((r) => r.takenAt >= startMs), byId: derived.byId, days: derived.days };
}

// Derived intake (ml) with startMs <= takenAt < endMs. Ranges are whole
// local days (each with its carry-in, see js/water-levels.js).
export async function waterTotal(startMs, endMs) {
  const { days } = await deriveWaterRange(startMs, endMs);
  let total = 0;
  for (const day of days.values()) total += day.total;
  return total;
}

// The local day containing `ms`: { records, total, level (ml left; the
// capacity while full), capacityMl, byId }.
export async function waterDay(ms = Date.now()) {
  const { records, carry, capacityMl } = await loadDayWithCarry(ms);
  const day = deriveDay(records, capacityMl, carry);
  return { records, total: day.total, level: currentLevel(day, capacityMl), capacityMl, byId: day.byId };
}

// What a level reading would mean at `takenAt` among that day's records
// (the live "−200 ml since last log" line). `id` is the record being edited
// (left out of the day and the carry-in, and replaced by the candidate).
// Resolves with the candidate's info from deriveDay (consumed,
// assumedRefill, sinceFull…), and `levelBefore` = the bottle level just
// before it (last night's level for a morning's first reading).
export async function levelPreview({ takenAt, levelMl, capacityMl, id = null, createdAt = Date.now() }) {
  const { records, carry } = await loadDayWithCarry(takenAt, { excludeId: id });
  const candidate = { id: id ?? '\u0000candidate', takenAt, kind: KIND_LEVEL, levelMl, capacityMl, createdAt };
  return deriveDay([...records, candidate], capacityMl, carry).byId.get(candidate.id);
}

// The bottle level just before `takenAt` (capacity while full): the
// starting value of a new level reading. The day's carry-in counts, so a
// morning's first reading starts at last night's level.
export async function levelAt(takenAt) {
  const { records, carry, capacityMl } = await loadDayWithCarry(takenAt, { endMs: takenAt + 1 });
  return currentLevel(deriveDay(records, capacityMl, carry), capacityMl);
}

// The level to show for a derived day with the bottle now set to
// `capacityMl`: full after a refill (or nothing yet), and full when the
// last reading was on a bottle of another size.
function currentLevel(day, capacityMl) {
  return day.full || day.capacityMl !== capacityMl ? capacityMl : day.level;
}

// --- Meal links ---------------------------------------------------------------------

// The level record logged with a meal, or null. Linked records always sit
// at the meal's takenAt, so only that day is searched (no mealId index).
export async function findMealWater(mealId, takenAt) {
  const [start, end] = dayRange(dateKey(takenAt));
  const records = await listWaterInRange(start, end);
  return records.find((r) => r.mealId === mealId) ?? null;
}

// Keeps the record but drops its link (the meal was deleted).
export async function unlinkMealWater(mealId, takenAt) {
  const record = await findMealWater(mealId, takenAt);
  if (!record) return;
  const { mealId: _gone, ...rest } = record;
  await put(STORES.water, rest);
  notifyWaterChanged({ action: 'unlink', id: record.id });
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
