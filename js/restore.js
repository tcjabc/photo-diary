// Restore (merge only) from a backup made by js/backup.js.
//
//   readBackup(file)   validates everything BEFORE the database is touched
//                      and returns a plan (summary + what is new).
//   importBackup(plan) adds the new records in batches; existing ids are
//                      skipped, nothing is ever deleted or overwritten.
//
// Validation: a zip, data.json present and parseable, app "photo-diary",
// formatVersion supported, record shapes sane, and every photo/thumb that a
// meal references present, the right size, matching its CRC-32 and
// starting like a JPEG. The image check reads the files in batches and
// throws the bytes away again.
//
// Memory: the zip file itself is read into memory once (File.arrayBuffer);
// image files are extracted per batch of meals with fflate's `filter`, so
// only ~25 meals' images are decoded at a time. Settings in a backup are
// ignored (v1).
//
// Fasts get their own rules (planFasts below): records with bad times or
// targets are skipped, and a restore never creates a second active fast.
// An active fast from the backup is skipped when one is already running
// here; with none running, one that started more than 48 h before the
// import is imported as ended at the backup's export time. A fast that
// would overlap a fast on this device, or an earlier fast of the backup
// (taken in startedAt order), is skipped (the stale active one checked with
// its export-time end, an imported running one as running to now). Every
// rule that changes what is imported adds a line to the summary; skipped
// overlaps don't make the backup incomplete.
//
// Workouts, water, weigh-ins and weekly rules: records that don't match
// their shape (isValidWorkoutRecord in js/workouts.js, isValidWaterRecord
// in js/water.js, isValidWeighInRecord in js/weight.js, isValidRuleRecord
// in js/rules.js) are skipped and
// counted in the summary; the rest merge by id like meals. Backups from
// before water or weight existed have no (or an empty) stores.water /
// stores.weighIns, which is the same as an empty list.
//
// Drinks on meals (optional, so older backups simply have none): a drink
// text that isn't a string is dropped and one over DRINK_MAX characters is
// cut to it; a drink photo/thumb file missing from the zip is skipped (the
// meal still imports). Each adds a summary note. A damaged drink image is
// treated like any damaged image (the backup is refused).
import { STORES, getAllKeys, addMany } from './db.js';
import { notifyMealsChanged, normalizeDrink, DRINK_MAX } from './meals.js';
import {
  isValidFastRecord, isCompleted, listAllFasts, importFasts, notifyFastsChanged, protocolLabel, findOverlap,
} from './fasts.js';
import { formatDateTime } from './time.js';
import { isValidWorkoutRecord, notifyWorkoutsChanged } from './workouts.js';
import { isValidWaterRecord, notifyWaterChanged } from './water.js';
import { isValidWeighInRecord, notifyWeightChanged } from './weight.js';
import { isValidRuleRecord, notifyRulesChanged } from './rules.js';
import { BACKUP_APP, BACKUP_FORMAT_VERSION, PLAIN_STORES, MEAL_BATCH, loadZipLibrary } from './backup.js';

// An error whose message is meant for the user.
export class BackupError extends Error {}

const NOT_A_BACKUP = "This file isn't a Photo Diary backup.";
const DAMAGED = "This backup file is damaged and can't be read. Try another copy.";

const ALL_STORES = [STORES.meals, ...PLAIN_STORES];

// Stores whose invalid records are skipped (with a summary note) instead of
// rejecting the backup as damaged.
const SKIP_INVALID = {
  [STORES.workouts]: {
    valid: isValidWorkoutRecord,
    note: (n) => (n === 1
      ? "1 workout is missing a title or time, or has an invalid value, and won't be imported."
      : `${n} workouts are missing a title or time, or have invalid values, and won't be imported.`),
  },
  [STORES.water]: {
    valid: isValidWaterRecord,
    note: (n) => (n === 1
      ? "1 water entry has an invalid time, kind, amount or level and won't be imported."
      : `${n} water entries have an invalid time, kind, amount or level and won't be imported.`),
  },
  [STORES.rules]: {
    valid: isValidRuleRecord,
    note: (n) => (n === 1
      ? "1 weekly rule has an invalid week, text or answer and won't be imported."
      : `${n} weekly rules have an invalid week, text or answer and won't be imported.`),
  },
  [STORES.weighIns]: {
    valid: isValidWeighInRecord,
    note: (n) => (n === 1
      ? "1 weigh-in has an invalid time or weight and won't be imported."
      : `${n} weigh-ins have an invalid time or weight and won't be imported.`),
  },
};

