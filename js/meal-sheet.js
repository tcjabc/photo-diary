// Add/edit meal sheet (<dialog id="meal-sheet">), shared by every view.
// Open it with openNewMeal() (FAB) or openMealForEdit(id) (Diet, Home).
// Saving/deleting goes through meals.js, which dispatches MEALS_CHANGED so
// the visible view refreshes itself; this module never touches the lists.
//
// - The sheet shows the full photo through one blob URL, revoked when the
//   photo changes or the sheet closes.
// - Fields: title ("What did you have?"), photo, drink ("What did you
//   drink?") with its own photo, slot, time, feeling rating (js/rating.js
//   with FEELING_LABELS), details (stored as `note`). Save needs a title, a
//   photo, a drink or a drink photo (hasMealContent).
// - The drink photo goes through the same pipeline (processPhoto) and is
//   shown as a thumbnail with Replace / Remove; its blob URL is revoked when
//   it changes and when the sheet closes.
// - Draft safety: while the sheet is open, title/slot/time/feeling/details
//   are mirrored to
//   sessionStorage. If iOS reloads the app (e.g. while the camera is open),
//   the draft is restored and the sheet reopened on load, over whichever
//   view is showing. A photo that was picked but not saved can't be
//   restored (Blobs aren't in the draft); the sheet says so. The same goes
//   for the drink text (restored) and the drink photo (lost, with a note).
// - Drink section: two toggles, "Water bottle" and "Custom drink", both
//   allowed on one meal. Custom drink is the text and photo above (on for
//   a meal that has either; switching it off removes them on save). Water
//   bottle shows the shared level control (js/level-control.js) with the
//   live "−200 ml since last log" line, and saving the meal saves a level
//   record (js/water.js) at the meal's time with `mealId`: a new time moves
//   it, switching the toggle off deletes it. Deleting the meal keeps the
//   water record and only removes its mealId. The water level alone isn't
//   meal content (log it with Log water instead).
// - Eating window line under Time (js/window-flags.js): "During a 16:8 fast
//   that started …", "After the eating window, which closed at …" or "In
//   the eating window, open until …", from all fasts (loaded on open and on
//   fasts-changed) and the time, title and photo as they are in the form.
//   Hidden while the flags setting is off or there is no fast context.
// - Open/close, backdrop, Escape, the draft store and the keep-exact-time
//   rule come from js/sheet.js (shared with the fast sheet).
import {
  SLOTS, FEELING_LABELS, defaultSlotFor, getMeal, saveMeal, deleteMeal, requestPersistOnce,
  splitLegacyNote, hasMealContent, normalizeDrink, DRINK_MAX,
} from './meals.js';
import { mountRating } from './rating.js';
import {
  saveWater, deleteWater, findMealWater, unlinkMealWater, getDailyBottle, levelPreview, levelAt,
} from './water.js';
import { levelChangeText } from './water-levels.js';
import { mountLevelControl } from './level-control.js';
import { showToast } from './toast.js';
import { listAllFasts, getMealWindowFlag, FASTS_CHANGED } from './fasts.js';
import { windowFlagLine, windowFlagsShown, flagGlyph, WINDOW_FLAGS_CHANGED } from './window-flags.js';
import { processPhoto } from './image.js';
import { toDateTimeLocal } from './time.js';
import { newId } from './db.js';
import { createSheet, createDraftStore, timeFromInput } from './sheet.js';

const drafts = createDraftStore('photo-diary.mealDraft');

let els = null;
let dialog = null;       // shared open/close plumbing (js/sheet.js)
let feeling = null;      // rating control, see initMealSheet()
let level = null;        // water bottle level control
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
  return timeFromInput(els.time.value, sheet.originalTakenAt);
}

// A drink photo is present (a partial restore can leave only the thumb).
function hasDrinkPhoto() {
  return Boolean(sheet.drinkPhotoBlob || sheet.drinkThumbBlob);
}

// The custom drink as it will be saved (nothing while switched off).
function customDrink() {
  return sheet.customOn ? els.drink.value : '';
}

function waterError() {
  return sheet.waterOn ? level.read().error ?? '' : '';
}

function canSave() {
  return !sheet.processing && !sheet.drinkProcessing && !sheet.saving && !waterError()
    && hasMealContent({
      title: els.mealTitle.value,
      photoBlob: sheet.photoBlob,
      drink: customDrink(),
      drinkPhotoBlob: sheet.customOn && hasDrinkPhoto(),
    });
}

// --- Drink toggles and the water level ------------------------------------------

function showDrinkParts() {
  els.waterToggle.setAttribute('aria-pressed', String(sheet.waterOn));
  els.customToggle.setAttribute('aria-pressed', String(sheet.customOn));
  els.waterSection.hidden = !sheet.waterOn;
  els.customSection.hidden = !sheet.customOn;
}

