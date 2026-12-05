// Fast data: protocols, derived progress, and IndexedDB access. No DOM;
// js/fast-card.js (Home) and js/fast-sheet.js own the UI.
//
// Record: { id, startedAt (epoch ms), endedAt (epoch ms | null),
//           protocolMinutes (positive integer), completed (boolean) }
// - At most ONE active fast (endedAt null). There is no endedAt index
//   (IndexedDB leaves null out of indexes and we don't bump the DB
//   version), so the active fast is found by scanning the store, and
//   startFast() checks and adds inside one readwrite transaction.
// - Nothing running is ever stored: elapsed, remaining and the eating
//   window time are derived from startedAt, protocolMinutes and Date.now()
//   (epoch arithmetic, no calendar maths), so a reload or a long time in
//   the background can't drift.
// - `completed` = the target was reached by the end time; set when a fast
//   ends and recomputed whenever its times or protocol are edited.
// - Each fast keeps its own protocolMinutes; the setting is only the
//   default for the next fast.
//
// Every successful write dispatches FASTS_CHANGED on window
// (detail { action: 'start'|'edit'|'end'|'discard'|'delete'|'import', id }).
import { STORES, transaction, get, getAll } from './db.js';
import { getSettings } from './settings.js';
import { formatDuration, formatTimeRange } from './time.js';

export const FASTS_CHANGED = 'fasts-changed';

export function notifyFastsChanged(detail) {
  window.dispatchEvent(new CustomEvent(FASTS_CHANGED, { detail }));
}

const MINUTE = 60000;

// --- Protocols ------------------------------------------------------------------

export const PROTOCOLS = Object.freeze([
  { id: '16:8', hours: 16 },
  { id: '18:6', hours: 18 },
  { id: '20:4', hours: 20 },
]);
export const CUSTOM = 'custom';
export const CUSTOM_HOURS_MIN = 1;
export const CUSTOM_HOURS_MAX = 48;

export function isValidCustomHours(hours) {
  return Number.isInteger(hours) && hours >= CUSTOM_HOURS_MIN && hours <= CUSTOM_HOURS_MAX;
}

// Target in minutes for a protocol id (or 'custom' + hours); null if the
// custom hours are invalid.
export function protocolMinutes(protocol, customHours) {
  const preset = PROTOCOLS.find((p) => p.id === protocol);
  if (preset) return preset.hours * 60;
  if (protocol === CUSTOM && isValidCustomHours(customHours)) return customHours * 60;
  return null;
}

// Picker value for a stored target: a preset, else custom whole hours
// (rounded, for odd minute values from elsewhere).
export function protocolFromMinutes(minutes) {
  const preset = PROTOCOLS.find((p) => p.hours * 60 === minutes);
  if (preset) return { protocol: preset.id, hours: null };
  const hours = Math.min(CUSTOM_HOURS_MAX, Math.max(CUSTOM_HOURS_MIN, Math.round(minutes / 60)));
  return { protocol: CUSTOM, hours };
}

// "16:8" for presets and custom targets under a day in whole hours
// ("22:2"), otherwise a duration ("36h", "16h 30m").
export function protocolLabel(minutes) {
  if (minutes % 60 === 0 && minutes < 24 * 60) {
    const h = minutes / 60;
    return `${h}:${24 - h}`;
  }
  return formatDuration(minutes * MINUTE).replace(/ 0m$/, '');
}

// The default for the next fast, from Settings (falls back to 16:8).
export function defaultProtocol() {
  const { protocol, customFastHours } = getSettings();
  const minutes = protocolMinutes(protocol, customFastHours) ?? 16 * 60;
  return { protocol, hours: customFastHours, minutes };
}

// --- Derived state ----------------------------------------------------------------

export function isCompleted(fast) {
  return fast.endedAt != null && fast.endedAt - fast.startedAt >= fast.protocolMinutes * MINUTE;
}

// Everything the UI shows for a fast at time `now` (active or ended).
export function fastProgress(fast, now = Date.now()) {
  const end = fast.endedAt ?? now;
  const target = fast.protocolMinutes * MINUTE;
  const elapsed = Math.max(0, end - fast.startedAt);
  return {
    elapsed,
    target,
    remaining: Math.max(0, target - elapsed),
    overtime: Math.max(0, elapsed - target),
    fraction: target > 0 ? Math.min(1, elapsed / target) : 1,
    goalReached: elapsed >= target,
    windowOpensAt: fast.startedAt + target,
  };
}

