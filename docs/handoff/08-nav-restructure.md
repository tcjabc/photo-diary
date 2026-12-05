# Handoff 08: Navigation restructure, collapsed timeline, emoji feelings

App version: `2026.12.05-3`. Commit: "Restructure navigation, collapsed timeline and emoji feelings" (not pushed). It builds on handoff 07 (workout log). The build plan is in `docs/plan-nav-restructure.md`.

## What shipped

- **Tabs:** Home, Diet, Workouts and Settings (`#home`, `#diet`, `#workouts`, `#settings`).
  - The Diary view is gone. An old `#diary` link or bookmark is replaced by `#diet` with `history.replaceState`, so no history entry is added. This was checked on a cold, offline load too.
  - Icons: the existing house and settings icons, plus a new fork and knife and a new dumbbell. The camera icon is removed.
- **Diet and Workouts:** one shared module, `js/day-list.js` (`initDayList`), replaces `js/diary.js`. `js/app.js` mounts it twice:
  - Diet `['meal', 'fast']`;
  - Workouts `['workout']`.

  Both have the same day groups, newest day first, with 14-day windows and "Load more". Photo meals show as tiles and everything else as rows. Tapping an entry opens its edit sheet (delete is in the sheet). Each list has its own header and empty state.
- **Scroll to top:**
  - Switching tabs always starts the new view at the top.
  - Tapping the tab you're already on smooth-scrolls to the top, or jumps there instantly with Reduce Motion.
- **FAB:** on Home, Diet and Workouts, hidden on Settings, with the same menu everywhere. The menu is rendered from `MENU_ITEMS` in `js/fab.js`, so a new item is one object. `soon: true` items render as disabled "Soon" with a badge.
- **Home timeline:** rows collapse to one line: time, dot, a title with an ellipsis, and the feeling emoji in a fixed column.
  - Tapping a row expands it: the slot or type badge; facts (duration; protocol, start, end and result for fasts; feeling as "emoji word"); the full details; the photo; and an **Edit** button.
  - Several rows can be open. An open row shows its whole title.
- **Feeling emoji:**
  - Both scales now live in `js/feelings.js` as `{ emoji, word }` steps; stored values are unchanged.
  - The rating control shows the emoji on each step, the words at the ends, and "emoji word" for the selection.
  - Diet and Workouts cards show an "emoji word" chip.
- **Times:** everywhere they're 24-hour and zero-padded ("09:03"), with tabular numerals in lists.

## Files

| File | Change |
|---|---|
| `js/feelings.js` (new) | `FEELING_LABELS`, `EFFORT_LABELS` (`{ emoji, word }`), `feelingStep`, `feelingEmoji`, `feelingText`, `stepText`. No imports. |
| `js/day-list.js` (new) | The shared day list (was `js/diary.js`, now deleted). |
| `js/app.js` | Four views, the `#diary` redirect, scroll to top, active-tab tap, mounts the two lists. |
| `js/home.js` | Collapsible rows, panels, photo URLs, Edit button. |
| `js/entries.js` | `types` filter on `listEntries` / `latestEntryBefore`, `changeEventsFor(types)`; entries gain `feeling`, `label`, `facts`, `note`; the feeling is no longer in `chips`. |
| `js/entry-text.js` | Feeling chip (`feelingChip`); `entryLabel` speaks the feeling word. |
| `js/rating.js` | Emoji steps, word aria-labels, "emoji word" value (emoji `aria-hidden`). |
| `js/meals.js`, `js/workouts.js` | Re-export the scales; `feelingLabel` / `effortLabel` return the word; `describeWorkout` no longer adds the effort chip. |
| `js/time.js` | `formatTime` is a hand-rolled `HH:MM`; new `formatDayTime`; `formatDateTime` uses `formatTime`. |
| `js/fab.js` | `MENU_ITEMS`, menu rendered in JS, shown on three views. |
| `index.html` | Diet and Workouts sections, four tabs, empty FAB menu `<ul>`; "View full diary" link removed. |
| `css/app.css`, `css/tokens.css` | Timeline rows, panel, facts, emoji column, rating emoji. New tokens: `--text-emoji`, `--feeling-col`, `--timeline-photo`, `--facts-term-width`, `--scroll-end-clearance`. Removed: `--thumb-sm`, `.timeline-card`, `.timeline-thumb`, `.view-link`. |
| `sw.js`, `js/version.js` | `diary.js` out, `day-list.js` and `feelings.js` in; `2026.12.05-3`. |

