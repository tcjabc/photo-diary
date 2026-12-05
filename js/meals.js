// Meal data: slots, default slot by time of day, and IndexedDB access.
// No DOM here; js/meal-sheet.js, js/day-list.js and js/home.js own the UI.
//
// Every successful save or delete dispatches MEALS_CHANGED on window, so
// whichever view is showing can refresh, wherever the change came from.
//
// Record: { id, takenAt (epoch ms), slot, title?, feeling? (1-5), note?,
//           photoBlob?, thumbBlob? }
// - title: "What did you have?"; note: the "Details" field (the stored name
//   stays `note`). Both trimmed; absent when empty.
// - New and edited meals have a title or a photo (enforced by the UI).
//   Entries saved before titles existed may have only a note: describeMeal()
//   shows its first line as the title.
// - title and feeling aren't indexed, so no DB version bump was needed.
import { STORES, get, put, remove, getAllByIndex, getPageByIndex } from './db.js';
import { feelingStep } from './feelings.js';

export const MEALS_CHANGED = 'meals-changed';

// Also used by the restore (detail { action: 'import' }).
export function notifyMealsChanged(detail) {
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

// "How did you feel?" steps 1-5 ({ emoji, word }); defined in
// js/feelings.js with the workout scale, re-exported here. Stored as the
// integer `feeling` (index + 1).
export { FEELING_LABELS } from './feelings.js';

export function feelingLabel(value) {
  return feelingStep('meal', value)?.word ?? null;
}

// What a card shows for a meal (Diet and Home):
//   title   - the title; else the note's first line (older entries); else the slot
//   slot    - slot label, or null when the title already is the slot label
//   details - the note, only when a real title is the main text
//   feeling - the feeling word, or null
export function describeMeal(meal) {
  const title = meal.title?.trim() ?? '';
  const note = meal.note?.trim() ?? '';
  const slot = slotLabel(meal.slot);
  if (title) return { title, slot, details: note, feeling: feelingLabel(meal.feeling) };
  const { title: firstLine } = splitLegacyNote(note);
  if (firstLine) return { title: firstLine, slot, details: '', feeling: feelingLabel(meal.feeling) };
  return { title: slot, slot: null, details: '', feeling: feelingLabel(meal.feeling) };
}

// An untitled entry's note split into its first line (used as the title)
// and the remaining lines (the details). Lists show the first line as the
// title; the edit sheet pre-fills Title and Details the same way, so saving
// an older entry gives it a real title.
export function splitLegacyNote(note) {
  const lines = (note ?? '').trim().split(/\r?\n/);
  return { title: lines[0].trim(), details: lines.slice(1).join('\n').trim() };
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
  notifyMealsChanged({ action: 'save', id: record.id });
  return key;
}

export async function deleteMeal(id) {
  await remove(STORES.meals, id);
  notifyMealsChanged({ action: 'delete', id });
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

// takenAt of the latest meal with takenAt < ms, or null (list paging).
export async function latestMealBefore(ms) {
  const [meal] = await getPageByIndex(STORES.meals, 'takenAt', {
    range: IDBKeyRange.upperBound(ms, true),
    direction: 'prev',
    limit: 1,
  });
  return meal ? meal.takenAt : null;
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
