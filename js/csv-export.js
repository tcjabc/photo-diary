// CSV export: a spreadsheet copy of the diary, entirely on the device.
// NOT a backup: it can't be restored, carries no photos, and never touches
// lastBackupAt, backup-saved or the backup reminder (js/backup-ui.js wires
// it to the shared share/download step without markBackedUp).
//
// One zip, photo-diary-csv-YYYY-MM-DD-HHMM.zip, holding exactly seven
// deflated files (one zip because several loose files make iOS "Save to
// Files" awkward). Nothing else goes in: no settings, no manifest, no
// photo bytes.
//   meals.csv       date, time, iso, slot, title, feeling, feeling_word,
//                   details, drink, has_photo, has_drink_photo, window_flag,
//                   water_level_ml, id
//   fasts.csv       start_date, start_time, end_date, end_time, start_iso,
//                   end_iso, protocol, target_min, duration_min, completed,
//                   status, id
//   workouts.csv    date, time, iso, title, duration_min, effort,
//                   effort_word, details, id
//   water.csv       date, time, iso, kind, ml, level_ml, capacity_ml,
//                   consumed_ml, assumed_refill, meal_id, id
//   water-days.csv  date, total_ml, goal_ml, goal_met
//   weight.csv      date, time, iso, kg, avg_7d, id
//   rules.csv       week_start, text, followed
// Rows oldest first. Derived columns use the app's own helpers: window
// flags (getMealWindowFlag, as if flags were on), water consumption with
// the midnight carry-in (deriveWater over every record, as Diet shows it),
// the 7-day weight average (rollingAverage over dailyValues).
//
// Formatting: UTF-8 with a BOM, CRLF line endings, a header row even for an
// empty store. Fields are quoted only when they hold a comma, quote, CR or
// LF (quotes doubled). Dates are local YYYY-MM-DD, times formatTime's
// "HH:MM", `iso` local time with its UTC offset. Numbers are plain (no
// grouping, a decimal point, no units), booleans true/false, no epoch ms.
// Free-text cells starting with = + - @ tab or CR get a leading ' (formula
// injection); numbers and ids are never changed.
//
// Building reads each store once (meals through a cursor that keeps only
// the fields needed, so no image Blob is ever read), derives in memory and
// yields to the event loop between files.
import { STORES, transaction, getAll } from './db.js';
import { dateKey, formatTime, fileStamp } from './time.js';
import { describeMeal, splitLegacyNote, normalizeDrink } from './meals.js';
import { getMealWindowFlag, protocolLabel, isCompleted, WINDOW_FLAG } from './fasts.js';
import { deriveWater, waterKind, KIND_AMOUNT, KIND_LEVEL } from './water-levels.js';
import { getDailyBottle, getWaterGoal } from './water.js';
import { dailyValues, rollingAverage } from './weight.js';
import { feelingStep } from './feelings.js';
import { loadZipLibrary } from './backup.js';

const MINUTE = 60000;
const BOM = '﻿';
const EOL = '\r\n';

// --- Pure helpers -----------------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, '0');
}