// An active fast in a backup older than this is imported as ended.
const STALE_ACTIVE_MS = 48 * 60 * 60 * 1000;

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// "3 fasts overlap fasts on this device and won't be imported." (after the
// import: "... and weren't imported.").
function overlapNote(n, { done = false } = {}) {
  const verb = done ? (n === 1 ? "wasn't" : "weren't") : "won't be";
  return n === 1
    ? `1 fast overlaps a fast on this device and ${verb} imported.`
    : `${n} fasts overlap fasts on this device and ${verb} imported.`;
}

// Applies the fast rules to the backup's new fast records (ids not on this
// device). Returns { fresh, notes, overlaps }: the records to add (some
// adjusted), summary lines for the user and how many were skipped as
// overlaps.
async function planFasts(fresh, { exportedAtMs, now }) {
  const notes = [];
  const valid = [];
  let invalid = 0;
  for (const r of fresh) {
    if (!isValidFastRecord(r)) {
      invalid += 1;
      continue;
    }
    const record = { ...r, endedAt: r.endedAt ?? null };
    record.completed = record.endedAt !== null && isCompleted(record);
    valid.push(record);
  }
  if (invalid) {
    notes.push(`${plural(invalid, 'fast has', 'fasts have')} invalid times or targets and won't be imported.`);
  }

  const local = await listAllFasts();
  const candidates = valid.filter((r) => r.endedAt !== null);
  const active = valid.filter((r) => r.endedAt === null).sort((a, b) => b.startedAt - a.startedAt);

  // The backup's fast in progress: skipped, imported ended, or kept running.
  // Its note is only added if it survives the overlap check below.
  let activeRecord = null;
  let activeNote = '';
  if (active.length && local.some((f) => f.endedAt == null)) {
    notes.push(`${plural(active.length, 'fast in progress', 'fasts in progress')} won't be imported, because a fast is already running on this device.`);
  } else if (active.length) {
    const [keep, ...extra] = active;
    if (extra.length) {
      notes.push(`${plural(extra.length, 'older fast in progress', 'older fasts in progress')} won't be imported (only one fast can run at a time).`);
    }
    if (now - keep.startedAt > STALE_ACTIVE_MS) {
      const target = keep.startedAt + keep.protocolMinutes * 60000;
      const endedAt = Number.isFinite(exportedAtMs) && exportedAtMs > keep.startedAt && exportedAtMs <= now
        ? exportedAtMs
        : Math.min(target, now);
      activeRecord = { ...keep, endedAt };
      activeRecord.completed = isCompleted(activeRecord);
      activeNote = `The ${protocolLabel(keep.protocolMinutes)} fast in progress in this backup started more than 48 hours ago, so it will be imported as ended at ${formatDateTime(endedAt)}.`;
    } else {
      activeRecord = keep;
      activeNote = `The fast in progress in this backup (started ${formatDateTime(keep.startedAt)}) will continue on this device.`;
    }
    candidates.push(activeRecord);
  }

  // No overlaps: against this device's fasts and the backup's earlier ones.
  const kept = [...local];
  const out = [];
  let overlaps = 0;
  for (const record of candidates.sort((a, b) => a.startedAt - b.startedAt)) {
    if (findOverlap(record, kept, null, now)) {
      overlaps += 1;
      continue;
    }
    kept.push(record);
    out.push(record);
    if (record === activeRecord) notes.push(activeNote);
  }
  if (overlaps) notes.push(overlapNote(overlaps));
  return { fresh: out, notes, overlaps };
}