// The live change line for the water level at the meal's time.
async function refreshWaterPreview() {
  if (!sheet?.waterOn) return;
  const token = ++sheet.waterToken;
  const levelMl = level.value;
  const takenAt = currentTakenAt();
  if (levelMl === null) {
    level.setChange('');
    return;
  }
  try {
    const info = await levelPreview({
      takenAt, levelMl, capacityMl: level.capacity,
      id: sheet.water?.id ?? null, createdAt: sheet.water?.createdAt ?? sheet.waterCreatedAt,
    });
    if (sheet && token === sheet.waterToken) level.setChange(levelChangeText(info));
  } catch (err) {
    console.warn('Could not work out the water change:', err);
  }
}

// Starts the level at the bottle's level just before the meal's time.
async function startWaterLevel() {
  const session = sheetSession;
  const start = await levelAt(currentTakenAt()).catch(() => null);
  if (session !== sheetSession || !sheet?.waterOn || level.text !== '') return;
  level.value = start ?? level.capacity;
  updateControls();
  refreshWaterPreview();
  writeDraft();
}

function onToggleWater() {
  sheet.waterOn = !sheet.waterOn;
  showDrinkParts();
  if (sheet.waterOn && level.text === '') startWaterLevel();
  updateControls();
  refreshWaterPreview();
  writeDraft();
}

function onToggleCustom() {
  sheet.customOn = !sheet.customOn;
  showDrinkParts();
  if (sheet.customOn) els.drink.focus();
  updateControls();
  writeDraft();
}

// Edit mode: the level logged with this meal, if any.
async function loadLinkedWater(record, draft) {
  const session = sheetSession;
  let water = null;
  try {
    water = await findMealWater(record.id, record.takenAt);
  } catch (err) {
    console.warn('Could not load the meal\'s water level:', err);
  }
  if (session !== sheetSession || !water) return;
  sheet.water = water;
  if (water.capacityMl) level.setCapacity(water.capacityMl);
  if (!draft) {
    sheet.waterOn = true;
    level.value = water.levelMl;
    showDrinkParts();
  }
  updateControls();
  refreshWaterPreview();
  writeDraft();
}

// After the meal is saved: create, move or delete its level record.
async function syncMealWater(meal) {
  const existing = sheet.water;
  if (sheet.waterOn) {
    const record = existing ? { ...existing } : { id: newId(), createdAt: sheet.waterCreatedAt };
    delete record.ml;
    Object.assign(record, {
      takenAt: meal.takenAt, kind: 'level', levelMl: level.value, capacityMl: level.capacity, mealId: meal.id,
    });
    await saveWater(record);
  } else if (existing) {
    await deleteWater(existing.id);
  }
}

// --- Eating window line --------------------------------------------------------------

async function loadFasts() {
  if (!sheet) return;
  const session = sheetSession;
  try {
    const fasts = await listAllFasts();
    if (session !== sheetSession || !sheet) return;
    sheet.fasts = fasts;
  } catch (err) {
    console.warn('Could not load fasts for the window line:', err);
  }
  refreshWindowLine();
}

function refreshWindowLine() {
  if (!sheet) return;
  const takenAt = currentTakenAt();
  const candidate = {
    takenAt,
    title: els.mealTitle.value,
    photoBlob: sheet.photoBlob,
    drink: customDrink(),
    drinkPhotoBlob: sheet.customOn && hasDrinkPhoto() ? true : null,
  };
  const result = sheet.fasts && Number.isFinite(takenAt)
    ? getMealWindowFlag(candidate, sheet.fasts, { showWindowFlags: windowFlagsShown() }) : null;
  const line = windowFlagLine(result, takenAt);
  els.windowLine.hidden = !line;
  if (!line) {
    els.windowLine.replaceChildren();
    delete els.windowLine.dataset.flag;
    return;
  }
  els.windowLine.dataset.flag = line.flag;
  els.windowLine.replaceChildren(...(line.flag === 'in-window' ? [] : [flagGlyph(line.flag)]), line.text);
}

