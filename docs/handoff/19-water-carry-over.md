# Handoff 19: Bottle level carries over midnight

App version: `2026.12.06-4`. Commit: "Carry the bottle level over midnight" (not pushed). This is gap 3 of the gap trace. Gaps 5 and 1 shipped in handoffs 16 and 17, and the fast end flow in 18. The review nudge (gap 2) and CSV export (gap 4) are untouched.

It's derived, never stored. There's no IndexedDB version change (still 3), no backup format change (formatVersion 1) and no new setting.

## Why

`deriveDay` started every day with the bottle full. Last night ending at 300 ml of 1000, with no refill, followed by 250 ml this morning, gave 750 ml today when the truth is 50. About 700 ml was counted twice, because yesterday had already counted 1000 → 300. That inflated:

- day totals;
- the Home Water widget;
- "Goal met" days;
- the weekly review average.

## What shipped

- **Rule** (`js/water-levels.js`, pure):
  - A local calendar day starts from its **carry-in**: the previous calendar day's last level-or-refill record, ordered like the rest (`takenAt`, `createdAt`, `id`). Amount records are ignored for this.
  - Only one day back. A previous day with no level or refill starts the day full, as before.

  | The previous day's last level/refill | The day starts |
  |---|---|
  | none (empty day, or amounts only) | full |
  | a refill | full |
  | a level on the same bottle size as the day's first level (or, with no level yet, the current daily bottle) | at that level |
  | a level on another bottle size | full (the same rule as a mid-day bottle change) |

  - The carry-in is a start state only. It never creates a record and is never consumption.
  - Everything else is unchanged:
    - a first level higher than the start is an assumed refill (capacity minus level, flagged);
    - a level equal to the start consumes 0;
    - amounts add their ml;
    - refills reset to full;
    - nothing is ever negative.
- **New pure helper** `carryIn(prevRecords, capacityMl)` → `{ levelMl, capacityMl } | null` (null = full). The level is clamped to its bottle, and a missing `capacityMl` falls back to the setting, as in `deriveDay`.
- **`deriveDay(records, capacityMl, start = null)`:** null keeps the old behaviour.
- **`deriveWater(records, capacityMl, { fromKey })`:** each day gets the carry-in from its previous calendar day's group (`addDays`, so DST is safe). Days before `fromKey` are read only as carry-in and left out of `days` and `byId`. So a day with no records of its own never appears, and is never a "logged day".
- **Read helpers** (`js/water.js`). Each does one IndexedDB range read starting at 00:00 of the day before, then groups in memory:
  - `loadDayWithCarry(ms, { endMs, excludeId })` → `{ records, carry, capacityMl }` for one day;
  - `deriveWaterRange(startMs, endMs)` → `{ records, byId, days }` for a range, each day with its own carry-in.

## Callers changed

