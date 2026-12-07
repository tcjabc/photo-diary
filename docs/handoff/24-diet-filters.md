# Handoff 24: Diet filters by meal slot and date range

App version: `2026.12.07-3`. Commit: "Add Diet filters by meal slot and date range" (not pushed). Roadmap item "Filters by meal slot and date range" is done, Diet tab only.

There's no IndexedDB change (still version 3), no new index, and no backup, CSV, settings or review change. One new app-shell file: `js/diet-filter.js` (in `APP_SHELL`).

## What shipped

- **Filter button** in the Diet header (`#diet-filter-open`, 44px, `aria-haspopup="dialog"`). It reads "Filter", or "Filter · on" with an aria-label such as "Filter, Lunch, last 30 days" when a filter is set.
- **Filter sheet** (`dialog#diet-filter-sheet`, `createSheet` from `js/sheet.js`): title "Filter Diet", a Close ×, two fieldsets of native radios styled as chips, and Done.
  - Meal: All / Breakfast / Lunch / Dinner / Snack (single choice).
  - Dates: All time (default), This week (Monday to today), Last 7 days, This month, Last 30 days, Custom.
  - Custom shows From and To `<input type="date">`, defaulting to the last 30 days, `max` today. Validated in JS with errors in words, linked by `aria-describedby`: "Choose a From date.", "Choose a To date.", "Enter the dates as full dates.", "The dates can't be in the future.", "From must be on or before To."
  - Choices apply live; Done (or Escape, or ×) just closes. Focus returns to the Filter button.
- **Summary line** under the header while a filter is on: "Lunch · Last 30 days" (custom: "3 Nov – 2 Dec", with the year when not this year) and a 44px Clear (aria-label "Clear filters"). The text is a polite `role="status"`, updated once a load finishes, with a visually hidden "Showing " prefix, and only when the filter differs from the last one announced. No result count.
- **No matches:** "No meals match Lunch · Last 30 days." (or "No entries match Last 7 days." with a range only) and a Clear button.
- **Hidden-after-save toast:** "Saved. It's hidden by your Diet filter." with a "Show all" action that clears the filter.
- **Persistence:** sessionStorage `photo-diary.dietFilter` = `{ slot, preset, from?, to? }`, removed when the filter is off.

### Code

- `js/diet-filter.js` (new): pure helpers (`isDateKey`, `validateCustom`, `customDefaults`, `normalizeFilter`, `isFilterOn`, `sameFilter`, `resolveRange`, `rangeText`, `summaryText`, `spokenText`, `noMatchText`, `wouldShow`, `readFilter`) and `mountDietFilter({ onChange, isActive })`, which builds the radios, owns the button, summary, sheet and toast listeners, and returns `{ filter, query(now), loaded(), emptyState(), clear }`.
- `js/day-list.js`: new `filters` option (Diet only, set in `js/app.js`). With a slot set it queries only `['meal']` and filters by slot in memory. Windows are clamped to the range `[start, end)` and anchored on the newest matching entry before the range end. `loadWindows` keeps stepping back through empty 14-day windows (at most `MAX_EMPTY_WINDOWS` = 24 in a row) so an empty window never hides Load more. A filter change bumps `renderToken`, tears down (thumbnail URLs revoked), clears open rollups, scrolls to the top instantly and reloads. The filtered list also listens to `day-changed`, visibilitychange and pageshow to re-resolve presets.
- `js/db.js`: `findLastByIndex(store, index, { range, predicate })`, a `prev` cursor that stops at the first match.
- `js/meals.js`: `latestMealBefore(ms, { slot })` uses that cursor when a slot is given; the old path otherwise.
- `js/entries.js`: meal entries carry `slot`; `latestEntryBefore(ms, types, options)` passes `options` to each source's `latestBefore` (only meals read it).
- `js/time.js`: `monthStart(ms)`.
- `index.html`: the header button, summary line and the sheet (before the fast sheet).
- `css/app.css`: `.choice-chips` (radio chips sharing the `.chip-button` look and pressed state), `.filter-summary`, `.filter-summary-text`, `.filter-custom`, `.filter-dates`, `.filter-empty`. Existing tokens only.
- `sw.js`: `./js/diet-filter.js` in `APP_SHELL`. `js/version.js` bumped.

## Decisions

From the brief:

- Diet only. Workouts, Home, the weekly review, CSV export and backups ignore the filter. The filter lives in the `initDayList` instance and sessionStorage; `listEntries` has no global filter and `js/entries.js` stays stateless.
- A slot shows only meals of that slot, including drink-only and legacy note-only meals, and no fasts, water or weight rows. Meals with a missing or unknown slot only show under All. Window flags are computed as before.
- Ranges are stored as preset ids and re-resolved on load, resume and `day-changed`, with calendar maths only (DST-safe).
- No index, no DB bump: a predicate cursor finds the latest matching meal.
- Never in localStorage, settings or backups; survives tab switches and an iOS reload; gone in a fresh session; doesn't reset when the tab is left.
- Future-dated meals can't break a bounded range (presets end at the end of today; the anchor is clamped to the range end). All time is unchanged: it still anchors on the newest entry, even a future one.

Choices I made:

- **Range-only empty text says "entries"**, since fasts, water and weight also show: "No entries match Last 7 days." With a slot it says "meals".
- **Custom keeps the previous filter applied until both dates are valid.** Picking Custom fills in the last 30 days, which is valid, so it applies at once. If a date is then cleared or made invalid, the error shows and the list keeps the last valid range; closing the sheet keeps that one. Reopening the sheet re-syncs the radios and dates from the applied filter.
- **The toast** fires for meal `save`, fast `start` / `end` / `edit`, water `save` and weight `save`, only while Diet is showing, a filter is on and unchanged since the save, and `wouldShow` says the record is hidden. Deletes and discards never toast. A water record linked to a meal is judged by its meal, so it never toasts on its own (the meal's save does if needed).
- **Fast start:** an active fast never shows in Diet, but the brief asked for a toast on a fast start with a slot selected, so under a slot it toasts. With a range alone, a running fast counts as shown (it will land at its end time, inside a preset range), so no toast.
- **`day-changed`, visibilitychange and pageshow listeners are added only to the filtered (Diet) list.** Workouts keeps its old behaviour, including its known quirk: the "Today ·" heading can go stale after midnight until something reloads the list.
- **The summary text updates after the load**, not on the click, so the live region announces what's on screen.
- **Radios are visually hidden native inputs inside `<label>` chips**, so arrow keys, Tab order and screen-reader grouping come from the browser.

## Tested

- **Node, throwaway script** (America/New_York and Asia/Taipei): all presets, Monday weeks from Sunday and Monday, month start on the 1st, custom ranges, the 25 h and 23 h DST days, every validation error, `normalizeFilter` on broken shapes, texts and `wouldShow`. 45 and 40 checks passed.
- **Cursor helper:** slot present, rare slot, missing and unknown slot, no match, all correct.
- **Browser, dark and light, 390px and 320px**, with three months of seeded data (an empty stretch, a future meal, drink-only and legacy meals): each slot, each preset, Custom with each bad range, slot plus range, Load more inside a range and across empty stretches, No matches with Clear, the summary line, the button name and the live region text. No horizontal overflow at 320px.
- **Check 3, 3,000 meals without photos and 4 snacks over ~1,000 days** (desktop, Chrome in the app pane, 3 runs):
  - filtered first load (Snack): 11–13 ms;
  - worst-case Load more walk (Snack, 3 clicks across ~300-day gaps to the oldest): 20–29 ms per click, about 75 ms in all;
  - switching to Lunch: 2–4 ms; a Snack + Custom range with no snack inside: 16 ms to the empty state;
  - the cursor alone: 10 ms for a snack 300 days back; a full scan with no match: 27–29 ms.
- **Blob URLs:** across 8 filter changes, Load more, leaving Diet and coming back, the live URL count always equalled the thumbnails in the DOM, with none orphaned.
- **Persistence:** tab switches, a reload, a broken JSON value and a wrong-shape value (ignored, defaults used), a cleared sessionStorage (fresh session), `day-changed` with `Date.now` moved to next Monday (This week became empty), and pageshow with `Date.now` moved to tomorrow (Last 7 days dropped the oldest day).
- **Toast:** Lunch set, Dinner from the FAB → toast, and Show all cleared the filter and showed the meal; a Lunch meal → none; a water level and a fast start under a slot → toast; a delete → none; a Dinner saved on Home with the filter on → none.
- **Unaffected:** the Home timeline and widgets, the weekly review (all slots counted), the CSV export (all 3,015 meals) and the backup counts. Workouts has no Filter button.
- **Keyboard:** Enter opens the sheet with focus on ×, Tab reaches the checked radio of each group, arrow keys move within the group and apply live, Done and Escape close with focus back on Filter, Clear returns focus to Filter. Names read "Filter, Snack, this week", "Clear filters", "From", "To".
- **Console:** no errors at a human pace. Cleaned up: the test database, local and session storage, caches and the service worker.

## Gotchas

- The filter radios are only re-synced when the sheet opens (`syncSheet`). After Clear or Show all they still show the old choice while the sheet is closed, which nobody can see.
- `wouldShow` needs the saved record, so the toast listeners read it with `get(store, id)` after the change event. An Undo that deletes it straight away is a separate delete event and never toasts.
- Diet's Load more now loops windows inside one click. The cap (`MAX_EMPTY_WINDOWS` = 24 windows, about 11 months of nothing) only matters with a range of years and a very rare slot; Load more stays visible and the next click carries on.
- Chrome's date input puts day, month and year on separate Tab stops; iOS shows one native picker instead.

## Test on the iPhone

- In the installed PWA, Diet › Filter › Custom: the native date picker opens; clear a field (iOS has a Clear/Reset), pick a future date (the `max` should block it, otherwise the error shows), and set From after To. Each shows its error in words and the list keeps the last valid range.
- The sheet with the keyboard and picker open: nothing is hidden behind the picker, Done is reachable, and the summary line and Clear are 44px.
- Set Lunch + Last 30 days, switch tabs and come back; then log a meal with Take photo (iOS may reload the app): the filter should still be on after the reload.
- With Lunch on, log a Dinner meal from the FAB on Diet: the toast shows, and Show all clears the filter and shows the meal.
- Leave the app open past midnight (or come back the next day) with Last 7 days: the oldest day drops off without a manual refresh.

## Next steps

- The remaining Later items are the AI check, charts and the optional in-app camera.
- If filters are wanted on Workouts later, `initDayList` already takes `filters`; the slot part would need a workout equivalent.
