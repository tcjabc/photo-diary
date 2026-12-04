// Add/edit meal sheet (<dialog id="meal-sheet">), shared by every view.
// Open it with openNewMeal() (FAB) or openMealForEdit(id) (Diary, Home).
// Saving/deleting goes through meals.js, which dispatches MEALS_CHANGED so
// the visible view refreshes itself; this module never touches the lists.
//
// - The sheet shows the full photo through one blob URL, revoked when the
//   photo changes or the sheet closes.
// - Fields: title ("What did you have?"), photo, slot, time, feeling
//   rating (js/rating.js with FEELING_LABELS), details (stored as `note`).
//   Save needs a title or a photo.
// - Draft safety: while the sheet is open, title/slot/time/feeling/details
//   are mirrored to
//   sessionStorage. If iOS reloads the app (e.g. while the camera is open),
//   the draft is restored and the sheet reopened on load, over whichever
//   view is showing. A photo that was picked but not saved can't be
//   restored (Blobs aren't in the draft); the sheet says so.
import {
  SLOTS, FEELING_LABELS, defaultSlotFor, getMeal, saveMeal, deleteMeal, requestPersistOnce,
  splitLegacyNote,
} from './meals.js';
import { mountRating } from './rating.js';
import { processPhoto } from './image.js';
import { toDateTimeLocal, fromDateTimeLocal } from './time.js';
import { newId } from './db.js';

const DRAFT_KEY = 'photo-diary.mealDraft';

let els = null;
let feeling = null;      // rating control, see initMealSheet()
let sheet = null;        // per-open state, see openSheet()
let sheetSession = 0;    // ignores photo results from a closed sheet

function renderSlotControl() {
  const frag = document.createDocumentFragment();
  for (const slot of SLOTS) {
    const id = `meal-slot-${slot.id}`;
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'slot';
    input.value = slot.id;
    input.id = id;
    input.className = 'visually-hidden';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = slot.label;
    frag.append(input, label);
  }
  els.slots.replaceChildren(frag);
}

function currentSlot() {
  return els.form.elements.slot.value || defaultSlotFor(currentTakenAt());
}

function setSlot(id) {
  const input = els.slots.querySelector(`input[value="${id}"]`) || els.slots.querySelector('input');
  input.checked = true;
}

// takenAt from the time field. Keeps the exact original timestamp while the
// minute shown hasn't changed; an emptied field falls back to it too.
function currentTakenAt() {
  const value = els.time.value;
  if (value === toDateTimeLocal(sheet.originalTakenAt)) return sheet.originalTakenAt;
  return fromDateTimeLocal(value) ?? sheet.originalTakenAt;
}

function canSave() {
  return !sheet.processing && !sheet.saving
    && (Boolean(sheet.photoBlob) || els.mealTitle.value.trim() !== '');
}

function updateControls() {
  els.save.disabled = !canSave();
  els.removePhoto.hidden = !sheet.photoBlob || sheet.processing;
  els.photoStatus.hidden = !sheet.processing;
}

function setError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
}

function showPreview() {
  if (sheet.previewUrl) {
    URL.revokeObjectURL(sheet.previewUrl);
    sheet.previewUrl = null;
  }
  if (sheet.photoBlob) {
    sheet.previewUrl = URL.createObjectURL(sheet.photoBlob);
    els.preview.src = sheet.previewUrl;
    els.preview.hidden = false;
  } else {
    els.preview.removeAttribute('src');
    els.preview.hidden = true;
  }
}

// --- Draft (sessionStorage) -----------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  const draft = {
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    title: els.mealTitle.value,
    feeling: feeling.value,
    note: els.note.value,
    slot: currentSlot(),
    slotTouched: sheet.slotTouched,
    takenAt: currentTakenAt(),
    lostPhoto: sheet.photoChanged && Boolean(sheet.photoBlob),
  };
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Draft is best effort.
  }
}

function readDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
    return draft && typeof draft === 'object' ? draft : null;
  } catch {
    return null;
  }
}

function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

// --- Open / close -----------------------------------------------------------------