function updateControls() {
  els.save.disabled = !canSave();
  refreshWindowLine();
  els.removePhoto.hidden = !sheet.photoBlob || sheet.processing;
  els.photoStatus.hidden = !sheet.processing;
  els.drinkStatus.hidden = !sheet.drinkProcessing;
  els.drinkRemove.hidden = !hasDrinkPhoto() || sheet.drinkProcessing;
  els.drinkPickText.textContent = hasDrinkPhoto() ? 'Replace' : 'Add drink photo';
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

// The drink thumbnail (the 360px thumb, or the photo if there is none).
function showDrinkPreview() {
  if (sheet.drinkPreviewUrl) {
    URL.revokeObjectURL(sheet.drinkPreviewUrl);
    sheet.drinkPreviewUrl = null;
  }
  const blob = sheet.drinkThumbBlob ?? sheet.drinkPhotoBlob;
  if (blob) {
    sheet.drinkPreviewUrl = URL.createObjectURL(blob);
    els.drinkPreview.src = sheet.drinkPreviewUrl;
    els.drinkPreview.hidden = false;
  } else {
    els.drinkPreview.removeAttribute('src');
    els.drinkPreview.hidden = true;
  }
}

// --- Draft (sessionStorage) -----------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    title: els.mealTitle.value,
    drink: els.drink.value,
    customOn: sheet.customOn,
    waterOn: sheet.waterOn,
    waterLevel: level.text,
    feeling: feeling.value,
    note: els.note.value,
    slot: currentSlot(),
    slotTouched: sheet.slotTouched,
    takenAt: currentTakenAt(),
    lostPhoto: sheet.photoChanged && Boolean(sheet.photoBlob),
    lostDrinkPhoto: sheet.drinkPhotoChanged && Boolean(sheet.drinkPhotoBlob),
  });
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
    drinkPhotoBlob: record?.drinkPhotoBlob ?? null,
    drinkThumbBlob: record?.drinkThumbBlob ?? null,
    drinkPhotoChanged: false,
    drinkProcessing: false,
    drinkPreviewUrl: null,
    slotTouched: Boolean(draft?.slotTouched ?? mode === 'edit'),
    customOn: Boolean(draft?.customOn ?? (normalizeDrink(record?.drink) || record?.drinkPhotoBlob || record?.drinkThumbBlob)),
    waterOn: Boolean(draft?.waterOn),
    water: null,              // the linked level record (edit mode, once loaded)
    waterCreatedAt: Date.now(),
    waterToken: 0,
    fasts: null,              // every fast, for the window line (loadFasts)
    processing: false,
    saving: false,
    previewUrl: null,
  };

  const takenAt = sheet.originalTakenAt;
  els.heading.textContent = mode === 'edit' ? 'Edit meal' : 'New meal';
  // An older entry with only a note opens with its first line as the title
  // and the rest as details, matching how the lists show it.
  // (Not for a meal with a drink: its drink is the title in the lists.)
  const legacy = !draft && record && !record.title?.trim() && record.note?.trim() && !normalizeDrink(record.drink)
    ? splitLegacyNote(record.note) : null;
  els.mealTitle.value = draft?.title ?? legacy?.title ?? record?.title ?? '';
  els.drink.value = draft?.drink ?? normalizeDrink(record?.drink);
  feeling.value = draft ? draft.feeling : record?.feeling;
  els.note.value = draft?.note ?? legacy?.details ?? record?.note ?? '';
  els.time.value = toDateTimeLocal(takenAt);
  setSlot(draft?.slot ?? record?.slot ?? defaultSlotFor(takenAt));
  els.delete.hidden = mode !== 'edit';
  const lost = [draft?.lostPhoto && 'photo', draft?.lostDrinkPhoto && 'drink photo'].filter(Boolean);
  setError(lost.length ? `The app reloaded and the new ${lost.join(' and ')} ${lost.length > 1 ? 'were' : 'was'} lost. Please add ${lost.length > 1 ? 'them' : 'it'} again.` : '');
  showPreview();
  showDrinkPreview();
  level.setCapacity(getDailyBottle().capacityMl);
  level.setChange('');
  level.text = draft?.waterLevel ?? '';
  showDrinkParts();
  updateControls();

  dialog.open();
  writeDraft();
  if (record) loadLinkedWater(record, draft);
  if (sheet.waterOn) refreshWaterPreview();
  loadFasts();
}

function closeSheet() {
  dialog.close();
}

// Runs once per open on every close (Save, Delete, Cancel, Escape,
// backdrop); see createSheet() in js/sheet.js.
function onSheetClosed() {
  sheetSession += 1;
  if (sheet?.previewUrl) URL.revokeObjectURL(sheet.previewUrl);
  if (sheet?.drinkPreviewUrl) URL.revokeObjectURL(sheet.drinkPreviewUrl);
  sheet = null;
  els.preview.removeAttribute('src');
  els.preview.hidden = true;
  els.drinkPreview.removeAttribute('src');
  els.drinkPreview.hidden = true;
  els.mealTitle.value = '';
  els.drink.value = '';
  level.text = '';
  level.setChange('');
  feeling.value = null;
  els.note.value = '';
  setError('');
  drafts.clear();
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

async function onDrinkPhotoPicked(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !sheet) return;

  const session = sheetSession;
  sheet.drinkProcessing = true;
  setError('');
  updateControls();
  try {
    const { photoBlob, thumbBlob } = await processPhoto(file);
    if (session !== sheetSession) return; // sheet closed meanwhile
    sheet.drinkPhotoBlob = photoBlob;
    sheet.drinkThumbBlob = thumbBlob;
    sheet.drinkPhotoChanged = true;
    showDrinkPreview();
  } catch (err) {
    console.warn('Drink photo processing failed:', err);
    if (session === sheetSession) setError("Couldn't read that photo. Try another one.");
  } finally {
    if (session === sheetSession) {
      sheet.drinkProcessing = false;
      updateControls();
      writeDraft();
    }
  }
}

