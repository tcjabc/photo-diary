# Plan: flag meals outside the eating window

Nothing is stored and the IndexedDB version doesn't change: flags are derived at render time from the fast records. The stored `meal.fastId` is ignored.

## Rule (`getMealWindowFlag(meal, fasts, settings)` in `js/fasts.js`, pure, next to `getFastPhase`)

- **No result** (`null`) when:
  - the flags are switched off (`settings.showWindowFlags === false`);
  - the meal has no title and no photo (a drink-only meal; a legacy note-only meal counts as titled);
  - there's no fast context: no fast contains the meal and none ended before it, the last fast's target is 24 h or more (no window), or the meal is more than 24 h after that window closed (the widget's "Not fasting", `CLOSED_FOR_MS`).
- **`during-fast`:** a fast contains `takenAt` (`startedAt <= takenAt < endedAt`, or the active fast from its start). Overlapping fasts count if any contains it.
- **`in-window`:** the most recent fast with `endedAt <= takenAt` opened a window (24 h minus its target) and `takenAt < windowEnd`.
- **`after-window`:** `takenAt >= windowEnd`, with no later fast containing it.
- **Result:** `{ flag, fast, windowStart, windowEnd }`. Epoch maths, like `getFastPhase`, so DST days are exact.
- A throwaway node script checks the boundaries, an early end, an active fast, a custom protocol, no fasts, overlapping and adjacent fasts, and DST.

## Display (`js/window-flags.js`: labels, glyphs, chip, marker, sheet line, the setting)

- **Chips:**
  - "During fast" uses `--fast-soft` / `--fast-text` and an hourglass glyph.
  - "After window" is neutral (`--text-muted` on a border chip) with a clock glyph.
  - "In window" never shows a chip.
- **Home timeline:**
  - Collapsed: a small glyph after the title (aria-hidden; the row's aria-label says the words).
  - Expanded: the chip next to the slot label.
- **Diet cards:** the chip in the meta row. `entryLabel` adds the words.
- **Meal sheet:** a line under Time ("During a fast that started Tue 20:10", "After the eating window, which closed at 18:00", "In the eating window, until 18:00"). It updates on time, title and photo changes, from fasts loaded when the sheet opens.
- **Setting:** `showWindowFlags` (default true), a switch row "Show eating window flags" in Settings › Fasting.
  - Toggling it fires `window-flags-changed`, so Home, Diet, the widget and an open sheet refresh.
  - It goes in the backup settings allowlist (a preference, not a secret; restore ignores settings anyway).
- **Meals widget:** "2 of 3 in window" for today's meals that have fast context, when the flags are on.
- **Refresh:** the meal entry source also refreshes on `fasts-changed` and `window-flags-changed` (`alsoOn` in `js/entries.js`), so editing or deleting a fast moves the flags.

## Housekeeping

- Add `js/window-flags.js` to `APP_SHELL`, bump the version, use tokens only (`--flag-glyph-size`), and keep targets at 44px or more.
- Docs: CLAUDE.md, ROADMAP.md and handoff 14.
