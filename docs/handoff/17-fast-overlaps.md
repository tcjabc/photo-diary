# Handoff 17: Block overlapping fasts

App version: `2026.12.06-2`. Commit: "Block overlapping fasts" (not pushed). This is gap 1 of the gap trace; gap 5 (ring contrast) shipped in handoff 16. The others (review nudge, water day start, CSV export) are untouched.

There's no IndexedDB version change, no backup format change (formatVersion 1), and no settings change.

## What shipped

- **Rule** (`js/fasts.js`): `findOverlap(candidate, fasts, ignoreId = null, now = Date.now())`. It's pure and sits next to `getMealWindowFlag`.
  - Intervals are half-open `[startedAt, endedAt)`, and an active fast runs to `now`. Two fasts overlap when `a.start < b.end && b.start < a.end`, so a fast that starts exactly when another ends is allowed.
  - It returns the conflicting fast that started first, or null.
  - `overlapMessage(fast, now)` gives "Overlaps your fast Fri 20:00 – Sat 12:00." or "Overlaps your running fast from Sat 10:00.".
- **Error:** `FastOverlapError extends FastError` with `code: 'fast-overlap'` (`FAST_OVERLAP`) and `fast` (the conflict). Its message is `overlapMessage(fast)`.
- **Writes**, each checked inside its existing readwrite transaction:

  | Function | Change |
  |---|---|
  | `startFast` | Reads the store with `getAll` (was a cursor). Existing active fast → the old "already running" error. Overlap → `FastOverlapError`. |
  | `modify` (used by `endFast` and `editFast`) | Reads every fast with `getAll` and passes `change(record, others)`. A change may return a message or a `FastError`. |
  | `endFast` | Checks `{ startedAt, endedAt }` against the others. |
  | `editFast` | Checks the new times (active or ended) against the others. |
  | `importFasts` | Takes records in `startedAt` order. Skips, in this order: ids already on the device (`skipped`), a second active fast (`skippedActive`), overlaps with the device or earlier records of the import (`skippedOverlap`). Resolves with all four counts. |

  On refusal, nothing is written and no change event fires.
- **Sheet** (`js/fast-sheet.js`):
  - `loadFasts()` reads every fast when the sheet opens and again on `fasts-changed` while it's open, and refreshes the sheet's own record from the same read.
  - `current()` adds the overlap check after the existing checks, with `ignoreId` = the record being edited. The message shows and Save is disabled.
  - Opening a fast that already overlaps another shows the message as soon as the fasts load.
  - If the transaction still refuses (another window), the sheet stays open with the same message, and the reload makes the live check agree.
  - Delete and Discard have no check.
- **Restore** (`planFasts` in `js/restore.js`):
  - It runs after the shape checks and the existing-id skip.
  - The backup's active fast is decided first (skipped if one runs here, ended at `exportedAtMs` if stale, otherwise running). Then every candidate goes through `findOverlap` in `startedAt` order, against this device's fasts plus the backup fasts already accepted.
  - The 48 h line and the "will continue" line only show when the active fast survives that check.
  - **Summary line:** "N fasts overlap fasts on this device and won't be imported." (singular "1 fast overlaps a fast on this device and won't be imported.").
  - **Result line** after Import: "N fasts overlap fasts on this device and weren't imported.", where N = the plan's count plus anything `importFasts` skipped in its transaction.
  - Skipped overlaps count as "not imported" in the totals and never make the backup incomplete.
- **Time** (`js/time.js`): `formatShortDayTime(ms, now)` gives "Thu 20:00" within 6 days, else "Thu 20 Nov 20:00".

## Decisions

These were made in the brief:

- Half-open intervals, with active fasts running to now.
- Block in all four write paths, in the transaction.
- The sheet checks live.
- Existing overlaps are left alone. An edit is saved only if it clears the overlap. Delete and Discard always work.
- Restore skips overlaps (the earlier backup fast wins) and reports one line. Nothing else changes (phases, flags, review figures, rows, backups).

Choices I made:

- **The message ends with a full stop**, like every other sheet error ("The end must be after the start.").
- **Dates in the message:** the start and end both get a weekday within 6 days and a short date further back ("Mon 16 Nov 15:00 – Tue 17 Nov 15:00"). A fast that starts and ends on the same day shows the end time alone ("Sun 05:00 – 11:00").
- **With several conflicts, the earliest-starting one is named.** That keeps the message stable whatever order the store returns.
- **A running fast that started exactly now** has an empty interval and overlaps nothing. `startFast` still refuses it while another fast runs, because the active check comes first.
- **The restore line counts backup-vs-backup overlaps too.** The wording says "on this device" because the brief gives one line. A backup fast that overlaps an earlier backup fast is counted in it.
- **The result line has its own count.** The brief says the import's in-transaction skips are counted "in the same line", but the summary is shown before the import, so a separate line after Import carries plan + transaction skips.
- **`planFasts` now reads the local fasts with `listAllFasts()`** instead of `getActiveFast()` (it needs them all). The active check is unchanged.
- **`importFasts` checks for existing ids itself** before the overlap check. Otherwise an existing id (the same fast) would count as an overlap with itself. The ConstraintError handler stays as a backstop.

## Gotchas

