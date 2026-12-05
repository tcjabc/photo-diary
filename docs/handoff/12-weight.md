# Handoff 12: Weight logging with a 7-day average trend

App version: `2026.12.05-7`. Commit: "Add weight logging with 7-day average trend" (not pushed). The plan is in `docs/plan-weight.md`. Handoff 09 (water) was the template.

**This bumps IndexedDB to version 3. Back up before updating on the iPhone.**

## What shipped

- **Data** (`js/weight.js`):
  - Weigh-ins are `{ id, takenAt, kg }`, with kg from 20 to 400 and at most one decimal.
  - They live in the existing `weighIns` store, which gains a `takenAt` index (version 3).
  - Several readings a day are allowed. Every save and delete fires `weight-changed`.
- **Trend maths** (pure functions in `js/weight.js`):
  - **One value per day:** each local calendar day counts as its last reading (`dailyValues`).
  - **Rolling average:** `rollingAverage(daily, day)` is the mean of the daily values in the 7 calendar days ending on that day. It needs at least 2 values, otherwise it's null.
  - **Trend:** `weightTrend(weighIns, now)` gives the average for today, the change against the average 7 days earlier, the latest reading, and the rolling averages of the last 28 days for the sparkline.
  - **Days:** they are `YYYY-MM-DD` keys with calendar maths (`addDays` in `js/time.js`), so DST days are safe.
- **Weight sheet** (`js/weight-sheet.js`):
  - Fields: weight in kg and the time (now by default, never in the future).
  - A new entry starts with the last reading filled in and selected.
  - Saving a new entry shows "Logged 72.4 kg" with Undo for 5 s.
  - Edit mode has Delete, with a confirm.
  - The draft survives an iOS reload.
  - It opens from "Log weight" in the + menu, from the widget, and from Diet.
- **Home Weight widget** (full width, after Workouts). It shows:
  - the 7-day average ("72.1 kg", labelled "7-day average");
  - "−0.4 kg vs last week";
  - a sparkline of the average over 28 days;
  - "Last: 72.4 kg · 2h ago";
  - a Log weight button.

  Its other states:
  - **Too few days:** "No trend yet" with "Log a few more days for a trend".
  - **Empty:** "No weigh-ins yet".

  The body opens Diet.
- **Diet:**
  - Each day with readings gets a collapsed "Weight 72.4 kg" row showing the day's last reading.
  - Expanding the row lists the readings (time, kg, Edit).
  - It's the same rollup as water, and Water comes before Weight.
  - Weight is never in the Home timeline.
- **Backup and restore:**
  - `stores.weighIns` and `counts.weighIns` were already in every backup (empty until now), and formatVersion stays 1.
  - Invalid weigh-ins are skipped with a summary note.
  - An import fires `weight-changed` along with the other change events.
- **Shared code** extracted on the way:
  - `showUndoToast` in `js/toast.js`, now used by water quick-add and the weight sheet.
  - `reopenDraft` in `js/sheet.js`, now used by the water and weight sheets.
  - `addDays` in `js/time.js`.
  - Rollup rows are shown in a fixed order (`ROLLUP_ORDER` in `js/entries.js`).

## Files

| File | Change |
|---|---|
| `js/weight.js` (new) | Parsing, validation, formatting, data access, trend maths. |
| `js/weight-sheet.js` (new) | Add/edit sheet on `js/sheet.js`. |
| `js/db.js` | Version 3: `takenAt` index on `weighIns`. |
| `js/dashboard.js` | Weight widget and sparkline; water quick-add uses `showUndoToast`. |
| `js/entries.js`, `js/day-list.js` | Weight rollup source; fixed rollup order. |
| `js/fab.js`, `js/app.js` | "Log weight"; sheet init; Diet types and texts. |
| `js/restore.js`, `js/backup-ui.js`, `js/backup-reminder.js`, `js/backup.js` | Weigh-in validation and note, `weight-changed`, comments. |
| `js/toast.js`, `js/sheet.js`, `js/time.js`, `js/water-sheet.js` | Shared helpers. |
| `index.html` | Widget skeleton, weight sheet. |
| `css/tokens.css`, `css/app.css` | `--sparkline-width`, `--sparkline-height`, `--sparkline-stroke`; widget layout and sparkline. |
| `sw.js`, `js/version.js` | Two new shell files; `2026.12.05-7`. |