function onRemoveDrinkPhoto() {
  sheet.drinkPhotoBlob = null;
  sheet.drinkThumbBlob = null;
  sheet.drinkPhotoChanged = true;
  showDrinkPreview();
  updateControls();
  writeDraft();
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

  const drink = normalizeDrink(customDrink());
  if (drink) record.drink = drink;
  else delete record.drink;

  for (const key of ['drinkPhotoBlob', 'drinkThumbBlob']) {
    if (sheet.customOn && sheet[key]) record[key] = sheet[key];
    else delete record[key];
  }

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
  try {
    await syncMealWater(record); // dispatches WATER_CHANGED
  } catch (err) {
    console.warn('Meal water save failed:', err);
    showToast("The meal was saved, but its water level wasn't. Edit the meal to try again.");
  }
  requestPersistOnce();
  closeSheet();
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm('Delete this meal? This can’t be undone.')) return;
  const { id, takenAt } = sheet.record;
  try {
    await deleteMeal(id); // dispatches MEALS_CHANGED
  } catch (err) {
    console.warn('Delete failed:', err);
    setError("Couldn't delete the meal. Please try again.");
    return;
  }
  // Its water level stays (it's still water drunk), just without the link.
  unlinkMealWater(id, takenAt).catch((err) => console.warn('Could not unlink the water level:', err));
  closeSheet();
}

async function restoreDraft() {
  const draft = drafts.read();
  if (!draft) return;
  if (draft.mode === 'edit') {
    const record = draft.id ? await getMeal(draft.id).catch(() => null) : null;
    if (!record) {
      drafts.clear();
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
  const dialogEl = document.getElementById('meal-sheet');
  if (!dialogEl) return;
  dialog = createSheet(dialogEl, { onClosed: onSheetClosed });
  els = {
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
    windowLine: document.getElementById('meal-window-flag'),
    note: document.getElementById('meal-note'),
    drink: document.getElementById('meal-drink'),
    drinkPreview: document.getElementById('meal-drink-preview'),
    drinkStatus: document.getElementById('meal-drink-status'),
    drinkInput: document.getElementById('meal-drink-photo'),
    drinkPickText: document.getElementById('meal-drink-pick-text'),
    drinkRemove: document.getElementById('meal-drink-remove'),
    waterToggle: document.getElementById('meal-water-toggle'),
    customToggle: document.getElementById('meal-custom-toggle'),
    waterSection: document.getElementById('meal-water-section'),
    customSection: document.getElementById('meal-custom-section'),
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

  level = mountLevelControl(document.getElementById('meal-water-level'), {
    id: 'meal-water-level',
    onChange: () => {
      updateControls();
      const error = waterError();
      if (error && level.text !== '') setError(error);
      else if (els.error.textContent === sheet?.lastWaterError) setError('');
      if (sheet) sheet.lastWaterError = error;
      refreshWaterPreview();
      writeDraft();
    },
  });
  els.waterToggle.addEventListener('click', onToggleWater);
  els.customToggle.addEventListener('click', onToggleCustom);

  els.form.addEventListener('submit', onSave);
  els.cameraInput.addEventListener('change', onPhotoPicked);
  els.libraryInput.addEventListener('change', onPhotoPicked);
  els.removePhoto.addEventListener('click', onRemovePhoto);
  els.drinkInput.addEventListener('change', onDrinkPhotoPicked);
  els.drinkRemove.addEventListener('click', onRemoveDrinkPhoto);
  els.drink.maxLength = DRINK_MAX;
  els.drink.addEventListener('input', () => {
    updateControls();
    writeDraft();
  });
  els.drink.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      els.drink.blur();
    }
  });
  els.delete.addEventListener('click', onDelete);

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
  els.time.addEventListener('input', refreshWindowLine);
  els.time.addEventListener('change', () => {
    refreshWindowLine();
    if (!sheet.slotTouched) setSlot(defaultSlotFor(currentTakenAt()));
    refreshWaterPreview();
    writeDraft();
  });

  window.addEventListener(FASTS_CHANGED, () => {
    if (sheet) loadFasts();
  });
  window.addEventListener(WINDOW_FLAGS_CHANGED, refreshWindowLine);

  restoreDraft();
}
