// Meal data: slots, default slot by time of day, and IndexedDB access.
// No DOM here; js/diary.js owns the UI.
//
// Record: { id, takenAt (epoch ms), slot, note?, photoBlob?, thumbBlob? }
// At least one of note / photoBlob is present (enforced by the UI).
import { STORES, get, put, remove, getPageByIndex } from './db.js';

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

export function saveMeal(record) {
  return put(STORES.meals, record);
}

export function deleteMeal(id) {
  return remove(STORES.meals, id);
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
