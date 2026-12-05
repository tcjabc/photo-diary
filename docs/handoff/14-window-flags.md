# Handoff 14: Eating window flags on meals

App version: `2026.12.05-9`. Commit: "Flag meals outside the eating window" (not pushed). The plan is in `docs/plan-window-flags.md`.

There's no IndexedDB change and nothing new is stored: flags are derived each time a meal is shown.

## What shipped

- **Rule:** `getMealWindowFlag(meal, fasts, settings)` in `js/fasts.js`, a pure function next to `getFastPhase`. It returns `{ flag, fast, windowStart, windowEnd }` or null.
  - **`during-fast`:** a fast contains the meal's `takenAt` (`startedAt <= takenAt < endedAt`, or the active fast from its start).
  - **`in-window`:** no fast contains it, and it falls before the window end of the most recent fast that ended at or before it. The window is 24 h minus the target, as on the Fast widget.
  - **`after-window`:** at or after that window's end, and before any later fast starts.
  - **null:**
    - the setting is off;
    - the meal is drink-only (`isFlaggableMeal`);
    - there's no fast context: before the first fast, a last target of 24 h or more, or more than 24 h after the window closed.
  - The stored `meal.fastId` is ignored.
- **Display** (`js/window-flags.js`):
  - **Chips:** "During fast" (fast tint, hourglass glyph) and "After window" (neutral muted text, clock glyph). Meals inside their window get nothing.
  - **Home timeline:** collapsed rows show the glyph alone after the title; the row's aria-label says the words. Open rows show the chip next to the slot label.
  - **Diet cards:** the chip sits in the meta row, and the card's aria-label includes the words.
  - **Meal sheet:** a line under Time follows the time field as you type:
    - "During a 16:8 fast that started Fri 20:00"
    - "After the eating window, which closed at 20:00"
    - "In the eating window, open until 20:00"

    It also follows the title and photo, so a drink-only meal has no line.
  - **Meals widget:** "2 of 4 in window" for today's meals that have fast context.
- **Setting:** "Show eating window flags" (`showWindowFlags`, default on). It's a switch in Settings › Fasting with a hint.
  - Off hides every chip, marker, sheet line and the widget count. No meal or fast changes.
  - It's in the backup settings allowlist.
- **Refresh:**
  - The meal entry source also listens to `fasts-changed` and `window-flags-changed` (`alsoOn` in `js/entries.js`). Editing a fast's times or target, or deleting a fast, updates Home, Diet and the widget at once.
  - The open meal sheet reloads the fasts on `fasts-changed`.

## Files

| File | Change |
|---|---|
| `js/fasts.js` | `WINDOW_FLAG`, `isFlaggableMeal`, `getMealWindowFlag`, `listAllFasts`. |
| `js/window-flags.js` (new) | Labels, glyphs, chip, marker, sheet line, the setting and its switch. |
| `js/entries.js` | Meal entries carry `windowFlag`; the `alsoOn` events. |
| `js/entry-text.js`, `js/day-list.js`, `js/home.js` | Chip, marker, aria-labels. |
| `js/meal-sheet.js` | The window line under Time. |
| `js/dashboard.js` | "N of M in window". |
| `js/settings.js`, `js/backup.js`, `js/app.js` | Default, allowlist, init. |
| `index.html` | Window line, Settings switch row, widget line. |
| `css/tokens.css`, `css/app.css` | `--flag-*` and `--switch-*` tokens; chip, marker, line and switch styles. |
| `sw.js`, `js/version.js` | New shell file; `2026.12.05-9`. |

## Decisions I made

- **Flags stop 24 h after the window closes** (`CLOSED_FOR_MS`), the point where the Fast widget switches from "Window closed" to "Not fasting".
  - The brief says "up to the next fast start". Without a cap, a week off fasting would mark every meal of that week "After window", which nags.
  - In normal use the next fast starts well within that time, so nothing changes.
