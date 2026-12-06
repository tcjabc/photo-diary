# Handoff 21: CSV export

App version: `2026.12.06-6`. Commit: "Add CSV export" (not pushed). This is gap 4, the last gap of the gap trace. Gaps 5, 1, 3 and 2 shipped in handoffs 16, 17, 19 and 20, and the fast end flow in 18.

There's no IndexedDB version change (still 3), no backup format change (formatVersion 1, allowlist unchanged) and no new setting.

## What shipped

- **Settings › Backup and restore** has an "Export CSV" button under "Back up", with one help line: "A spreadsheet copy of your entries. Not a backup: it can't be restored and has no photos."
- **Two taps, like backups.** "Export CSV" builds the zip, with a status line and progress bar ("Preparing CSV export… 3 of 7 files"). Then "Share CSV (2 KB)" opens the share sheet with the file only. Without file sharing, a "Download CSV (2 KB)" link offers the same file. Cancelling the share sheet changes nothing.
- **It is not a backup.** Saving it never sets `lastBackupAt`, never fires `backup-saved`, and never touches `backupBannerSnoozedUntil` or the 7-day reminder.
- **New module `js/csv-export.js`**, in `APP_SHELL`. It builds the files and the zip, and exports the pure helpers:
  - `csvCell`, `guardText` and `toCsv` (escaping and the formula guard);
  - `isoLocal` (ISO 8601 with the UTC offset);
  - the row builders `mealRows`, `fastRows`, `workoutRows`, `waterExport`, `weightRows` and `ruleRows`;
  - `mealTitleDetails`, `slimMeal` and `buildCsvFiles`;
  - `COLUMNS` and `FILE_NAMES`.
- **One shared offer step** (`js/backup-ui.js`). `offerFile`, `offerDownload` and `shareFile` replace `offerBackup`, `offerDownload` and `shareBackup`. They take `prepared = { file, url?, offer }`, where `offer` holds the labels, the messages and `onSaved`.
  - The backup passes `backupOffer(...)`, which has the same texts as before, and `onSaved: markBackedUp`.
  - The CSV export passes `csvOffer(...)`, with its own texts and an `onSaved` that does nothing.
  - The CSV size label is in KB below 1 MB (`formatKilobytes`); the backup keeps `formatBytes`.

## The zip

`photo-diary-csv-YYYY-MM-DD-HHMM.zip`. It uses the vendored fflate, loaded with `import()` (`loadZipLibrary` from `js/backup.js`). It holds exactly seven deflated files and nothing else.

| File | Columns |
|---|---|
| `meals.csv` | date, time, iso, slot, title, feeling, feeling_word, details, drink, has_photo, has_drink_photo, window_flag, water_level_ml, id |
| `fasts.csv` | start_date, start_time, end_date, end_time, start_iso, end_iso, protocol, target_min, duration_min, completed, status, id |
| `workouts.csv` | date, time, iso, title, duration_min, effort, effort_word, details, id |
| `water.csv` | date, time, iso, kind, ml, level_ml, capacity_ml, consumed_ml, assumed_refill, meal_id, id |
| `water-days.csv` | date, total_ml, goal_ml, goal_met |
| `weight.csv` | date, time, iso, kg, avg_7d, id |
| `rules.csv` | week_start, text, followed |

## Decisions

These were made in the brief:

- **Output:**
  - One zip of seven deflated CSVs, with a header row even for an empty store, and rows oldest first.
  - Nothing else goes in: no settings, no AI keys, no photos or thumbnails, no drafts and no paths.
- **Derived columns:**
  - `window_flag` comes from `getMealWindowFlag` as if flags were on, whatever the setting.
  - `consumed_ml` and `assumed_refill` come from the same derivation as Diet, including the midnight carry-in.
  - `water-days.csv` uses the goal at export time.
  - `avg_7d` is `rollingAverage` over `dailyValues`, repeated for every reading of a day.
- **Formatting:**
  - UTF-8 with a BOM and CRLF line endings. Fields are quoted only when needed, with quotes doubled.
  - Local dates, `formatTime` times, and `iso` with the UTC offset, built by hand.
  - Plain numbers and `true` / `false`. No epoch ms.
- **Formula guard:** a free-text cell starting with `=`, `+`, `-`, `@`, a tab or a CR gets a leading `'`. Numbers and ids never do.
- **Flow:** the same two taps as backups, through one shared share/download helper with an `onSaved` callback.
- **Performance:** read each store once, derive in memory, and never read photos.

Choices I made:

