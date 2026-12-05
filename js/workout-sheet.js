// Add/edit workout sheet (<dialog id="workout-sheet">). Open it with
// openNewWorkout() (FAB) or openWorkoutForEdit(id) (Home, Workouts). Saving
// and deleting go through js/workouts.js, which dispatches
// WORKOUTS_CHANGED; this module never touches the lists.
//
// Fields, in order: title ("What did you do?", required), time (defaults
// to now, may be earlier, never in the future), duration in minutes
// (optional; decimals round to the nearest minute, below 1 or above a day
// is refused), "How did you feel?" (js/rating.js with EFFORT_LABELS,
// optional; tap the selected step to clear it), details (stored as `note`).
//
// Open/close, backdrop, Escape, the sessionStorage draft and the
// keep-exact-time rule come from js/sheet.js (shared with the meal and
// fast sheets). The draft mirrors every field, so the sheet reopens as it
// was if iOS reloads the app.
import {
  EFFORT_LABELS, DURATION_MAX, getWorkout, saveWorkout, deleteWorkout, formatMinutes,
} from './workouts.js';
import { mountRating } from './rating.js';
import { createSheet, createDraftStore, timeFromInput } from './sheet.js';
import { toDateTimeLocal } from './time.js';
import { newId } from './db.js';

const drafts = createDraftStore('photo-diary.workoutDraft');

let els = null;
let dialog = null;
let effort = null; // rating control
let sheet = null;  // per-open state, see openSheet()

// --- Field values -------------------------------------------------------------------

function takenAtValue() {
  return timeFromInput(els.time.value, sheet.originalTakenAt);
}

// { value } (undefined when blank) or { error }. Decimals round to the
// nearest whole minute; `rounded` says so for the hint.
function durationValue() {
  if (els.duration.validity.badInput) return { error: 'Enter the duration as a number of minutes.' };
  const text = els.duration.value.trim();
  if (text === '') return { value: undefined };
  const n = Number(text);
  if (!Number.isFinite(n)) return { error: 'Enter the duration as a number of minutes.' };
  const value = Math.round(n);
  if (value < 1) return { error: 'Enter at least 1 minute, or leave the duration empty.' };
  if (value > DURATION_MAX) return { error: `Enter at most ${DURATION_MAX} minutes.` };
  return { value, rounded: value !== n };
}

function current() {
  const title = els.workoutTitle.value.trim();
  const takenAt = takenAtValue();
  const duration = durationValue();
  let error = duration.error ?? '';
  if (!error && takenAt > Date.now()) error = "The time can't be in the future.";
  return { title, takenAt, duration, error };
}

function setError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
}

function update() {
  if (!sheet) return;
  const { title, duration, error } = current();
  setError(error);
  els.durationHint.hidden = !duration.rounded;
  els.durationHint.textContent = duration.rounded ? `Saved as ${formatMinutes(duration.value)}.` : '';
  els.save.disabled = sheet.saving || !title || Boolean(error);
  els.delete.disabled = sheet.saving;
}

// --- Draft --------------------------------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    title: els.workoutTitle.value,
    takenAt: takenAtValue(),
    time: els.time.value,
    duration: els.duration.value,
    effort: effort.value,
    note: els.note.value,
  });
}

async function restoreDraft() {
  const draft = drafts.read();
  if (!draft) return;
  if (draft.mode === 'edit') {
    const record = draft.id ? await getWorkout(draft.id).catch(() => null) : null;
    if (!record) {
      drafts.clear();
      return;
    }
    openSheet({ mode: 'edit', record, draft });
  } else {
    openSheet({ mode: 'new', draft });
  }
}

// --- Open / close -------------------------------------------------------------------

