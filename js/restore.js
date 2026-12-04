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
import { STORES, getAllKeys, addMany } from './db.js';
import { notifyMealsChanged } from './meals.js';
import { BACKUP_APP, BACKUP_FORMAT_VERSION, PLAIN_STORES, MEAL_BATCH, loadZipLibrary } from './backup.js';

// An error whose message is meant for the user.
export class BackupError extends Error {}

const NOT_A_BACKUP = "This file isn't a Photo Diary backup.";
const DAMAGED = "This backup file is damaged and can't be read. Try another copy.";

const ALL_STORES = [STORES.meals, ...PLAIN_STORES];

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
function mealFiles(meal) {
  const out = [];
  if (meal.photo !== undefined) out.push(['photo', meal.photo]);
  if (meal.thumb !== undefined) out.push(['thumb', meal.thumb]);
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

  // Records per store, de-duplicated by id (first one wins).
  const records = {};
  for (const name of ALL_STORES) {
    const list = data.stores[name] ?? [];
    if (!Array.isArray(list) || !list.every(isRecord)) throw new BackupError(DAMAGED);
    const seen = new Set();
    records[name] = list.filter((r) => !seen.has(r.id) && seen.add(r.id));
  }

  // Meals: a timestamp, and every referenced image present in the zip.
  let imageCount = 0;
  for (const meal of records[STORES.meals]) {
    if (!Number.isFinite(meal.takenAt)) throw new BackupError(DAMAGED);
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

  // What's new (id not on this device yet).
  const perStore = {};
  for (const name of ALL_STORES) {
    const existing = new Set(await getAllKeys(name));
    const fresh = records[name].filter((r) => !existing.has(r.id));
    perStore[name] = { total: records[name].length, new: fresh.length, fresh };
  }

  return {
    bytes,
    entries,
    exportedAtMs: Number.isFinite(data.exportedAtMs) ? data.exportedAtMs : Date.parse(data.exportedAt) || null,
    appVersion: typeof data.appVersion === 'string' ? data.appVersion : null,
    photos: meals.filter((m) => m.photo !== undefined).length,
    images: imageCount,
    stores: perStore,
  };
}

// Meal record as stored: paths replaced by Blobs.
function mealForImport(meal, files) {
  const { photo, thumb, ...record } = meal;
  if (photo !== undefined) record.photoBlob = new Blob([files[photo]], { type: 'image/jpeg' });
  if (thumb !== undefined) record.thumbBlob = new Blob([files[thumb]], { type: 'image/jpeg' });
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

  for (const name of PLAIN_STORES) {
    const fresh = plan.stores[name].fresh;
    if (!fresh.length) continue;
    const result = await addMany(name, fresh);
    added[name] += result.added;
    skipped[name] += result.skipped;
  }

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
    err.partial = { added, skipped };
    throw err;
  } finally {
    if (added[STORES.meals] > 0) notifyMealsChanged({ action: 'import' });
  }
  return { added, skipped };
}
