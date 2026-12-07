// Meal data: slots, default slot by time of day, and IndexedDB access.
// No DOM here; js/meal-sheet.js, js/day-list.js and js/home.js own the UI.
//
// Every successful save or delete dispatches MEALS_CHANGED on window, so
// whichever view is showing can refresh, wherever the change came from.
//
// Record: { id, takenAt (epoch ms), slot, title?, feeling? (1-5), note?,
//           photoBlob?, thumbBlob?, drink?, drinkPhotoBlob?, drinkThumbBlob? }
// - title: "What did you have?"; note: the "Details" field (the stored name
//   stays `note`). Both trimmed; absent when empty.
// - drink: "What did you drink?" (trimmed, at most DRINK_MAX characters,
//   absent when empty), with its own optional photo, re-encoded like the
//   meal photo (1600px q0.8 + 360px q0.7 thumb). Drinks never count towards
//   water.
// - New and edited meals have at least one of title, photo, drink or drink
//   photo (hasMealContent, enforced by the sheet). Entries saved before
//   titles existed may have only a note: describeMeal() shows its first
//   line as the title.
// - title, feeling and the drink fields aren't indexed, so no DB version
//   bump was needed.
import {
  STORES, get, put, remove, getAllByIndex, getPageByIndex, findLastByIndex,
} from './db.js';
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

export const DRINK_MAX = 120;

// The drink text as stored: trimmed, cut to DRINK_MAX characters, '' if
// there is none (or it isn't a string).
export function normalizeDrink(value) {
  return typeof value === 'string' ? value.trim().slice(0, DRINK_MAX).trim() : '';
}

// Save rule for new and edited meals.
export function hasMealContent({ title, photoBlob, drink, drinkPhotoBlob }) {
  return Boolean(title?.trim() || photoBlob || drink?.trim() || drinkPhotoBlob);
}

export function feelingLabel(value) {
  return feelingStep('meal', value)?.word ?? null;
}

// What a card shows for a meal (Diet and Home):
//   title        - the title; else the drink; else the note's first line
//                  (older entries, which never have a drink); else the slot
//   slot         - slot label, or null when the title already is the slot label
//   details      - the note, unless its first line is used as the title
//   feeling      - the feeling word, or null
//   drink        - the drink text ('' if none)
//   drinkIsTitle - the drink is shown as the title (so not again below it)
export function describeMeal(meal) {
  const title = meal.title?.trim() ?? '';
  const note = meal.note?.trim() ?? '';
  const drink = normalizeDrink(meal.drink);
  const slot = slotLabel(meal.slot);
  const feeling = feelingLabel(meal.feeling);
  if (title) return { title, slot, details: note, feeling, drink, drinkIsTitle: false };
  if (drink) return { title: drink, slot, details: note, feeling, drink, drinkIsTitle: true };
  const { title: firstLine } = splitLegacyNote(note);
  if (firstLine) return { title: firstLine, slot, details: '', feeling, drink, drinkIsTitle: false };
  return { title: slot, slot: null, details: '', feeling, drink, drinkIsTitle: false };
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
// With `slot`, only meals of that slot count (Diet's slot filter): a
// reverse cursor that skips other slots, no extra index.
export async function latestMealBefore(ms, { slot = null } = {}) {
  if (slot) {
    const meal = await findLastByIndex(STORES.meals, 'takenAt', {
      range: IDBKeyRange.upperBound(ms, true),
      predicate: (m) => m.slot === slot,
    });
    return meal ? meal.takenAt : null;
  }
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
