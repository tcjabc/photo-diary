// Workout data: effort labels, validation, card text and IndexedDB access.
// No DOM; js/workout-sheet.js owns the UI.
//
// Record: { id, takenAt (epoch ms), title (trimmed, non-empty),
//           durationMin? (positive integer), effort? (1-5), note? }
// - note is the "Details" field (same name as meals). Optional fields are
//   absent when empty.
// - The store's only index is the unused 'date' from the first data-model
//   sketch; nothing here needs an index (one small record per workout), so
//   range reads scan the store and there was no DB version bump.
//
// Every successful save or delete dispatches WORKOUTS_CHANGED on window
// (detail { action: 'save'|'delete'|'import', id }).
import { STORES, get, getAll, put, remove } from './db.js';
import { EFFORT_LABELS, feelingStep } from './feelings.js';

export const WORKOUTS_CHANGED = 'workouts-changed';

export function notifyWorkoutsChanged(detail) {
  window.dispatchEvent(new CustomEvent(WORKOUTS_CHANGED, { detail }));
}

// "How did you feel?" for workouts, steps 1-5 ({ emoji, word }); defined in
// js/feelings.js with the meal scale, re-exported here. Stored as the
// integer `effort` (index + 1).
export { EFFORT_LABELS } from './feelings.js';

export const DURATION_MAX = 1440; // minutes (a day); a sanity cap

export function effortLabel(value) {
  return feelingStep('workout', value)?.word ?? null;
}

export function formatMinutes(min) {
  return `${min} min`;
}

// Restore check (and a guard on save): the record shape above.
export function isValidWorkoutRecord(r) {
  return r !== null && typeof r === 'object' && !Array.isArray(r)
    && typeof r.id === 'string' && r.id !== ''
    && Number.isFinite(r.takenAt)
    && typeof r.title === 'string' && r.title.trim() !== ''
    && (r.durationMin === undefined || (Number.isInteger(r.durationMin) && r.durationMin > 0))
    && (r.effort === undefined || (Number.isInteger(r.effort) && r.effort >= 1 && r.effort <= EFFORT_LABELS.length))
    && (r.note === undefined || typeof r.note === 'string');
}

// Card text (Home timeline, Diet/Workouts lists): the duration chip; the
// effort is the entry's `feeling` (js/entries.js).
export function describeWorkout(w) {
  const chips = [];
  if (w.durationMin) chips.push(formatMinutes(w.durationMin));
  return { title: w.title, chips, details: w.note?.trim() ?? '' };
}

export function getWorkout(id) {
  return get(STORES.workouts, id);
}

export async function saveWorkout(record) {
  if (!isValidWorkoutRecord(record)) throw new Error('Invalid workout record');
  await put(STORES.workouts, record);
  notifyWorkoutsChanged({ action: 'save', id: record.id });
}

export async function deleteWorkout(id) {
  await remove(STORES.workouts, id);
  notifyWorkoutsChanged({ action: 'delete', id });
}

// Workouts with startMs <= takenAt < endMs, oldest first.
export async function listWorkoutsInRange(startMs, endMs) {
  const all = await getAll(STORES.workouts);
  return all
    .filter((w) => w.takenAt >= startMs && w.takenAt < endMs)
    .sort((a, b) => a.takenAt - b.takenAt);
}

// The most recent workout, or null (Home workouts widget).
export async function latestWorkout() {
  const all = await getAll(STORES.workouts);
  return all.reduce((best, w) => (!best || w.takenAt > best.takenAt ? w : best), null);
}

// takenAt of the latest workout with takenAt < ms, or null (list paging).
export async function latestWorkoutBefore(ms) {
  const all = await getAll(STORES.workouts);
  let latest = null;
  for (const w of all) {
    if (w.takenAt < ms && (latest === null || w.takenAt > latest)) latest = w.takenAt;
  }
  return latest;
}
