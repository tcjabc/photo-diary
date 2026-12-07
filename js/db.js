// Hand-rolled IndexedDB wrapper (no dependencies). Open/upgrade pattern is
// carried over from the workout PWA: one memoised open, and an idempotent
// onupgradeneeded that only creates what is missing, so any old version
// upgrades cleanly without a switch on oldVersion.
//
// Writes resolve on transaction `complete` (data is committed), not on
// request `success`. Records use string ids (see newId) so backups can be
// restored with their ids intact.
//
// Stores (data model in CLAUDE.md):
//   fasts:    { id, startedAt, endedAt|null, protocolMinutes, completed }
//   meals:    { id, takenAt, slot, title?, feeling?, note?, photoBlob?, thumbBlob?, aiAnalysis?, fastId? }
//   workouts: { id, takenAt, title, durationMin?, effort?, note? } (the 'date'
//             index is from the first sketch and unused; see js/workouts.js)
//   weighIns: { id, takenAt, kg } (index takenAt, added in version 3; the
//             'date' index is from the first sketch and unused, see js/weight.js)
//   rules:    { id: 'rule-<weekStart>', weekStart, text, followed } (one per
//             week; see js/rules.js; written since the weekly review)
//   water:    { id, takenAt, ml } (added in version 2)
//
// Versions: 1 = the first five stores; 2 = adds `water` (index takenAt);
// 3 = adds the `takenAt` index to `weighIns` (weight log).
// Upgrades only ever add stores/indexes, never touch existing data.
//
// Events on window (no DOM here; js/app.js shows them as toasts):
//   DB_VERSION_CHANGE  a newer version of the app (another window or tab)
//                      wants to upgrade: this connection is closed, the
//                      page should reload.
//   DB_BLOCKED         this page wants to upgrade but an older window
//                      still has the database open.

const DB_NAME = 'photo-diary';
const DB_VERSION = 3;

export const DB_VERSION_CHANGE = 'db-versionchange';
export const DB_BLOCKED = 'db-blocked';

export const STORES = Object.freeze({
  fasts: 'fasts',
  meals: 'meals',
  workouts: 'workouts',
  weighIns: 'weighIns',
  rules: 'rules',
  water: 'water',
});

// store name -> list of [indexName, keyPath]
const SCHEMA = {
  [STORES.fasts]: [['startedAt', 'startedAt']],
  [STORES.meals]: [['takenAt', 'takenAt'], ['fastId', 'fastId']],
  [STORES.workouts]: [['date', 'date']],
  [STORES.weighIns]: [['date', 'date'], ['takenAt', 'takenAt']],
  [STORES.rules]: [['weekStart', 'weekStart']],
  [STORES.water]: [['takenAt', 'takenAt']],
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction;

      for (const [storeName, indexes] of Object.entries(SCHEMA)) {
        const store = db.objectStoreNames.contains(storeName)
          ? tx.objectStore(storeName)
          : db.createObjectStore(storeName, { keyPath: 'id' });
        for (const [indexName, keyPath] of indexes) {
          if (!store.indexNames.contains(indexName)) {
            store.createIndex(indexName, keyPath, { unique: false });
          }
        }
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // Another tab (or a newer service-worker-served page) wants to
      // upgrade: close so it isn't blocked; the next call reopens.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
        window.dispatchEvent(new CustomEvent(DB_VERSION_CHANGE));
      };
      resolve(db);
    };

    // An older window still has an older version open (and didn't close on its
    // versionchange). The open continues by itself once it closes.
    request.onblocked = () => {
      console.warn('IndexedDB upgrade blocked: close other open tabs of this app.');
      window.dispatchEvent(new CustomEvent(DB_BLOCKED));
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

// Runs `work(stores)` in one transaction over one or more stores and
// resolves with whatever `work` returned (requests are unwrapped to their
// result) once the transaction completes. Rejects on error or abort, in
// which case nothing in the transaction was written.
//
// `stores` is an object keyed by store name. Do not await anything other
// than IndexedDB requests inside `work`, or the transaction auto-commits.
export async function transaction(storeNames, mode, work) {
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    const stores = {};
    for (const name of names) stores[name] = tx.objectStore(name);

    let returned;
    try {
      returned = work(stores);
    } catch (err) {
      tx.abort();
      reject(err);
      return;
    }

    tx.oncomplete = () => {
      resolve(returned instanceof IDBRequest ? returned.result : returned);
    };
    // A failing request bubbles 'error' to the transaction before tx.error
    // is set, so take the error from the event target (the request).
    tx.onerror = (event) => reject(event.target.error || tx.error);
    tx.onabort = () => reject(tx.error || new DOMException('Transaction aborted', 'AbortError'));
  });
}

