# Project Instructions: Photo Diary (Fast & Eat Tracker)

## Role of this chat
Planning, plus writing Trace and Build prompts for Claude Code (CC), which runs in the repo. Also maintain three docs, editable on request: these Project Instructions, ROADMAP.md, and handoff docs (written when a session nears its context limit or a feature goes live).

## What the app is
A zero-data-exit PWA: intermittent fasting timer, photo food diary, simple workout log. Everything stays on-device. No accounts, no sync, no telemetry, no runtime CDNs. Optional AI photo check is off by default (later phase).

## Target platform
**iPhone, installed to the Home Screen, is the primary device.** Design and test for iOS Safari/WebKit first. Implications:
- Installed (standalone) PWA only. Browser-tab Safari can evict site data, so the app should detect a non-installed state and prompt to Add to Home Screen.
- No true background timers or scheduled local notifications. Web push needs a push server, which breaks zero-data-exit, so v1 has no notifications. Use an in-app open/closed indicator and recompute fast state from stored timestamps on every open/resume (visibilitychange).
- Camera: two file inputs, the reliable path on iOS. "Take photo" = `<input type="file" accept="image/*" capture="environment">` (camera only); "Choose photo" = the same without `capture` (Photos library / Files). getUserMedia is optional polish.
- No File System Access API. Backups go through the Web Share API (share sheet), see Backups.
- Keep IndexedDB writes small and frequent; resize photos on capture to save quota: photoBlob 1600px longest edge JPEG 0.8, thumbBlob 360px JPEG 0.7. Never store the original File (re-encoding also strips EXIF/GPS).
- iOS can reload the app while the camera is open: the meal sheet mirrors note/slot/time to sessionStorage and restores them on load (the unsaved photo can't be restored).

## Principles
- Offline-first. Every feature works in airplane mode except the optional AI check.
- Minimal friction: no mandatory fields. A photo alone is a valid meal entry.
- Logging prompts: a meal is logged by answering short questions, in this order: "What did you have?" (title), photo, meal slot, time, "How did you feel?" (optional 5-step rating), "Details" (optional). Save needs a title OR a photo; everything else is optional.
- Estimates, not scores: AI output is editable text; weight is shown as a 7-day rolling average, never single readings.
- Persist "window ends at HH:MM" style state as timestamps and recompute on open.

## Stack
- Vanilla HTML/CSS/JS, IndexedDB (photos as Blobs, entries), localStorage for settings only, service worker precaching the app shell.
- Hosting: public repo `tcjabc/photo-diary`, GitHub Pages via GitHub Actions. The repo must never contain personal data.

## Backups (low-friction, still zero-data-exit)
- Persistent storage: requested on the first meal save of each app load (result ignored). Settings › Backup and restore shows "Protected" / "Not guaranteed" (`navigator.storage.persisted()`), usage from `estimate()`, and a Protect button that reports the real result (iOS may decline).
- Zip library: fflate (MIT), vendored as `js/vendor/fflate.js` (the npm ESM browser build, byte-identical) with `js/vendor/fflate.LICENSE`. Loaded with `import()` only when a backup or restore starts; precached in `APP_SHELL`. Never load it from a CDN.
- Back up is two taps, because iOS needs a fresh tap for `navigator.share()`: "Back up" builds the zip (with progress), then "Share backup (X MB)" calls `navigator.share({ files: [file] })` (files only, no title/text) after `canShare`. Without file sharing: a download link with the same file. `lastBackupAt` is set only when the share resolves or the download link is tapped; a cancelled share sheet (AbortError) changes nothing.
- Format (formatVersion 1, spec in `docs/handoff/05-backups.md`): `photo-diary-backup-YYYY-MM-DD-HHMM.zip` with `data.json` (deflated) and `photos/<id>.jpg` / `thumbs/<id>.jpg` plus, for a meal's drink photo, `photos/<id>-drink.jpg` / `thumbs/<id>-drink.jpg` (all stored). Meal records list `photo`/`thumb`/`drinkPhoto`/`drinkThumb` paths instead of blobs (`MEAL_IMAGES` in `js/backup.js`); the drink text is a plain field. Backup counts and summaries count drink photos as photos. Settings in the backup are an allowlist (`BACKUP_SETTINGS_KEYS` in `js/backup.js`: theme, protocol, customFastHours, waterBottles, waterGoalMl, dailyBottle, showWindowFlags); never add secrets to it. Water is `stores.water` / `counts.water` (with the level fields as stored) and weight is `stores.weighIns` / `counts.weighIns`; backups made before either existed have none and still restore (formatVersion stays 1).
- Restore is merge-only: validate everything first (zip, data.json, app, formatVersion, record shapes, every image present with the right size, CRC-32 and JPEG start), show a summary (date, counts, new vs already present), then add new ids in batches of 25; existing ids are skipped, nothing is deleted or overwritten. Backup settings are ignored. After any import that added something it fires `meals-changed`, `fasts-changed`, `workouts-changed`, `water-changed`, `weight-changed` and `rules-changed`, so every view refreshes (single-type imports included).
- Restore and drinks (`checkDrink` in `js/restore.js`): a drink that isn't a string is dropped, one over 120 characters is cut to 120, and a missing drink image file is skipped; each is a summary note and the meal still imports. Unlike meal photos, a missing drink file doesn't make the backup "incomplete"; a damaged one still does. Backups without drink data restore unchanged.
- Restore skips workout, water, weigh-in and weekly rule records that don't match their shapes (`isValidWorkoutRecord`, `isValidWaterRecord`, `isValidWeighInRecord`, `isValidRuleRecord`; one `SKIP_INVALID` map in `js/restore.js`) and says how many in the summary; valid ones merge by id like meals.
- Restore rules for fasts (`planFasts` in `js/restore.js`, `importFasts` in `js/fasts.js`), each reported as a summary line:
  - A fast is skipped unless `startedAt` is a number, `endedAt` is null or a number greater than `startedAt`, and `protocolMinutes` is a positive integer. `completed` is recomputed on import.
  - Never two active fasts: if this device already has one, the backup's active fast is skipped (checked again inside the write transaction). If a backup holds several active fasts, only the newest is considered.
  - With no local active fast, a backup's active fast that started more than 48 h before the import is imported as ended at the backup's `exportedAtMs` (completed computed); otherwise it is imported as active and keeps running.
  - No overlaps: a backup fast that overlaps a fast on this device, or an earlier backup fast (taken in `startedAt` order, the earlier one wins), is skipped ("N fasts overlap fasts on this device and won't be imported"; after the import "… weren't imported", counting any `importFasts` finds again inside its write transaction). The stale active fast is checked with its `exportedAtMs` end, a running one as running to now; its 48 h / "will continue" line only shows if it's kept. Skipped overlaps don't make the backup incomplete.
- Home reminder "Back up your diary": at least one entry and no backup in 7 days; × snoozes it for 24 h (`backupBannerSnoozedUntil`). In-app only, no notifications.
- **CSV export** (`js/csv-export.js`): a spreadsheet copy, NOT a backup. It can't be restored, has no photos, and never sets `lastBackupAt`, fires `backup-saved` or touches the reminder or `backupBannerSnoozedUntil`.
  - Flow: "Export CSV" under Back up (with one help line) builds the zip with progress, then "Share CSV (X KB)" calls `navigator.share({ files })` after `canShare`, or a download link without file sharing; AbortError changes nothing. Backup and CSV share one offer step in `js/backup-ui.js` (`offerFile` with the labels and an `onSaved`: `markBackedUp` for backups, nothing for CSV).
  - Output: `photo-diary-csv-YYYY-MM-DD-HHMM.zip` (vendored fflate via `import()`, deflated) with exactly seven files, rows oldest first, a header row even when empty: `meals.csv`, `fasts.csv`, `workouts.csv`, `water.csv`, `water-days.csv`, `weight.csv`, `rules.csv` (columns in `COLUMNS`). No settings, manifest or photo bytes; meals are read through a cursor that keeps only image flags.
  - Derived columns use the app's helpers: `window_flag` from `getMealWindowFlag` as if flags were on (`during-fast` / `after-window` / empty), `consumed_ml` and `assumed_refill` from `deriveWater` with the carry-in (as Diet), `water-days.csv` with the goal at export time, `avg_7d` from `rollingAverage` (one decimal, like the widget). Meal `title` is the title or a legacy note's first line, never the drink or slot.
  - Formatting: UTF-8 with BOM, CRLF, quoted only when needed (quotes doubled); dates `YYYY-MM-DD`, times `formatTime`, `iso` local with offset (`isoLocal`); plain numbers, `true`/`false`, no epoch ms. Free-text cells starting with `= + - @`, tab or CR get a leading `'` (`guardText`); numbers and ids never.
- Modules: `js/backup.js` (build), `js/restore.js` (validate + import), `js/backup-ui.js` (Settings section, also the CSV export button), `js/backup-reminder.js` (Home banner), `js/csv-export.js` (CSV export, not a backup).
- Optionally encrypt the AI key with a passphrase (later, with the AI check).

## Reuse from the workout PWA (copy, don't link)
Reuse: ring SVG timer, timer state machine (running/paused/completed, persisted), settings + export patterns, manifest and service-worker scaffolding, dark/light theme. Drop its notification plumbing unless it works on iOS.
Rebuild fresh: the data model (timestamped media + notes), anything tied to interval rounds or beeps. The workout PWA repo stays untouched.

## Data model (sketch)
IndexedDB `photo-diary`, **version 3** (`js/db.js`). Version 2 added the `water` store; version 3 added a `takenAt` index to `weighIns`; `onupgradeneeded` only creates missing stores and indexes, so it is safe from any older version. A new store or index means bumping `DB_VERSION` and adding it to `SCHEMA`. `onversionchange` closes the connection and fires `db-versionchange` (sticky toast "…updated in another window. Reload to continue."); `onblocked` fires `db-blocked` (sticky toast until the open succeeds).
- fasts: id, startedAt, endedAt|null, protocolMinutes, completed (`js/fasts.js`)
  - At most one active fast (endedAt null). No `endedAt` index and no DB version bump: the active fast is found by scanning the store, and `startFast` checks and adds in one readwrite transaction.
  - Fasts never overlap: intervals are half-open [startedAt, endedAt), an active fast running to `Date.now()`, so a fast may start exactly when another ends. The rule is the pure `findOverlap(candidate, fasts, ignoreId)` in `js/fasts.js` (returns the earliest-starting conflict or null). `startFast`, `endFast`, `editFast` and `importFasts` re-check it inside their readwrite transaction and refuse with `FastOverlapError` (`code: 'fast-overlap'`, `fast`: the conflict), writing nothing. The fast sheet checks live with the fasts it loads on open and on `fasts-changed`: "Overlaps your fast Fri 20:00 – Sat 12:00." / "Overlaps your running fast from Sat 10:00." (`overlapMessage`), Save disabled. Older overlaps are left alone; an edit is saved only if it clears the overlap, and Delete / Discard always work.
  - Nothing running is stored. Elapsed, remaining and "eating window opens at" are derived from startedAt, protocolMinutes and `Date.now()` (`startedAt + protocolMinutes * 60000`, no calendar maths) and recomputed on load, visibilitychange, pageshow and focus.
  - `completed` = elapsed >= target at the end time; set on end and recomputed on every edit. Each fast keeps its own protocolMinutes.
  - **Phases** come from one pure helper, `getFastPhase(now, fasts)` in `js/fasts.js`, used by the Fast widget: `fasting` (active; `goalReached` once elapsed >= target), `eating` (no active fast; the eating window after the most recent ended fast opens at its `endedAt` and lasts 24 h minus its `protocolMinutes`; `now === windowEnd` is already closed), `closed` (for 24 h after the window ends, `CLOSED_FOR_MS`) and `idle` (no fasts, older than that, or a target of 24 h or more, which leaves no window). Nothing about the window is stored; editing or deleting the last fast moves the window (to the previous fast's) or removes it. `loadFastState()` returns `{ active, lastEnded, fasts }`.
  - The eating window is never an entry (timeline, Diet); ended fasts keep showing as "Fasted 16h 12m".
  - **Meal window flags** come from one pure helper, `getMealWindowFlag(meal, fasts, settings)` in `js/fasts.js`, next to `getFastPhase`. Nothing is stored and `meal.fastId` is ignored.
    - It returns `{ flag, fast, windowStart, windowEnd }` or null:
      - `during-fast`: a fast contains `takenAt`, meaning `startedAt <= takenAt < endedAt`, or the active fast from its start.
      - `in-window`: before the window end of the most recent fast with `endedAt <= takenAt`.
      - `after-window`: from that window's end (`takenAt === windowEnd` counts as after) until `CLOSED_FOR_MS` later.
      - null: flags off; not flaggable (`isFlaggableMeal`: no title and no photo, so drink-only; a legacy note-only meal counts as titled); or no fast context (before the first fast, a target of 24 h or more, or more than 24 h after the window).
    - Display lives in `js/window-flags.js`:
      - Chips are "During fast" (fast tint, hourglass glyph) and "After window" (neutral, clock glyph); in-window shows nothing.
      - Where they show: Diet cards and Home's expanded rows get the chip, collapsed Home rows the glyph alone (the aria-label says the words), and the meal sheet a line under Time.
    - Meal entries carry `windowFlag`. The meal source also refreshes on `fasts-changed` and `window-flags-changed` (`alsoOn` in `js/entries.js`), so editing or deleting a fast moves the flags.
  - Ended fasts appear in Home's timeline and the Diet tab at `endedAt` ("Fasted 16h 12m", protocol, Goal reached / Ended early, start–end times). The active fast appears only on the Home Fast card.
- meals: id, takenAt (epoch ms), slot ('breakfast'|'lunch'|'dinner'|'snack'), title?, feeling? (integer 1-5), note? (shown as "Details"), photoBlob?, thumbBlob?, drink?, drinkPhotoBlob?, drinkThumbBlob?, aiAnalysis?, fastId?
  - New and edited meals have at least one of title, photo, drink or drink photo (`hasMealContent`). Older entries may have only a note: lists show its first line as the title, and the edit sheet pre-fills Title with that line and Details with the rest (`splitLegacyNote`; not for meals with a drink).
  - Drink section in the meal sheet: two toggle chips, "Water bottle" and "Custom drink"; both can be on.
    - **Water bottle** shows the shared level control (`js/level-control.js`) with its live change, starting at the bottle's level at the meal time. Saving the meal saves one `kind: 'level'` water record at the meal's `takenAt` with `mealId` (`syncMealWater`); editing the meal time moves it, switching the toggle off deletes it. A water level alone is not meal content (Save still needs a title, photo, drink or drink photo). Deleting the meal keeps the water record and removes its `mealId` (`unlinkMealWater`).
    - **Custom drink**: "What did you drink?" (`drink`, trimmed, max `DRINK_MAX` = 120 characters, `normalizeDrink`) plus an optional photo through the same pipeline as the meal photo (1600px q0.8 + 360px q0.7 thumb): the text field, then "Add drink photo" (one input without `capture`; iOS offers camera or library), which becomes a thumbnail with Replace and Remove. It's on when the meal has a drink or drink photo; saving with it off removes both. Custom drinks never count towards water.
    - Meal rows show the linked level: Home's expanded row has a "Water" fact and Diet cards a "💧 Water: 600 ml left (−200 ml)" line (`entry.water`).
  - Title fallback in lists (`describeMeal`): title, else the drink (`drinkIsTitle`), else the legacy note's first line, else the slot. Diet cards add a "🥤 text" line ("🥤 Drink" when the drink is the title or photo-only), with a small drink thumb when the card image is the meal photo; with no meal photo the drink photo is the card image (`photoIsDrink`). Home's expanded row has a "Drink" fact with the text and thumbnail. Entries carry `drink: { text, thumbBlob, isTitle }`.
  - The draft keeps the drink text, both toggles and the water level; a picked drink photo is lost on an iOS reload, like the meal photo, and the sheet says so.
  - Feeling steps live in one constant, `FEELING_LABELS` in `js/feelings.js` (re-exported by `js/meals.js`), as `{ emoji, word }`: 1 🤤 Hungry, 2 🙂 Slightly hungry, 3 😊 Satisfied, 4 😮‍💨 Full, 5 😖 Bloated. Stored values stay 1-5.
  - title, feeling and the drink fields aren't indexed, so adding them needed no DB version bump.
- workouts: id, takenAt (epoch ms), title (required, trimmed), durationMin? (positive integer), effort? (integer 1-5), note? (shown as "Details") (`js/workouts.js`)
  - Logged with prompts in this order: "What did you do?" (title), time (defaults to now, never in the future), "Duration (minutes)" (optional; decimals round to the nearest minute; 1-1440), "How did you feel?" (optional effort rating), "Details" (optional). Save needs a title.
  - Effort steps live in one constant, `EFFORT_LABELS` in `js/feelings.js` (re-exported by `js/workouts.js`), as `{ emoji, word }`: 1 😌 Very easy, 2 🙂 Easy, 3 😅 Moderate, 4 😤 Hard, 5 🥵 Very hard. They're shown with the shared `mountRating`.
  - No photo. The store's `date` index is from the first sketch and unused; range reads scan the store (no DB version bump).
  - Cards show the title, a "Workout" type label (left out in the Workouts tab, where every row is a workout), a duration chip ("45 min"), an "emoji word" effort chip and one details line.
- water: id, takenAt (epoch ms), kind?, ml?, levelMl?, capacityMl?, mealId?, createdAt?, index takenAt (`js/water.js`). The new fields are optional, so no DB version bump.
  - `kind` is `'amount'` (also when missing: every record from before levels) with `ml` (integer 1-5000); `'level'` with `levelMl` (integer 0..capacity, the ml left in the daily bottle); or `'refill'` (the bottle is full again, no amount). Level and refill records store `capacityMl` (the bottle size when logged), so changing the bottle later doesn't rewrite past days. `createdAt` breaks ties at the same `takenAt`; `mealId` links a level to a meal.
  - **Derivation** (pure, `js/water-levels.js`; nothing stored): per local calendar day, records in order (`takenAt`, `createdAt`, `id`). The day starts from the **carry-in**: the previous local calendar day's last level-or-refill record (amounts ignored; one day back only, `carryIn`). No such record or a refill: full. A level on the same bottle size as the day's first level (or, with no level yet, the current daily bottle): that level, so last night's 300 then this morning's 250 is 50 ml. A level on another size: full. The carry-in is a start state, never a record or consumption. A level consumes previous minus current; a level higher than the previous with no refill is an **assumed refill** (consumes capacity minus level, flagged); a level on a bottle of another size than the previous reading starts from full; a refill resets to full; an amount adds its ml; never negative. `deriveDay(records, capacityMl, start)` / `deriveWater(records, capacityMl, { fromKey })` give per-record `{ consumed, levelBefore, level, assumedRefill, sinceFull }` and the day total. Every read also reads the day before (`loadDayWithCarry`, `deriveWaterRange` in `js/water.js`; `loadWeek` from the Sunday before), in one range read. Editing, moving or deleting a record re-derives its day and the next one (every view re-reads on `water-changed`). In the morning the widget and level sheet start at last night's level until Refill.
  - `js/water.js` helpers: `waterTotal(start, end)` (derived), `waterDay(ms)` (records, total, current level clamped to the current bottle), `levelPreview(...)` (the live "−200 ml since last log" line), `levelAt(ms)`, `findMealWater`, `unlinkMealWater`.
  - Every save and delete fires `water-changed` (`{ action: 'save'|'delete'|'import'|'unlink', id }`).
  - Amounts show as "1,250 ml" (`formatMl`, fixed en-US grouping on every device); consumption as "−200 ml" (a real minus).
  - Not shown entry by entry on Home. Diet shows one collapsible "Water 1,250 ml" row per day with the derived total; expanding it lists the records as "Level 600 ml (−400 ml)" (", assumed refill" when flagged), "Refilled" or "+250 ml", plus " · with meal" when linked. Each opens the edit sheet, or the meal sheet when linked to a meal that exists.
- weighIns: id, takenAt (epoch ms), kg (20-400, at most 1 decimal), index takenAt (`js/weight.js`)
  - The store dates from version 1 (unused until the weight log); its `date` index stays and is unused.
  - Several weigh-ins a day are allowed. Every save and delete fires `weight-changed` (`{ action: 'save'|'delete'|'import', id }`). Amounts show as "72.4 kg" (`formatKg`, always one decimal and a point). The sheet accepts a comma ("72,4", `parseKg`).
  - **Trend** (pure helpers in `js/weight.js`, never a single reading as the headline): each local calendar day counts once, as its last reading (`dailyValues`); `rollingAverage(daily, day)` is the mean of the daily values in the 7 calendar days ending on that day and needs at least 2, otherwise null; `weightTrend(weighIns, now)` gives the average for today, the change against the average 7 days earlier (null if either is missing), the latest reading and the rolling averages of the last 28 days for the sparkline. Days are `YYYY-MM-DD` keys with calendar maths (`addDays` in `js/time.js`), so DST is safe.
  - Not in the Home timeline. Diet shows one collapsible "Weight 72.4 kg" row per day (the day's last reading); expanding it lists the readings, each opening the edit sheet.
- rules: id (`rule-<weekStart>`), weekStart ('YYYY-MM-DD', a local Monday), text (trimmed, 1-140 characters), followed ('yes' | 'partly' | 'no' | null) (`js/rules.js`)
  - The store and its `weekStart` index date from version 1 and were unused until the weekly review, so there was no version bump. The id is derived from the week, so there's one rule per week, and a restore can't add a second one.
  - `getRule`, `listRules`, `saveRuleText` (keeps `followed`), `setFollowed` and `deleteRule`. Every write fires `rules-changed` (`{ action: 'save'|'followed'|'delete'|'import', weekStart }`).
  - Backups carry them in `stores.rules` (always in `PLAIN_STORES`). Invalid ones are skipped with a note; older backups have none.
- settings (localStorage, `js/settings.js`): protocol, customFastHours, theme, lastBackupAt, backupBannerSnoozedUntil, installHintDismissed, reviewNudgeSeenWeek, dailyBottle, waterBottles, waterGoalMl, showWindowFlags; later aiEndpoint, aiKey (never in backups). `setSetting` fires `settings-changed` (detail `{ key }`).
  - Water: `dailyBottle` is `{ name (optional, max 20 chars, blank shows "Daily bottle"), capacityMl (integer 100-5000) }`, default Daily bottle 1000 (`getDailyBottle()`). `waterBottles` is 1-8 of `{ name (optional, max 20 chars), ml (integer 50-5000) }`, default Glass 250 and Bottle 500: the quick amounts in the water sheet's "Add ml" form, listed last in Settings; `waterGoalMl` is an integer 0-10000, default 2000, 0 = no goal. Edited in Settings › Water (`js/water-settings.js`); `getBottles()` / `getWaterGoal()` fall back to the defaults if the stored value is broken.
  - `showWindowFlags` (default true): the "Show eating window flags" switch in Settings › Fasting (`initWindowFlagSetting`). Set it with `setWindowFlagsShown`, which also fires `window-flags-changed`. Off hides every flag and the widget count; nothing stored changes.
  - Fasting default: `protocol` is `'16:8' | '18:6' | '20:4' | 'custom'`; `customFastHours` (integer 1-48, default 24) is used when it is `'custom'`. It is only the default for the next fast; the start sheet can override it per fast. Presets live in `PROTOCOLS` in `js/fasts.js`; labels are "16:8" style, or "30h" for custom targets of a day or more.

## Scope
- v1: fast timer, photo entries, day grid, quick workout log, backup/restore, water log, Home dashboard widgets (all built).
- v2: weight trend, weekly review and in-fasting-window flags on meals (all built).
- Later: AI check (user's own endpoint/key), filters, charts.

## Navigation and layout
- **Tab bar:** **Home, Diet, Workouts, Settings**, with hash routes `#home`, `#diet`, `#workouts` and `#settings`.
  - Views without a tab: `#review` (and `#review/YYYY-MM-DD`). `TAB_FOR` in `js/app.js` keeps Home highlighted. The hash's part after the slash is the view's parameter (`viewchange` detail `param`), and `detail.previous` is the view shown before, so Back can use `history.back()`.
  - Home is the default, and unknown or empty hashes show Home. The old `#diary` is replaced by `#diet` with `history.replaceState`, so no history entry is added.
  - Views are `<section data-view>` toggled by `js/app.js`, which fires a `viewchange` event (`detail.view`). Feature modules use it to render on enter and to free memory (blob URLs) on leave.
- **Scrolling:** the document (window) is the only scroller; the tab bar and FAB are fixed.
  - Changing views scrolls to the top instantly, before `viewchange`, so a module can still scroll elsewhere (the Home backup reminder → Settings › Backup).
  - Tapping the active tab smooth-scrolls to the top, or jumps there with `prefers-reduced-motion`.
  - `.app-main` pads its bottom by `--scroll-end-clearance` plus the safe area, so the last item scrolls clear of the FAB and tab bar.
- **Times:** `formatTime` in `js/time.js` is the one time format everywhere: 24-hour, zero-padded "09:03" (hand-rolled, not locale-dependent). Lists use tabular numerals.
- **Home ("My day"):** a dashboard of widgets in a fixed order, then a Today timeline and a Yesterday section (hidden when it has no timeline entries; water alone doesn't show it). Both run oldest to newest.
  - The Today heading has a small sunrise-to-sunset icon before the text (inline SVG, `--day-icon`, `currentColor`, decorative).
  - Yesterday is collapsed by default. Its header is a disclosure `<button aria-expanded aria-controls="home-yesterday">` inside the h2: "Yesterday", the entry count ("3 entries" / "1 entry") in muted text, the day's derived water total on the right when non-zero ("Water 1,660 ml"), and a chevron pointing right, or down when open (`--chevron-disclosure-rotate`). The list uses `hidden` while collapsed. No transition.
  - **Fast widget** (`js/fast-card.js`, full width): a status chip, a compact row and an expandable card, all from `getFastPhase`.
    - Fasting (blue, `--fast`): the ring FILLS and the clock COUNTS UP, "Fasting · 12:03:10", "Goal 19:00 (16h)"; after the goal the ring stays full in green (`--ring-complete`), "Goal reached · +0:42". Card: elapsed in the ring, "of 16h" or "+H:MM:SS over goal", start and goal times, End fast and Edit.
    - Eating window (amber, `--eat`): the ring starts full and DRAINS, the clock COUNTS DOWN, "Eating window · 5:41:20 left", "Closes 21:50". Card: "Closes at …", opened time, the fast it follows, "N meals this window" (meals with takenAt in the window, recounted on meals-changed), Start fast and Edit last fast.
    - Window closed: an empty ring drawn as a dashed track in `--ring-empty` (≥3:1 on the card; 24 dashes, 12 on the mini ring; the fraction-0 arc is hidden), "Window closed · +0:42", Start fast. The other phases keep the plain `--fast-track`. Idle: "Not fasting" with the last fast's length, Start fast.
    - The mini ring (44px) has a glyph (hourglass while fasting, fork and knife for the window), so the phase never relies on colour. Chips: Fasting / Goal reached / Eating window / Window closed / Not fasting.
    - Tokens: `--fast`, `--fast-text`, `--fast-soft`, `--eat`, `--eat-text`, `--eat-soft`, `--fast-track`, `--ring-empty` (= `--text-muted`) with `--ring-empty-dash` / `--ring-empty-dash-mini` (light and dark; the `-text` ones meet AA on their tints).
    - Tapping the row (not its buttons) expands the card; the state lives in sessionStorage (`photo-diary.fastWidgetExpanded`). Reduced motion turns off the expand and ring transitions.
    - Ticks once a second (or right at the next phase boundary) only while Home and the page are visible and the phase isn't idle; reloads from IndexedDB on visibilitychange, pageshow and focus. The toggle's aria-label and the ring's value text say the phase and time in words, at most once a minute.
  - **Water widget** (half width, `js/dashboard.js`): a small bottle graphic filled to the current level, today's derived total "1,250 / 2,000 ml" with a progress bar (just "1,250 ml" and no bar when the goal is 0), "600 ml left in Daily bottle", then Log level (primary, the level sheet), Refill (saves a refill at once, toast "Refilled Daily bottle" with Undo for 5 s) and Add ml (the amount form). The header links to Diet.
  - **Meals widget** (half width): today's count, "Last: Snack · 2h ago" (the latest meal, even from an earlier day), "2 of 3 in window" (today's meals with fast context, while flags are on), today's feeling emojis in time order and Log meal. The body links to Diet.
  - **Workouts widget** (full width): "This week: 3 workouts · 2h 10m" (Monday-Sunday, local calendar), the last workout and when, Mon-Sun day dots and Log workout. The body links to Workouts.
  - **Weight widget** (full width, after Workouts): the 7-day average as the headline ("72.1 kg", "7-day average"), "−0.4 kg vs last week" (or "No change vs last week"; hidden without a previous week), a sparkline of the rolling average over 28 days (inline SVG, `--accent`, tokens `--sparkline-*`), "Last: 72.4 kg · 2h ago" and Log weight. Fewer than 2 days in the last 7: "No trend yet" with "Log a few more days for a trend" and the last reading. Nothing logged: "No weigh-ins yet". The body links to Diet.
  - Buttons sit outside the links, so a button never navigates. Widgets refresh on meals-, workouts-, fasts-, water- and weight-changed, on bottle/goal settings changes, on resume (visibilitychange, pageshow), on `day-changed` and once a minute while Home shows.
  - **Weekly review widget** (full width, after Weight): this week's rule ("Rule: …", or "Set a rule for this week") and the headline ("This week: 3 of 4 fasts completed", or "Nothing logged yet this week"). The whole widget links to `#review`.
    - **Nudge**, on any day of the week: while this week has no rule, last week had data (`summary.hasData`) and the review hasn't shown last week yet, it reads "Review last week" and links to `#review/<last Monday>`. No badge, notification or dismiss.
    - **Seen marker:** `reviewNudgeSeenWeek` (a local Monday 'YYYY-MM-DD', UI state like `backupBannerSnoozedUntil`, not in backups). `js/review.js` sets it to last week's key when the view is entered or navigated (Previous / Next) to last week, once per visit (`markNudgeSeen`; `isNudgeSeen(lastWeek)`). Other weeks don't count. Saving this week's rule also ends the nudge. A new week needs no cleanup, since an older value no longer matches.
    - **Loading:** the widget reads this week's rule (`getRule`) and this week's figures (`loadWeek(key, now, { rules: false })`), and loads last week only when the nudge could show (no rule, not seen). It never reads the next week's rule. It re-renders on `rules-changed` and when `reviewNudgeSeenWeek` changes.
  - **Day watch** (`js/day-watch.js`): fires `day-changed` (`{ key }`) when the local date changes, from a timer aimed just after midnight (capped at 1 h) plus a check on visibilitychange, pageshow and focus. Home and the dashboard rebuild on it.
- **Home timeline (`js/home.js`):** rows are collapsed to one line.
  - Collapsed: time, the dot on the rail, a one-line title with an ellipsis, and a fixed-width feeling-emoji column (reserved when empty, so emojis line up).
  - Each row is a `<button aria-expanded aria-controls>`; tapping it toggles the panel, and several can be open. The panel shows:
    - the slot or type label and the `facts` (duration, fast protocol, start, end and result);
    - the feeling as "emoji word", the full details and the photo;
    - an Edit button, which opens the sheet. Tapping the row itself never opens the sheet.
  - Open rows live in memory only while Home shows. They survive the re-render after an edit and are cleared on leave.
  - Photo blob URLs are created on expand and revoked on collapse, re-render and leave.
  - Yesterday's open state is in memory too: it survives re-renders (edits, change events, resume) and resets to collapsed on leaving Home and on `day-changed`. Its rows are only built while it's open; collapsing it revokes their photo URLs and forgets their open state.
- **Diet and Workouts:** one shared module, `js/day-list.js`, mounted twice by `js/app.js` with `initDayList({ view, types, listId, loadMoreId, emptyText, errorText, showKind })`. Diet uses `['meal', 'fast', 'water', 'weight']`; Workouts uses `['workout']` with `showKind: false`.
  - It loads 14-day windows from the newest entry of those types, and "Load more" adds the 14 days ending at the next older one (empty stretches are skipped).
  - Photo meals are grid tiles and everything else is a row. Tapping one opens its edit sheet.
  - Rollup types (water, weight) get one collapsible row per day under that day's cards instead of a card each, in source order (`ROLLUP_ORDER`: Water, then Weight); open rows are remembered while the tab shows.
- **Weekly review (`#review`, `js/review.js`):** a full-height view with Back, week navigation and summary cards. Nothing but the rule is stored.
  - **Week navigation:** Previous / Next replace the hash. Next stops at the current week ("This week so far"); Previous stops at the week of the oldest entry or rule. A bad or future week shows the current week.
  - **Cards:** Fasting, Eating, Workouts, Water and Weight, each with an empty state.
  - **Rules:** the viewed week's rule with "Did you follow it?" (Yes / Partly / No; tapping again clears it), then the rule for the following week (140-character field, three example chips that fill it, Save, Delete with a confirm). The FAB is hidden.
  - **Figures** come from pure `js/review-metrics.js`:
    - `weekKey(ms)` and `weekWindow(key, now)`: Monday to Sunday, calendar maths; the current week counts only the days up to today.
    - `fastingSummary`: fasts that ended in the week; "completed" = goal reached, so "3 of 4 completed" and the goal-hit rate are the same share. Also average, longest, and a running fast "in progress".
    - `eatingSummary`: meal count, the in-window share via `getMealWindowFlag`, and the average feeling rounded to a step.
    - `workoutSummary`: count, minutes, average effort.
    - `waterSummary`: derived day totals averaged over logged days, and days the goal was met.
    - `weightSummary`: `rollingAverage` at the week's last day and the change against 7 days earlier.
    - `headline` and `weekSummary`.
  - `loadWeek(key)` in `js/review.js` loads one week's records for the screen and the Home widget.
- **Entry sources (`js/entries.js`):** meals, workouts, ended fasts and water. A new type is one more source with `list`, `latestBefore`, `open` and `changeEvent`.
  - A source with `rollup: { label, value(entries) }` (water, weight) is shown as one row per day in the day lists and left out of the Home timeline (`TIMELINE_TYPES`; `rollupFor(type)`).
  - `listEntries`, `latestEntryBefore` and `changeEventsFor` take an optional `types` array.
  - Entries carry card fields: `kind` (a small type label, "Workout"; empty for meals and fasts), `chips` (an array), `feeling` (a `{ emoji, word }` step or null) and `details`. They also carry fields for Home's expanded row: `label` (slot or type), `facts` (`[{ term, value }]`) and `note` (the full details).
  - Cards are rendered by `entryText` in `js/entry-text.js`, with the feeling as an "emoji word" chip. `entryLabel` summarises a card for screen readers, in words only.
- **FAB:** adding entries goes through the floating "+" (`js/fab.js`) on Home, Diet and Workouts (hidden on Settings), not per-view Add buttons.
  - The same menu shows everywhere, rendered from one `MENU_ITEMS` array (`{ action, label, run, liveLabel?, soon? }`): Log meal, Log water, Log weight, Log workout and Start fast / End fast. The `liveLabel` is refreshed each time the menu opens.
  - A new item is one more entry; unbuilt ones (`soon: true`) stay visible as disabled "Soon".
- One shared add/edit sheet per entry type, outside `<main>` (meals: `js/meal-sheet.js`; workouts: `js/workout-sheet.js`; water: `js/water-sheet.js`, three kinds in one dialog: level (default; the level control with a bottle graphic, chips Full / ¾ / ½ / ¼ / Empty, a 10 ml slider, a 16px number field and the live change line, starting at the current level), amount ("Add ml instead", with the quick-amount chips) and refill (edit only: time). New mode has "Refilled" (saves a refill and closes). Time never in the future, Undo toast after a new entry, Delete with a confirm in edit mode, draft restore; weight: `js/weight-sheet.js`, kg as a text field with `inputmode="decimal"` prefilled with the last reading (selected), a time never in the future, "Logged 72.4 kg" with Undo after a new entry, Delete with a confirm in edit mode; fasts: `js/fast-sheet.js` with modes start, end, edit-active (Discard), edit-ended (Delete)). All use `js/sheet.js` for open/close, backdrop, Escape, the sessionStorage draft (`reopenDraft` reopens it after an iOS reload) and the keep-exact-time rule. Saving or deleting dispatches a change event (`meals-changed`, `workouts-changed`, `water-changed`, `weight-changed`, `fasts-changed` with `{ action: 'start'|'edit'|'end'|'discard'|'delete'|'import', id }`) that every view listens to, so whatever is showing refreshes.
- Fast sheet validation: start never in the future; end after the start and never in the future; custom hours whole 1-48. An untouched "now" time field in start/end mode means the moment the button is tapped.
- Fast sheet, end mode (a forgotten fast):
  - Once the running fast's goal time (`startedAt + protocolMinutes * 60000`) is 30 minutes or more in the past (`GOAL_CHIP_AFTER_MS`), a toggle pair of chips shows under the End time field: "Now" (pressed by default, the untouched-now behaviour) and "End at goal time (07:22)" ("Sat 07:22" when not today, `formatShortDayTime`). Otherwise the pair is hidden and the sheet is as before.
  - The goal chip sets the field to the goal and ends at its exact ms, so `completed` is true. Editing the field by hand unpresses it; "Now" makes the field untouched again. `aria-pressed`, `.chip-button`.
  - Under the button row, "End fast, then start a new one" ends the fast exactly like End fast (same time, validation, transaction re-check), then reopens the same dialog as Start fast (untouched now, default protocol). If the end is refused nothing else opens; cancelling the start sheet keeps the end. The end draft is cleared on close, and the start sheet writes its own.
- Shared building blocks:
  - `js/protocol-picker.js`: 16:8 / 18:6 / 20:4 / Custom + hours, used by the fast sheet and Settings › Fasting.
  - `js/feelings.js`: `FEELING_LABELS`, `EFFORT_LABELS`, `feelingStep(kind, value)`, `feelingEmoji(kind, value)` and `feelingText(kind, value)`, where `kind` is `'meal' | 'workout'`. It has no imports.
  - `js/level-control.js`: `mountLevelControl(root, { id, onChange })` (water sheet and meal sheet), `bottleGraphic` and `setBottleFill` (also the Home widget). Sizes are tokens (`--bottle-*`), the colour `--water`.
  - `js/rating.js`: `mountRating`, a reusable N-step rating. Steps show their emoji, the ends show their words, and the selected value reads "emoji word". aria-labels use the words. Meals use it with `FEELING_LABELS`, workouts with `EFFORT_LABELS`.
  - `js/entry-text.js`: card text (title, meta "Slot · time", chips, the feeling chip, the drink line, one details line).
  - `js/day-list.js`: the Diet and Workouts lists.
  - `js/toast.js`: `showToast(message, { action: { label, run }, duration = 5000 })` → `{ dismiss }`. One `role="status"` region above the FAB and tab bar (safe areas respected); up to 3 stack, oldest dropped first; the timer pauses while hovered or focused; `duration: 0` is sticky. `showUndoToast(message, { undo, undoneMessage })` is the shared Undo pattern (new water records and refills, new weigh-ins). Used for Undo and the DB upgrade notices.
- The install hint sits at the top of `<main>` in the page flow, so it never covers the FAB or lists.

## Deploys and versioning
- **On every deploy that changes any app-shell file, bump `js/version.js` only** (`self.APP_VERSION = 'YYYY.MM.DD-N'`, N = deploy number that day). `sw.js` imports it and derives its cache name from it; the browser byte-compares imported scripts, so the bump alone triggers an update. Don't add a separate version constant anywhere else.
- New shell files go in `APP_SHELL` in `sw.js` (paths relative). `pages.yml` copies `css/`, `js/` and `icons/` whole, so new files there need no workflow change.
- A new service worker waits. Settings shows "Update ready, tap to reload" (SKIP_WAITING, then one reload on controllerchange). It also activates by itself once the app is fully closed.

## Design
Functional first: clean, neutral, dark/light. Respect iOS safe areas and standalone display. A style pass comes after the features work. No branding work yet.

## Workflow
1. Plan the feature here. Update ROADMAP.md as needed.
2. Write a **Trace prompt** (CC maps the relevant code, reports back, changes nothing), then a **Build prompt** (CC implements). One feature per CC session.
3. Always deliver prompts in code blocks for copy-paste.
4. User does git commits and pushes manually. CC does not commit or push unless asked. No git worktrees.
5. When a feature is live, archive the CC session and write a handoff doc (what shipped, decisions, gotchas, next steps) for the next session. Keep handoffs in `docs/handoff/` in the repo.
6. Environment: Windows, PowerShell, repos under GitHubLocal. Personal GitHub uses the SSH alias remote: git@github.com-second:tcjabc/photo-diary.git
7. iOS testing happens on the real iPhone via the deployed GitHub Pages URL; desktop browsers can't reproduce iOS storage and camera behavior.

## Chat conventions
Concise and direct. Flag assumptions and open questions instead of guessing silently. Don't expand scope beyond the roadmap without asking.