function isZip(bytes) {
  // Local file header "PK\x03\x04", or an empty archive "PK\x05\x06".
  return bytes.length >= 22 && bytes[0] === 0x50 && bytes[1] === 0x4b
    && ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));
}

function isJpeg(bytes) {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && typeof value.id === 'string' && value.id !== '';
}

// Paths a meal points at, each [field, path].
const IMAGE_FIELDS = Object.freeze([
  ['photo', 'photoBlob'],
  ['thumb', 'thumbBlob'],
  ['drinkPhoto', 'drinkPhotoBlob'],
  ['drinkThumb', 'drinkThumbBlob'],
]);

function mealFiles(meal) {
  return IMAGE_FIELDS.filter(([field]) => meal[field] !== undefined).map(([field]) => [field, meal[field]]);
}

// Drink rules (see top): fixes the meal in place, returns what was changed.
function checkDrink(meal, entries) {
  const out = { dropped: 0, cut: 0, missing: 0 };
  if (meal.drink !== undefined) {
    if (typeof meal.drink !== 'string') {
      delete meal.drink;
      out.dropped = 1;
    } else {
      if (meal.drink.trim().length > DRINK_MAX) out.cut = 1;
      const drink = normalizeDrink(meal.drink);
      if (drink) meal.drink = drink;
      else delete meal.drink;
    }
  }
  for (const field of ['drinkPhoto', 'drinkThumb']) {
    if (meal[field] === undefined) continue;
    if (typeof meal[field] !== 'string' || !entries.has(meal[field])) {
      delete meal[field];
      out.missing += 1;
    }
  }
  return out;
}

// CRC-32 (zip polynomial). fflate doesn't verify checksums when it
// unzips, so the image check does it here.
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// name -> CRC-32 from the zip's central directory. Backups never need
// zip64 (fflate only writes it past 4 GB / 65,535 files); for one, or any
// layout this can't follow, returns null and the CRC check is skipped.
function centralDirectoryCrcs(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  if (count === 0xffff || offset === 0xffffffff) return null;
  const decoder = new TextDecoder();
  const crcs = new Map();
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    crcs.set(name, view.getUint32(offset + 16, true));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return crcs;
}

// Extracts `names` from the zip (only those) and checks each against the
// central directory (size and, when known, CRC-32) and the JPEG
// signature. Returns { name: bytes }.
function extractImages(fflate, bytes, entries, names, crcs = null) {
  let files;
  try {
    files = fflate.unzipSync(bytes, { filter: (f) => names.has(f.name) });
  } catch {
    throw new BackupError(DAMAGED);
  }
  for (const name of names) {
    const data = files[name];
    if (!data || data.length !== entries.get(name).originalSize || !isJpeg(data)) {
      throw new BackupError(DAMAGED);
    }
    if (crcs && crcs.get(name) !== crc32(data)) throw new BackupError(DAMAGED);
  }
  return files;
}

