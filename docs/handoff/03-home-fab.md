# Handoff 03: Home screen, FAB and version display

App version: `2026.12.04-2`. Commit: "Add Home screen, FAB and version display" (not pushed when this was written).

## What shipped

- **Layout fix (iPhone):** the datetime-local "Time" field in the meal sheet no longer runs past the sheet's right edge. `.input` now has `box-sizing: border-box; width/max-width: 100%; min-width: 0`, and date/time inputs get `appearance: none` plus a left-aligned value. Checked at 375px and 390px: no sheet control overflows.
- **Navigation:** the tab bar is **Home, Diary, Settings**. The Fast and Workout tabs and views are gone. Home is the default; unknown or empty hashes show Home.
- **Home ("My day")**, top to bottom:
  - A Fast card placeholder ("Fasting timer coming soon"). The timer will render into `#home-fast-body`.
  - A **Today** timeline: time on the left, a dot on a vertical line, and a card with the slot, the note (clamped to `--note-lines`) and a thumbnail when there's a photo. Tapping a card opens the edit sheet.
  - A **Yesterday** section, hidden when empty.
  - A "View full diary" link.
  - Empty Today shows "Nothing logged today".
- **FAB:** a round "+" at the bottom right, above the tab bar, inset by the safe area. It shows on Home and Diary and is hidden on Settings. The menu holds:
  - Log meal, which opens the add sheet.
  - Log workout and Start fast, both disabled with a "Soon" badge.
  The menu closes on a choice, a tap outside or Escape (focus returns to the FAB). Arrow keys move between items. Targets are 44px. The Diary "Add meal" button is gone.
- **Live refresh:** `saveMeal` and `deleteMeal` dispatch `meals-changed` on `window`, so Home and Diary re-render whichever is showing.
- **Version and updates (Settings → About):**
  - The row shows "Version 2026.12.04-2" and a status: "Up to date", "Checking…", "Update ready, tap to reload", or "Couldn't check for updates".
  - "Check for updates" calls `registration.update()`, waits for any installing worker to settle, then shows the result.
  - Tapping "Update ready" posts `SKIP_WAITING` to the waiting worker, and the page reloads once on `controllerchange`.

## Files

| File | Change |
|---|---|
| `js/version.js` (new) | `self.APP_VERSION = 'YYYY.MM.DD-N'`. Classic script, loaded before the modules in `index.html`; `sw.js` loads it with `importScripts`. |
| `js/meal-sheet.js` (new) | The add/edit sheet, moved out of `diary.js` unchanged in behaviour. Exports `initMealSheet`, `openNewMeal`, `openMealForEdit`. |
| `js/thumbs.js` (new) | `createThumbLoader()`: lazy blob URLs via IntersectionObserver, `reset()` revokes them all. Shared by Diary and Home. |
| `js/entries.js` (new) | Entry sources for the timeline. Today only `meal`; placeholders for workout and fast. `listEntries(start, end)` merges and sorts; `openEntry()` routes a tap. |
| `js/home.js` (new) | Home view: Today/Yesterday timelines. Re-renders on enter, on any source's change event, and when the app becomes visible (so "Today" rolls over after midnight). Frees thumbnails on leave. |
| `js/fab.js` (new) | FAB and menu. `ACTIONS` maps `data-action` to a function. |
| `js/updates.js` (new) | Version text, update status, Check for updates, SKIP_WAITING + one-time reload. |
| `js/diary.js` | Now just the list. Uses the shared thumb loader and sheet, and reloads on `meals-changed` (keeping how many items were loaded). |
| `js/meals.js` | `MEALS_CHANGED` event; `saveMeal`/`deleteMeal` dispatch it; `listMealsInRange(start, end)`. |
| `js/app.js` | Views `home`/`diary`/`settings`; default `home`; inits the new modules. The Fast ring placeholder is gone. |
| `index.html` | Home section, FAB markup, three tabs, Settings "About", `js/version.js` script, install hint moved to the top of `<main>`. |
| `sw.js` | `importScripts('./js/version.js')`, `CACHE_NAME = 'photo-diary-' + APP_VERSION`, no automatic `skipWaiting`, a `SKIP_WAITING` message handler, the new files in `APP_SHELL`. |
| `js/sw-register.js` | Registers with `updateViaCache: 'none'`. |
| `css/tokens.css`, `css/app.css` | Timeline, FAB, menu, badge and update-status styles. New tokens: `--fab-size`, `--menu-min-width`, `--fab-open-rotate`, `--shadow-floating` (dark/light), `--timeline-*`, `--thumb-sm`, `--z-fab`, `--leading-normal-em`. `--z-hint` was removed. |