- **An active fast that overlaps an older fast (legacy data) can't be ended as it is.** End shows the overlap. Fix the start (Edit) or the other fast, or Discard. Only data from before this rule, or written outside the app, can get there.
- **A pure protocol edit on an already-overlapping fast is refused too.** Any save must clear the overlap.
- **The overlap read is a `getAll` of the fasts store per write.** It's one small record per fast, which is fine for years of daily fasts.
- **The sheet's list lives as long as the sheet.** A change in another window shows on the next `fasts-changed` there, or when the transaction refuses.
- **Dev service-worker staleness** again: unregister the worker and clear the caches after JS edits, or old modules are served.

## Tests run

- **Throwaway node script** over `findOverlap` and `overlapMessage`: 22 checks, all passing. It wasn't committed.
  - adjacent before, after and filling a gap;
  - contained, containing, identical;
  - partial overlap at either side;
  - spanning two fasts (the earliest is named);
  - an active candidate after, inside and before an ended fast;
  - an ended fast before, into and after an active one;
  - `ignoreId` on own times and moved into a neighbour;
  - active vs active, both orders;
  - an active fast started exactly now;
  - no fasts; a bad candidate;
  - message wording for a recent fast, a same-day fast, a running fast and one 20 days ago.
- **In-app browser** (Chromium, service worker and caches cleared). Seeded E1 Thu 00:02 – Fri 16:02 and E2 Sat 00:02 – 16:02 (whole minutes).
  - **Start:**
    - A sheet start inside E2 showed "Overlaps your fast Sat 00:02 – 16:02." with Save disabled.
    - A start at exactly E2's end showed no error and saved.
    - `startFast` inside E2 was refused with `code` 'fast-overlap' and conflict E2; the count stayed 2.
  - **Edit active:**
    - Moving the start into E2 showed the message with Save disabled.
    - `editFast` was refused and the start was unchanged.
  - **End:**
    - **Another window:** an end sheet opened with no conflict, then the record was silently changed to overlap. Save was refused by the transaction; the sheet stayed open with "Overlaps your fast Sat 16:02 – Sun 12:03.", Save disabled, the fast still running. (The first run showed the message flash and clear, because the reload checked against the sheet's old copy of the record; refreshing the record in `loadFasts` fixed it.)
    - **Legacy overlap:** a fresh end sheet on a fast that already overlapped showed the message at once with Save disabled, and `endFast` was refused.
    - **Fixing it:** moving the start to E2's end cleared the error and saved; ending then worked.
    - **Discard:** an overlapping running fast was discarded.
  - **Edit ended:**
    - E1's end inside E2, and E1 stretched over E2, were both blocked.
    - E1's end exactly at E2's start was allowed and saved.
    - `editFast` into E2 was refused and E1 was unchanged.
  - **Legacy overlapping fasts** (L1, L2, L3 written directly):
    - Opening L2 showed the message at once. Moving its start to L1's end cleared it and saved.
    - L3 (still overlapping L1) was deleted through the sheet.
  - **Restore,** with a zip built by hand: B1 overlapping local E2; B2, plus B3 overlapping B2; a stale active B4 (started 71 h ago, export 50 h ago, so it overlaps E1 once ended); B5 and B6 clean; plus a workout.
    - The summary read "6 fasts, 1 workout, 4 new, 3 already on this device or not imported. 3 fasts overlap fasts on this device and won't be imported." There was no 48 h line, because B4 was skipped.
    - Before tapping Import, a local fast overlapping B6 was written silently.
    - The result: "2 fasts imported, 4 skipped. 1 workout imported, 0 skipped. 4 fasts overlap fasts on this device and weren't imported." B2 and B5 were added, B6 was skipped in the transaction, and the workout was imported.
    - **Extra plans:**
      - A stale active fast with no overlap was imported ended, with its 48 h line.
      - A running backup fast overlapping the local one gave "1 fast overlaps a fast on this device and won't be imported."
      - A running one starting after every local fast gave "will continue on this device".
  - **Console:** no errors. Home rendered.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared.

## Not testable here (iPhone)

- The live message while the iOS date-time wheel spins. The sheet listens to `input` and `change`; iOS may only fire `change`, so the message may appear when the wheel closes.
- The keyboard and the error line sharing the sheet's space.

## iPhone test list

1. Update to `2026.12.06-2`.
2. **Backdated start over the last fast:** with an ended fast from last night, tap Start fast and set the start before that fast's end. The sheet says "Overlaps your fast … – …." and Start is disabled. Set it to exactly that end time: the message goes and Start works.
3. **Edit an ended fast across a neighbour:** open an older fast and move its end past the next fast's start. The message names the neighbour and Save is disabled. Set the end exactly to the neighbour's start: Save works.
4. **Edit the running fast:** move its start back over the previous fast. The message reads "Overlaps your fast …" and Save is disabled.
5. **End backdated:** End fast with an end time is accepted as before (a running fast can't overlap a later one).
6. **Delete** any fast: still works.
7. **Restore skip line:** restore a backup that has a fast overlapping one you logged on this phone (for example a backup from another phone). The summary has "… overlap(s) … won't be imported", and after Import "… weren't imported". Everything else imports. Restoring the same file again changes nothing.
