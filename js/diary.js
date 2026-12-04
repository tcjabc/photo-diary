// Diary tab: day-grouped meal list and the add/edit sheet (<dialog>).
//
// Memory rules (iPhone):
// - Blob URLs are created only for thumbnails that scroll near the viewport
//   (IntersectionObserver), and all of them are revoked whenever the list
//   re-renders or the Diary tab is left. The list DOM is emptied on leave.
// - The list loads newest-first in pages (PAGE_SIZE meals); "Show older"
//   loads the next page.
// - The sheet shows the full photo through one blob URL, revoked when the
//   photo changes or the sheet closes.
//
// Draft safety: while the sheet is open, note/slot/time are mirrored to
// sessionStorage. If iOS reloads the app (e.g. while the camera is open),
// the draft is restored and the sheet reopened on load. A photo that was
// picked but not saved can't be restored (Blobs aren't in the draft).
import {
  SLOTS, slotLabel, defaultSlotFor, getMeal, saveMeal, deleteMeal,
  listMealsNewestFirst, requestPersistOnce,
} from './meals.js';
import { processPhoto } from './image.js';
import { dateKey, formatTime, formatDayHeading, toDateTimeLocal, fromDateTimeLocal } from './time.js';
import { newId } from './db.js';

const PAGE_SIZE = 30;
const DRAFT_KEY = 'photo-diary.mealDraft';
const THUMB_ROOT_MARGIN = '300px 0px';

let els = null;

// --- List state ---------------------------------------------------------------

let active = false;          // Diary tab is showing
let loaded = [];             // meals loaded so far, newest first
let loadedIds = new Set();
let hasMore = false;
let renderToken = 0;         // ignores stale async loads
const listUrls = new Set();  // blob URLs currently used by the list
const thumbBlobs = new WeakMap(); // <img> -> Blob, until it gets a URL
let observer = null;

// --- Sheet state --------------------------------------------------------------

let sheet = null;            // per-open state, see openSheet()
let sheetSession = 0;        // ignores photo results from a closed sheet

// =============================================================================
// List
// =============================================================================

function revokeListUrls() {
  for (const url of listUrls) URL.revokeObjectURL(url);
  listUrls.clear();
}

function teardownList() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  revokeListUrls();
  els.list.replaceChildren();
  els.loadMore.hidden = true;
}

function ensureObserver() {
  if (observer || typeof IntersectionObserver !== 'function') return;
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      attachThumb(entry.target);
      observer.unobserve(entry.target);
    }
  }, { rootMargin: THUMB_ROOT_MARGIN });
}

function attachThumb(img) {
  const blob = thumbBlobs.get(img);
  if (!blob || img.getAttribute('src')) return;
  const url = URL.createObjectURL(blob);
  listUrls.add(url);
  img.src = url;
  thumbBlobs.delete(img);
}

// Loads up to `limit` meals older than (or tied with) the oldest loaded one.
async function fetchPage(limit) {
  const oldest = loaded.length ? loaded[loaded.length - 1].takenAt : Infinity;
  // Inclusive bound: skip meals already loaded that share the timestamp
  // (backdated entries are minute-precise, so ties happen).
  const ties = loaded.filter((m) => m.takenAt === oldest).length;
  const rows = await listMealsNewestFirst({ upper: oldest, limit: limit + ties + 1 });
  const fresh = rows.filter((m) => !loadedIds.has(m.id));
  hasMore = fresh.length > limit;
  for (const meal of fresh.slice(0, limit)) {
    loaded.push(meal);
    loadedIds.add(meal.id);
  }
}

async function reloadList({ keepCount = false } = {}) {
  if (!active) return;
  const token = ++renderToken;
  const limit = keepCount ? Math.max(PAGE_SIZE, loaded.length) : PAGE_SIZE;
  loaded = [];
  loadedIds = new Set();
  try {
    await fetchPage(limit);
  } catch (err) {
    console.warn('Could not load meals:', err);
    if (token !== renderToken || !active) return;
    teardownList();
    els.list.append(messageCard("Couldn't load your meals. Try reopening the app."));
    return;
  }
  if (token !== renderToken || !active) return;
  renderList();
}

