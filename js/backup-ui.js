// Settings > "Backup and restore": last backup, counts, storage status,
// Back up (two taps: prepare, then share) and Restore (check, summary,
// import). Feature logic lives in js/backup.js and js/restore.js.
//
// iOS needs a fresh tap for navigator.share(), and building the zip takes
// time, so "Back up" only prepares the file; the share sheet opens from the
// "Share backup (X MB)" button. Without file sharing, a download link with
// the same file is offered instead. lastBackupAt is set only when the
// share resolves or the download link is tapped; cancelling the share
// sheet (AbortError) changes nothing.
//
// "Export CSV" (js/csv-export.js) uses the same two taps and the same
// share/download step (offerFile), but it is not a backup: its onSaved
// does nothing, so lastBackupAt, backup-saved and the reminder stay as
// they are.
import { STORES, countMatching } from './db.js';
import { getSetting, setSetting } from './settings.js';
import { MEALS_CHANGED } from './meals.js';
import { FASTS_CHANGED } from './fasts.js';
import { WORKOUTS_CHANGED } from './workouts.js';
import { WATER_CHANGED } from './water.js';
import { WEIGHT_CHANGED } from './weight.js';
import { createBackup, countEntries, BACKUP_SAVED } from './backup.js';
import { createCsvExport } from './csv-export.js';
import { readBackup, importBackup, BackupError } from './restore.js';
import { formatDateTime, formatRelative } from './time.js';

let els = null;
let active = false;
let busy = false;
let prepared = null;      // { file, url?, offer } a built backup or CSV export waiting to be shared
let pendingReveal = false;

const STORE_NOUNS = {
  [STORES.meals]: ['meal', 'meals'],
  [STORES.fasts]: ['fast', 'fasts'],
  [STORES.workouts]: ['workout', 'workouts'],
  [STORES.weighIns]: ['weigh-in', 'weigh-ins'],
  [STORES.rules]: ['weekly rule', 'weekly rules'],
  [STORES.water]: ['water entry', 'water entries'],
};

function plural(n, [one, many]) {
  return `${n} ${n === 1 ? one : many}`;
}