// --- Single-store helpers ---------------------------------------------------

export function get(storeName, id) {
  return transaction(storeName, 'readonly', (s) => s[storeName].get(id));
}

export function getAll(storeName) {
  return transaction(storeName, 'readonly', (s) => s[storeName].getAll());
}

// Records whose index value falls in `range` (an IDBKeyRange or exact value).
export function getAllByIndex(storeName, indexName, range) {
  return transaction(storeName, 'readonly', (s) => s[storeName].index(indexName).getAll(range));
}

// Up to `limit` records from an index, walking a cursor in `direction`
// ('next' = ascending, 'prev' = descending) over `range` (IDBKeyRange or
// null for all). Used for newest-first paging.
export function getPageByIndex(storeName, indexName, { range = null, direction = 'next', limit = Infinity } = {}) {
  return transaction(storeName, 'readonly', (s) => {
    const out = [];
    if (limit <= 0) return out;
    const request = s[storeName].index(indexName).openCursor(range, direction);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      out.push(cursor.value);
      if (out.length < limit) cursor.continue();
    };
    return out; // filled by the time the transaction completes
  });
}

// The last record (highest index value) in `range` for which
// predicate(record) is true, or null: a reverse cursor over the index that
// skips records until one matches. Used for filtered list paging (Diet's
// slot filter: the latest meal of one slot) without an extra index.
export async function findLastByIndex(storeName, indexName, { range = null, predicate }) {
  const found = await transaction(storeName, 'readonly', (s) => {
    const out = { value: null };
    const request = s[storeName].index(indexName).openCursor(range, 'prev');
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (predicate(cursor.value)) out.value = cursor.value;
      else cursor.continue();
    };
    return out; // filled by the time the transaction completes
  });
  return found.value;
}

export function getAllKeys(storeName) {
  return transaction(storeName, 'readonly', (s) => s[storeName].getAllKeys());
}

// Records for `ids`, in the same order (undefined where missing), read in
// one transaction. Used to walk big stores (meals with photos) in batches.
export function getMany(storeName, ids) {
  return transaction(storeName, 'readonly', (s) => {
    const out = new Array(ids.length);
    ids.forEach((id, i) => {
      const request = s[storeName].get(id);
      request.onsuccess = () => { out[i] = request.result; };
    });
    return out; // filled by the time the transaction completes
  });
}

export function count(storeName) {
  return transaction(storeName, 'readonly', (s) => s[storeName].count());
}

// Number of records for which predicate(record) is true (cursor walk).
export function countMatching(storeName, predicate) {
  return transaction(storeName, 'readonly', (s) => {
    const result = { n: 0 };
    const request = s[storeName].openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (predicate(cursor.value)) result.n += 1;
      cursor.continue();
    };
    return result;
  }).then((result) => result.n);
}

export function put(storeName, record) {
  return transaction(storeName, 'readwrite', (s) => s[storeName].put(record));
}

export function remove(storeName, id) {
  return transaction(storeName, 'readwrite', (s) => s[storeName].delete(id));
}

// --- Multi-store write (restore) ---------------------------------------------

// Writes records to several stores in ONE transaction: either everything
// lands or nothing does. `recordsByStore` = { fasts: [...], meals: [...] }.
// With { replace: true } each listed store is cleared first (full restore).
export async function putMany(recordsByStore, { replace = false } = {}) {
  const names = Object.keys(recordsByStore);
  for (const name of names) {
    if (!(name in SCHEMA)) throw new Error(`Unknown store: ${name}`);
  }
  return transaction(names, 'readwrite', (stores) => {
    let count = 0;
    for (const name of names) {
      if (replace) stores[name].clear();
      for (const record of recordsByStore[name] ?? []) {
        stores[name].put(record);
        count += 1;
      }
    }
    return count;
  });
}

// Adds records to one store in ONE transaction without ever overwriting:
// a record whose id already exists is skipped (its ConstraintError is
// swallowed so the rest of the transaction still commits). Resolves with
// { added, skipped }. Used by the merge-only restore.
export function addMany(storeName, records) {
  return transaction(storeName, 'readwrite', (s) => {
    const result = { added: 0, skipped: 0 };
    for (const record of records) {
      const request = s[storeName].add(record);
      request.onsuccess = () => { result.added += 1; };
      request.onerror = (event) => {
        if (request.error?.name === 'ConstraintError') {
          event.preventDefault();   // don't abort the transaction
          event.stopPropagation();  // don't reach tx.onerror
          result.skipped += 1;
        }
      };
    }
    return result;
  });
}

// --- Ids ------------------------------------------------------------------

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Fallback for older WebKit: RFC 4122 v4 from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
