// Water intake derived from the daily bottle's level readings. Pure
// functions, no DOM and no storage (js/water.js loads the records).
//
// A water record is one of (`kind`):
//   'amount' (or no kind: every record from before levels existed)
//            { ml } drunk, counted as is
//   'level'  { levelMl } ml left in the bottle at takenAt
//   'refill' the bottle is full again (no amount)
// Level and refill records may carry `capacityMl` (the bottle size when
// they were logged); without it the current setting is used.
//
// Per local calendar day, records are walked in order (takenAt, then
// createdAt, then id). The day starts with the bottle FULL: nothing carries
// over from yesterday, so no guessing about an evening refill.
//   level   consumes (previous level - this level). A level HIGHER than the
//           previous one with no refill logged is an assumed refill: it
//           consumes (capacity - level) and is flagged assumedRefill.
//   refill  the bottle is full again; consumes nothing.
//   amount  consumes its ml; the bottle level is unchanged.
// Consumption is never negative. A level logged with a different bottle
// size than the previous one starts from full (a new bottle). Every result
// is recomputed from the records, so editing, moving or deleting one
// updates the whole day.
import { dateKey } from './time.js';

export const KIND_AMOUNT = 'amount';
export const KIND_LEVEL = 'level';
export const KIND_REFILL = 'refill';

export function waterKind(record) {
  return record?.kind === KIND_LEVEL || record?.kind === KIND_REFILL ? record.kind : KIND_AMOUNT;
}

function byOrder(a, b) {
  return (a.takenAt - b.takenAt)
    || ((a.createdAt ?? 0) - (b.createdAt ?? 0))
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function capacityOf(record, fallback) {
  return Number.isInteger(record.capacityMl) && record.capacityMl > 0 ? record.capacityMl : fallback;
}

// One day's records (any order) -> { total, level, full, capacityMl, byId }.
//   total       ml consumed that day
//   level       ml left after the last record (null while still full)
//   full        the bottle is full at the end of the day (start, or refilled)
//   capacityMl  the bottle size of the last level reading (null if none)
//   byId   Map id -> { kind, consumed, levelBefore, level, assumedRefill,
//          sinceFull } (levelBefore/level/sinceFull for level records)
export function deriveDay(records, capacityMl) {
  const byId = new Map();
  let total = 0;
  let level = null; // null = full (of whichever bottle the next record uses)
  let levelCap = null; // the bottle size `level` was read on
  for (const r of [...records].sort(byOrder)) {
    const kind = waterKind(r);
    if (kind === KIND_AMOUNT) {
      const consumed = Number.isFinite(r.ml) ? Math.max(0, r.ml) : 0;
      total += consumed;
      byId.set(r.id, { kind, consumed });
    } else if (kind === KIND_REFILL) {
      level = null;
      byId.set(r.id, { kind, consumed: 0 });
    } else {
      const cap = capacityOf(r, capacityMl);
      const now = Math.min(cap, Math.max(0, Number.isFinite(r.levelMl) ? r.levelMl : 0));
      const fresh = level === null || levelCap !== cap; // full, or another bottle
      const before = fresh ? cap : level;
      const assumedRefill = now > before;
      const consumed = assumedRefill ? cap - now : before - now;
      total += consumed;
      byId.set(r.id, {
        kind,
        consumed,
        levelBefore: before,
        level: now,
        assumedRefill,
        sinceFull: fresh || assumedRefill,
      });
      level = now;
      levelCap = cap;
    }
  }
  return { total, level, full: level === null, capacityMl: levelCap, byId };
}

// Records of any days -> { byId, days: Map dayKey -> { total, level, full } }.
export function deriveWater(records, capacityMl) {
  const groups = new Map();
  for (const r of records) {
    const key = dateKey(r.takenAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const byId = new Map();
  const days = new Map();
  for (const [key, list] of groups) {
    const day = deriveDay(list, capacityMl);
    for (const [id, info] of day.byId) byId.set(id, info);
    days.set(key, { total: day.total, level: day.level, full: day.full });
  }
  return { byId, days };
}

// --- Wording ------------------------------------------------------------------------

const mlFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const ml = (n) => `${mlFormat.format(n)} ml`;

// "−200 ml" (a real minus), or "0 ml".
export function formatConsumed(consumed) {
  return consumed > 0 ? `−${ml(consumed)}` : ml(0);
}

// The live line under a level control:
// "−200 ml since last log", "−400 ml since full",
// "Higher than last log: assumed refill, −100 ml since full",
// "No change since last log".
export function levelChangeText(info) {
  if (!info) return '';
  if (info.assumedRefill) return `Higher than last log: assumed refill, ${formatConsumed(info.consumed)} since full`;
  if (info.consumed === 0) return info.sinceFull ? 'Still full' : 'No change since last log';
  return `${formatConsumed(info.consumed)} since ${info.sinceFull ? 'full' : 'last log'}`;
}

// Short form for list rows: "(−400 ml)", "(−100 ml, assumed refill)".
export function levelChangeShort(info) {
  if (!info) return '';
  return info.assumedRefill ? `(${formatConsumed(info.consumed)}, assumed refill)` : `(${formatConsumed(info.consumed)})`;
}

// Row title for a record: "Level 600 ml (−400 ml)", "Refilled", "+250 ml".
export function waterRecordTitle(record, info) {
  const kind = waterKind(record);
  if (kind === KIND_REFILL) return 'Refilled';
  if (kind === KIND_LEVEL) return `Level ${ml(info?.level ?? record.levelMl)} ${levelChangeShort(info)}`.trim();
  return `+${ml(record.ml)}`;
}