// Validates `file` and works out what an import would do. Nothing is
// written. onProgress({ done, total }) reports the image check.
export async function readBackup(file, { onProgress = () => {} } = {}) {
  if (!file || file.size === 0) throw new BackupError(NOT_A_BACKUP);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isZip(bytes)) throw new BackupError(`${NOT_A_BACKUP} It isn't a zip file.`);

  const fflate = await loadZipLibrary();

  // One pass over the central directory: list every entry, extract only
  // data.json.
  const entries = new Map();
  let listing;
  try {
    listing = fflate.unzipSync(bytes, {
      filter: (f) => {
        entries.set(f.name, f);
        return f.name === 'data.json';
      },
    });
  } catch {
    throw new BackupError(DAMAGED);
  }
  if (!listing['data.json']) throw new BackupError(`${NOT_A_BACKUP} It has no data.json.`);

  let data;
  try {
    data = JSON.parse(fflate.strFromU8(listing['data.json']));
  } catch {
    throw new BackupError(DAMAGED);
  }
  if (!data || typeof data !== 'object' || data.app !== BACKUP_APP) throw new BackupError(NOT_A_BACKUP);
  if (!Number.isInteger(data.formatVersion) || data.formatVersion < 1) throw new BackupError(DAMAGED);
  if (data.formatVersion > BACKUP_FORMAT_VERSION) {
    throw new BackupError('This backup was made by a newer version of Photo Diary. Update the app (Settings › Check for updates), then try again.');
  }
  if (!data.stores || typeof data.stores !== 'object') throw new BackupError(DAMAGED);

  // Records per store, de-duplicated by id (first one wins). Invalid
  // workouts, water and weigh-in records are dropped here (and reported); a bad
  // record in any other store means a damaged backup.
  const records = {};
  const invalid = {};
  for (const name of ALL_STORES) {
    let list = data.stores[name] ?? [];
    if (!Array.isArray(list)) throw new BackupError(DAMAGED);
    invalid[name] = 0;
    if (SKIP_INVALID[name]) {
      const valid = list.filter(SKIP_INVALID[name].valid);
      invalid[name] = list.length - valid.length;
      list = valid;
    }
    if (!list.every(isRecord)) throw new BackupError(DAMAGED);
    const seen = new Set();
    records[name] = list.filter((r) => !seen.has(r.id) && seen.add(r.id));
  }

  // Meals: a timestamp, and every referenced image present in the zip
  // (drink images: skipped when missing, see checkDrink).
  let imageCount = 0;
  const drinkFixes = { dropped: 0, cut: 0, missing: 0 };
  for (const meal of records[STORES.meals]) {
    if (!Number.isFinite(meal.takenAt)) throw new BackupError(DAMAGED);
    const fixed = checkDrink(meal, entries);
    for (const key of Object.keys(drinkFixes)) drinkFixes[key] += fixed[key];
    for (const [, path] of mealFiles(meal)) {
      if (typeof path !== 'string' || !entries.has(path)) {
        throw new BackupError("This backup is incomplete: some photos are missing from it. Try another copy.");
      }
      imageCount += 1;
    }
  }

  // Read every image once, a batch at a time, to catch damage now rather
  // than halfway through the import.
  const meals = records[STORES.meals];
  const withImages = meals.filter((m) => mealFiles(m).length);
  const crcs = centralDirectoryCrcs(bytes);
  onProgress({ done: 0, total: withImages.length });
  for (let i = 0; i < withImages.length; i += MEAL_BATCH) {
    const batch = withImages.slice(i, i + MEAL_BATCH);
    const names = new Set(batch.flatMap((m) => mealFiles(m).map(([, path]) => path)));
    extractImages(fflate, bytes, entries, names, crcs);
    onProgress({ done: Math.min(i + MEAL_BATCH, withImages.length), total: withImages.length });
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the UI paint
  }

  const exportedAtMs = Number.isFinite(data.exportedAtMs) ? data.exportedAtMs : Date.parse(data.exportedAt) || null;

  // What's new (id not on this device yet).
  const perStore = {};
  let notes = [];
  let fastOverlaps = 0;
  for (const name of ALL_STORES) {
    const existing = new Set(await getAllKeys(name));
    let fresh = records[name].filter((r) => !existing.has(r.id));
    if (name === STORES.fasts) {
      ({ fresh, notes, overlaps: fastOverlaps } = await planFasts(fresh, { exportedAtMs, now: Date.now() }));
    }
    perStore[name] = { total: records[name].length + invalid[name], new: fresh.length, fresh };
  }
  for (const [name, rule] of Object.entries(SKIP_INVALID)) {
    if (invalid[name]) notes.push(rule.note(invalid[name]));
  }
  if (drinkFixes.cut) {
    notes.push(`${plural(drinkFixes.cut, 'drink is', 'drinks are')} longer than ${DRINK_MAX} characters and will be shortened.`);
  }
  if (drinkFixes.dropped) {
    notes.push(`${plural(drinkFixes.dropped, 'drink has', 'drinks have')} an unreadable value and will be left out (the ${drinkFixes.dropped === 1 ? 'meal is' : 'meals are'} still imported).`);
  }
  if (drinkFixes.missing) {
    notes.push(`${plural(drinkFixes.missing, 'drink image is', 'drink images are')} missing from the backup and will be skipped (the ${drinkFixes.missing === 1 ? 'meal is' : 'meals are'} still imported).`);
  }

  return {
    bytes,
    entries,
    notes,
    exportedAtMs,
    fastOverlaps, // fasts skipped as overlaps (planFasts)
    appVersion: typeof data.appVersion === 'string' ? data.appVersion : null,
    // Meal photos plus drink photos.
    photos: meals.filter((m) => m.photo !== undefined).length + meals.filter((m) => m.drinkPhoto !== undefined).length,
    images: imageCount,
    stores: perStore,
  };
}