// mode: 'new' | 'edit'. `record` for edit; `draft` when restoring.
function openSheet({ mode, record = null, draft = null }) {
  sheet = {
    mode,
    record,
    // Exact timestamp kept while the time field still shows its minute.
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? Date.now(),
    saving: false,
  };
  els.heading.textContent = mode === 'edit' ? 'Edit workout' : 'New workout';
  els.workoutTitle.value = draft?.title ?? record?.title ?? '';
  els.time.value = draft?.time ?? toDateTimeLocal(sheet.originalTakenAt);
  els.time.max = toDateTimeLocal(Date.now());
  els.duration.value = draft?.duration ?? (record?.durationMin ? String(record.durationMin) : '');
  effort.value = draft ? draft.effort : record?.effort;
  els.note.value = draft?.note ?? record?.note ?? '';
  els.delete.hidden = mode !== 'edit';
  update();
  dialog.open();
  writeDraft();
}

function onSheetClosed() {
  sheet = null;
  els.workoutTitle.value = '';
  els.duration.value = '';
  effort.value = null;
  els.note.value = '';
  setError('');
  els.durationHint.hidden = true;
  drafts.clear();
}

// --- Actions ------------------------------------------------------------------------

async function onSave(event) {
  event.preventDefault();
  if (!sheet || sheet.saving) return;
  const { title, takenAt, duration, error } = current();
  if (!title || error) {
    update();
    return;
  }

  const record = sheet.mode === 'edit' ? { ...sheet.record } : { id: newId() };
  record.takenAt = takenAt;
  record.title = title;
  if (duration.value) record.durationMin = duration.value;
  else delete record.durationMin;
  if (effort.value) record.effort = effort.value;
  else delete record.effort;
  const note = els.note.value.trim();
  if (note) record.note = note;
  else delete record.note;
  // Fields from the first data-model sketch never existed in saved data;
  // drop them if an old record ever has them.
  delete record.date;
  delete record.name;

  sheet.saving = true;
  update();
  try {
    await saveWorkout(record); // dispatches WORKOUTS_CHANGED
  } catch (err) {
    console.warn('Workout save failed:', err);
    if (sheet) {
      sheet.saving = false;
      update();
      setError(err?.name === 'QuotaExceededError'
        ? 'Storage is full, so the workout was not saved.'
        : "Couldn't save the workout. Please try again.");
    }
    return;
  }
  dialog.close();
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm('Delete this workout? This can’t be undone.')) return;
  try {
    await deleteWorkout(sheet.record.id); // dispatches WORKOUTS_CHANGED
  } catch (err) {
    console.warn('Workout delete failed:', err);
    setError("Couldn't delete the workout. Please try again.");
    return;
  }
  dialog.close();
}

// --- Public API ---------------------------------------------------------------------

export function openNewWorkout() {
  if (els) openSheet({ mode: 'new' });
}

export async function openWorkoutForEdit(id) {
  if (!els) return;
  try {
    const record = await getWorkout(id);
    if (record) openSheet({ mode: 'edit', record });
  } catch (err) {
    console.warn('Could not open workout:', err);
  }
}

export function initWorkoutSheet() {
  const dialogEl = document.getElementById('workout-sheet');
  if (!dialogEl) return;
  dialog = createSheet(dialogEl, { onClosed: onSheetClosed });
  els = {
    form: document.getElementById('workout-form'),
    heading: document.getElementById('workout-sheet-title'),
    workoutTitle: document.getElementById('workout-title'),
    time: document.getElementById('workout-time'),
    duration: document.getElementById('workout-duration'),
    durationHint: document.getElementById('workout-duration-hint'),
    note: document.getElementById('workout-note'),
    error: document.getElementById('workout-error'),
    delete: document.getElementById('workout-delete'),
    save: document.getElementById('workout-save'),
  };

  effort = mountRating(document.getElementById('workout-effort'), {
    labels: EFFORT_LABELS,
    labelledBy: 'workout-effort-label',
    emptyText: 'Optional',
    onChange: () => writeDraft(),
  });

  els.form.addEventListener('submit', onSave);
  els.delete.addEventListener('click', onDelete);
  for (const input of [els.workoutTitle, els.time, els.duration, els.note]) {
    input.addEventListener('input', () => {
      update();
      writeDraft();
    });
  }
  els.time.addEventListener('change', () => {
    update();
    writeDraft();
  });
  // Return in the title closes the keyboard instead of submitting.
  els.workoutTitle.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.workoutTitle.blur();
    }
  });

  restoreDraft();
}