## Decisions

- **`importScripts('./js/version.js')`, not `'./version.js'`.** The build prompt said `./version.js`, but the file lives in `js/`, and `importScripts` resolves relative to `sw.js`.
- **The update check does pick up a version.js-only change (verified in Chromium).** I changed only `js/version.js` with `sw.js` byte-identical. "Check for updates" found a new worker, the status showed "Update ready", and the tap reloaded once onto the new cache, deleting the old one. No reload loop.
  - Chromium byte-compares imported scripts. Safari has done the same since iOS 15.4, but **that can't be checked here**; please confirm it on the iPhone (test list below).
- **`updateViaCache: 'none'`.** GitHub Pages sends `max-age=600`. Without it, the update check could read `sw.js` or `version.js` from the HTTP cache for up to 10 minutes and miss a bump.
- **New workers wait instead of taking over right away.** This avoids swapping JS under an open page. A waiting worker also activates by itself once the app is fully closed (swiped away), so users who never open Settings still get updates.
- **The timeline uses entry sources.** Adding workouts or fasts means one new object in `SOURCES` in `js/entries.js` (`type`, `changeEvent`, `list(start, end)`, `open(id)`) plus, if needed, a card variant in `home.js`. Nothing else changes.
- **Disabled menu items stay focusable** (`aria-disabled`, not `disabled`), so VoiceOver announces them with "Soon".
- `js/ring.js` stays in `APP_SHELL` and the repo, but nothing imports it right now. The fasting timer will use it in the Home Fast card.

## Gotchas

- **The first update from the old version is special.** The installed v2 worker (`photo-diary-v2` cache) has no Settings update UI, and the new worker waits.
  - To pick it up on the iPhone, **fully close the app (swipe it away) and reopen it**, once or twice. After that, Settings → Check for updates works for every later deploy.
  - The old `photo-diary-v2` cache is deleted on activation, because it shares the `photo-diary-` prefix.
- **Version rule:** on every deploy that changes a shell file, bump `js/version.js` only. Without a bump, installed iPhones keep the old JS/CSS (cache-first).
- **Local testing:** after editing files, bump `js/version.js` and use Check for updates, or unregister the SW and clear caches. Otherwise the old cached files keep being served.
- **Blob URLs:**
  - Home and Diary each create URLs only for thumbnails near the viewport.
  - Each view revokes all of its URLs on every re-render and when you leave it, and leaving also empties its list.
- **Timer for "Today":** Home recomputes the day on every render and re-renders on `visibilitychange`, so leaving the app open past midnight and coming back shows the new day. It does not re-render at midnight while the app stays in the foreground.
- **Outside tap on the FAB menu:** a tap on a timeline card while the menu is open closes the menu *and* opens that card. This is standard menu behaviour, and I left it as is.

## Next steps

1. Fasting timer, rendered in the Home Fast card (`#home-fast-body`), and the "Start fast" FAB action (`ACTIONS['start-fast']` in `fab.js`). Add completed fasts as a timeline source in `entries.js`.
2. Quick workout log: a sheet like `meal-sheet.js`, the "Log workout" FAB action, and a workout timeline source.
3. Backups (zip + share sheet, 7-day reminder, restore).

## iPhone test list

1. Open the installed app. If it still shows the old tabs (Fast/Workout), swipe it away and reopen until Home appears.
2. Settings → About shows "Version 2026.12.04-2" and "Up to date". Tap Check for updates: it should say "Up to date" again.
3. Home is the first screen, and the tab bar shows Home, Diary, Settings.
4. Tap + → Log meal. In the sheet, the Time field stays inside the sheet's right edge (portrait).
5. Log a photo meal (Take photo) and a note-only meal. Both appear in Today in time order, the photo one with a thumbnail.
6. Edit one from the Home timeline (change the time to yesterday). It moves to Yesterday.
7. Delete one from Diary, then go to Home: it's gone.
8. The + menu closes on a tap outside. Log workout and Start fast do nothing and show "Soon".
9. Settings has no + button. Diary has no "Add meal" button.
10. The FAB and its menu clear the home indicator and the tab bar, and nothing hides behind them at the bottom of a long Diary.
11. Airplane mode: close and reopen the app. Home and the thumbnails still load.
12. **Next deploy:** after the next push with a new `js/version.js`, Settings → Check for updates should show "Update ready, tap to reload". Tapping it should reload once onto the new version. This confirms Safari's version.js byte-check.
