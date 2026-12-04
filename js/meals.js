// Meal data: slots, default slot by time of day, and IndexedDB access.
// No DOM here; js/meal-sheet.js, js/diary.js and js/home.js own the UI.
//
// Every successful save or delete dispatches MEALS_CHANGED on window, so
// whichever view is showing can refresh, wherever the change came from.
//
// Record: { id, takenAt (epoch ms), slot, note?, photoBlob?, thumbBlob? }
// At least one of note / photoBlob is present (enforced by the UI).
import { STORES, get, put, remove, getAllByIndex, getPageByIndex } from './db.js';

export const MEALS_CHANGED = 'meals-changed';

function notifyChanged(detail) {
  window.dispatchEvent(new CustomEvent(MEALS_CHANGED, { detail }));
}

export const SLOTS = Object.freeze([
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snack' },
]);

export function slotLabel(id) {
  return SLOTS.find((s) => s.id === id)?.label ?? 'Meal';
}

// Pre-selected slot from the local time of `ms`:
// before 10:30 breakfast, 10:30-15:00 lunch, 15:00-17:00 snack,
// 17:00-21:30 dinner, otherwise snack.
export function defaultSlotFor(ms) {
  const d = new Date(ms);
  const minutes = d.getHours() * 60 + d.getMinutes();
  if (minutes < 10 * 60 + 30) return 'breakfast';
  if (minutes < 15 * 60) return 'lunch';
  if (minutes < 17 * 60) return 'snack';
  if (minutes < 21 * 60 + 30) return 'dinner';
  return 'snack';
}

export function getMeal(id) {
  return get(STORES.meals, id);
}

export async function saveMeal(record) {
  const key = await put(STORES.meals, record);
  notifyChanged({ action: 'save', id: record.id });
  return key;
}

export async function deleteMeal(id) {
  await remove(STORES.meals, id);
  notifyChanged({ action: 'delete', id });
}

// Meals with startMs <= takenAt < endMs, oldest first.
export function listMealsInRange(startMs, endMs) {
  return getAllByIndex(STORES.meals, 'takenAt', IDBKeyRange.bound(startMs, endMs, false, true));
}

// Newest first: up to `limit` meals with takenAt <= upper (inclusive, so the
// caller can de-duplicate meals that share a timestamp across pages).
export function listMealsNewestFirst({ upper = Infinity, limit }) {
  return getPageByIndex(STORES.meals, 'takenAt', {
    range: IDBKeyRange.upperBound(upper),
    direction: 'prev',
    limit,
  });
}

// Ask once per app load for persistent storage, so iOS is less likely to
// evict photos. The result is ignored; it never blocks saving.
let persistRequested = false;
export function requestPersistOnce() {
  if (persistRequested) return;
  persistRequested = true;
  const storage = navigator.storage;
  if (!storage?.persist) return;
  Promise.resolve(storage.persisted ? storage.persisted() : false)
    .then((already) => (already ? true : storage.persist()))
    .catch(() => {});
}
