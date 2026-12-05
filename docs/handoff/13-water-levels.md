# Handoff 13: Water logging around bottle levels

App version: `2026.12.05-8`. Commit: "Rework water logging around bottle levels" (not pushed). The plan is in `docs/plan-water-levels.md`.

**No IndexedDB version change.** The new water fields are optional, and every existing record is still valid and counts as before.

## What shipped

- **Daily bottle setting** (`dailyBottle`, Settings › Water):
  - It has a name (optional, max 20 characters; blank shows "Daily bottle") and a capacity (100-5000 ml, default 1000).
  - It's in the backup allowlist.
  - The old bottle sizes (`waterBottles`) stay as "Quick amounts" for "Add ml", listed after the goal.
- **Water records** (`js/water.js`): `{ id, takenAt, kind?, ml?, levelMl?, capacityMl?, mealId?, createdAt? }`.
  - **Kinds:**
    - `'amount'`, or no kind (every older record): `ml` 1-5000.
    - `'level'`: `levelMl`, the ml left in the bottle.
    - `'refill'`: the bottle is full again.
  - **Other fields:** level and refill records store `capacityMl`. New records store `createdAt`, and a meal's level stores `mealId`.
- **Derivation** (`js/water-levels.js`, pure; nothing is stored). It works per local day, in order of `takenAt`, then `createdAt`, then `id`.
  - **The day starts full.**
  - **Level:** consumes the previous level minus this one.
    - A higher level with no refill is an assumed refill: it consumes capacity minus level and is flagged.
    - A level read on a bottle of a different size starts from full.
  - **Refill:** resets the bottle to full.
  - **Amount:** adds its ml. Consumption is never negative.
  - It's checked by a throwaway node script (32 checks).
- **Water sheet** (`js/water-sheet.js` with the new `js/level-control.js`):
  - **Level** is the default kind:
    - It shows a bottle graphic, chips Full / ¾ / ½ / ¼ / Empty, a slider in 10 ml steps and a 16px number field with "of 1,000 ml".
    - A live line shows "−200 ml since last log" (or "since full", "Still full", "No change since last log", "Higher than last log: assumed refill, −20 ml since full").
    - It starts at the bottle's current level.
  - "Refilled" saves a refill and closes. "Add ml instead" switches to the amount form with the quick-amount chips.
  - Refill records open in an edit form with only the time.
  - The time is never in the future.
  - New entries get Undo toasts ("Logged 600 ml left", "Refilled", "Added 250 ml").
  - Edit mode has Delete with a confirm, and the draft is restored after an iOS reload.
- **Home Water widget:**
  - It shows a small bottle filled to the current level and today's derived total against the goal with the bar.
  - It says "600 ml left in Daily bottle".
  - Its buttons are Log level (primary), Refill (saves at once, with Undo) and Add ml.
  - The + menu's "Log water" opens the level sheet.
- **Diet:**
  - The day's Water row shows the derived total.
  - Expanded, it lists "Level 600 ml (−400 ml)" (with ", assumed refill" when flagged), "Refilled" or "+250 ml". A linked record adds " · with meal".
  - Each record opens its sheet, or the meal sheet when it's linked to a meal that exists.
  - Home's Yesterday note uses the derived total.
- **Meals** (`js/meal-sheet.js`):
  - The Drink section has two toggle chips, "Water bottle" and "Custom drink", and both can be on.
  - **Water bottle** is the level control, starting at the level at the meal time, with its change line. Saving the meal saves a level record at the meal time with `mealId`.
    - Changing the meal time moves the record.
    - Switching the toggle off deletes it.
    - Deleting the meal keeps the record and removes its `mealId`.
  - **Custom drink** is the existing text and photo.
  - Meal rows show "Water: 600 ml left (−200 ml)": a "Water" fact on Home's expanded row, and a 💧 line on Diet cards.
- **Backup and restore:**
  - The new fields are exported as stored, and `dailyBottle` is in the settings block.
  - Restore validates the kind, `ml` (1-5000), `levelMl` (integer 0-5000), `mealId` (string), `capacityMl` and `createdAt`. Invalid records are skipped with a note.
  - formatVersion stays 1.

## Files

