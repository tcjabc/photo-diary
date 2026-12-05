// Add/edit water sheet (<dialog id="water-sheet">). Open it with
// openNewWater() (FAB, the Home widget's "Other") or openWaterForEdit(id)
// (Diet's water rows). Saving and deleting go through js/water.js, which
// dispatches WATER_CHANGED; this module never touches the lists.
//
// Fields: Amount (whole ml 1-5000, with one chip per bottle size from
// Settings that fills it in) and Time (defaults to now, may be earlier,
// never in the future). Save needs a valid amount.
//
// Open/close, backdrop, Escape, the sessionStorage draft and the
// keep-exact-time rule come from js/sheet.js (shared with the other
// sheets). The draft mirrors every field.
import {
  ML_MIN, ML_MAX, getBottles, getWater, saveWater, deleteWater, formatMl,
} from './water.js';
import { createSheet, createDraftStore, timeFromInput } from './sheet.js';
import { toDateTimeLocal } from './time.js';
import { newId } from './db.js';

const drafts = createDraftStore('photo-diary.waterDraft');

let els = null;
let dialog = null;
let sheet = null; // per-open state, see openSheet()

// --- Field values -------------------------------------------------------------------

function takenAtValue() {
  return timeFromInput(els.time.value, sheet.originalTakenAt);
}

// { value } (null when blank) or { error }.
function mlValue() {
  if (els.ml.validity.badInput) return { error: 'Enter the amount as a number of millilitres.' };
  const text = els.ml.value.trim();
  if (text === '') return { value: null };
  const n = Number(text);
  if (!Number.isInteger(n)) return { error: 'Enter whole millilitres.' };
  if (n < ML_MIN || n > ML_MAX) return { error: `Enter an amount from ${ML_MIN} to ${formatMl(ML_MAX)}.` };
  return { value: n };
}

function current() {
  const ml = mlValue();
  const takenAt = takenAtValue();
  let error = ml.error ?? '';
  if (!error && takenAt > Date.now()) error = "The time can't be in the future.";
  return { ml: ml.value ?? null, takenAt, error };
}

function setError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
}

function update() {
  if (!sheet) return;
  const { ml, error } = current();
  setError(error);
  els.save.disabled = sheet.saving || !ml || Boolean(error);
  els.delete.disabled = sheet.saving;
  for (const chip of els.presets.querySelectorAll('[data-ml]')) {
    chip.setAttribute('aria-pressed', String(Number(chip.dataset.ml) === ml));
  }
}

// --- Draft --------------------------------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    ml: els.ml.value,
    takenAt: takenAtValue(),
    time: els.time.value,
  });
}

async function restoreDraft() {
  const draft = drafts.read();
  if (!draft) return;
  if (draft.mode === 'edit') {
    const record = draft.id ? await getWater(draft.id).catch(() => null) : null;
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

function renderPresets() {
  els.presets.replaceChildren(...getBottles().map((b) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip-button';
    chip.dataset.ml = String(b.ml);
    chip.textContent = b.name ? `${b.name} · ${formatMl(b.ml)}` : formatMl(b.ml);
    return chip;
  }));
}

// mode: 'new' | 'edit'. `record` for edit; `draft` when restoring.
function openSheet({ mode, record = null, draft = null }) {
  sheet = {
    mode,
    record,
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? Date.now(),
    saving: false,
  };
  renderPresets();
  els.heading.textContent = mode === 'edit' ? 'Edit water' : 'Log water';
  els.ml.value = draft?.ml ?? (record ? String(record.ml) : '');
  els.time.value = draft?.time ?? toDateTimeLocal(sheet.originalTakenAt);
  els.time.max = toDateTimeLocal(Date.now());
  els.delete.hidden = mode !== 'edit';
  update();
  dialog.open();
  writeDraft();
}

function onSheetClosed() {
  sheet = null;
  els.ml.value = '';
  setError('');
  drafts.clear();
}

// --- Actions ------------------------------------------------------------------------

async function onSave(event) {
  event.preventDefault();
  if (!sheet || sheet.saving) return;
  const { ml, takenAt, error } = current();
  if (!ml || error) {
    update();
    return;
  }
  const record = sheet.mode === 'edit' ? { ...sheet.record } : { id: newId() };
  record.takenAt = takenAt;
  record.ml = ml;

  sheet.saving = true;
  update();
  try {
    await saveWater(record); // dispatches WATER_CHANGED
  } catch (err) {
    console.warn('Water save failed:', err);
    if (sheet) {
      sheet.saving = false;
      update();
      setError(err?.name === 'QuotaExceededError'
        ? 'Storage is full, so the water was not saved.'
        : "Couldn't save. Please try again.");
    }
    return;
  }
  dialog.close();
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm(`Delete ${formatMl(sheet.record.ml)} of water? This can’t be undone.`)) return;
  try {
    await deleteWater(sheet.record.id); // dispatches WATER_CHANGED
  } catch (err) {
    console.warn('Water delete failed:', err);
    setError("Couldn't delete. Please try again.");
    return;
  }
  dialog.close();
}

// --- Public API ---------------------------------------------------------------------

export function openNewWater() {
  if (els) openSheet({ mode: 'new' });
}

export async function openWaterForEdit(id) {
  if (!els) return;
  try {
    const record = await getWater(id);
    if (record) openSheet({ mode: 'edit', record });
  } catch (err) {
    console.warn('Could not open water entry:', err);
  }
}

export function initWaterSheet() {
  const dialogEl = document.getElementById('water-sheet');
  if (!dialogEl) return;
  dialog = createSheet(dialogEl, { onClosed: onSheetClosed });
  els = {
    form: document.getElementById('water-form'),
    heading: document.getElementById('water-sheet-title'),
    ml: document.getElementById('water-ml'),
    presets: document.getElementById('water-presets'),
    time: document.getElementById('water-time'),
    error: document.getElementById('water-error'),
    delete: document.getElementById('water-delete'),
    save: document.getElementById('water-save'),
  };

  els.form.addEventListener('submit', onSave);
  els.delete.addEventListener('click', onDelete);
  els.presets.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-ml]');
    if (!chip) return;
    els.ml.value = chip.dataset.ml;
    update();
    writeDraft();
  });
  for (const input of [els.ml, els.time]) {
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
