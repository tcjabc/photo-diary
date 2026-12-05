// Add/edit water sheet (<dialog id="water-sheet">), one dialog for the three
// kinds of water record (js/water.js):
//   level   (the default) how much is left in the daily bottle, with the
//           shared level control (js/level-control.js): it starts at the
//           bottle's current level, and a live line says what the reading
//           means ("−200 ml since last log"). "Refilled" logs a refill at
//           the sheet's time and closes. "Add ml instead" switches to…
//   amount  the old form: whole ml 1-5000 with the quick amounts from
//           Settings as chips ("Log level instead" switches back).
//   refill  edit only: the time of a refill.
// Time defaults to now, may be earlier, never in the future.
//
// Open it with openNewWater() (FAB "Log water", the widget's Log level),
// openNewWaterAmount() (the widget's Add ml) or openWaterForEdit(id)
// (Diet's water rows; a level logged with a meal opens that meal instead,
// since the meal owns its time).
//
// New records get a toast with Undo (deletes that record): "Logged 600 ml
// left", "Added 250 ml", "Refilled". Edit mode has Delete with a confirm.
// Saving and deleting go through js/water.js (WATER_CHANGED).
//
// Open/close, backdrop, Escape, the sessionStorage draft and the
// keep-exact-time rule come from js/sheet.js. The draft mirrors every field.
import {
  ML_MIN, ML_MAX, getBottles, getDailyBottle, getWater, saveWater, deleteWater, formatMl,
  levelPreview, levelAt,
} from './water.js';
import { levelChangeText, waterKind, KIND_AMOUNT, KIND_LEVEL, KIND_REFILL } from './water-levels.js';
import { mountLevelControl } from './level-control.js';
import { getMeal } from './meals.js';
import { openMealForEdit } from './meal-sheet.js';
import { createSheet, createDraftStore, reopenDraft, timeFromInput } from './sheet.js';
import { showUndoToast } from './toast.js';
import { toDateTimeLocal } from './time.js';
import { newId } from './db.js';

const drafts = createDraftStore('photo-diary.waterDraft');

let els = null;
let dialog = null;
let level = null; // the level control
let sheet = null; // per-open state, see openSheet()

const HEADINGS = {
  new: { [KIND_LEVEL]: 'Log water level', [KIND_AMOUNT]: 'Add water', [KIND_REFILL]: 'Refill' },
  edit: { [KIND_LEVEL]: 'Edit water level', [KIND_AMOUNT]: 'Edit water', [KIND_REFILL]: 'Edit refill' },
};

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

// { value, takenAt, error }: value = ml (amount), levelMl (level) or true (refill).
function current() {
  const takenAt = takenAtValue();
  let value = true;
  let error = '';
  if (sheet.kind === KIND_AMOUNT) {
    const ml = mlValue();
    value = ml.value ?? null;
    error = ml.error ?? '';
  } else if (sheet.kind === KIND_LEVEL) {
    const read = level.read();
    value = read.value ?? null;
    error = read.error ?? '';
  }
  if (!error && takenAt > Date.now()) error = "The time can't be in the future.";
  return { value, takenAt, error };
}

function setError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
}

function update() {
  if (!sheet) return;
  const { value, error } = current();
  // A blank level field only says so once something was typed.
  setError(sheet.kind === KIND_LEVEL && level.text === '' ? '' : error);
  els.save.disabled = sheet.saving || value === null || Boolean(error);
  els.delete.disabled = sheet.saving;
  els.refill.disabled = sheet.saving;
  for (const chip of els.presets.querySelectorAll('[data-ml]')) {
    chip.setAttribute('aria-pressed', String(Number(chip.dataset.ml) === value));
  }
  refreshPreview();
}

// The live "−200 ml since last log" line (level kind only).
async function refreshPreview() {
  if (!sheet || sheet.kind !== KIND_LEVEL) return;
  const token = ++sheet.previewToken;
  const levelMl = level.value;
  const takenAt = takenAtValue();
  if (levelMl === null || takenAt > Date.now()) {
    level.setChange('');
    return;
  }
  try {
    const info = await levelPreview({
      takenAt, levelMl, capacityMl: sheet.capacityMl, id: sheet.record?.id ?? null,
      createdAt: sheet.record?.createdAt ?? sheet.createdAt,
    });
    if (sheet && token === sheet.previewToken) level.setChange(levelChangeText(info));
  } catch (err) {
    console.warn('Could not work out the change:', err);
  }
}

// --- Draft --------------------------------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    kind: sheet.kind,
    id: sheet.record?.id ?? null,
    ml: els.ml.value,
    level: level.text,
    takenAt: takenAtValue(),
    time: els.time.value,
  });
}