## Decisions I made

- **Reused the existing `weighIns` store.** It has existed since version 1 as `{ id, date, kg }` with a `date` index, and nothing ever wrote to it.
  - Version 3 adds the `takenAt` index; the `date` index stays unused, like the workouts one.
  - Old-shape records (none exist) would be invalid on restore and skipped.
- **The widget is full width after Workouts.** A half-width widget alone in that row would leave an empty half, and moving it beside Water would break the fixed order. Full width also gives the sparkline room.
- **No single reading as the headline.**
  - Without an average, the headline is "No trend yet" and the reading sits in the "Last" line, even when there is only one reading.
  - "Last" is always the newest reading, from any date.
- **The average ends today, not on the last reading's day.**
  - After a week without weighing, the widget goes back to "No trend yet" rather than showing a stale average.
  - The sparkline still shows the older averages from the last 28 days.
- **Sparkline:**
  - It shows only days that have an average. The x axis follows the dates, so gaps keep their width, and the line spans from the first point to the last.
  - The y scale covers at least 1 kg, so a 0.1 kg wobble isn't drawn as a cliff.
  - A dot marks the latest point. The colour is `--accent`.
- **The change is neutral:** no green or red, because down isn't always good.
  - It's rounded half away from zero to 0.1 kg and uses a real minus sign ("−0.4 kg").
  - A difference that rounds to 0.0 shows "No change vs last week".
  - With no previous week it's hidden.
- **The weight field is `type="text"` with `inputmode="decimal"`.** A number field rejects "72,4" on some keyboards.
  - A trailing separator ("72.", "72,") counts as a whole number, so no error flashes while you type.
  - The error messages are "Enter the weight as a number, like 72.4.", "Use at most one decimal, like 72.4." and "Enter a weight from 20 to 400 kg."
- **kg always shows with one decimal and a point** ("72.0 kg"), the same on every device, like ml and times.
- **The prefill is the newest reading overall,** selected and focused when the sheet opens (the keyboard comes up).
- **Undo appears only for new entries.** Edits and deletes don't get a toast, the same as water.
- **"Log weight" sits after "Log water"** in the + menu.
- **The Diet row shows the day's last reading** (the value the trend uses), with the count ("2×").

## Gotchas

- **IndexedDB versions only go up.** Once a device has run version 3, older code can't open the database. A rollback would need a version 4 with the same schema.
- **An `<svg>` has no `hidden` property** (only HTML elements do). Use `toggleAttribute('hidden', …)`, as the sparkline does. Setting `.hidden` silently does nothing.
- **Node on Windows ignores the `TZ` environment variable at startup.** For timezone tests, set `process.env.TZ` at runtime before importing the code.
- **Dev service-worker staleness** (as in earlier handoffs): unregister the worker and delete the caches after edits.

## Tests run

- **Throwaway node script** (38 checks, all passing in Europe/Berlin with real DST, plus America/New_York, Australia/Sydney and Pacific/Auckland):
  - no data, one entry, two days, two readings on one day (counted once, last reading), insertion order;
  - the 7-day boundary, a gap, the change vs last week, an entry edited to another day, a future entry;
  - midnight before and after, DST spring and autumn days, `addDays`;
  - parsing (comma, dot, decimals, range, junk) and record validation;
  - 400 entries: about 0.2 ms per trend.