| Caller | File | Change |
|---|---|---|
| `waterTotal(start, end)` | `js/water.js` | via `deriveWaterRange`; Home's Yesterday total uses it (`js/home.js` itself is unchanged) |
| `waterDay(ms)` (Home Water widget, Refill) | `js/water.js` | via `loadDayWithCarry`; `js/dashboard.js` itself is unchanged |
| `levelPreview` (the live "−50 ml since last log" line, water and meal sheets) | `js/water.js` | `loadDayWithCarry` with `excludeId`: the record being edited is left out of the day and the carry-in |
| `levelAt` (starting level of the level sheet and the meal sheet's Water bottle) | `js/water.js` | `loadDayWithCarry` up to `takenAt + 1` |
| `currentLevel` | `js/water.js` | unchanged: with no level today it compares the carry-in's bottle size with the current bottle, so another size shows full |
| water source `list` (Diet per-day rows and their expanded list) | `js/entries.js` | `deriveWaterRange` |
| meal source `list` / `mealWaterTexts` (the "💧 Water: 250 ml left (−50 ml)" line, Home's Water fact) | `js/entries.js` | `deriveWaterRange`; `mealWaterTexts` now takes its `{ records, byId }` |
| `loadWeek` | `js/review.js` | reads water from 00:00 of the Sunday before the week |
| `waterSummary` | `js/review-metrics.js` | keeps that Sunday as carry-in only (`fromKey: week.key`) |

**Refresh:** every view already re-reads its whole range on `water-changed`, so a change on one day also updates the next day. Nothing in the refresh paths needed fixing:

- Diet: `reloadList({ keepRange })` over all loaded days;
- Home: `ENTRY_CHANGE_EVENTS` includes water;
- the widget and the review listen to `WATER_CHANGED`.

The widget re-renders when Home shows again, as before.

## Decisions

These were made in the brief:

- Derived, never stored. No DB bump, no backup change, no setting.
- The carry-in rules in the table above, one day back only. Amounts are ignored for it.
- Everything else in `deriveDay` stays.
- Past totals are recomputed (some drop), and that's accepted.
- In the morning the widget and level sheet start at last night's level until Refill, and that's accepted.

Choices I made:

- **The first reading after a carry-in is "since last log", not "since full".** The live line reads "−50 ml since last log", because last night's reading is the last log. It's only "since full" after a refill, an empty yesterday, or a bottle change.
- **A morning reading above last night's level is now flagged.** 300 → 900 gives the same 100 ml as before, but Diet reads "(−100 ml, assumed refill)", and the live line reads "Higher than last log: assumed refill, −100 ml since full". Before, it was unflagged "since full".
- **A record being edited is left out of the carry-in too** (`excludeId`). Editing today's first reading compares against last night. Editing last night's last reading, or moving it to today, doesn't use itself as the start.
- **The bottle-size check for the day's first level happens inside `deriveDay`.** It's the existing "another bottle starts from full" check, with the carry-in's size as the previous size. With no level today, `currentLevel` compares against the current daily bottle. The brief's two cases fall out of the existing code.
- **A range read whose start isn't midnight** (none today: the lists and the review use whole days) now derives from that day's 00:00, and returns only the records from the start onward. That's more correct than before.
- **The dashboard's Water widget is unchanged.** It reads `waterDay`, which carries in.

## Gotchas

- **Moving last night's level shifts water between two days.** The week's sum stays the same unless the change makes or removes an assumed refill, or crosses the week's edge. So the review average may not move after such an edit. That's correct, not a stale view (seen in testing: 267 before and after).
- **An unlogged overnight refill followed by heavy drinking is undercounted.** For example: evening 300, refilled but not logged, then 250 by morning, gives 50 instead of 800. The Refill button (or "Refilled" in the sheet) fixes it, and that's the trade-off the decision accepts. Before, the opposite case was over-counted every day.
- **Yesterday's record changes today.** Editing or deleting it, or restoring a backup with a record on the day before, changes the next day's total and the widget. Restore already fires `water-changed`.
- **Old backups** restore the same records. Their days are simply derived with the new rule when read.
- **Changing the daily bottle size overnight** makes the morning start full (another size). Readings without `capacityMl` count as the current setting, as before.
- **Each read now covers one extra day.** For the Diet list's 14-day windows that's at most one more day of small records.
- **Dev service-worker staleness:** unregister the worker and clear the caches after JS edits.

## Tests run

- **Throwaway node script** over `deriveDay`, `deriveWater` and `carryIn`, 1000 ml bottle, run in `America/New_York`. 52 checks, all passing; it wasn't committed.
  - **Evening 300, morning 250:** 50 (the old rule gave 750). Not flagged, `levelBefore` 300.
  - **Evening 300, morning 900:** 100, flagged assumed refill (the old rule gave 100, unflagged).
  - **Evening 300, morning 300:** 0.
  - **Yesterday's last record a refill:** full start (250 → 750).
  - **Yesterday amounts only, or nothing:** full start. An amount after yesterday's last level doesn't hide the level.
  - **Yesterday on a 500 ml bottle, today 1000:** full start (750). With no level today, the day reports bottle size 500, which the widget shows as full. On the same bottle with only an amount today, the level stays 300 and the total is the amount.
  - **A record two days back only:** full start.
  - **Order and ties:** of several levels yesterday (any order), only the last counts. At the same `takenAt`, the later `createdAt` wins, then the higher `id`. A refill created later wins (full). A level after a refill carries that level.
  - **DST:** 2026-11-01 (25 h) and 2026-03-08 (23 h), plus the days after. Day lengths and `addDays` were checked; a 23:59 → 00:01 → 23:59 sequence derived 200 with the carry-in. The carry day is left out with `fromKey`.
  - **Never negative:** checked, including out-of-range values.
  - **Week:** a level on the Sunday before with nothing on Monday leaves Monday out, and Tuesday starts full (one day back only). With a Monday reading, Monday carries Sunday's 300 (100).
  - **No carry-in, or null:** the same totals as the old code.
- **In-app browser** (Chromium, today Sun 6 Dec; service worker, caches and data cleared before). Seeded levels on a 1000 ml bottle: Sun 29 Nov 21:00 300, Mon 30 Nov 08:00 250, Sat 5 Dec 08:00 700, Sat 5 Dec 21:00 300.
  - **This morning, before logging:**
    - The widget read "0 / 2,000 ml" and "300 ml left in Daily bottle".
    - Log level opened at 300 with "No change since last log". Typing 250 gave "−50 ml since last log".
  - **After saving 250:**
    - The widget read "50 / 2,000 ml", "250 ml left".
    - Home's Yesterday header read "Water 700 ml".
    - **Diet:** Today "Water 50 ml", "Level 250 ml (−50 ml)". Sat "700 ml" (−300, −400). Mon 30 Nov "50 ml", "Level 250 ml (−50 ml)", carried from Sunday. Sun 29 Nov "700 ml".
    - **Review** (30 Nov – 6 Dec): "267 ml a day", "Average over 3 logged days", that is (50 + 700 + 50) / 3. Sun 29 Nov wasn't counted.
  - **Edit without reload:**
    - Yesterday's 21:00 level was set to 400 through the Diet edit sheet. Its live line read "−300 ml since last log". Diet updated at once: Today 150, "Level 250 ml (−150 ml)"; Sat 600.
    - Back on Home, the widget read 150.
    - With the review showing, the same record was set to 100. The review updated live to "567 ml a day", that is (50 + 900 + 750) / 3, with today now an assumed refill. The widget read 750 and Yesterday 900. There was still one page load throughout.
  - **Meal sheet:** with yesterday back at 300 and today's record deleted, Log meal → Water bottle started at 300 ("No change since last log"), and 250 gave "−50 ml since last log". After saving, Home's row read "water 250 ml left (−50 ml)", Diet's card read "💧 Water: 250 ml left (−50 ml)", and the widget read 50.
  - **Refill:** the widget read "1,000 ml left", today stayed at 50 ml, and `levelAt(now)` was 1000.
  - **Other bottle:** with no reading today, setting the daily bottle to 500 gave a level of 500 (full); setting it back to 1000 gave 300.
  - **Console:** no errors.
  - **Cleanup:** the data, localStorage, sessionStorage, caches and service worker were cleared.
- **By reading:**
  - `js/backup.js` copies the water store as raw records (`PLAIN_STORES`).
  - `js/restore.js` checks shapes with `isValidWaterRecord` and merges by id.
  - Neither derives anything, so both are untouched, and old backups derive with the new rule when read.

## iPhone test list

1. Update to `2026.12.06-4`.
2. **Evening level, lower morning level:** log a level in the evening (e.g. 300 ml) and don't refill. The next morning, Home's Water widget says "300 ml left" before you log anything. Log level opens at 300; set 250, and the line says "−50 ml since last log". Today's total is 50 ml, not 750.
3. **Refill resets it:** tap Refill. The widget says "1,000 ml left" (your bottle size) and today's total doesn't change.
4. **Higher morning level:** after an evening at 300, log 900 in the morning. Diet shows "(−100 ml, assumed refill)".
5. **Edit last night:** in Diet, change yesterday's last level. Today's total, the widget and the Yesterday total change straight away.
6. **Meal with Water bottle:** the first meal of a morning with Water bottle on starts at last night's level.
7. **Review across midnight:** open the weekly review for a week where Sunday-to-Monday or any night had no refill. Each day's total no longer double-counts, and the average is lower than before for those days.
8. **Past days changed:** in Diet, days that followed an evening with no refill now show lower totals (the double-count is gone). Days after an evening refill are unchanged.