function restoreDraft() {
  return reopenDraft(drafts, { load: getWater, open: openSheet });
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

// Shows the parts for sheet.kind.
function showKind() {
  const { kind, mode } = sheet;
  els.heading.textContent = HEADINGS[mode][kind];
  els.levelSection.hidden = kind !== KIND_LEVEL;
  els.amountSection.hidden = kind !== KIND_AMOUNT;
  els.refillText.hidden = kind !== KIND_REFILL;
  // Switching kinds and "Refilled" only while adding.
  els.alt.hidden = mode !== 'new';
  els.switch.textContent = kind === KIND_AMOUNT ? 'Log level instead' : 'Add ml instead';
}

// mode: 'new' | 'edit'. kind for new sheets; `record` for edit; `draft`
// when restoring; `startLevel` = the bottle's level before now.
function openSheet({ mode, kind = KIND_LEVEL, record = null, draft = null, startLevel = null }) {
  const bottle = getDailyBottle();
  sheet = {
    mode,
    kind: draft?.kind ?? (record ? waterKind(record) : kind),
    record,
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? Date.now(),
    // A record keeps the bottle size it was logged with.
    capacityMl: record?.capacityMl ?? bottle.capacityMl,
    createdAt: Date.now(),
    saving: false,
    previewToken: 0,
  };
  renderPresets();
  els.refillText.textContent = `The ${bottle.name} was refilled: it counts as full again.`;
  level.setCapacity(sheet.capacityMl);
  level.setChange('');
  if (draft) level.text = draft.level ?? '';
  else if (record?.levelMl !== undefined) level.value = record.levelMl;
  else level.value = Math.min(startLevel ?? sheet.capacityMl, sheet.capacityMl);
  els.ml.value = draft?.ml ?? (record?.ml !== undefined ? String(record.ml) : '');
  els.time.value = draft?.time ?? toDateTimeLocal(sheet.originalTakenAt);
  els.time.max = toDateTimeLocal(Date.now());
  els.delete.hidden = mode !== 'edit';
  showKind();
  setError('');
  update();
  dialog.open();
  writeDraft();
}

function onSheetClosed() {
  sheet = null;
  els.ml.value = '';
  level.value = null;
  level.setChange('');
  setError('');
  drafts.clear();
}

function switchKind() {
  if (!sheet || sheet.mode !== 'new') return;
  sheet.kind = sheet.kind === KIND_AMOUNT ? KIND_LEVEL : KIND_AMOUNT;
  showKind();
  update();
  writeDraft();
  (sheet.kind === KIND_AMOUNT ? els.ml : level).focus();
}

// --- Actions ------------------------------------------------------------------------

function undoToast(record) {
  const kind = waterKind(record);
  const [message, undone] = kind === KIND_LEVEL
    ? [`Logged ${formatMl(record.levelMl)} left`, 'Removed the level']
    : kind === KIND_REFILL
      ? ['Refilled', 'Removed the refill']
      : [`Added ${formatMl(record.ml)}`, `Removed ${formatMl(record.ml)}`];
  showUndoToast(message, { undo: () => deleteWater(record.id), undoneMessage: undone });
}

// Saves `record`; closes the sheet and shows the Undo toast for new ones.
async function store(record) {
  const isNew = sheet.mode !== 'edit';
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
  if (isNew) undoToast(record);
}

// A fresh record of `kind` at the sheet's time, or a copy of the one being
// edited with the other kinds' fields removed.
function baseRecord(kind, takenAt) {
  const record = sheet.mode === 'edit'
    ? { ...sheet.record }
    : { id: newId(), createdAt: sheet.createdAt };
  for (const key of ['ml', 'levelMl']) delete record[key];
  record.takenAt = takenAt;
  if (kind === KIND_AMOUNT) delete record.kind;
  else record.kind = kind;
  if (kind === KIND_AMOUNT) delete record.capacityMl;
  else record.capacityMl = sheet.capacityMl;
  return record;
}

async function onSave(event) {
  event.preventDefault();
  if (!sheet || sheet.saving) return;
  const { value, takenAt, error } = current();
  if (value === null || error) {
    setError(error);
    update();
    return;
  }
  const record = baseRecord(sheet.kind, takenAt);
  if (sheet.kind === KIND_AMOUNT) record.ml = value;
  if (sheet.kind === KIND_LEVEL) record.levelMl = value;
  await store(record);
}

async function onRefill() {
  if (!sheet || sheet.saving || sheet.mode !== 'new') return;
  const takenAt = takenAtValue();
  if (takenAt > Date.now()) {
    setError("The time can't be in the future.");
    return;
  }
  await store(baseRecord(KIND_REFILL, takenAt));
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  const kind = waterKind(sheet.record);
  const what = kind === KIND_LEVEL
    ? `the level of ${formatMl(sheet.record.levelMl)}`
    : kind === KIND_REFILL ? 'this refill' : `${formatMl(sheet.record.ml)} of water`;
  if (!window.confirm(`Delete ${what}? This can’t be undone.`)) return;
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

// The level sheet, starting at the bottle's current level.
export async function openNewWater() {
  if (!els) return;
  const start = await levelAt(Date.now()).catch(() => null);
  if (!sheet) openSheet({ mode: 'new', kind: KIND_LEVEL, startLevel: start });
}

// The "Add ml" form.
export function openNewWaterAmount() {
  if (els) openSheet({ mode: 'new', kind: KIND_AMOUNT });
}

export async function openWaterForEdit(id) {
  if (!els) return;
  try {
    const record = await getWater(id);
    if (!record) return;
    if (record.mealId && await getMeal(record.mealId).catch(() => null)) {
      openMealForEdit(record.mealId);
      return;
    }
    openSheet({ mode: 'edit', record });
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
    levelSection: document.getElementById('water-level-section'),
    amountSection: document.getElementById('water-amount-section'),
    refillText: document.getElementById('water-refill-text'),
    ml: document.getElementById('water-ml'),
    presets: document.getElementById('water-presets'),
    time: document.getElementById('water-time'),
    alt: document.getElementById('water-alt'),
    refill: document.getElementById('water-refill'),
    switch: document.getElementById('water-switch'),
    error: document.getElementById('water-error'),
    delete: document.getElementById('water-delete'),
    save: document.getElementById('water-save'),
  };
  level = mountLevelControl(document.getElementById('water-level'), {
    id: 'water-level',
    onChange: () => {
      update();
      writeDraft();
    },
  });

  els.form.addEventListener('submit', onSave);
  els.delete.addEventListener('click', onDelete);
  els.refill.addEventListener('click', onRefill);
  els.switch.addEventListener('click', switchKind);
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
