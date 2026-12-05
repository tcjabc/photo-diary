# Plan: water logging and the Home dashboard

Build plan for handoff 09. The decisions made along the way are recorded in `docs/handoff/09-water-widgets.md`.

## Data

1. **DB version 2** (`js/db.js`)
   - New store: `STORES.water`, with the schema `water: [['takenAt', 'takenAt']]`.
   - `onupgradeneeded` already creates only what is missing, so the existing stores are untouched.
   - `onversionchange` closes the connection and dispatches `db-versionchange`; `onblocked` dispatches `db-blocked`. `js/app.js` shows both as sticky toasts: "Reload" for the first; for the second, a message to close the other windows, dismissed once the open succeeds.
2. **`js/water.js`** (new)
   - Event: `WATER_CHANGED`.
   - Validation: `ML_MIN/ML_MAX` (1-5000), `isValidWaterRecord`.
   - Storage: get, save and delete, `listWaterInRange` (takenAt index), `latestWaterBefore`, `waterTotal(start, end)`.
   - Formatting: `formatMl` ("1,250 ml").
   - Bottles: `getBottles()` (sanitised `waterBottles`), `BOTTLE_*` limits, `getWaterGoal()`.
3. **Settings:** `waterBottles` (default Glass 250 / Bottle 500) and `waterGoalMl` (default 2000; 0 = no goal).
   - Both join `BACKUP_SETTINGS_KEYS`; restore still ignores settings.
   - Settings › Water (`js/water-settings.js`): the goal field, plus bottle rows (name, ml, remove). Add is disabled at 8, Remove is disabled on the last row, and values save while valid.

## UI

4. **`js/toast.js`** (new): `showToast(message, { action, duration })`.
   - One `role="status"` region, fixed above the FAB and tab bar with the safe area added.
   - At most 3 toasts, newest nearest the FAB. The timer pauses while a toast has focus or the pointer is over it.
   - `duration: 0` means sticky.
5. **`js/water-sheet.js`** (new, on `js/sheet.js`)
   - Amount: a numeric input plus chips for the bottle sizes.
   - Time: never in the future.
   - Delete with a confirm; draft `photo-diary.waterDraft`.
   - Exports: `openNewWater`, `openWaterForEdit`, `initWaterSheet`.
6. **FAB:** add "Log water" to `MENU_ITEMS`.
7. **Entries:**
   - A `water` source in `js/entries.js` with `rollup: { label: 'Water', value(entries) }`.
   - `TIMELINE_TYPES` (sources without a rollup) is what Home lists.
   - `js/day-list.js` renders rollup types as one collapsible row per day ("Water · 1,250 ml"). Expanding it lists the entries as buttons that open the sheet; open days are kept in memory while the tab shows.
   - Diet uses types `['meal', 'fast', 'water']`.
8. **Home timeline:** no water rows. The Yesterday header gets a muted "Water 1,250 ml" note when the total isn't zero.

## Dashboard (above the timeline)

9. **Layout:** a 2-column `.widgets` grid in `index.html`, in this order: Fast (wide), Water (half), Meals (half), Workouts (wide).
10. **Fast widget** (`js/fast-card.js` reworked)
    - The header keeps the status chip. A compact toggle `<button aria-expanded>` holds a mini ring (`--ring-size-mini`) and the summary line; when not fasting, an inline Start fast button sits outside the toggle.
    - The expansion panel is the old full card body. It animates with grid rows and has no animation under reduced motion.
    - The expanded state lives in sessionStorage. The tick is unchanged (it runs only while Home is visible and a fast is active).
11. **`js/dashboard.js`** (new): the Water, Meals and Workouts widgets.
    - Re-render on meals-, workouts-, fasts-, water- and settings-changed, on resume and on `day-changed`.
    - Header and body links go to `#diet` and `#workouts`; the buttons stay outside the links.
12. **`js/day-watch.js`** (new)
    - A timer to the next local midnight (while the page is visible), plus a date check on visibilitychange, pageshow and focus.
    - It dispatches `day-changed`; Home and the dashboard re-render on it.
13. **`js/time.js`:** `weekRange(ms)` (Monday 00:00 to the next Monday, calendar-based), `weekDays(ms)` and `formatAgo` ("2h ago").

## Backup

14. **Backup and restore**
    - `PLAIN_STORES` gets water (`stores.water`, `counts.water`). The restore reads `stores.water ?? []`, so older backups still work.
    - Invalid water records are skipped with a note. Water is in the summary and the result, and any import also fires `water-changed`.
    - `countEntries` includes water. The backup UI counts and the reminder listen to `water-changed`.

## Finish

15. **Housekeeping:** `APP_SHELL` (dashboard, day-watch, toast, water, water-settings, water-sheet), version `2026.12.05-4`, CLAUDE.md, ROADMAP.md, handoff 09.
16. **Test** at 390 and 375 px in light and dark: the v1→v2 upgrade, then everything in the brief. Clean up, then commit (no push).
