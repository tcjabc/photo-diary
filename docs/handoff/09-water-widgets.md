# Handoff 09: Water logging and Home dashboard widgets

App version: `2026.12.05-4`. Commit: "Add water logging and dashboard widgets" (not pushed). Builds on handoff 08 (navigation restructure). The build plan is in `docs/plan-water-widgets.md`.

## What shipped

- **Water data** (`js/water.js`):
  - A new `water` store holds `{ id, takenAt, ml (integer 1-5000) }`, indexed on `takenAt`.
  - This is the first IndexedDB version bump (1 → 2). The upgrade only creates missing stores and indexes, so existing data is untouched.
  - Every save and delete fires `water-changed`.
- **DB upgrade safety** (`js/db.js`):
  - `onversionchange` closes the connection and shows a sticky toast: "Photo Diary was updated in another window. Reload to continue." with a Reload button.
  - `onblocked` shows "Updating… close Photo Diary in other windows or tabs to finish." until the open succeeds.
- **Settings › Water** (`js/water-settings.js`):
  - Daily goal in ml: 0-10000, default 2000; 0 means no goal.
  - Bottle sizes: default Glass 250 and Bottle 500. Add, rename or remove them, from 1 to 8 sizes, each 50-5000 ml. The name is optional.
  - Both settings are in the backup allowlist. Restore still ignores settings.
- **Logging water:**
  - The Home Water widget has one quick-add button per bottle size, plus Other. A tap saves at once and shows "Added 250 ml" with Undo for 5 s.
  - The water sheet (`js/water-sheet.js`) opens from Other, from "Log water" in the + menu, and from Diet.
    - Fields: the amount (a number plus bottle chips) and the time, which can't be in the future.
    - Edit mode adds Delete, with a confirm.
    - The draft survives an iOS reload, like the other sheets.
- **Toast** (`js/toast.js`):
  - One `role="status"` region sits above the + button and the tab bar, inside the safe areas.
  - Up to 3 toasts stack. The timer pauses while a toast is hovered or focused.
- **Diet:**
  - Each day gets a collapsed "Water 1,250 ml 3×" row under its cards. Expanding it lists the entries (time and amount, each with Edit) as buttons that open the sheet.
  - This is a generic "rollup" in `js/entries.js` and `js/day-list.js`.
- **Home:**
  - The timeline never shows water.
  - The Yesterday header shows "Water 1,250 ml" in muted text when yesterday's total isn't zero.
- **Dashboard widgets**, above the timeline in a fixed order:
  - **Fast** (full width):
    - The compact row shows a 44px mini ring and one of:
      - "Fasting · 0:59:45 left";
      - "Goal reached · +0:42";
      - "Not fasting" with the last fast's length, plus an inline Start fast.
    - Tapping the row expands the full card, which is the old Fast card unchanged.
    - The open state is kept for the session. Reduce Motion skips the animation.
  - **Water** (half width): "750 / 2,000 ml", a bar (none when the goal is 0) and the quick-add buttons. The header opens Diet.
  - **Meals** (half width): today's count, "Last: Apple · 1h ago", today's feeling emojis in time order, and Log meal. The body opens Diet.
  - **Workouts** (full width): "This week: 2 workouts · 1h 35m" (Monday to Sunday), the last workout and when, M-S day dots (today in bold) and Log workout. The body opens Workouts.
  - **Refresh:** every widget refreshes on meal, workout, fast and water changes; on bottle or goal changes; on resume; at midnight; and once a minute while Home shows.
- **Midnight rollover** (`js/day-watch.js`): `day-changed` fires when the local date changes. It comes from a timer aimed just after midnight, plus a date check on visibilitychange, pageshow and focus. Home and the dashboard rebuild on it.
- **Backup and restore:**
  - Backups include `stores.water` and `counts.water`, and formatVersion stays 1. Backups without water still restore.
  - Invalid water records are skipped with "N water entries have an invalid time or amount and won't be imported."
  - The summary lists water entries.
  - An import fires `water-changed` along with the other change events.

## Files