// --- Phase (Fast widget) ------------------------------------------------------------

const DAY = 24 * 60 * MINUTE;

// How long "Window closed" shows after the eating window ends; after that
// the widget is idle ("Not fasting").
export const CLOSED_FOR_MS = DAY;

// The fast phase at `now`, from the fast records alone (pure: nothing is
// stored or remembered, so any render, reload or resume gets the same
// answer).
//   fasting  a fast is active (goalReached once elapsed >= target)
//   eating   no active fast; the eating window after the most recent ended
//            fast is open: it opens at that fast's endedAt and lasts 24 h
//            minus its protocolMinutes (16:8 -> 8 h). now === windowEnd is
//            already closed.
//   closed   no active fast; the window ended less than CLOSED_FOR_MS ago
//   idle     no fasts, the window is older than that, or the last fast's
//            target was 24 h or more (no window at all)
// Returns { phase, goalReached, active, lastEnded, progress (active fast,
// see fastProgress), windowStart, windowEnd, windowLength, remaining
// (eating), sinceEnd (closed) }; window fields are null when there is no
// window.
export function getFastPhase(now, fasts) {
  const list = Array.isArray(fasts) ? fasts : [];
  const active = newest(list.filter((f) => f.endedAt == null));
  const lastEnded = list
    .filter((f) => f.endedAt != null)
    .reduce((best, f) => (!best || f.endedAt > best.endedAt ? f : best), null);
  const out = {
    phase: 'idle',
    goalReached: false,
    active,
    lastEnded,
    progress: null,
    windowStart: null,
    windowEnd: null,
    windowLength: null,
    remaining: null,
    sinceEnd: null,
  };
  if (active) {
    out.phase = 'fasting';
    out.progress = fastProgress(active, now);
    out.goalReached = out.progress.goalReached;
    return out;
  }
  if (!lastEnded) return out;
  const length = DAY - lastEnded.protocolMinutes * MINUTE;
  if (length <= 0) return out;
  out.windowStart = lastEnded.endedAt;
  out.windowLength = length;
  out.windowEnd = lastEnded.endedAt + length;
  if (now < out.windowEnd) {
    out.phase = 'eating';
    out.remaining = out.windowEnd - Math.max(now, out.windowStart);
  } else if (now - out.windowEnd < CLOSED_FOR_MS) {
    out.phase = 'closed';
    out.sinceEnd = now - out.windowEnd;
  }
  return out;
}

// --- Meal window flags --------------------------------------------------------------

export const WINDOW_FLAG = Object.freeze({
  DURING: 'during-fast',
  AFTER: 'after-window',
  INSIDE: 'in-window',
});

// A meal that can be flagged: it has a title or a photo (a legacy entry
// with only a note counts as titled, like the lists show it). Drink-only
// meals are never flagged, so black coffee during a fast doesn't nag.
export function isFlaggableMeal(meal) {
  if (!meal) return false;
  if (typeof meal.title === 'string' && meal.title.trim()) return true;
  if (meal.photoBlob || meal.thumbBlob) return true;
  const hasDrink = (typeof meal.drink === 'string' && meal.drink.trim()) || meal.drinkPhotoBlob || meal.drinkThumbBlob;
  return Boolean(!hasDrink && typeof meal.note === 'string' && meal.note.trim());
}