- **A meal exactly at the window end is "After window",** and one exactly at a fast's end is in the window. This matches `getFastPhase`, where `now === windowEnd` is already closed.
- **Overlapping fasts** (bad data): if any fast contains the meal it's "During fast"; otherwise the latest `endedAt` before it decides. With adjacent fasts, a meal at the shared moment belongs to the next fast.
- **Legacy note-only meals count as titled.** The lists show their note's first line as the title, so they're food. Meals with a drink and no title or photo are exempt, as are drink photo-only meals.
- **A drink on a titled meal doesn't exempt it** ("Toast" plus "Coffee" is still flagged).
- **"In window" gets no chip,** only the sheet line. A chip on every normal meal would be noise.
- **The widget count only includes meals with fast context.** It shows "2 of 4 in window" and is hidden when none have context or the flags are off. A drink-only meal doesn't count.
- **The sheet line names the protocol and the start** ("During a 16:8 fast that started Fri 20:00"), with the weekday only when the time is on another day. It updates on `input`, so it follows the picker live.
- **Glyphs:** an hourglass (the Fast widget's) and a clock. The meaning never relies on colour: the chips have words, the marker sits in a row whose aria-label has the words, and the colours only repeat it.
- **A real switch** (`role="switch"`, with "On"/"Off" text) instead of the theme row's value button, because it's a plain on/off setting. The hint says off only hides the marks.
- **`showWindowFlags` is in the backup allowlist.** It's a preference, not a secret, and restore ignores settings anyway.
- **Fasts are read with one `getAll`** per list render. Each record is small; 400 fasts cost about 0.005 ms per meal.

## Gotchas

- **Workouts don't listen to the flag events**, because they show no meals. A future source showing meals must add the `alsoOn` events, or it won't follow fast edits.
- **Deleting a fast** falls back to the previous fast's window, like the widget. A mistaken delete can turn "During fast" into "After window" or into no flag.
- **The sheet line uses the fasts loaded when the sheet opened**, refreshed on `fasts-changed`. A fast edited in another tab only shows after the next change event.
- **Dev service-worker staleness:** unregister the worker and delete the caches after edits.

## Tests run

- **Throwaway node script** (40 checks, all passing in Europe/Berlin, America/New_York and Australia/Sydney):
  - boundaries: exactly at start, 1 ms before the end, exactly at the end, 1 ms before and at the window end, 1 ms before and at the 24 h limit;
  - the next fast starting; an active fast; an early-ended fast; custom 22 h, 24 h and 30 h; 16h 30m;
  - the newest ended fast winning; no fasts; before the first fast; overlapping and adjacent fasts;
  - drink-only, drink photo-only, photo-only, title plus drink, legacy note, legacy note with drink, blank title;
  - setting on and off; invalid input; `fastId` ignored;
  - DST spring and autumn (real 8 h windows).
- **In-app browser** (390 dark, 375 light):
  - **Seed:** a 16:8 fast from yesterday 20:00 to today 12:00, with meals at 09:00, 12:00, 19:59, 20:00, a black coffee at 20:30, yesterday 18:00 (before any fast) and yesterday 21:00.
    - They read During fast / none / none / After window / none (drink-only) / none (no context) / During fast.
    - The widget showed "2 of 4 in window".
  - **Home:** collapsed rows showed the hourglass and clock markers with the words in the aria-label. Open rows showed "BREAKFAST · During fast" and "DINNER · After window".
  - **Diet:** chips on the same three cards, and the words in the aria-labels.
  - **Sheet:** Late toast opened with "After the eating window, which closed at 20:00".
    - Typing 15:00 showed "In the eating window, open until 20:00"; 10:00 and 11:59 showed "During a 16:8 fast that started Fri 20:00"; 12:00 showed "in window".
    - Clearing the title hid the line.
    - Saving at 10:00 moved the Diet chip to "During fast". The stored meal had no new fields.
  - **Fast edits:**
    - Ending the fast at 09:30 turned 19:59 Apple into "After window".
    - A 20 h target (4 h window) kept that.
    - Deleting the fast removed every chip and hid the widget line.
    - Restoring it brought back "2 of 4".
  - **Setting:** the switch (84×44) toggled to Off. Home markers, Diet chips, the sheet line and the widget line were all hidden, and the stored value was false. Back On, the 3 chips returned.
  - **Running fast:** a new meal during it showed "During a 16:8 fast that started 20:30" in the sheet and "During fast" on its Home row.
  - **Backup:** `showWindowFlags` is in the settings block. A same-file restore skipped everything. Deleting all meals and fasts and restoring brought the chips back.
  - **Layout:** no overflow at 375; light and dark checked. Workouts show no chips.
  - **Offline:** `js/window-flags.js` was in cache `photo-diary-2026.12.05-9`. With the server stopped, a reload showed the markers and the widget line.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the viewport was reset.

## Not testable here (iPhone)

- The sheet line following the iOS date-time wheel while it spins (it listens to `input`; iOS may only fire `change`).
- VoiceOver reading the row and card labels with the flag words, and the switch's on/off state.
- How the glyphs render at small sizes on a Retina screen.

## iPhone test list

1. Update to `2026.12.05-9`.
2. Start a fast, log a meal with a title: the sheet says "During a … fast that started …", and the Home row shows the hourglass. Open the row: "During fast" chip.
3. End the fast. Log a meal: the sheet says "In the eating window, open until …", and no chip shows.
4. Edit that meal's time to after the window end: the line changes while you change the time, and the saved row shows the clock and "After window".
5. Log a drink-only meal (Custom drink "Black coffee", no title) during a fast: no line, no chip.
6. Check the Meals widget: "N of M in window".
7. Edit the fast's end time: the chips move. Delete a test fast and check they update.
8. Settings › Fasting › Show eating window flags → Off: all flags and the widget line disappear. Turn it back on.
9. With VoiceOver, swipe through the timeline: flagged rows read "During fast" or "After window".