| File | Change |
|---|---|
| `js/water-levels.js` (new) | Kinds, `deriveDay`, `deriveWater`, wording. |
| `js/level-control.js` (new) | Level control, bottle graphic. |
| `js/water.js` | Record shape and validation, daily bottle, derived total, `waterDay`, `levelPreview`, `levelAt`, meal links. |
| `js/water-sheet.js` | Rewritten for the three kinds. |
| `js/water-settings.js` | Daily bottle fields; "Quick amounts". |
| `js/meal-sheet.js` | Drink toggles, Water bottle level, linked record sync, unlink on delete. |
| `js/dashboard.js` | Widget: bottle, level, Log level / Refill / Add ml (old quick-add buttons removed). |
| `js/entries.js`, `js/entry-text.js`, `js/day-list.js`, `js/home.js` | Derived rows and totals, meal water line and fact. |
| `js/settings.js`, `js/backup.js`, `js/restore.js` | `dailyBottle` default and allowlist; restore note wording. |
| `index.html`, `css/tokens.css`, `css/app.css` | Sheet, widget, settings and meal markup; `--water`, `--bottle-*` tokens; layout. |
| `sw.js`, `js/version.js` | Two new shell files; `2026.12.05-8`. |

## Decisions I made

- **Each day starts with the bottle full,** whatever was left the night before. This avoids guessing about an evening refill, and the first level of a day reads "since full".
- **`capacityMl` is stored on level and refill records.** Changing the bottle later doesn't rewrite past days. A record without it uses the current setting.
- **A level on a bottle of a different size starts from full.** This was found in testing: after shrinking the bottle from 1000 to 750 ml, the widget read "980 ml left" in a 750 ml bottle.
  - The widget and the sheet now treat a new bottle size as a fresh full bottle.
  - The sheet also clamps its start value to the capacity.
- **`createdAt` breaks ties** between records at the same minute, so two quick logs keep their order.
- **The level is stored, not the consumption.** Editing or deleting a record re-derives the day, so later deltas follow (for example, deleting a refill turns the next reading into an assumed refill).
- **"Refilled" in the sheet saves and closes at once.** A refill has no amount, so a second Save tap would add nothing. A refill is time-only in edit mode.
- **The widget's old per-bottle quick-add buttons are gone.** The spec gives three buttons, and the amounts now live in "Add ml". The setting is kept, renamed "Quick amounts".
- **Old amount records show as "+250 ml"** and still count fully, mixed in with levels on the same day.
- **A water level alone isn't meal content.** A meal still needs a title, photo, drink or drink photo. Otherwise "Water bottle" with no title would make an empty meal; logging water alone goes through the water sheet.
- **A meal-linked record opens the meal sheet** from Diet, so the link and the time stay in one place. Its row adds " · with meal". If the meal no longer exists (for example, a partial restore), the water sheet opens instead.
- **Switching Custom drink off and saving removes the drink text and photo.** That's what "off" means; a hidden field silently kept would surprise.
- **Deleting a meal keeps its water record** (unlinked). The water was still drunk.
- **The level wording:** "600 ml left" in toasts and meal rows, "Level 600 ml (−400 ml)" in Diet, a real minus sign, en-US grouping like the rest of the app.
- **Toast texts:** "Logged 600 ml left" / "Removed the level", "Refilled" / "Removed the refill", "Refilled Daily bottle" (widget), "Added 250 ml" / "Removed 250 ml".
- **The meal row's water line uses 💧**, next to the existing 🥤 drink line.
- **`--water` is an alias of `--accent`.** No new colour; it can get its own value in the style pass.

## Gotchas

- **The day boundary matters.** A level logged just after midnight is compared with a full bottle, not with last night's reading. That's by design (see above), but users who refill at night may see "−X ml since full" in the morning for water they drank yesterday.
- **Readings depend on order.** Moving a record's time can change the deltas of every later record that day. The Diet row and widget always re-derive, so they stay consistent.
- **A `mealId` can dangle** after a restore that has the water but not its meal. The row still says " · with meal", but it opens the water sheet. It's harmless; nothing cleans it up.
- **Dev service-worker staleness:** unregister the worker and delete the caches after edits.
- **Windows node ignores `TZ` at startup:** set `process.env.TZ` at runtime in timezone tests.

## Tests run

- **Throwaway node script** (32 checks, all passing in Europe/Berlin, America/New_York and Australia/Sydney):
  - an empty day, levels down, an assumed refill, a refill, amounts mixed in, legacy records without a kind;
  - ties at the same time, out-of-order input, clamping above capacity and below 0;
  - stored versus current capacity, a bottle size change mid-day, a day split at midnight;
  - wording;
  - 400 records take about 0.14 ms.