async function loadOlder() {
  els.loadMore.disabled = true;
  const token = renderToken;
  try {
    await fetchPage(PAGE_SIZE);
  } catch (err) {
    console.warn('Could not load older meals:', err);
  } finally {
    els.loadMore.disabled = false;
  }
  if (token === renderToken && active) renderList();
}

function messageCard(text) {
  const div = document.createElement('div');
  div.className = 'card placeholder';
  div.textContent = text;
  return div;
}

function renderList() {
  teardownList();

  if (loaded.length === 0) {
    els.list.append(messageCard('No meals yet. Tap “Add meal” to log a photo or a note.'));
    return;
  }

  ensureObserver();

  // Group by local day; `loaded` is newest first, so groups come out newest
  // day first. Within a day, show entries in time order (oldest first).
  const groups = new Map();
  for (const meal of loaded) {
    const key = dateKey(meal.takenAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(meal);
  }

  const frag = document.createDocumentFragment();
  for (const [key, meals] of groups) {
    const section = document.createElement('section');
    section.className = 'day-group';
    const heading = document.createElement('h2');
    heading.textContent = formatDayHeading(key);
    const grid = document.createElement('div');
    grid.className = 'meal-grid';
    for (let i = meals.length - 1; i >= 0; i -= 1) grid.append(mealCard(meals[i]));
    section.append(heading, grid);
    frag.append(section);
  }
  els.list.append(frag);
  els.loadMore.hidden = !hasMore;
}

function mealCard(meal) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'meal-card';
  card.dataset.id = meal.id;

  const thumb = meal.thumbBlob || meal.photoBlob;
  const label = slotLabel(meal.slot);
  const time = formatTime(meal.takenAt);

  if (thumb) {
    const img = document.createElement('img');
    img.className = 'meal-thumb';
    img.alt = `${label} photo, ${time}`;
    img.decoding = 'async';
    thumbBlobs.set(img, thumb);
    if (observer) observer.observe(img);
    else attachThumb(img); // no IntersectionObserver: attach immediately
    card.append(img);
  } else {
    card.classList.add('is-text');
  }

  const meta = document.createElement('span');
  meta.className = 'meal-meta';
  const slotEl = document.createElement('span');
  slotEl.className = 'meal-slot';
  slotEl.textContent = label;
  const timeEl = document.createElement('span');
  timeEl.textContent = time;
  meta.append(slotEl, timeEl);
  card.append(meta);

  if (meal.note) {
    const note = document.createElement('span');
    note.className = 'meal-note';
    note.textContent = meal.note;
    card.append(note);
  }

  card.setAttribute('aria-label', `Edit ${label}, ${time}${meal.note ? `: ${meal.note}` : ''}`);
  return card;
}

// =============================================================================
// Sheet
// =============================================================================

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
    && (Boolean(sheet.photoBlob) || els.note.value.trim() !== '');
}