## Decisions I made (not in the brief)

- **One 24-hour format for every time in the app,** not only the timeline: lists, the fast card's "Eating window opens at …", fast sheet and restore sentences, and "Last backup". It ignores the iPhone's 12/24 h setting, as the brief asked for "the same format everywhere". Dates (weekday, day, month) still follow the device locale.
- **The scales moved to `js/feelings.js`.** This is a leaf module, so meals, workouts, the rating and entries can all use it without circular imports. `meals.js` and `workouts.js` re-export the constants, so existing imports keep working.
- **Step shape is `{ emoji, word }`** rather than parallel arrays, so a step can't get out of sync.
- **Rating aria-labels are the word alone** ("Hard"). They used to be "4, Hard"; VoiceOver already announces the position in the radio group.
- **"Feeling" is the facts label for both meals and workouts.** Workouts reuse the "How did you feel?" prompt.
- **Home's "View full diary" link is removed.** Diet and Workouts are one tap away in the tab bar, and a single link can't point at both.
- **The Workouts tab doesn't show the "WORKOUT" type label** (`showKind: false`), since every row is a workout. Workouts in a mixed list would still show it, but no mixed list exists now.
- **Open rows survive re-renders while Home is showing.** Editing a row through Edit and saving leaves it open; leaving Home closes them all. Nothing is persisted.
- **Expanded rows show the whole title** (wrapped). The time and dot stay on the first line.
- **The photo in an expanded row is the stored 360px thumbnail,** shown at `--timeline-photo` (9rem), square-cropped.
- **The bottom clearance was already enough by maths,** but it's now a named token (`--scroll-end-clearance`). Measured at 375px at maximum scroll, the last Diet card ends 16px above the FAB's top edge, and the FAB sits above the tab bar.
- **The FAB menu `<ul>` is empty in `index.html`;** `initFab` fills it from `MENU_ITEMS`.
- **No dumbbell icon existed in the repo** (the brief called it "the existing dumbbell"). I drew one in the same 24×24 stroke style; the fork and knife is new too.
- **Fast facts include the result** ("Goal reached" / "Ended early") as well as protocol, start and end.
- **Legacy meals (note only, no title):** the expanded row shows no details, because the first line is already the title. That's unchanged from the cards.

## Gotchas

- **Dev service-worker staleness:** the worker registers on the first load and caches the shell under the current version name. CSS or JS edited afterwards is served stale until you unregister the worker and delete the caches, or bump the version. It caught me once this session.
- **iOS momentum scrolling:** while the page is still flinging, the first tap on a tab can be used up stopping the scroll. A second tap then scrolls to the top. That's WebKit behaviour, not something the app can override.
- **`😮‍💨` (Full) is a ZWJ sequence;** iOS 14.5 and later draw it as one glyph. Older systems (and some desktop fonts) show two glyphs. Every other emoji is single-codepoint.
- **Reduced motion wasn't emulated here** (the in-app browser can't set it). The code reads the `(prefers-reduced-motion: reduce)` media query when the tab is tapped.

## Tests run (in-app browser, 390 and 375px, dark and light)

- **Tabs:** all four show with the right titles. `#diary` became `#diet` with no extra history entry, including on a cold offline load. No horizontal overflow in any view in either theme; each tab is 94×56px at 375.
- **Scroll:**
  - Re-tapping Workouts at y=712 scrolled smoothly to 0 with the hash unchanged.
  - Switching from Workouts at y=1200 to Diet started at 0.
  - The Home backup reminder still lands on Settings › Backup and focuses Back up.
