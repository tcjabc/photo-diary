// Add/edit weight sheet (<dialog id="weight-sheet">). Open it with
// openNewWeight() (FAB, the Home Weight widget) or openWeightForEdit(id)
// (Diet's weight rows). Saving and deleting go through js/weight.js, which
// dispatches WEIGHT_CHANGED; this module never touches the lists.
//
// Fields: Weight (kg, 20-400, at most one decimal; a comma works as the
// decimal separator) and Time (defaults to now, may be earlier, never in
// the future). A new entry starts with the last reading filled in and
// selected, so typing replaces it. Save needs a valid weight.
//
// After saving a NEW entry the shared toast says "Logged 72.4 kg" with
// Undo (5 s), which deletes that record. Edit mode has Delete (confirm).
//
// Open/close, backdrop, Escape, the sessionStorage draft and the
// keep-exact-time rule come from js/sheet.js. The draft mirrors every field.
import {
  parseKg, formatKg, getWeighIn, saveWeighIn, deleteWeighIn, latestWeighIn,
} from './weight.js';
import { createSheet, createDraftStore, reopenDraft, timeFromInput } from './sheet.js';
import { showUndoToast } from './toast.js';
import { toDateTimeLocal } from './time.js';
import { newId } from './db.js';

const drafts = createDraftStore('photo-diary.weightDraft');

let els = null;
let dialog = null;
let sheet = null; // per-open state, see openSheet()

// --- Field values -------------------------------------------------------------------

function takenAtValue() {
  return timeFromInput(els.time.value, sheet.originalTakenAt);
}

// { kg, takenAt, error, field }: field = the input the error is about.
function current() {
  const kg = parseKg(els.kg.value);
  const takenAt = takenAtValue();
  let error = kg.error ?? '';
  let field = error ? els.kg : null;
  if (!error && takenAt > Date.now()) {
    error = "The time can't be in the future.";
    field = els.time;
  }
  return { kg: kg.value ?? null, takenAt, error, field };
}

function setError(message, field = null) {
  els.error.textContent = message;
  els.error.hidden = !message;
  for (const input of [els.kg, els.time]) {
    if (input === field) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }
}

function update() {
  if (!sheet) return;
  const { kg, error, field } = current();
  setError(error, field);
  els.save.disabled = sheet.saving || !kg || Boolean(error);
  els.delete.disabled = sheet.saving;
}

// --- Draft --------------------------------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    kg: els.kg.value,
    takenAt: takenAtValue(),
    time: els.time.value,
  });
}

function restoreDraft() {
  return reopenDraft(drafts, { load: getWeighIn, open: openSheet });
}

// --- Open / close -------------------------------------------------------------------

// mode: 'new' | 'edit'. `record` for edit; `draft` when restoring;
// `prefill` = the last reading's kg for a new entry.
function openSheet({ mode, record = null, draft = null, prefill = null }) {
  sheet = {
    mode,
    record,
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? Date.now(),
    saving: false,
  };
  els.heading.textContent = mode === 'edit' ? 'Edit weight' : 'Log weight';
  let kgText = '';
  if (draft) kgText = draft.kg ?? '';
  else if (record) kgText = record.kg.toFixed(1);
  else if (prefill !== null) kgText = prefill.toFixed(1);
  els.kg.value = kgText;
  els.time.value = draft?.time ?? toDateTimeLocal(sheet.originalTakenAt);
  els.time.max = toDateTimeLocal(Date.now());
  els.delete.hidden = mode !== 'edit';
  update();
  dialog.open();
  // Selected, so typing replaces the starting value (the close button has
  // autofocus; the weight is what you came to type).
  if (!draft) {
    els.kg.focus({ preventScroll: true });
    els.kg.select();
  }
  writeDraft();
}

function onSheetClosed() {
  sheet = null;
  els.kg.value = '';
  setError('');
  drafts.clear();
}

// --- Actions ------------------------------------------------------------------------

async function onSave(event) {
  event.preventDefault();
  if (!sheet || sheet.saving) return;
  const { kg, takenAt, error } = current();
  if (!kg || error) {
    update();
    return;
  }
  const isNew = sheet.mode !== 'edit';
  const record = isNew ? { id: newId() } : { ...sheet.record };
  record.takenAt = takenAt;
  record.kg = kg;

  sheet.saving = true;
  update();
  try {
    await saveWeighIn(record); // dispatches WEIGHT_CHANGED
  } catch (err) {
    console.warn('Weight save failed:', err);
    if (sheet) {
      sheet.saving = false;
      update();
      setError(err?.name === 'QuotaExceededError'
        ? 'Storage is full, so the weight was not saved.'
        : "Couldn't save. Please try again.");
    }
    return;
  }
  dialog.close();
  if (isNew) {
    showUndoToast(`Logged ${formatKg(kg)}`, {
      undo: () => deleteWeighIn(record.id),
      undoneMessage: `Removed ${formatKg(kg)}`,
    });
  }
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm(`Delete the weigh-in of ${formatKg(sheet.record.kg)}? This can’t be undone.`)) return;
  try {
    await deleteWeighIn(sheet.record.id); // dispatches WEIGHT_CHANGED
  } catch (err) {
    console.warn('Weight delete failed:', err);
    setError("Couldn't delete. Please try again.");
    return;
  }
  dialog.close();
}

// --- Public API ---------------------------------------------------------------------

export async function openNewWeight() {
  if (!els) return;
  const last = await latestWeighIn().catch(() => null);
  if (sheet) return; // something else opened meanwhile
  openSheet({ mode: 'new', prefill: last?.kg ?? null });
}

export async function openWeightForEdit(id) {
  if (!els) return;
  try {
    const record = await getWeighIn(id);
    if (record) openSheet({ mode: 'edit', record });
  } catch (err) {
    console.warn('Could not open weigh-in:', err);
  }
}

export function initWeightSheet() {
  const dialogEl = document.getElementById('weight-sheet');
  if (!dialogEl) return;
  dialog = createSheet(dialogEl, { onClosed: onSheetClosed });
  els = {
    form: document.getElementById('weight-form'),
    heading: document.getElementById('weight-sheet-title'),
    kg: document.getElementById('weight-kg'),
    time: document.getElementById('weight-time'),
    error: document.getElementById('weight-error'),
    delete: document.getElementById('weight-delete'),
    save: document.getElementById('weight-save'),
  };

  els.form.addEventListener('submit', onSave);
  els.delete.addEventListener('click', onDelete);
  for (const input of [els.kg, els.time]) {
    input.addEventListener('input', () => {
      update();
      writeDraft();
    });
  }
  els.time.addEventListener('change', () => {
    update();
    writeDraft();
  });

  restoreDraft();
}