- **Meal `title`:**
  - It's the title. For a legacy note-only meal, it's the note's first line (via `describeMeal` and `splitLegacyNote`), with `details` as the rest of the note.
  - A drink-only, photo-only or drink-photo-only meal has an empty title: never the drink (it has its own column) and never the slot.
  - A titled meal or a drink meal keeps its whole note as `details`.
- **`slot` is the stored id** (`breakfast`, `lunch`, `dinner`, `snack`), not the label.
- **`has_photo` is true when the meal has a photo or a thumbnail.** `has_drink_photo` works the same way for the drink images.
- **`water_level_ml`** is the linked record's level as Diet shows it (`deriveWater`'s `level`, clamped to the bottle). It's empty when no level record is linked.
- **Fasts:**
  - `protocol` is `protocolLabel` ("16:8", "18:6", "30h").
  - `duration_min` is rounded down to whole minutes, as in "Fasted 16h 12m".
  - `completed` is recomputed with `isCompleted`, so an active fast reads `false`.
- **Water:**
  - `ml` is filled only for amounts. `level_ml` is filled only for levels.
  - `capacity_ml` is the record's stored `capacityMl` for levels and refills, and empty for amounts or older records without it.
  - `assumed_refill` is `false` for every non-level row.
  - Water uses the current daily bottle size for records without `capacityMl`, as the app does.
- **`avg_7d` is rounded to one decimal**, like the Weight widget. `kg` is the stored number, so 72.0 prints as `72`.
- **The rule text and the feeling and effort words** are treated as text, so the guard applies. The words never start with a guarded character.
- **Progress counts steps:** reading the stores, then each of the seven files. The build yields to the event loop between files.
- **The help line** is a `settings-note` inside the button column, with one new rule (`.backup-help { margin: 0; }`, no new values). The button has `aria-describedby` pointing to it.

## Gotchas

- **Not a backup.** The reminder keeps counting from the last real backup, and an export doesn't count.
- **The share sheet needs a fresh tap,** which is why there are two taps, like backups.
- **Meals are read through one cursor,** and each record is slimmed inside it (`slimMeal`: image fields become `true`). The Blob handles are dropped at once and image bytes are never read. `getMealWindowFlag` only checks the image fields for truthiness, so the slim records work with it.
- **Water days need the whole store** for the carry-in, so the export reads all water records in one `getAll`. For 3,000 records that's small.
- **Numbers are plain JS numbers.** Every stored value is an integer or has one decimal (kg), so there's no float noise. `avg_7d` is rounded for the same reason.
- **The `iso` offset is the device's offset at that moment,** so readings on either side of a DST change show different offsets. That's correct.
- **The CSV export and Back up share the busy state:** each disables the other's button while building.
- **Dev service-worker staleness:** unregister the worker and clear the caches after JS edits.

## Tests run