function updateSheetControls() {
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

function writeDraft() {
  if (!sheet) return;
  const draft = {
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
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

// mode: 'new' | 'edit'. `record` for edit; `draft` when restoring.
function openSheet({ mode, record = null, draft = null }) {
  sheetSession += 1;
  const openedAt = Date.now();
  sheet = {
    mode,
    record,
    openedAt,
    // Exact timestamp kept while the time field still shows its minute, so
    // saving without touching the field keeps seconds/ms.
    originalTakenAt: draft?.takenAt ?? record?.takenAt ?? openedAt,
    photoBlob: record?.photoBlob ?? null,
    thumbBlob: record?.thumbBlob ?? null,
    photoChanged: false,
    slotTouched: Boolean(draft?.slotTouched ?? mode === 'edit'),
    processing: false,
    saving: false,
    previewUrl: null,
  };

  const takenAt = sheet.originalTakenAt;
  els.title.textContent = mode === 'edit' ? 'Edit meal' : 'New meal';
  els.note.value = draft?.note ?? record?.note ?? '';
  els.time.value = toDateTimeLocal(takenAt);
  setSlot(draft?.slot ?? record?.slot ?? defaultSlotFor(takenAt));
  els.delete.hidden = mode !== 'edit';
  setError(draft?.lostPhoto ? 'The app reloaded and the new photo was lost. Please add it again.' : '');
  showPreview();
  updateSheetControls();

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
  els.note.value = '';
  setError('');
  clearDraft();
}

async function onPhotoPicked(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = ''; // so picking the same file again still fires 'change'
  if (!file || !sheet) return;

  const session = sheetSession;
  sheet.processing = true;
  setError('');
  updateSheetControls();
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
      updateSheetControls();
      writeDraft();
    }
  }
}

function onRemovePhoto() {
  sheet.photoBlob = null;
  sheet.thumbBlob = null;
  sheet.photoChanged = true;
  showPreview();
  updateSheetControls();
  writeDraft();
}

async function onSave(event) {
  event.preventDefault();
  if (!sheet || !canSave()) return;

  const record = sheet.mode === 'edit' ? { ...sheet.record } : { id: newId() };
  record.takenAt = currentTakenAt();
  record.slot = currentSlot();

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
  updateSheetControls();
  try {
    await saveMeal(record);
  } catch (err) {
    console.warn('Save failed:', err);
    if (sheet) {
      sheet.saving = false;
      setError(err?.name === 'QuotaExceededError'
        ? 'Storage is full, so the meal was not saved.'
        : "Couldn't save the meal. Please try again.");
      updateSheetControls();
    }
    return;
  }
  requestPersistOnce();
  closeSheet();
  reloadList({ keepCount: true });
}

async function onDelete() {
  if (!sheet || sheet.mode !== 'edit') return;
  if (!window.confirm('Delete this meal? This can’t be undone.')) return;
  try {
    await deleteMeal(sheet.record.id);
  } catch (err) {
    console.warn('Delete failed:', err);
    setError("Couldn't delete the meal. Please try again.");
    return;
  }
  closeSheet();
  reloadList({ keepCount: true });
}

async function openForEdit(id) {
  try {
    const record = await getMeal(id);
    if (record) openSheet({ mode: 'edit', record });
  } catch (err) {
    console.warn('Could not open meal:', err);
  }
}

async function restoreDraft() {
  const draft = readDraft();
  if (!draft) return;
  if (location.hash !== '#diary') location.hash = '#diary';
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

// =============================================================================
// Init
// =============================================================================

export function initDiary() {
  const dialog = document.getElementById('meal-sheet');
  if (!dialog) return;
  els = {
    list: document.getElementById('meal-list'),
    loadMore: document.getElementById('meal-load-more'),
    addBtn: document.getElementById('meal-add'),
    dialog,
    form: document.getElementById('meal-form'),
    title: document.getElementById('meal-sheet-title'),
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

  els.addBtn.addEventListener('click', () => openSheet({ mode: 'new' }));
  els.loadMore.addEventListener('click', loadOlder);
  els.list.addEventListener('click', (event) => {
    const card = event.target.closest('.meal-card');
    if (card) openForEdit(card.dataset.id);
  });

  els.form.addEventListener('submit', onSave);
  els.cameraInput.addEventListener('change', onPhotoPicked);
  els.libraryInput.addEventListener('change', onPhotoPicked);
  els.removePhoto.addEventListener('click', onRemovePhoto);
  els.delete.addEventListener('click', onDelete);
  for (const btn of dialog.querySelectorAll('[data-sheet-close]')) {
    btn.addEventListener('click', closeSheet);
  }

  els.note.addEventListener('input', () => {
    updateSheetControls();
    writeDraft();
  });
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

  // View lifecycle from app.js: render on enter, free everything on leave.
  window.addEventListener('viewchange', (event) => {
    const isDiary = event.detail?.view === 'diary';
    if (isDiary && !active) {
      active = true;
      reloadList();
    } else if (!isDiary && active) {
      active = false;
      renderToken += 1;
      teardownList();
    }
  });

  restoreDraft();
}