- **In-app browser** (390 dark, 375 light):
  - **DB upgrade:** a seeded version 2 database (2 meals, one with a photo and a drink photo, a fast, a workout, water) opened at version 3. Every record and blob was intact, and `weighIns` had the `date` and `takenAt` indexes.
  - **Sheet:**
    - The errors for abc, 72.45, 19.9 and 400.1, and for a time 3 h ahead (each sets aria-invalid on its own field).
    - "72,4", 400 and 20 accepted.
    - The field is 16px. There's no overflow at 375, and the buttons are 44-49px.
  - **Draft:** "71,8" survived a reload; Save then logged 71.8 kg.
  - **Toast:** "Logged 70.9 kg" with Undo, which removed it ("Removed 70.9 kg").
  - **Prefill:** 71.8 filled in, selected and focused, from the widget button (stays on Home).
  - **Widget:**
    - Empty: "No weigh-ins yet".
    - One reading: "No trend yet", "Log a few more days for a trend", "Last: 71.8 kg · just now".
    - Trend: 73.3 kg, "+0.3 kg vs last week", sparkline drawn (checked by hand against the readings).
    - Light and dark both fine, no overflow.
  - **Diet:**
    - Water row then Weight row per day; a day with two readings shows "80.0 kg 2×".
    - Expanding lists both readings.
    - Editing 80.0 to 72.9 and moving it to the day before moved the row.
    - Delete: Cancel kept the sheet, confirming removed the reading.
  - **Mocked clock:**
    - 23:59:58 → 00:00:05 moved the window (72.2 → 72.1 kg) through `day-changed`.
    - 6 and 10 days later: "No trend yet", with the sparkline kept.
  - **Backup:**
    - **Round trip:** `stores.weighIns` and `counts.weighIns` were in `data.json`. After deleting all weigh-ins, a weight-only import brought all 18 back identical, fired all five change events and refreshed the widget.
    - A backup without `weighIns` read fine (0 weigh-ins, no notes).
    - **Invalid records:** 5 invalid weigh-ins and 1 valid went through Settings › Restore. The summary showed "6 weigh-ins" and "5 weigh-ins have an invalid time or weight and won't be imported."; the result said "1 weigh-in imported, 5 skipped."
  - **Regression:**
    - Water quick-add; a meal with a drink from the widget; a workout from the widget.
    - Start and end fast from the + menu, going straight into "Eating window · 8:00:00 left".
    - The timeline shows the meal with "drink Latte" and no weigh-ins.
    - No console errors.
  - **Offline:** both new files were in the cache; with the server stopped, a reload ran from cache at `2026.12.05-7` with the widget populated.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the viewport was reset.

## Not testable here (iPhone)

- The decimal keypad (and whether it shows a comma on your region settings).
- Select-on-open bringing up the keyboard.
- VoiceOver on the widget, and Reduce Motion.
- The version 3 upgrade on real Safari storage.

## iPhone test list

1. **Back up first** (Settings › Back up, then share to Files). This update upgrades the database to version 3.
2. Update to `2026.12.05-7` (Settings › Check for updates). All meals, photos, fasts, workouts and water are still there.
3. Home shows a Weight widget under Workouts: "No weigh-ins yet" and Log weight.
4. Tap + › Log weight.
   - A decimal keypad comes up.
   - Type 72,4 (with a comma) and Save: "Logged 72.4 kg" with Undo.
   - The widget says "No trend yet" with "Last: 72.4 kg · just now".
5. Tap Log weight again: 72.4 is already selected, so typing replaces it. Try 72.45 (error), then 500 (error).
6. Set the time to yesterday morning and log 72.8. The widget now shows the 7-day average and the sparkline.
7. Log a second reading today. Diet shows "Weight … kg 2×" for today, with the later reading as the value. Tap it, then tap a reading to edit or delete it.
8. Over the next days, check that "vs last week" appears once there are two weeks of readings.
9. Back up and restore the same file: "N weigh-ins", "0 new".
10. Check light and dark: the sparkline is visible in both.