// mode: 'new' | 'edit'. `record` for edit; `draft` when restoring.
function openSheet({ mode, record = null, draft = null }) {
  sheetSession += 1;
  sheet = {
    mode,
    record,
    // Exact timestamp kept while the time field still shows its minute, so
    // saving without touching the field keeps seconds/ms.
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? Date.now(),
    photoBlob: record?.photoBlob ?? null,
    thumbBlob: record?.thumbBlob ?? null,
    photoChanged: false,
    slotTouched: Boolean(draft?.slotTouched ?? mode === 'edit'),
    processing: false,
    saving: false,
    previewUrl: null,
  };

  const takenAt = sheet.originalTakenAt;
  els.heading.textContent = mode === 'edit' ? 'Edit meal' : 'New meal';
  // An older entry with only a note opens with its first line as the title
  // and the rest as details, matching how the lists show it.
  const legacy = !draft && record && !record.title?.trim() && record.note?.trim()
    ? splitLegacyNote(record.note) : null;
  els.mealTitle.value = draft?.title ?? legacy?.title ?? record?.title ?? '';
  feeling.value = draft ? draft.feeling : record?.feeling;
  els.note.value = draft?.note ?? legacy?.details ?? record?.note ?? '';
  els.time.value = toDateTimeLocal(takenAt);
  setSlot(draft?.slot ?? record?.slot ?? defaultSlotFor(takenAt));
  els.delete.hidden = mode !== 'edit';
  setError(draft?.lostPhoto ? 'The app reloaded and the new photo was lost. Please add it again.' : '');
  showPreview();
  updateControls();

  if (!els.dialog.open) els.dialog.showModal();
  writeDraft();
}

// Cleans up right away instead of waiting for the async 'close' event, so
// the draft is gone before anything else runs.
function closeSheet() {
  if (els.dialog.open) els.dialog.close();
  onSheetClosed();
}

// Runs on every close (Save, Delete, Cancel, Escape, backdrop). Idempotent:
// closeSheet() calls it directly and the 'close' event calls it again.
function onSheetClosed() {
  if (els.dialog.open) return; // a late 'close' event after a quick reopen
  sheetSession += 1;
  if (sheet?.previewUrl) URL.revokeObjectURL(sheet.previewUrl);
  sheet = null;
  els.preview.removeAttribute('src');
  els.preview.hidden = true;
  els.mealTitle.value = '';
  feeling.value = null;
  els.note.value = '';
  setError('');
  clearDraft();
}

// --- Actions ------------------------------------------------------------------------

async function onPhotoPicked(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still fires 'change'
  if (!file || !sheet) return;

  const session = sheetSession;
  sheet.processing = true;
  setError('');
  updateControls();
  try {
    const { photoBlob, thumbBlob } = await processPhoto(file);
    if (session !== sheetSession) return; // sheet closed meanwhile
    sheet.photoBlob = photoBlob;
    sheet.thumbBlob = thumbBlob;
    sheet.photoChanged = true;
    showPreview();
  } catch (err) {
    console.warn('Photo processing failed:', err);
    if (session === sheetSession) setError("Couldn't read that photo. Try another one.");
  } finally {
    if (session === sheetSession) {
      sheet.processing = false;
      updateControls();
      writeDraft();
    }
  }
}

function onRemovePhoto() {
  sheet.photoBlob = null;
  sheet.thumbBlob = null;
  sheet.photoChanged = true;
  showPreview();
  updateControls();
  writeDraft();
}