- **In-app browser** (390 dark, 375 light):
  - **Level sequence:**
    - ¾ gave "−250 ml since full", ½ "−250 ml since last log".
    - After a Refill from the widget (with its toast), 900 gave "−100 ml since full", and 980 was an assumed refill (−20).
    - Today's total included a legacy 250 ml amount.
  - **Editing and deleting:**
    - Editing 750 to 800 updated the next row to −300.
    - Deleting the refill made 900 an assumed refill.
    - Undo removed a new amount ("Removed 250 ml").
  - **Errors** for 1200, 12.5 and -5, and for a future time.
  - **Settings:**
    - A 50 ml capacity was rejected.
    - "Steel bottle" at 750 updated the widget and the sheet's "of 750 ml".
    - After the size change, the widget showed "750 ml left" and the sheet started at 750, "Still full". The ½ chip gave 380.
  - **Draft:** 380 survived a reload, with the change line.
  - **Meal with Water bottle:**
    - It started at 750; ½ saved a linked level (380, `capacityMl` 750, the meal's time).
    - The widget then read "380 ml left" and the total rose by 370.
    - Home's expanded row showed "Water 380 ml left (−370 ml)", and the aria-label included it. The Diet card showed "💧 Water: 380 ml left (−370 ml)".
    - The Diet water row showed "· with meal" and opened the meal sheet with the toggle on.
  - **Meal time change:** moving the meal an hour earlier moved the same water record to the new time.
  - **Untick:** switching Water bottle off and saving deleted the record.
  - **Both:** Water bottle ¼ plus Custom drink "Latte" saved both.
  - **Water alone:** with no title, Save stayed disabled.
  - **Delete meal:** the meal was deleted, and its water record was kept without `mealId`.
  - **Custom drink photo:** a generated JPEG through "Add drink photo" showed the thumbnail and saved a photo-only drink meal. Reopened, Custom drink was on.
  - **Mocked clock:**
    - At 23:59:58 the widget showed 190 ml left and 1,430 ml.
    - At 00:00:05 it showed 750 ml left and 0 ml, and the level sheet opened "Still full".
    - At 08:00 the next day, the Yesterday note said "Water 1,430 ml".
  - **Backup:**
    - **Round trip:** `dailyBottle` was in settings and the level fields in `stores.water`. Deleting all water and importing the backup brought back identical records.
    - **Invalid records:** a bad kind, `levelMl` 6000, `mealId` 5, an amount without `ml`, and `levelMl` 12.5 were skipped with "5 water entries have an invalid time, kind, amount or level and won't be imported.". A refill and a level with a `mealId` were imported, and all five change events fired.
    - **Old backup:** one without `dailyBottle`, with a kind-less 330 ml record, imported it with no notes.
  - **Regression:**
    - The + menu items; "Log water" opens "Log water level".
    - Start fast, then End fast, went straight into "Eating window · 8:00:00 left".
    - Log weight "72,4" showed its toast and the widget updated.
    - Log workout "Run" updated the week.
  - **Layout:** at 375 light, no overflow on Home or in the sheet. The number field is 16px, every sheet control is at least 44px, and the widget buttons are 44px.
  - **Offline:** both new files were in cache `photo-diary-2026.12.05-8`. With the server stopped, a reload ran from cache with the widget populated.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the viewport was reset.

## Not testable here (iPhone)

- The numeric keypad on the level field, and the slider's feel under a thumb.
- VoiceOver on the level control (slider value text, chip labels) and on the widget; Reduce Motion on the bottle fill.
- Draft restore after the camera reloads the app while the meal sheet has Water bottle on.

## iPhone test list

1. Update to `2026.12.05-8` (Settings › Check for updates). Past water still shows with the same totals.
2. In Settings › Water, set the daily bottle (name and size). The widget shows the bottle full, "… left in <name>".
3. Tap Log level, tap ½, and Save. The toast says "Logged … left"; the widget bar and total move.
4. Drag the slider and type a level; check the "−… since last log" line follows. Try a level above the last one: "assumed refill".
5. Tap Refill on the widget, then Undo. Tap Refill again, then log a lower level: "since full".
6. Tap Add ml and add a glass from the quick amounts.
7. Log a meal with Water bottle on (and a title). Diet shows the "💧 Water: …" line; the water row says "· with meal" and opens the meal.
8. Change that meal's time and check the water row moves. Switch Water bottle off and save: the row is gone.
9. Log a meal with both Water bottle and Custom drink (with a drink photo).
10. Open the level sheet, then switch apps for a while and come back: the typed level is still there.
11. The next morning, the widget starts full and Yesterday shows the derived total.
12. Back up and restore the same file: "0 new", nothing changed.