// Where a meal's takenAt falls relative to the fasts (pure; derived at
// render time from the fast records, a stored meal.fastId is ignored):
//   during-fast   a fast contains it (startedAt <= takenAt < endedAt, or
//                 the active fast from its start)
//   in-window     no fast contains it, and it is inside the eating window
//                 of the most recent fast that ended at or before it
//                 (endedAt <= takenAt < endedAt + 24 h - target)
//   after-window  later than that window's end (takenAt === windowEnd is
//                 already after, like getFastPhase), up to CLOSED_FOR_MS
//                 after it (the widget's "Window closed"); a later fast
//                 that contains the meal makes it during-fast instead
// Returns { flag, fast, windowStart, windowEnd } (window fields null for
// during-fast), or null when there is no flag to give: flags switched off
// (settings.showWindowFlags === false), not a flaggable meal (see
// isFlaggableMeal), or no fast context (no fast before it, a target of
// 24 h or more, or more than CLOSED_FOR_MS after the window).
export function getMealWindowFlag(meal, fasts, settings = {}) {
  if (settings?.showWindowFlags === false) return null;
  if (!meal || !Number.isFinite(meal.takenAt) || !isFlaggableMeal(meal)) return null;
  const at = meal.takenAt;
  let lastEnded = null;
  for (const f of Array.isArray(fasts) ? fasts : []) {
    if (!f || !Number.isFinite(f.startedAt)) continue;
    const ended = f.endedAt != null;
    if (f.startedAt <= at && (!ended || at < f.endedAt)) {
      return { flag: WINDOW_FLAG.DURING, fast: f, windowStart: null, windowEnd: null };
    }
    if (ended && f.endedAt <= at && (!lastEnded || f.endedAt > lastEnded.endedAt)) lastEnded = f;
  }
  if (!lastEnded) return null;
  const length = DAY - lastEnded.protocolMinutes * MINUTE;
  if (!(length > 0)) return null;
  const windowStart = lastEnded.endedAt;
  const windowEnd = windowStart + length;
  if (at < windowEnd) return { flag: WINDOW_FLAG.INSIDE, fast: lastEnded, windowStart, windowEnd };
  if (at - windowEnd >= CLOSED_FOR_MS) return null;
  return { flag: WINDOW_FLAG.AFTER, fast: lastEnded, windowStart, windowEnd };
}

// Card text for an ended fast (Home timeline and Diet).
export function describeFast(fast) {
  return {
    title: `Fasted ${formatDuration(fast.endedAt - fast.startedAt)}`,
    protocol: protocolLabel(fast.protocolMinutes),
    outcome: isCompleted(fast) ? 'Goal reached' : 'Ended early',
    times: formatTimeRange(fast.startedAt, fast.endedAt),
  };
}

// Restore check: a usable fast record (besides its string id).
export function isValidFastRecord(r) {
  return Number.isFinite(r.startedAt)
    && (r.endedAt === null || r.endedAt === undefined || (Number.isFinite(r.endedAt) && r.endedAt > r.startedAt))
    && Number.isInteger(r.protocolMinutes) && r.protocolMinutes > 0;
}

// --- Active fast cache --------------------------------------------------------------

// Last known active fast (null = none, undefined = not loaded yet), for
// synchronous UI such as the FAB label. Refreshed by every read/write here.
let cachedActive;

export function peekActiveFast() {
  return cachedActive;
}

function newest(fasts) {
  return fasts.reduce((best, f) => (!best || f.startedAt > best.startedAt ? f : best), null);
}

// --- Reads --------------------------------------------------------------------------

export function getFast(id) {
  return get(STORES.fasts, id);
}

// Every fast (meal window flags need all of them; one small record each).
export function listAllFasts() {
  return getAll(STORES.fasts);
}

// One scan: every fast, the active one (newest if, against the rules,
// there are more) and the most recently ended one. Pass `fasts` to
// getFastPhase() for the widget's phase.
export async function loadFastState() {
  const all = await getAll(STORES.fasts);
  const { active, lastEnded } = getFastPhase(Date.now(), all);
  cachedActive = active;
  return { active, lastEnded, fasts: all };
}

export async function getActiveFast() {
  return (await loadFastState()).active;
}

// Ended fasts with startMs <= endedAt < endMs, oldest first. Scans the
// store (one small record per fast; no endedAt index, see top).
export async function listEndedFastsInRange(startMs, endMs) {
  const all = await getAll(STORES.fasts);
  return all
    .filter((f) => f.endedAt != null && f.endedAt >= startMs && f.endedAt < endMs)
    .sort((a, b) => a.endedAt - b.endedAt);
}

// endedAt of the latest ended fast with endedAt < ms, or null.
export async function latestEndedFastBefore(ms) {
  const all = await getAll(STORES.fasts);
  let latest = null;
  for (const f of all) {
    if (f.endedAt != null && f.endedAt < ms && (latest === null || f.endedAt > latest)) latest = f.endedAt;
  }
  return latest;
}

// --- Writes -------------------------------------------------------------------------

// An error whose message is meant for the user.
export class FastError extends Error {}