- **FAB:** visible on Home, Diet and Workouts, hidden on Settings. The menu items and the Start/End fast label are correct.
- **Home rows:**
  - Collapsed and expanded for a photo meal, a text meal (two-line details), a workout (duration, effort, details) and a fast (protocol, started, ended, result).
  - The emoji column lines up with feelings present and absent.
  - aria-labels read "07:03, Porridge…, Breakfast, Satisfied".
  - Enter and Space toggle a focused row.
- **Blob URLs:**
  - Expand → 1 live URL; collapse → 0; two open rows → 2.
  - A re-render keeps 2, recreated for the open rows. Leaving Home → 0 from Home; back → none open.
- **Edit:** expanded "Apple" → Edit → renamed to "Green apple" → Save. The row updated and stayed open. Workout → Edit → Delete (confirm) removed the row.
- **Diet and Workouts:**
  - Diet showed only meals and fasts; Workouts showed only workouts, with no type badge.
  - Load more stepped through the windows and skipped the 9-day gap (13 → 20 → 34 days), and it hid at the end.
  - The chips read "😊 Satisfied" and "20 min", "😤 Hard".
  - Empty states were checked on both.
- **Rating:**
  - Both scales show the emoji steps (62px wide at 375); the ends are "Hungry"/"Bloated" and "Very easy"/"Very hard".
  - Set → "😮‍💨 Full"; tapping it again → "Optional".
  - A meal and a workout were saved with ratings, and the emoji appeared in their Home rows.
- **Sheets:** meal add and edit, workout add and delete, fast start then end from the FAB. The fast appears as "Fasted 0m" in Today, and "Eating window opens tomorrow at 02:45" uses the 24-hour format.
- **Backup round trip:**
  - 39 meals, 19 workouts and 1 fast → cleared → restored. The workout records were identical, the photo blob and feeling survived, and the open Workouts tab refreshed.
  - Restoring again added nothing.
- **Offline:** with the server stopped (confirmed down), a reload ran from cache at `2026.12.05-3` and the Diet list rendered.
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were all cleared.

## Not testable here (iPhone)

- Scroll to top in the installed standalone app.
- Emoji rendering, including 😮‍💨.
- VoiceOver on the rows and the rating.
- The real Reduce Motion setting.
- Safe-area clearance above the home indicator.

## Next steps

Unchanged from handoff 07: v2 weight entry with the 7-day rolling average, and a style pass.

## iPhone test list

1. Settings → Check for updates → "Update ready, tap to reload" → version `2026.12.05-3`. The tab bar shows Home, Diet, Workouts and Settings with the new icons.
2. Home: each entry is one line, with the time as "09:03", the title cut off with "…" if long, and the emoji on the right lined up down the list (blank where there's no feeling).
3. Tap a meal with a photo: it opens to show the slot, "Feeling 😊 Satisfied", the details and the photo, plus Edit. Tap the row again to close it. Open two rows at once.
4. Open a workout row (duration, feeling, details) and a fast row (protocol, started, ended, result).
5. Tap Edit in an open row, change something and Save: the row updates and stays open.
6. Diet: meals and fasts only, newest day first, with "Load more" at the bottom if you have more than 14 days. Workouts: only workouts.
7. Scroll Diet down, tap Diet again: it glides to the top. Scroll down, tap Workouts: it opens at the top. Try the same with Reduce Motion on (Settings › Accessibility › Motion): it jumps instead of gliding.
8. Scroll each of Home, Diet and Workouts to the very bottom: the last item sits fully above the + button.
9. + is on Home, Diet and Workouts, but not on Settings. Its menu is the same everywhere.
10. Log a meal: the "How did you feel?" steps show emoji (🤤 🙂 😊 😮‍💨 😖); picking one shows "😮‍💨 Full" under it, and tapping it again clears it. Same for a workout (😌 🙂 😅 😤 🥵).
11. With VoiceOver: a Home row reads its time, title, type and the feeling word; the rating steps read their words.
12. If you have an old `#diary` bookmark or Home Screen state, it opens Diet.
13. Backup, then Restore the same file: "0 new", nothing changes.