| File | Change |
|---|---|
| `js/water.js` (new) | Validation, limits, `formatMl`, `getBottles`/`getWaterGoal`, save/delete/list/total. |
| `js/water-sheet.js` (new) | Add/edit sheet on `js/sheet.js`. |
| `js/water-settings.js` (new) | Settings › Water (goal, bottle rows). |
| `js/toast.js` (new) | `showToast(message, { action, duration })` → `{ dismiss }`. |
| `js/dashboard.js` (new) | Water, Meals and Workouts widgets. |
| `js/day-watch.js` (new) | `DAY_CHANGED` at local midnight. |
| `js/db.js` | Version 2, `water` store, versionchange/blocked events. |
| `js/fast-card.js` | Now the Fast widget: compact row, expand/collapse, mini ring. |
| `js/entries.js` | Water source with `rollup`; `TIMELINE_TYPES`, `rollupFor`. |
| `js/day-list.js` | Rollup rows. |
| `js/home.js` | Timeline types only; Yesterday water note; rebuilds on `day-changed`. |
| `js/time.js` | `weekRange`, `weekDays`, `formatAgo`. |
| `js/workouts.js` | `latestWorkout()`. |
| `js/backup.js`, `js/restore.js`, `js/backup-ui.js`, `js/backup-reminder.js` | Water in the backup, validation, summary nouns, counts and the reminder. |
| `js/fab.js` | "Log water". |
| `js/settings.js` | Defaults for `waterBottles`, `waterGoalMl`. |
| `js/app.js` | Wires the new modules, the DB toasts and the Diet types. |
| `index.html` | Widget skeletons, water sheet, Settings › Water, Yesterday header. |
| `css/tokens.css` | `--ring-size-mini`, `--ring-stroke-mini`, `--input-ml`, `--widget-gap`, `--meter-height`, `--week-dot`, `--chevron-size`, `--chevron-open-rotate`, `--duration-expand`, `--z-toast`. |
| `css/app.css` | Widgets, meter, quick-add, feeling strip, week dots, fast widget, expansion, rollup rows, chips, bottle rows, toasts. |
| `sw.js`, `js/version.js` | Six new shell files; `2026.12.05-4`. |

## Decisions I made (not in the brief)

- **ml is formatted with fixed en-US grouping** ("1,250 ml") on every device, like the fixed 24-hour time. A German iPhone still shows "1,250", not "1.250".
- **Compact fast texts:** remaining time is H:MM:SS (it ticks), and overtime is "+H:MM" (seconds would be noise). The sub-line is the protocol ("16:8 fast").
- **The inline Start fast hides while the widget is expanded,** because the full card has its own Start button.
- **The expanded state is in sessionStorage** (`photo-diary.fastWidgetExpanded`): it lasts for the session, as asked, and survives an iOS reload.
- **Goal limit is 10000 ml.** The brief gave none; 10 l is a safe ceiling for a daily goal.
- **A new bottle row starts at 330 ml** (a common can size), with an empty name.
- **Bottle names are optional,** up to 20 characters. With no name the button shows only "+330 ml".
- **Rows in Settings › Water save only when every row is valid.** While one is invalid, an error names it ("Bottle 3: …") and nothing is stored, so a half-typed size never reaches the quick-add buttons.
- **The water rollup sits under each day's cards in Diet,** not in time order among them. A day of only water shows only the row.
- **Yesterday stays hidden on Home when yesterday had only water.** The water note lives in the Yesterday header, so it needs at least one timeline entry. The water is still visible in Diet.
- **Undo shows a short "Removed 250 ml" toast,** so the tap visibly did something.
- **The dashboard refreshes once a minute** while Home is visible, for the "2h ago" texts.
- **Quick-add buttons are rebuilt only when the sizes change,** so a fast second tap never lands on a button that was just replaced.
- **The Meals "Last" line uses the latest meal overall,** so on an empty morning it shows last night's dinner ("Last: Pasta · yesterday").
- **"Skipped" in the import result counts both** records already present and invalid ones; the summary note says how many were invalid.
- **The backup counts on this device** (Settings › Backup) include water entries.
- **Undo deletes by id,** so it is safe even if more water was added in the meantime.

## Gotchas

- **IndexedDB versions only go up.** A device that has run version 2 can't open the database with older code (VersionError). Rolling back a deploy would need a version 3 with the same schema, not a revert to 1.
- **Dev service-worker staleness** (as in handoff 08): edited CSS or JS is served from the cache until you unregister the worker and delete the caches. It hid a CSS fix this session.
- **`onblocked` wasn't exercised.** It needs a second page holding an old connection that ignores `versionchange`, and the app's own pages always close on it. `onversionchange` was tested.
- **Reduce Motion wasn't emulated** (the in-app browser can't set it). The CSS media query turns off the expand, chevron and bar transitions.
- **Timers on iOS** pause in the background. The midnight rollover and the fast ticking rely on the resume checks, which were tested by firing `focus` with a mocked clock.

## Tests run (in-app browser, 390 and 375px, dark and light)

- **DB upgrade:**
  - A seeded version 1 database (3 meals, one with a photo; 1 fast; 2 workouts) opened at version 2.
  - The `water` store and its `takenAt` index were created. All records and the photo blob survived, and the meals indexes were kept.
- **Version change:** opening the database at version 3 from the page showed the sticky "updated in another window" toast.
- **Quick-add:**
  - +250 and +500 gave two stacked toasts; the region's bottom was 12px above the FAB's top.
  - Undo removed the entry and showed "Removed 250 ml". The toasts expired after 5 s.
- **Sheet:**
  - The errors were "Enter whole millilitres." (12.5), the 1 to 5,000 ml range (6000, 0) and "The time can't be in the future." (+3 h).
  - The chips fill the amount and show as pressed.
  - A backdated 330 ml for yesterday at 21:15 appeared in the Yesterday header and in Diet.
  - No overflow at 375.
- **Edit and delete:**
  - Editing 250 → 300 from Diet worked, and the row stayed open.
  - Delete: Cancel kept the sheet open; confirming removed the entry, with the text "Delete 500 ml of water? This can't be undone."
