# Plan: water logging around a daily bottle's level

There is no IndexedDB version change: the new fields are optional on `water` records.

## Data

- **Water record:** `{ id, takenAt, kind?, ml?, levelMl?, capacityMl?, mealId?, createdAt? }`.
  - `kind` is missing or `'amount'` → `{ ml 1-5000 }`, counted directly (every existing record).
  - `'level'` → `{ levelMl 0..capacity }`, the ml left in the bottle.
  - `'refill'` → no amount; the bottle is full again.
  - `capacityMl` is stored on level and refill records, so changing the bottle later doesn't rewrite past days. Without it, the current setting is used.
  - `createdAt` breaks ties when two records have the same `takenAt`; `mealId` links a level record to a meal.
- **Setting:** `dailyBottle: { name 'Daily bottle', capacityMl 1000 (100-5000) }`, in the backup allowlist. `waterBottles` stays as the quick amounts for "Add ml".

## Derivation (`js/water-levels.js`, pure)

- Per local day, sort by `takenAt`, then `createdAt`, then `id`. The day starts with the bottle full.
- **Level:** consumes previous minus this level. A level higher than the previous one with no refill counts as an assumed refill: it consumes capacity minus the level and is flagged.
- **Refill:** the bottle is full again and nothing is consumed.
- **Bottle size change:** a level read on a bottle of another size than the previous reading starts from full (added during testing).
- **Amount:** adds its ml. Consumption is never negative.
- **Output:** per record `{ consumed, levelBefore, level, assumedRefill, sinceFull }`, plus the day total and the end level.
- **Wording:** "−200 ml since last log", "−400 ml since full", "Level 600 ml (−400 ml)".
- `js/water.js` uses it for `waterTotal` (Home Yesterday, widget), `waterDay(ms)` (widget) and `levelPreview(...)` (the live line in both sheets).
- A throwaway node script runs the edge cases.

## UI

1. **`js/level-control.js` (new):**
   - A bottle graphic, a number field (10 ml steps, 16px), a range slider, and chips for Full, ¾, ½, ¼ and Empty, plus a line for the change.
   - It is mounted in the water sheet and in the meal sheet.
2. **Water sheet:** one dialog, three kinds.
   - Level is the default. It starts at the bottle's current level and shows the live change. "Refilled" logs a refill and closes; "Add ml instead" switches to the old amount form with its bottle chips.
   - Refill records edit their time only.
   - Edit mode has Delete with a confirm, and the draft covers every field.
   - New saves get Undo toasts.
   - Meal-linked records open their meal instead.
3. **Home Water widget:** the bottle graphic and "600 ml left", today's derived total against the goal with the bar, and the buttons Log level (primary), Refill (with Undo) and Add ml.
4. **Settings › Water:** daily bottle name and capacity, then the goal. "Quick amounts for Add ml" (the old bottle sizes) moves last, with a hint.
5. **Diet rollup rows:** "Level 600 ml (−400 ml)", "Refilled" or "+250 ml"; the day row shows the derived total.
6. **Meal sheet Drink section:** toggles for "Water bottle" (the level control) and "Custom drink" (the existing text and photo); both can be on.
   - Water bottle saves a level record at the meal time with `mealId`. A time change moves it, and switching the toggle off deletes it.
   - Deleting a meal keeps its water record and removes the `mealId`.
7. **Meal rows:** Home's expanded row has a "Water" fact; Diet cards have a "💧 Water: 600 ml left (−200 ml)" line.

## Backup

- Water records pass through unchanged. Validation covers the kinds, `ml`, `levelMl`, `capacityMl`, `mealId` and `createdAt`, and invalid records are skipped with a note.
- `dailyBottle` is in the settings block. formatVersion stays 1.

## Housekeeping

- `APP_SHELL` gets `js/water-levels.js` and `js/level-control.js`, and the version is bumped.
- Docs: CLAUDE.md, ROADMAP.md, `05-backups.md`, and handoff 13.