// Meal record as stored: paths replaced by Blobs.
function mealForImport(meal, files) {
  const record = { ...meal };
  for (const [field, blob] of IMAGE_FIELDS) {
    const path = record[field];
    delete record[field];
    if (path !== undefined) record[blob] = new Blob([files[path]], { type: 'image/jpeg' });
  }
  return record;
}

// Adds the plan's new records. onProgress({ done, total }) counts meals.
// Resolves with { added: { store: n }, skipped: { store: n } } where
// skipped = records already present (at summary time or found while
// writing). Every batch is its own transaction; all async work (unzipping,
// building Blobs) happens before it opens.
export async function importBackup(plan, { onProgress = () => {} } = {}) {
  const fflate = await loadZipLibrary();
  const added = {};
  const skipped = {};
  for (const name of ALL_STORES) {
    added[name] = 0;
    skipped[name] = plan.stores[name].total - plan.stores[name].new;
  }

  const notes = [];
  let importOverlaps = 0;
  const notify = () => {
    // Refresh every view after any import (a fasts-only import included).
    if (Object.values(added).some((n) => n > 0)) {
      notifyMealsChanged({ action: 'import' });
      notifyFastsChanged({ action: 'import' });
      notifyWorkoutsChanged({ action: 'import' });
      notifyWaterChanged({ action: 'import' });
      notifyWeightChanged({ action: 'import' });
      notifyRulesChanged({ action: 'import' });
    }
  };

  for (const name of PLAIN_STORES) {
    const fresh = plan.stores[name].fresh;
    if (!fresh.length) continue;
    // Fasts: the "never two active fasts" and "no overlaps" checks are
    // repeated in the write transaction, in case fasts changed after the
    // summary.
    const result = name === STORES.fasts ? await importFasts(fresh) : await addMany(name, fresh);
    added[name] += result.added;
    skipped[name] += result.skipped + (result.skippedActive ?? 0) + (result.skippedOverlap ?? 0);
    if (result.skippedActive) {
      notes.push("A fast in progress wasn't imported, because a fast is now running on this device.");
    }
    if (name === STORES.fasts) importOverlaps = result.skippedOverlap ?? 0;
  }
  // Overlapping fasts skipped in the summary plus any found while writing.
  const fastOverlaps = (plan.fastOverlaps ?? 0) + importOverlaps;
  if (fastOverlaps) notes.push(overlapNote(fastOverlaps, { done: true }));

  const meals = plan.stores[STORES.meals].fresh;
  onProgress({ done: 0, total: meals.length });
  try {
    for (let i = 0; i < meals.length; i += MEAL_BATCH) {
      const batch = meals.slice(i, i + MEAL_BATCH);
      const names = new Set(batch.flatMap((m) => mealFiles(m).map(([, path]) => path)));
      const files = names.size ? extractImages(fflate, plan.bytes, plan.entries, names) : {};
      const result = await addMany(STORES.meals, batch.map((m) => mealForImport(m, files)));
      added[STORES.meals] += result.added;
      skipped[STORES.meals] += result.skipped;
      onProgress({ done: Math.min(i + MEAL_BATCH, meals.length), total: meals.length });
    }
  } catch (err) {
    // Earlier batches are already saved: report them with the error.
    err.partial = { added, skipped, notes };
    throw err;
  } finally {
    notify();
  }
  return { added, skipped, notes };
}