// ISO 8601 in local time with the UTC offset: "2026-12-06T08:54:00+08:00".
// Built by hand (toISOString is UTC).
export function isoLocal(ms) {
  const d = new Date(ms);
  const offset = -d.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${dateKey(ms)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
    + `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

// A free-text cell that a spreadsheet would read as a formula gets a
// leading apostrophe.
export function guardText(text) {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

// One cell. `text`: a free-text column (the formula guard applies).
// null/undefined/'' -> empty; numbers plain (no grouping, '.' decimal);
// booleans true/false. Quoted only when needed.
export function csvCell(value, { text = false } = {}) {
  let s;
  if (value === null || value === undefined) s = '';
  else if (typeof value === 'boolean') s = value ? 'true' : 'false';
  else if (typeof value === 'number') s = Number.isFinite(value) ? String(value) : '';
  else {
    s = String(value);
    if (text) s = guardText(s);
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// columns: [{ name, text? }]; rows: arrays of values in column order.
// The whole file as a string: BOM, header, rows, CRLF after every line.
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.name)).join(',')];
  for (const row of rows) lines.push(columns.map((c, i) => csvCell(row[i], c)).join(','));
  return BOM + lines.join(EOL) + EOL;
}

const col = (name, text = false) => ({ name, text });

export const COLUMNS = Object.freeze({
  meals: [col('date'), col('time'), col('iso'), col('slot'), col('title', true), col('feeling'),
    col('feeling_word', true), col('details', true), col('drink', true), col('has_photo'),
    col('has_drink_photo'), col('window_flag'), col('water_level_ml'), col('id')],
  fasts: [col('start_date'), col('start_time'), col('end_date'), col('end_time'), col('start_iso'),
    col('end_iso'), col('protocol'), col('target_min'), col('duration_min'), col('completed'),
    col('status'), col('id')],
  workouts: [col('date'), col('time'), col('iso'), col('title', true), col('duration_min'),
    col('effort'), col('effort_word', true), col('details', true), col('id')],
  water: [col('date'), col('time'), col('iso'), col('kind'), col('ml'), col('level_ml'),
    col('capacity_ml'), col('consumed_ml'), col('assumed_refill'), col('meal_id'), col('id')],
  waterDays: [col('date'), col('total_ml'), col('goal_ml'), col('goal_met')],
  weight: [col('date'), col('time'), col('iso'), col('kg'), col('avg_7d'), col('id')],
  rules: [col('week_start'), col('text', true), col('followed')],
});

export const FILE_NAMES = Object.freeze({
  meals: 'meals.csv',
  fasts: 'fasts.csv',
  workouts: 'workouts.csv',
  water: 'water.csv',
  waterDays: 'water-days.csv',
  weight: 'weight.csv',
  rules: 'rules.csv',
});

export function csvFileName(ms) {
  return `photo-diary-csv-${fileStamp(ms)}.zip`;
}

const when = (ms) => [dateKey(ms), formatTime(ms), isoLocal(ms)];
const orNull = (v) => (v === undefined || v === '' ? null : v);
const intOrNull = (v) => (Number.isInteger(v) ? v : null);

function byTime(field) {
  return (a, b) => (a[field] - b[field])
    || ((a.createdAt ?? 0) - (b.createdAt ?? 0))
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// A meal record without its image Blobs: each image field becomes true or
// absent, which is all the export (and isFlaggableMeal) looks at.
export function slimMeal(meal) {
  const out = {};
  for (const [key, value] of Object.entries(meal)) {
    if (value instanceof Blob || /Blob$/.test(key)) {
      if (value) out[key] = true;
    } else {
      out[key] = value;
    }
  }
  return out;
}

// Title and details as the CSV shows them: the title, or for a legacy
// note-only meal the note's first line (the lists' fallback, describeMeal),
// with the rest of the note as details. Never the drink or the slot as a
// stand-in title (the drink has its own column).
export function mealTitleDetails(meal) {
  const shown = describeMeal(meal);
  const note = meal.note?.trim() ?? '';
  if (meal.title?.trim()) return { title: shown.title, details: note };
  if (shown.drinkIsTitle || shown.slot === null) return { title: '', details: note };
  const legacy = splitLegacyNote(note);
  return { title: legacy.title, details: legacy.details };
}

// waterLevels: Map mealId -> level (ml) of the linked level record.
export function mealRows(meals, fasts, waterLevels = new Map()) {
  return [...meals].sort(byTime('takenAt')).map((m) => {
    const { title, details } = mealTitleDetails(m);
    const step = feelingStep('meal', m.feeling);
    const flag = getMealWindowFlag(m, fasts, { showWindowFlags: true })?.flag;
    return [
      ...when(m.takenAt),
      orNull(m.slot),
      orNull(title),
      step ? m.feeling : null,
      step?.word ?? null,
      orNull(details),
      orNull(normalizeDrink(m.drink)),
      Boolean(m.photoBlob || m.thumbBlob),
      Boolean(m.drinkPhotoBlob || m.drinkThumbBlob),
      flag === WINDOW_FLAG.DURING || flag === WINDOW_FLAG.AFTER ? flag : null,
      waterLevels.get(m.id) ?? null,
      m.id,
    ];
  });
}

export function fastRows(fasts) {
  return [...fasts].sort(byTime('startedAt')).map((f) => {
    const ended = f.endedAt != null;
    return [
      dateKey(f.startedAt),
      formatTime(f.startedAt),
      ended ? dateKey(f.endedAt) : null,
      ended ? formatTime(f.endedAt) : null,
      isoLocal(f.startedAt),
      ended ? isoLocal(f.endedAt) : null,
      protocolLabel(f.protocolMinutes),
      f.protocolMinutes,
      ended ? Math.floor((f.endedAt - f.startedAt) / MINUTE) : null,
      isCompleted(f),
      ended ? 'ended' : 'active',
      f.id,
    ];
  });
}

export function workoutRows(workouts) {
  return [...workouts].sort(byTime('takenAt')).map((w) => {
    const step = feelingStep('workout', w.effort);
    return [
      ...when(w.takenAt),
      orNull(w.title?.trim()),
      intOrNull(w.durationMin),
      step ? w.effort : null,
      step?.word ?? null,
      orNull(w.note?.trim()),
      w.id,
    ];
  });
}

// Everything the water files need, from all water records:
// { rows, dayRows, levelsByMeal }. capacityMl: the daily bottle (records
// without their own capacityMl use it, as in the app); goalMl: 0 = none.
export function waterExport(records, capacityMl, goalMl = 0) {
  const { byId, days } = deriveWater(records, capacityMl);
  const levelsByMeal = new Map();
  const rows = [...records].sort(byTime('takenAt')).map((r) => {
    const kind = waterKind(r);
    const info = byId.get(r.id);
    const level = kind === KIND_LEVEL ? (info?.level ?? r.levelMl) : null;
    if (kind === KIND_LEVEL && r.mealId) levelsByMeal.set(r.mealId, level);
    return [
      ...when(r.takenAt),
      kind,
      kind === KIND_AMOUNT ? r.ml : null,
      level,
      kind === KIND_AMOUNT ? null : intOrNull(r.capacityMl),
      info?.consumed ?? 0,
      Boolean(info?.assumedRefill),
      r.mealId ?? null,
      r.id,
    ];
  });
  const goal = goalMl > 0 ? goalMl : null;
  const dayRows = [...days.keys()].sort().map((key) => {
    const total = days.get(key).total;
    return [key, total, goal, goal === null ? null : total >= goal];
  });
  return { rows, dayRows, levelsByMeal };
}

// The 7-day average is rounded to one decimal, like the Weight widget.
export function weightRows(weighIns) {
  const daily = dailyValues(weighIns);
  const averages = new Map();
  return [...weighIns].sort(byTime('takenAt')).map((w) => {
    const day = dateKey(w.takenAt);
    if (!averages.has(day)) {
      const avg = rollingAverage(daily, day);
      averages.set(day, avg === null ? null : Math.round(avg * 10) / 10);
    }
    return [...when(w.takenAt), w.kg, averages.get(day), w.id];
  });
}

export function ruleRows(rules) {
  return [...rules]
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : a.weekStart > b.weekStart ? 1 : 0))
    .map((r) => [r.weekStart, r.text, r.followed ?? null]);
}

// All seven files from plain arrays of records: { [key]: { name, text, rows } }
// in FILE_NAMES order. options: { capacityMl, goalMl }.
export function buildCsvFiles(data, { capacityMl, goalMl = 0 }) {
  const fasts = data.fasts ?? [];
  const water = waterExport(data.water ?? [], capacityMl, goalMl);
  const rows = {
    meals: mealRows(data.meals ?? [], fasts, water.levelsByMeal),
    fasts: fastRows(fasts),
    workouts: workoutRows(data.workouts ?? []),
    water: water.rows,
    waterDays: water.dayRows,
    weight: weightRows(data.weighIns ?? []),
    rules: ruleRows(data.rules ?? []),
  };
  const files = {};
  for (const [key, name] of Object.entries(FILE_NAMES)) {
    files[key] = { name, text: toCsv(COLUMNS[key], rows[key]), rows: rows[key].length };
  }
  return files;
}

// --- Building the zip ---------------------------------------------------------------

// Every meal, slimmed inside the cursor so no Blob reference is kept.
function readMeals() {
  return transaction(STORES.meals, 'readonly', (s) => {
    const out = [];
    const request = s[STORES.meals].openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      out.push(slimMeal(cursor.value));
      cursor.continue();
    };
    return out; // filled by the time the transaction completes
  });
}

const nextTick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Builds the zip. onProgress({ done, total }) counts steps (reading, then
// each file). Resolves with { blob, fileName, counts } (counts: rows per
// store: meals, fasts, workouts, water, weighIns, rules).
export async function createCsvExport({ onProgress = () => {}, now = Date.now() } = {}) {
  const names = Object.keys(FILE_NAMES);
  const total = names.length + 1;
  onProgress({ done: 0, total });
  const [{ Zip, ZipDeflate, strToU8 }, meals, fasts, workouts, water, weighIns, rules] = await Promise.all([
    loadZipLibrary(),
    readMeals(),
    getAll(STORES.fasts),
    getAll(STORES.workouts),
    getAll(STORES.water),
    getAll(STORES.weighIns),
    getAll(STORES.rules),
  ]);
  onProgress({ done: 1, total });
  await nextTick();

  const files = buildCsvFiles(
    { meals, fasts, workouts, water, weighIns, rules },
    { capacityMl: getDailyBottle().capacityMl, goalMl: getWaterGoal() },
  );

  const parts = [];
  let zipError = null;
  let finished = false;
  const zip = new Zip((err, chunk, final) => {
    if (err) {
      zipError = err;
      return;
    }
    parts.push(chunk);
    if (final) finished = true;
  });
  for (const [i, key] of names.entries()) {
    const entry = new ZipDeflate(files[key].name, { level: 6 });
    entry.mtime = now;
    zip.add(entry);
    entry.push(strToU8(files[key].text), true);
    if (zipError) throw zipError;
    onProgress({ done: i + 2, total });
    await nextTick();
  }
  zip.end();
  if (zipError) throw zipError;
  if (!finished) throw new Error('The zip did not finish');

  return {
    blob: new Blob(parts, { type: 'application/zip' }),
    fileName: csvFileName(now),
    counts: {
      meals: files.meals.rows,
      fasts: files.fasts.rows,
      workouts: files.workouts.rows,
      water: files.water.rows,
      weighIns: files.weight.rows,
      rules: files.rules.rows,
    },
  };
}
