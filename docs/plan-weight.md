# Plan: weight logging with a 7-day average trend

Water (handoff 09) is the template: a store, a sheet, a widget, a Diet rollup and backup support.

## What's there already

- **Store:** `weighIns` has existed since DB version 1 as `{ id, date, kg }` with an unused `date` index. Nothing ever wrote to it.
  - It is reused. Version 3 adds a `takenAt` index to it, and the `date` index stays (unused, like the workouts one).
- **Backup:** `weighIns` is already one of `PLAIN_STORES`, and `countEntries` and the restore summary nouns ("weigh-in") already cover it.

## Steps

1. **`js/db.js`**
   - `DB_VERSION` 3. The `SCHEMA` entry for weighIns adds `['takenAt', 'takenAt']`.
   - `onupgradeneeded` already only creates missing stores and indexes.
2. **`js/weight.js` (new), no DOM**
   - Limits: `KG_MIN` 20 and `KG_MAX` 400.
   - Input and validation: `parseKg(text)` (accepts a comma; at most 1 decimal), `isValidKg` and `isValidWeighInRecord`.
   - Formatting: `formatKg` ("72.4 kg") and `formatKgChange`.
   - Data: get, save, delete, list in range, latest and latest-before. Each change fires `weight-changed`.
   - Trend maths, pure:
     - `dailyValues` gives the last reading per local day.
     - `rollingAverage(dailyMap, dayKey)` is the mean of the 7 calendar days ending on that day, and needs 2 or more values.
     - `weightTrend(weighIns, now)` returns `{ average, previous, change, latest, points }`:
       - `average` is the 7 days ending today.
       - `previous` is the 7 days ending 7 days ago.
       - `points` are the rolling averages for the last 28 days (nulls skipped).
3. **`js/time.js`:** `addDays(key, n)`, calendar day arithmetic on `YYYY-MM-DD` keys.
4. **`js/weight-sheet.js` (new), on `js/sheet.js`**
   - Weight is `type="text" inputmode="decimal"` (`type="number"` rejects a comma). Time is never in the future.
   - New mode prefills the last reading and selects it.
   - Edit mode adds Delete with a confirm.
   - The draft works like water's.
   - Saving a new entry shows "Logged 72.4 kg" with Undo.
5. **Shared code**
   - `showUndoToast` in `js/toast.js`, used by water quick-add and the weight sheet.
   - `reopenDraft` in `js/sheet.js`, used by the water and weight sheets.
6. **`js/entries.js`:** a `weight` source with `rollup: { label: 'Weight', value: last reading of the day }`.
   - `js/day-list.js` orders rollup rows by source order (Water, then Weight).
   - Diet types are `['meal', 'fast', 'water', 'weight']`. Never in the Home timeline (it's a rollup).
7. **Weight widget** (`js/dashboard.js` and `index.html`)
   - Full width, after Workouts: a half-width widget alone there would leave a gap.
   - Contents: the "72.1 kg" average, labelled "7-day average"; the change "−0.4 kg vs last week"; an inline SVG sparkline; and "Last: 72.4 kg · 2h ago".
   - With no trend yet it shows "Log a few more days for a trend" plus the last reading.
   - With no data it shows "No weigh-ins yet".
   - The body links to Diet, and Log weight is a separate button.
8. **FAB:** "Log weight" after Log water.
9. **Restore**
   - `SKIP_INVALID` gains weighIns (`isValidWeighInRecord`), with a summary note.
   - Imports fire `weight-changed` too.
   - Backup UI counts and the reminder listen to it.
10. **Tokens:** sparkline size and stroke. The sparkline colour is `--accent`.
11. **Housekeeping:** `APP_SHELL` (`js/weight.js`, `js/weight-sheet.js`), version bump, the docs, and handoff 12.

## Test

- A throwaway node script for the trend maths.
- Browser tests at 390/375 in light and dark: the v2 → v3 upgrade, the sheet, the widget states, Diet rows, backup cases, midnight, regression, offline.
