// Backup: builds a .zip of everything in IndexedDB, entirely on the device.
// No network: the zip library (js/vendor/fflate.js) is vendored, precached
// by the service worker, and loaded with import() only when a backup or
// restore starts.
//
// Format (formatVersion 1), spec in docs/handoff/05-backups.md:
//   data.json          { formatVersion, app, appVersion, exportedAt,
//                        exportedAtMs, counts, stores, settings } (deflated)
//   photos/<id>.jpg    meal photoBlob (stored, no compression)
//   thumbs/<id>.jpg    meal thumbBlob (stored)
//   photos/<id>-drink.jpg, thumbs/<id>-drink.jpg
//                      the meal's drinkPhotoBlob / drinkThumbBlob (stored)
// Meal records in data.json have their blobs replaced by "photo"/"thumb"/
// "drinkPhoto"/"drinkThumb" paths; the drink text is a plain field. Settings are a safe allowlist (BACKUP_SETTINGS_KEYS): no keys/secrets.
// Water (DB version 2) and weigh-ins (version 3) are plain stores:
// stores.water / counts.water and stores.weighIns / counts.weighIns;
// backups made before them simply have none (the restore copes).
//
// Memory: meals are read 25 at a time, each photo goes into the zip as it
// is read, and zip output chunks are folded into Blob parts every few MB,
// so the archive is never one big array or string.
import { STORES, getAll, getAllKeys, getMany, count, countMatching } from './db.js';
import { getSettings } from './settings.js';
import { fileStamp } from './time.js';

export const BACKUP_APP = 'photo-diary';
export const BACKUP_FORMAT_VERSION = 1;

// The only settings that go into a backup. Never add secrets (AI key,
// endpoint) here.
export const BACKUP_SETTINGS_KEYS = Object.freeze([
  'theme', 'protocol', 'customFastHours', 'waterBottles', 'waterGoalMl', 'dailyBottle', 'showWindowFlags',
]);

// Stores other than meals: small records, no blobs.
export const PLAIN_STORES = Object.freeze([
  STORES.fasts, STORES.workouts, STORES.weighIns, STORES.rules, STORES.water,
]);

// Fired on window after a backup was shared or downloaded.
export const BACKUP_SAVED = 'backup-saved';

export const MEAL_BATCH = 25;
const FLUSH_BYTES = 4 * 1024 * 1024;

export function loadZipLibrary() {
  return import('./vendor/fflate.js');
}

export const photoPath = (id) => `photos/${id}.jpg`;
export const thumbPath = (id) => `thumbs/${id}.jpg`;
export const drinkPhotoPath = (id) => `photos/${id}-drink.jpg`;
export const drinkThumbPath = (id) => `thumbs/${id}-drink.jpg`;

// Blob field -> [path field in data.json, path for a meal id].
export const MEAL_IMAGES = Object.freeze([
  ['photoBlob', 'photo', photoPath],
  ['thumbBlob', 'thumb', thumbPath],
  ['drinkPhotoBlob', 'drinkPhoto', drinkPhotoPath],
  ['drinkThumbBlob', 'drinkThumb', drinkThumbPath],
]);

function hasImages(meal) {
  return MEAL_IMAGES.some(([blob]) => Boolean(meal[blob]));
}

// Entries on the device (meals, fasts, workouts, water, weigh-ins), for
// the Settings counts and the Home backup reminder.
export async function countEntries() {
  const counts = await Promise.all(
    [STORES.meals, STORES.fasts, STORES.workouts, STORES.water, STORES.weighIns].map(count),
  );
  return counts.reduce((a, b) => a + b, 0);
}

export function backupFileName(ms) {
  return `photo-diary-backup-${fileStamp(ms)}.zip`;
}

// Collects zip output into Blob parts. Chunks are merged into a Blob every
// FLUSH_BYTES so the Uint8Arrays can be freed as the zip grows.
function createSink() {
  const parts = [];
  let pending = [];
  let pendingBytes = 0;
  const flush = () => {
    if (!pending.length) return;
    parts.push(new Blob(pending));
    pending = [];
    pendingBytes = 0;
  };
  return {
    push(chunk) {
      pending.push(chunk);
      pendingBytes += chunk.length;
      if (pendingBytes >= FLUSH_BYTES) flush();
    },
    toBlob() {
      flush();
      return new Blob(parts, { type: 'application/zip' });
    },
  };
}