- **Draft:** the + menu → Log water with 777 typed survived a reload; Cancel cleared it.
- **Settings:**
  - Add → 3 rows; then up to 8, where the button was disabled with the label "Add bottle size (max 8)".
  - An invalid 20 ml gave the error and aria-invalid.
  - Rename to "Mug" 350 updated the Home buttons.
  - Removing down to 1 row disabled the last ×.
  - Goal errors appeared for "abc" and 12000. Goal 0 hid the bar and showed "300 ml".
- **Widgets, empty:**
  - "Not fasting / No fasts yet" with Start fast;
  - "0 / 2,000 ml";
  - "No meals yet today";
  - "No workouts this week", with empty dots.
- **Widgets, populated:**
  - Fast states: none ("Last fast 16h 12m"), fasting (ticking once a second) and goal ("Goal reached · +1:42"), each compact and expanded.
  - Collapsed, the panel is hidden with zero height.
  - Meals and Workouts populated: the feeling strip, the "Last" lines, and the F and S dots done with today marked.
  - The Water and Meals headers line up.
- **Tap targets:**
  - Start fast opens the fast sheet without toggling the widget. Log meal and Log workout open their sheets without navigating.
  - The Water header goes to Diet, the Meals body to Diet, and the Workouts body to Workouts.
  - Every button and toggle is 44px tall.
- **Midnight:**
  - With the clock mocked to 23:59:57 and a focus event, `day-changed` fired for the next day.
  - Water went to 0, Meals to "No meals yet today", the today dot moved, Today emptied, and Yesterday showed the water total.
- **Backup:**
  - **Round trip:** `stores.water`, `counts.water` and the water settings were in `data.json`. After clearing the water and restoring (a water-only import), 2 entries were added, all four change events fired, and the widget refreshed.
  - An old backup without water read fine (0 water).
  - **Invalid records:** a backup with 4 invalid water records and 1 valid one went through the Settings restore UI. The summary showed "5 water entries" and the invalid-record note; the import said "1 water entry imported, 4 skipped".
- **Regression:**
  - Meal and workout saved from the widgets; the fast ended from the expanded widget.
  - Home's timeline shows no water.
  - The console had no app errors, only a network error logged during the cache reset.
- **Offline:**
  - All six new files were in the cache.
  - With the server stopped (confirmed down), a reload ran from cache with the widgets populated.
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were all cleared, and the viewport was reset.

## Not testable here (iPhone)

- Toast placement against the home indicator in the installed app.
- Reduce Motion on the fast widget.
- The midnight rollover with the app left open, and resuming from the background after midnight.
- The number keypad on the amount fields.
- VoiceOver on the widgets, the toast and the rollup rows.

## Next steps

Unchanged: v2 weight entry with the 7-day rolling average, the weekly review, and a style pass. Water could later feed the weekly review (average per day, days at goal).

## iPhone test list

1. Settings → Check for updates → "Update ready, tap to reload" → version `2026.12.05-4`. All existing meals, fasts and workouts are still there (the database upgraded).
2. Home shows, in order: the Fast widget, Water and Meals side by side, then Workouts, then Today.
3. Fast widget:
   - Not fasting: it shows the last fast's length and a Start fast button. Tap Start fast: the fast sheet opens and the widget doesn't expand.
   - While fasting: the mini ring and "Fasting · H:MM:SS left" count down. Tap the row: the full card slides open; tap again to close.
   - Close and reopen the app within the session: it remembers open or closed.
4. Water: tap +250 ml.
   - "Added 250 ml" with Undo appears above the + button, and the total and bar move.
   - Tap Undo: the total drops back and "Removed 250 ml" shows.
5. Tap Other, type 330, set the time to yesterday evening, Save. Yesterday's header on Home shows "Water 330 ml".
6. Water sheet: type 12.5 (error), then pick a time in the future (error). The keypad is numeric, and nothing runs off the screen.
7. Diet:
   - Each day with water has a "Water … ml" row. Tap it to list the entries, then tap one to edit.
   - Change the amount and Save: the row stays open with the new total.
   - Delete one (with the confirm).
8. Settings › Water:
   - Rename Glass and add a size: the Home buttons follow.
   - Remove sizes until one is left: its × is disabled.
   - Set the goal to 0: the bar disappears. Set it back to 2000.
9. Meals widget: the count, "Last: … · …ago" and today's feeling emojis. Tap Log meal: the sheet opens and you stay on Home. Tap the text: Diet opens.
10. Workouts widget: this week's count and time, the last workout, and dots on the days you trained (today in bold). Log workout opens the sheet; the text opens Workouts.
11. Leave the app open past midnight, or reopen it the next morning: the widgets show the new day (water 0, "No meals yet today"), and yesterday's water is in the Yesterday header.
12. Backup, then Restore the same file: the summary lists water entries with "0 new".
13. With VoiceOver: the water bar reads "… ml of … ml", the toast is announced, and the Undo button is reachable.
14. With Reduce Motion on, expanding the fast widget jumps instead of sliding.