- **Throwaway node script** over the pure helpers, plus a round trip of the produced CSV text through Python's `csv` module, compared cell by cell. It wasn't committed.
  - **Asia/Taipei:** 42 checks. **America/New_York:** 45 checks. All passed.
  - **Escaping:** commas, quotes, LF and CRLF are quoted with quotes doubled. Emoji (including 😮‍💨) and CJK (牛肉麵，好吃) come through unchanged.
  - **Formula guard:** `=SUM(A1)`, `+1`, `-2 text`, `@x`, a tab and a CR get the `'`. A text cell that's guarded and contains a comma is quoted with the `'` inside. Non-text columns aren't guarded, and negative numbers stay `-2` / `-150`.
  - **ISO:**
    - Taipei: `2026-12-06T08:54:00+08:00`, and the same offset in July.
    - New York: on 1 Nov, 01:30 shows `-04:00` before the fall-back and `-05:00` after. On 8 Mar, 01:59 `-05:00` jumps to 03:00 `-04:00`. December shows `-05:00`.
  - **Empty stores:** seven files, each with a BOM, a header, and a CRLF after it. The meals header is exact.
  - **Derived values:**
    - window flags (during-fast, after-window, in-window empty, drink-only never flagged);
    - the legacy split;
    - water 300 → 250 across midnight is 50, with an amount, a refill, and a level after the refill;
    - day totals and the goal;
    - the meal's linked level;
    - fasts (30h, 16:8, active);
    - the weight average (null with one day, then 72.5);
    - rules sorted by week;
    - `slimMeal` drops Blobs.
  - **Python round trip:** all seven files matched cell by cell. Each has a BOM and ends with CRLF. The only bare LF is inside a quoted field.
- **In-app browser** (Chromium, Sun 6 Dec, Asia/Taipei; data, storage, caches and the service worker cleared before).
  - **Seeded:**
    - **8 meals:**
      - titled with a photo, emoji, CJK, a quote and two lines;
      - one During fast;
      - a formula-looking title After window with a linked water level;
      - a legacy note-only meal;
      - a photo-only meal;
      - a drink-only meal;
      - a titled meal with a drink and a drink photo;
      - a drink-photo-only meal.
    - **4 fasts:** a 30h, a 16:8, an 18:6 ended early, and one active.
    - **2 workouts:** with and without effort and duration.
    - **9 water records:** levels, amounts and a refill over three days, with carry-ins and an assumed refill.
    - **5 weigh-ins:** two on Saturday.
    - **4 rules,** one for each followed value plus one with none.
  - **Export:** desktop has no `navigator.share`, so the download fallback showed: "CSV export ready: 8 meals, 4 fasts, 2 workouts, 9 water entries, 5 weigh-ins, 4 weekly rules. Download it to open in a spreadsheet app." and "Download CSV (2 KB)". Tapping it showed "Downloaded. … This is not a backup."
  - **Zip, unzipped with Python's `zipfile`:**
    - Exactly the seven files, all deflated. No JPEG bytes anywhere in the zip.
    - Row counts equal the store counts (8, 4, 2, 9, 3 days, 5, 4).
    - Every column was checked by eye.
  - **Against the app:**
    - **Water days:** Diet's 530 / 1,000 / 1,050 ml match `water-days.csv`.
    - **Water records:** every row of Diet's expanded water list matches `consumed_ml` and `assumed_refill` (−400, +250, −400; −100, Refilled, −600 with meal, −300 assumed refill; −200, +330).
    - **Flags:** Diet's "During fast" (Toast) and "After window" (pizza) match `window_flag`.
    - **Linked level:** "Water: 400 ml left (−600 ml)" matches `water_level_ml` 400.
    - **Weight:** the widget's "72.2 kg, 7-day average" matches today's `avg_7d`.
  - **Not a backup:**
    - After the export, "Last backup" still read "Never" and localStorage had no settings written.
    - No `backup-saved` or `settings-changed` fired.
    - The Home reminder still showed.
  - **Share path,** with `navigator.share` / `canShare` stubbed:
    - **CSV:** "Share CSV (2 KB)", then a cancel gave "Share cancelled, so the CSV export wasn't saved…", then a success gave "CSV export saved. This is not a backup.". There was still no `backup-saved` and no settings change.
    - **Backup:** "Share backup (0.1 MB)", then a cancel (nothing saved), then a success: "Backup saved.", one `backup-saved`, and `lastBackupAt` set.
    - Both shares passed only `files`, with no title or text.
  - **Backup after the refactor:** the download path read "Backup ready: 8 meals, 4 photos. Download it and keep it somewhere safe." Downloading gave the same "Downloaded. …" text as before, `lastBackupAt` was set, and "Last backup" read "just now".
  - **Restore into an empty database:**
    - I deleted the database and reloaded, then picked the backup through the app's restore input.
    - The summary listed 8 meals (4 photos), 4 fasts, 2 workouts, 5 weigh-ins, 4 rules and 9 water entries, all new, with the active fast set to continue.
    - The import read "Imported 8 meals, skipped 0 …". The counts matched, and the photo and drink-photo Blobs were back.
  - **Performance:**
    - With 2,008 meals (no photos), 3,009 water records and 304 fasts, `createCsvExport` took 103, 87 and 83 ms (three runs, desktop Chromium), with no long tasks (> 50 ms) reported. The zip was 60 KB.
    - Expect a few times that on an iPhone.
  - **Console:** no errors.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared.

## iPhone test list

1. Update to `2026.12.06-6`.
2. **Export and share:** Settings › Backup and restore › Export CSV. The status line counts the files, then "CSV export ready: …" shows. Tap "Share CSV (… KB)", choose Save to Files, and save it.
3. **Open it:** in Files, tap the zip to expand it. Open `meals.csv` (Numbers, or Quick Look):
   - accents, emoji and Chinese text look right;
   - a title starting with "=" shows as text with a leading apostrophe;
   - dates and times are local.
   Or sync it to a computer and open it in a spreadsheet app.
4. **Cancel changes nothing:** Export CSV, then Share CSV, then close the share sheet. The message says the export wasn't saved, and "Share CSV" works again.
5. **Backup reminder unaffected:** with the "Back up your diary" banner showing on Home (no backup in 7 days), export and save a CSV. "Last backup" in Settings doesn't change, and the banner is still on Home.
6. **Backup still works:** tap Back up, then Share backup, then Save to Files. "Last backup" reads "just now", and the Home banner goes away.
7. **Restore still works:** Restore from backup with that file. The summary shows everything as already present (nothing new), and the import skips it all.