async function onSave(event) {
  event.preventDefault();
  if (!sheet || !canSave()) return;

  const record = sheet.mode === 'edit' ? { ...sheet.record } : { id: newId() };
  record.takenAt = currentTakenAt();
  record.slot = currentSlot();

  const title = els.mealTitle.value.trim();
  if (title) record.title = title;
  else delete record.title;

  if (feeling.value) record.feeling = feeling.value;
  else delete record.feeling;

  const note = els.note.value.trim();
  if (note) record.note = note;
  else delete record.note;

  if (sheet.photoBlob) {
    record.photoBlob = sheet.photoBlob;
    record.thumbBlob = sheet.thumbBlob;
  } else {
    delete record.photoBlob;
    delete record.thumbBlob;
  }

  sheet.saving = true;
  updateControls();
  try {
    await saveMeal(record); // dispatches MEALS_CHANGED
  } catch (err) {
    console.warn('Save failed:', err);
    if (sheet) {
      sheet.saving = false;
      setError(err?.name === 'QuotaExceededError'
        ? 'Storage is full, so the meal was not saved.'
        : "Couldn't save the meal. Please try again.");
      updateControls();
    }
    return;
  }
  requestPersistOnce();
  closeSheet();
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm('Delete this meal? This can’t be undone.')) return;
  try {
    await deleteMeal(sheet.record.id); // dispatches MEALS_CHANGED
  } catch (err) {
    console.warn('Delete failed:', err);
    setError("Couldn't delete the meal. Please try again.");
    return;
  }
  closeSheet();
}

async function restoreDraft() {
  const draft = readDraft();
  if (!draft) return;
  if (draft.mode === 'edit') {
    const record = draft.id ? await getMeal(draft.id).catch(() => null) : null;
    if (!record) {
      clearDraft();
      return;
    }
    openSheet({ mode: 'edit', record, draft });
  } else {
    openSheet({ mode: 'new', draft });
  }
}

// --- Public API -------------------------------------------------------------------

export function openNewMeal() {
  if (els) openSheet({ mode: 'new' });
}

export async function openMealForEdit(id) {
  if (!els) return;
  try {
    const record = await getMeal(id);
    if (record) openSheet({ mode: 'edit', record });
  } catch (err) {
    console.warn('Could not open meal:', err);
  }
}

export function initMealSheet() {
  const dialog = document.getElementById('meal-sheet');
  if (!dialog) return;
  els = {
    dialog,
    form: document.getElementById('meal-form'),
    heading: document.getElementById('meal-sheet-title'),
    mealTitle: document.getElementById('meal-title'),
    feeling: document.getElementById('meal-feeling'),
    preview: document.getElementById('meal-photo-preview'),
    photoStatus: document.getElementById('meal-photo-status'),
    removePhoto: document.getElementById('meal-photo-remove'),
    cameraInput: document.getElementById('meal-photo-camera'),
    libraryInput: document.getElementById('meal-photo-library'),
    slots: document.getElementById('meal-slot'),
    time: document.getElementById('meal-time'),
    note: document.getElementById('meal-note'),
    error: document.getElementById('meal-error'),
    delete: document.getElementById('meal-delete'),
    save: document.getElementById('meal-save'),
  };

  renderSlotControl();
  feeling = mountRating(els.feeling, {
    labels: FEELING_LABELS,
    labelledBy: 'meal-feeling-label',
    emptyText: 'Optional',
    onChange: () => writeDraft(),
  });

  els.form.addEventListener('submit', onSave);
  els.cameraInput.addEventListener('change', onPhotoPicked);
  els.libraryInput.addEventListener('change', onPhotoPicked);
  els.removePhoto.addEventListener('click', onRemovePhoto);
  els.delete.addEventListener('click', onDelete);
  for (const btn of dialog.querySelectorAll('[data-sheet-close]')) {
    btn.addEventListener('click', closeSheet);
  }

  els.mealTitle.addEventListener('input', () => {
    updateControls();
    writeDraft();
  });
  // Return in the title closes the keyboard instead of submitting the form
  // (the photo, slot and other fields may still be coming).
  els.mealTitle.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.mealTitle.blur();
    }
  });
  els.note.addEventListener('input', writeDraft);
  els.slots.addEventListener('change', () => {
    sheet.slotTouched = true;
    writeDraft();
  });
  els.time.addEventListener('change', () => {
    if (!sheet.slotTouched) setSlot(defaultSlotFor(currentTakenAt()));
    writeDraft();
  });

  // Backdrop click: the form fills the dialog, so only the backdrop area
  // reports the <dialog> itself as the target.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeSheet();
  });
  // Escape fires 'cancel' and then closes; 'close' does the cleanup.
  dialog.addEventListener('close', onSheetClosed);

  restoreDraft();
}