// Decimal units, like the Files app: "0.4 MB", "45 MB", "1.2 GB".
export function formatBytes(bytes) {
  const mb = bytes / 1e6;
  if (mb >= 1000) return `${(mb / 1000).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  return `${Math.max(mb, 0.1).toFixed(1)} MB`;
}

function button(label, { primary = false, onClick } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  if (primary) btn.className = 'primary';
  btn.addEventListener('click', onClick);
  return btn;
}

function stack(...lines) {
  return lines.filter(Boolean).map((text) => {
    const span = document.createElement('span');
    span.textContent = text;
    return span;
  });
}

// --- Status rows -------------------------------------------------------------

function renderLastBackup() {
  const last = getSetting('lastBackupAt');
  els.last.replaceChildren(...(last
    ? stack(formatRelative(last), formatDateTime(last))
    : stack('Never')));
}

async function renderCounts() {
  try {
    // Photos = meal photos plus drink photos.
    const [entries, mealPhotos, drinkPhotos] = await Promise.all([
      countEntries(),
      countMatching(STORES.meals, (m) => Boolean(m.photoBlob)),
      countMatching(STORES.meals, (m) => Boolean(m.drinkPhotoBlob)),
    ]);
    const photos = mealPhotos + drinkPhotos;
    els.counts.textContent = `${plural(entries, ['entry', 'entries'])} · ${plural(photos, ['photo', 'photos'])}`;
  } catch (err) {
    console.warn('Could not count entries:', err);
    els.counts.textContent = 'Unknown';
  }
}

async function renderStorage() {
  const storage = navigator.storage;
  if (!storage?.persisted && !storage?.estimate) {
    els.storage.replaceChildren(...stack('Not available'));
    els.persistRow.hidden = true;
    return;
  }
  const persisted = storage.persisted ? await storage.persisted().catch(() => false) : false;
  const estimate = storage.estimate ? await storage.estimate().catch(() => null) : null;
  els.storage.replaceChildren(...stack(
    persisted ? 'Protected' : 'Not guaranteed',
    Number.isFinite(estimate?.usage) ? `Using ${formatBytes(estimate.usage)}` : '',
  ));
  els.persistRow.hidden = persisted || !storage.persist;
}

function renderStatus() {
  renderLastBackup();
  renderCounts();
  renderStorage();
}

async function requestPersist() {
  els.persist.disabled = true;
  let granted = false;
  try {
    granted = await navigator.storage.persist();
  } catch (err) {
    console.warn('persist() failed:', err);
  }
  els.persist.disabled = false;
  if (!granted) {
    els.persistNote.textContent = 'Not granted. The system decides this; keep the app on your Home Screen and back up regularly.';
    els.persist.textContent = 'Try again';
  }
  renderStorage();
}

// --- Panel ---------------------------------------------------------------------

function setBusy(value) {
  busy = value;
  els.start.disabled = value;
  els.csvStart.disabled = value;
  els.restoreInput.disabled = value;
  if (value) els.restorePick.setAttribute('aria-disabled', 'true');
  else els.restorePick.removeAttribute('aria-disabled');
}

// progress: null (hidden), { done, total }, or true (indeterminate).
function showPanel({ message, progress = null, summary = null, actions = [] }) {
  els.panel.hidden = false;
  els.message.textContent = message;
  els.progress.hidden = !progress;
  if (progress && progress !== true && progress.total > 0) {
    els.progress.max = progress.total;
    els.progress.value = progress.done;
  } else {
    els.progress.removeAttribute('value'); // indeterminate
  }
  els.summary.hidden = !summary;
  els.summary.replaceChildren(...(summary ?? []).map((line) => {
    const li = document.createElement('li');
    li.textContent = line;
    return li;
  }));
  els.actions.replaceChildren(...actions);
  els.actions.hidden = actions.length === 0;
}

function closeButton(label = 'Done') {
  return button(label, { onClick: closePanel });
}

function closePanel() {
  discardPrepared();
  els.panel.hidden = true;
}

function discardPrepared() {
  if (prepared?.url) URL.revokeObjectURL(prepared.url);
  prepared = null;
}

// --- Offering a prepared file (backup and CSV export) ------------------------------

function canShareFile(file) {
  try {
    return typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [file] }));
  } catch {
    return false;
  }
}

// Shows the prepared file's share button (or, without file sharing, a
// download link). `prepared`: { file, url?, offer } where offer holds the
// texts and onSaved, which runs once the share resolves or the download
// link is tapped (never on a cancelled share sheet):
//   share, download   button labels without the size ("Share backup")
//   size              the size text for the labels ("12 MB")
//   ready, readyDownload, downloaded, cancelled, blocked, shareFailed, saved
function offerFile({ note = '' } = {}) {
  const { file, offer } = prepared;
  if (canShareFile(file)) {
    showPanel({
      message: note || offer.ready,
      actions: [button(`${offer.share} (${offer.size})`, { primary: true, onClick: shareFile }), closeButton('Cancel')],
    });
  } else {
    offerDownload({ note });
  }
}

function offerDownload({ note = '' } = {}) {
  const { file, offer } = prepared;
  if (!prepared.url) prepared.url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.className = 'button primary';
  link.href = prepared.url;
  link.download = file.name;
  link.textContent = `${offer.download} (${offer.size})`;
  link.addEventListener('click', () => {
    // Only the text changes: moving the link now could cancel its download.
    offer.onSaved();
    els.message.textContent = offer.downloaded;
    cancel.textContent = 'Done';
  });
  const cancel = closeButton('Cancel');
  showPanel({
    message: note || offer.readyDownload,
    actions: [link, cancel],
  });
}

async function shareFile() {
  if (!prepared) return;
  const { offer } = prepared;
  try {
    // Files only: adding title/text makes iOS save an extra text file.
    await navigator.share({ files: [prepared.file] });
  } catch (err) {
    if (err?.name === 'AbortError') {
      offerFile({ note: offer.cancelled });
      return;
    }
    console.warn('Share failed:', err);
    if (err?.name === 'NotAllowedError') {
      offerFile({ note: offer.blocked });
      return;
    }
    offerDownload({ note: offer.shareFailed });
    return;
  }
  offer.onSaved();
  discardPrepared();
  showPanel({ message: offer.saved, actions: [closeButton()] });
}

// --- Backup ----------------------------------------------------------------------

function markBackedUp() {
  setSetting('lastBackupAt', Date.now());
  renderLastBackup();
  window.dispatchEvent(new CustomEvent(BACKUP_SAVED));
}

function backupOffer(file, counts) {
  const ready = `Backup ready: ${plural(counts.meals, STORE_NOUNS.meals)}, ${plural(counts.photos, ['photo', 'photos'])}.`;
  return {
    share: 'Share backup',
    download: 'Download backup',
    size: formatBytes(file.size),
    ready: `${ready} Tap Share backup, then choose Save to Files.`,
    readyDownload: `${ready} Download it and keep it somewhere safe.`,
    downloaded: 'Downloaded. Keep the file somewhere safe, for example in Files or iCloud Drive.',
    cancelled: "Share cancelled, so the backup wasn't saved. Tap Share backup to try again.",
    blocked: 'The share sheet was blocked. Tap Share backup again.',
    shareFailed: "Couldn't open the share sheet. Download the backup instead.",
    saved: 'Backup saved.',
    onSaved: markBackedUp,
  };
}

async function startBackup() {
  if (busy) return;
  discardPrepared();
  setBusy(true);
  showPanel({ message: 'Preparing backup…', progress: true });
  try {
    const result = await createBackup({
      onProgress: ({ done, total }) => showPanel({
        message: total ? `Preparing backup… ${done} of ${plural(total, ['photo', 'photos'])}` : 'Preparing backup…',
        progress: total ? { done, total } : true,
      }),
    });
    const file = new File([result.blob], result.fileName, { type: 'application/zip' });
    prepared = { file, offer: backupOffer(file, result.counts) };
    offerFile();
  } catch (err) {
    console.warn('Backup failed:', err);
    const quota = err?.name === 'QuotaExceededError';
    showPanel({
      message: quota
        ? "Couldn't prepare the backup: the device is out of space. Free some space and try again."
        : "Couldn't prepare the backup. Try again; if it keeps failing, restart the app.",
      actions: [closeButton('Close')],
    });
  } finally {
    setBusy(false);
  }
}

// --- CSV export ----------------------------------------------------------------------
// Not a backup: saving it never calls markBackedUp, so lastBackupAt,
// backup-saved and the Home reminder are untouched.

// "12 KB" below a megabyte (CSV exports are usually small), else as formatBytes.
export function formatKilobytes(bytes) {
  return bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : formatBytes(bytes);
}

function csvOffer(file, counts) {
  const parts = [
    plural(counts.meals, STORE_NOUNS.meals),
    plural(counts.fasts, STORE_NOUNS.fasts),
    plural(counts.workouts, STORE_NOUNS.workouts),
    plural(counts.water, STORE_NOUNS.water),
    plural(counts.weighIns, STORE_NOUNS.weighIns),
    plural(counts.rules, STORE_NOUNS.rules),
  ];
  const ready = `CSV export ready: ${parts.join(', ')}.`;
  return {
    share: 'Share CSV',
    download: 'Download CSV',
    size: formatKilobytes(file.size),
    ready: `${ready} Tap Share CSV, then choose Save to Files.`,
    readyDownload: `${ready} Download it to open in a spreadsheet app.`,
    downloaded: 'Downloaded. Open the files in a spreadsheet app. This is not a backup.',
    cancelled: "Share cancelled, so the CSV export wasn't saved. Tap Share CSV to try again.",
    blocked: 'The share sheet was blocked. Tap Share CSV again.',
    shareFailed: "Couldn't open the share sheet. Download the CSV export instead.",
    saved: 'CSV export saved. This is not a backup.',
    onSaved: () => {},
  };
}

async function startCsvExport() {
  if (busy) return;
  discardPrepared();
  setBusy(true);
  showPanel({ message: 'Preparing CSV export…', progress: true });
  try {
    const result = await createCsvExport({
      onProgress: ({ done, total }) => showPanel({
        message: done ? `Preparing CSV export… ${Math.max(0, done - 1)} of ${total - 1} files` : 'Preparing CSV export…',
        progress: { done, total },
      }),
    });
    const file = new File([result.blob], result.fileName, { type: 'application/zip' });
    prepared = { file, offer: csvOffer(file, result.counts) };
    offerFile();
  } catch (err) {
    console.warn('CSV export failed:', err);
    const quota = err?.name === 'QuotaExceededError';
    showPanel({
      message: quota
        ? "Couldn't prepare the CSV export: the device is out of space. Free some space and try again."
        : "Couldn't prepare the CSV export. Try again; if it keeps failing, restart the app.",
      actions: [closeButton('Close')],
    });
  } finally {
    setBusy(false);
  }
}

// --- Restore -----------------------------------------------------------------------

function summaryLines(plan) {
  const lines = [];
  let total = 0;
  let fresh = 0;
  for (const [name, info] of Object.entries(plan.stores)) {
    total += info.total;
    fresh += info.new;
    if (!info.total) continue;
    let line = plural(info.total, STORE_NOUNS[name]);
    if (name === STORES.meals) line += ` (${plural(plan.photos, ['photo', 'photos'])})`;
    lines.push(line);
  }
  if (!total) return ['The backup is empty.'];
  lines.push(fresh === total
    ? 'All of it is new on this device.'
    : `${fresh} new, ${total - fresh} already on this device or not imported.`);
  return [...lines, ...(plan.notes ?? [])];
}

function resultText({ added, skipped, notes = [] }) {
  const meals = `Imported ${plural(added.meals, STORE_NOUNS.meals)}, skipped ${skipped.meals} already present.`;
  const others = Object.keys(added)
    .filter((name) => name !== STORES.meals && (added[name] || skipped[name]))
    .map((name) => `${plural(added[name], STORE_NOUNS[name])} imported, ${skipped[name]} skipped.`);
  return [meals, ...others, ...notes].join(' ');
}

async function startRestore(file) {
  if (busy) return;
  discardPrepared();
  setBusy(true);
  showPanel({ message: 'Checking backup…', progress: true });
  let plan;
  try {
    plan = await readBackup(file, {
      onProgress: ({ done, total }) => showPanel({
        message: total ? `Checking backup… ${done} of ${total} meals with photos` : 'Checking backup…',
        progress: total ? { done, total } : true,
      }),
    });
  } catch (err) {
    if (!(err instanceof BackupError)) console.warn('Restore check failed:', err);
    showPanel({
      message: err instanceof BackupError ? err.message : "Couldn't read this file. Make sure it's a Photo Diary backup.",
      actions: [closeButton('Close')],
    });
    setBusy(false);
    return;
  }
  setBusy(false);

  const exported = plan.exportedAtMs ? formatDateTime(plan.exportedAtMs) : 'an unknown date';
  showPanel({
    message: `Backup from ${exported}`,
    summary: summaryLines(plan),
    actions: [
      button('Import', { primary: true, onClick: () => runImport(plan) }),
      button('Cancel', { onClick: closePanel }),
    ],
  });
}

async function runImport(plan) {
  if (busy) return;
  setBusy(true);
  const total = plan.stores.meals.new;
  showPanel({ message: 'Importing…', progress: true });
  try {
    const result = await importBackup(plan, {
      onProgress: ({ done }) => showPanel({
        message: `Importing… ${done} of ${plural(total, STORE_NOUNS.meals)}`,
        progress: total ? { done, total } : true,
      }),
    });
    showPanel({ message: resultText(result), actions: [closeButton()] });
  } catch (err) {
    console.warn('Import failed:', err);
    const reason = err?.name === 'QuotaExceededError'
      ? 'the device is out of space'
      : err instanceof BackupError ? err.message.replace(/\.$/, '') : 'something went wrong';
    const partial = err?.partial ? ` ${resultText(err.partial)}` : '';
    showPanel({
      message: `Import stopped: ${reason}.${partial} Restoring again is safe: anything already imported is skipped.`,
      actions: [closeButton('Close')],
    });
  } finally {
    setBusy(false);
    renderStatus();
  }
}

// --- Wiring ------------------------------------------------------------------------

// Called by the Home reminder before it navigates to #settings: scroll to
// this section and focus Back up once Settings shows.
export function revealBackupSection() {
  pendingReveal = true;
}

export function initBackupUi() {
  els = {
    section: document.getElementById('backup-section'),
    last: document.getElementById('backup-last'),
    counts: document.getElementById('backup-counts'),
    storage: document.getElementById('storage-status'),
    persistRow: document.getElementById('storage-persist-row'),
    persistNote: document.getElementById('storage-persist-note'),
    persist: document.getElementById('storage-persist'),
    start: document.getElementById('backup-start'),
    csvStart: document.getElementById('csv-start'),
    restorePick: document.getElementById('restore-pick'),
    restoreInput: document.getElementById('restore-file'),
    panel: document.getElementById('backup-panel'),
    message: document.getElementById('backup-message'),
    progress: document.getElementById('backup-progress'),
    summary: document.getElementById('backup-summary'),
    actions: document.getElementById('backup-actions'),
  };
  if (!els.section) return;

  els.start.addEventListener('click', startBackup);
  els.csvStart.addEventListener('click', startCsvExport);
  els.persist.addEventListener('click', requestPersist);
  els.restoreInput.addEventListener('change', () => {
    const file = els.restoreInput.files?.[0];
    els.restoreInput.value = ''; // the same file can be picked again
    if (file) startRestore(file);
  });

  for (const name of [MEALS_CHANGED, FASTS_CHANGED, WORKOUTS_CHANGED, WATER_CHANGED, WEIGHT_CHANGED]) {
    window.addEventListener(name, () => {
      if (active) renderCounts();
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (active && document.visibilityState === 'visible') renderStatus();
  });

  window.addEventListener('viewchange', (event) => {
    active = event.detail?.view === 'settings';
    if (!active) return;
    renderStatus();
    if (pendingReveal) {
      pendingReveal = false;
      els.section.scrollIntoView({ block: 'start' });
      if (!busy) els.start.focus({ preventScroll: true });
    }
  });
}