// Meal record as it appears in data.json: blobs replaced by file paths.
function mealForExport(meal) {
  const out = {};
  for (const [key, value] of Object.entries(meal)) {
    if (value instanceof Blob || MEAL_IMAGES.some(([blob]) => blob === key)) continue;
    out[key] = value;
  }
  for (const [blob, field, path] of MEAL_IMAGES) {
    if (meal[blob]) out[field] = path(meal.id);
  }
  return out;
}

async function blobBytes(blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

// Builds the backup. onProgress({ done, total }) is called as photos are
// added (done/total count meals with at least one image).
// Resolves with { blob, fileName, counts }.
export async function createBackup({ onProgress = () => {}, now = Date.now() } = {}) {
  const { Zip, ZipPassThrough, ZipDeflate, strToU8 } = await loadZipLibrary();

  const plain = {};
  for (const name of PLAIN_STORES) plain[name] = await getAll(name);
  const mealIds = await getAllKeys(STORES.meals);

  const sink = createSink();
  let zipError = null;
  let finished = false;
  const zip = new Zip((err, chunk, final) => {
    if (err) {
      zipError = err;
      return;
    }
    sink.push(chunk);
    if (final) finished = true;
  });
  const throwIfFailed = () => {
    if (zipError) throw zipError;
  };

  // Every file is pushed whole and the library works synchronously here,
  // so each add() has fully flushed before the next.
  const addStored = (path, bytes, mtime) => {
    const file = new ZipPassThrough(path);
    file.mtime = mtime;
    zip.add(file);
    file.push(bytes, true);
    throwIfFailed();
  };

  const meals = [];
  let photos = 0;
  let thumbs = 0;
  let withImages = 0;
  // Total for the progress text: one quick pass over the records (Blobs in
  // IndexedDB are references; this doesn't read image bytes).
  const totalWithImages = await countMatching(STORES.meals, hasImages);
  onProgress({ done: 0, total: totalWithImages });

  for (let i = 0; i < mealIds.length; i += MEAL_BATCH) {
    const batch = await getMany(STORES.meals, mealIds.slice(i, i + MEAL_BATCH));
    for (const meal of batch) {
      if (!meal) continue; // deleted while the backup was running
      const mtime = Number.isFinite(meal.takenAt) ? meal.takenAt : now;
      for (const [blob, field, path] of MEAL_IMAGES) {
        if (!meal[blob]) continue;
        addStored(path(meal.id), await blobBytes(meal[blob]), mtime);
        if (field === 'photo' || field === 'drinkPhoto') photos += 1;
        else thumbs += 1;
      }
      if (hasImages(meal)) {
        withImages += 1;
        onProgress({ done: withImages, total: Math.max(totalWithImages, withImages) });
      }
      meals.push(mealForExport(meal));
    }
  }
  meals.sort((a, b) => (a.takenAt ?? 0) - (b.takenAt ?? 0));

  const settings = {};
  const current = getSettings();
  for (const key of BACKUP_SETTINGS_KEYS) settings[key] = current[key];

  const counts = {
    meals: meals.length,
    ...Object.fromEntries(PLAIN_STORES.map((name) => [name, plain[name].length])),
    photos,
    thumbs,
  };
  const data = {
    formatVersion: BACKUP_FORMAT_VERSION,
    app: BACKUP_APP,
    appVersion: self.APP_VERSION ?? null,
    exportedAt: new Date(now).toISOString(),
    exportedAtMs: now,
    counts,
    stores: { meals, ...plain },
    settings,
  };

  const json = new ZipDeflate('data.json', { level: 6 });
  json.mtime = now;
  zip.add(json);
  json.push(strToU8(JSON.stringify(data)), true);
  zip.end();
  throwIfFailed();
  if (!finished) throw new Error('The zip did not finish');

  return { blob: sink.toBlob(), fileName: backupFileName(now), counts };
}