const ALREADY_ACTIVE = 'A fast is already running. End it before starting a new one.';
const NOT_ACTIVE = 'This fast has already ended.';
const NOT_FOUND = 'This fast no longer exists.';

// Starts a fast unless one is active: the check and the add run in ONE
// readwrite transaction, which IndexedDB serialises per store (also across
// tabs), so two active fasts can't be created.
export async function startFast({ startedAt, protocolMinutes: minutes, id }) {
  const record = { id, startedAt, endedAt: null, protocolMinutes: minutes, completed: false };
  if (!isValidFastRecord(record)) throw new FastError('Check the start time and the target.');
  const result = await transaction(STORES.fasts, 'readwrite', (s) => {
    const out = { started: false };
    const request = s.fasts.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        if (cursor.value.endedAt == null) return; // active exists: add nothing
        cursor.continue();
        return;
      }
      s.fasts.add(record);
      out.started = true;
    };
    return out;
  });
  if (!result.started) throw new FastError(ALREADY_ACTIVE);
  cachedActive = record;
  notifyFastsChanged({ action: 'start', id });
  return record;
}

// Reads `id` and applies change(record) in one transaction. change returns
// an error message to refuse, or nothing to write the record back.
async function modify(id, change) {
  const result = await transaction(STORES.fasts, 'readwrite', (s) => {
    const out = { error: null, record: null };
    const request = s.fasts.get(id);
    request.onsuccess = () => {
      const record = request.result;
      if (!record) {
        out.error = NOT_FOUND;
        return;
      }
      const error = change(record);
      if (error) {
        out.error = error;
        return;
      }
      s.fasts.put(record);
      out.record = record;
    };
    return out;
  });
  if (result.error) throw new FastError(result.error);
  return result.record;
}

export async function endFast(id, endedAt) {
  const record = await modify(id, (r) => {
    if (r.endedAt != null) return NOT_ACTIVE;
    r.endedAt = endedAt;
    r.completed = isCompleted(r);
    return null;
  });
  cachedActive = null;
  notifyFastsChanged({ action: 'end', id });
  return record;
}

// Edits start / end / target. An active fast stays active and an ended one
// stays ended (refused if another tab changed that meanwhile).
export async function editFast(id, { startedAt, endedAt = null, protocolMinutes: minutes }) {
  if (!isValidFastRecord({ startedAt, endedAt, protocolMinutes: minutes })) {
    throw new FastError('Check the times and the target.');
  }
  const record = await modify(id, (r) => {
    if ((r.endedAt == null) !== (endedAt == null)) return r.endedAt == null ? NOT_FOUND : NOT_ACTIVE;
    r.startedAt = startedAt;
    r.endedAt = endedAt;
    r.protocolMinutes = minutes;
    r.completed = isCompleted(r);
    return null;
  });
  if (record.endedAt == null) cachedActive = record;
  notifyFastsChanged({ action: 'edit', id });
  return record;
}

// action: 'discard' (an active fast started by mistake) or 'delete'.
export async function deleteFast(id, action = 'delete') {
  await transaction(STORES.fasts, 'readwrite', (s) => s.fasts.delete(id));
  if (cachedActive?.id === id) cachedActive = null;
  notifyFastsChanged({ action, id });
}

// Restore: adds `records` (already validated) without overwriting existing
// ids, and never creates a second active fast: active records are skipped
// if the device already has one (checked in the same transaction).
// Resolves with { added, skipped, skippedActive }.
export async function importFasts(records) {
  const result = await transaction(STORES.fasts, 'readwrite', (s) => {
    const out = { added: 0, skipped: 0, skippedActive: 0 };
    const request = s.fasts.openCursor();
    let hasActive = false;
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        if (cursor.value.endedAt == null) hasActive = true;
        cursor.continue();
        return;
      }
      for (const record of records) {
        if (record.endedAt == null) {
          if (hasActive) {
            out.skippedActive += 1;
            continue;
          }
          hasActive = true;
        }
        const add = s.fasts.add(record);
        add.onsuccess = () => { out.added += 1; };
        add.onerror = (event) => {
          if (add.error?.name === 'ConstraintError') {
            event.preventDefault();   // existing id: skip, don't abort
            event.stopPropagation();
            out.skipped += 1;
          }
        };
      }
    };
    return out;
  });
  cachedActive = undefined; // reload on next read
  return result;
}
