# Handoff 07: Workout log

App version: `2026.12.05-2`. Commit: "Add workout log" (not pushed when this was written). Builds on handoff 06 (fasting timer), which is live.

## What shipped

- **Workout sheet** (`js/workout-sheet.js`, `<dialog id="workout-sheet">`), for adding and editing, built on `js/sheet.js`. Fields, in order:
  - **"What did you do?"** (required, e.g. "Kettlebell swings"). Save stays disabled until it has text other than spaces. Return closes the keyboard.
  - **Time:** defaults to now and can be backdated, never set in the future.
  - **"Duration (minutes)"** (optional): blank is fine. Decimals round to the nearest minute, with the hint "Saved as 13 min.". Values below 1 minute or above 1440 are refused with a message.
  - **"How did you feel?"** (optional): the shared rating with `EFFORT_LABELS`. "Very easy" and "Very hard" sit under the ends of the scale, and tapping the selected step clears it.
  - **Details** (optional).
  - Edit mode adds Delete, with a confirm. Backdrop, Escape and Cancel close it like the other sheets. Every field is mirrored to a sessionStorage draft, so the sheet reopens as it was if iOS reloads the app.
- **FAB:** "Log workout" is enabled and opens the sheet.
- **Home timeline and Diary:** workouts appear among meals and fasts, ordered by `takenAt`. A workout card shows the title, a "WORKOUT" type label (the shared `.badge` style), a duration chip ("45 min"), an effort chip ("Hard") and one line of details. Diary adds the time. On Home the dot is hollow, so workouts differ by text and shape, not only colour. Tapping a card opens the edit sheet.
- **Backup/restore:** workouts round-trip in formatVersion 1 (the store was already in the backup). Invalid workout records are skipped, and the summary says how many. Any import that adds something refreshes every view. The Settings counts and the backup reminder also refresh on `workouts-changed`.

## Files

| File | Change |
|---|---|
| `js/workouts.js` (new) | `EFFORT_LABELS`, `WORKOUTS_CHANGED` and `notifyWorkoutsChanged`, `isValidWorkoutRecord`, `describeWorkout`, `formatMinutes`, get/save/delete, `listWorkoutsInRange`, `latestWorkoutBefore`. |
| `js/workout-sheet.js` (new) | The sheet: `openNewWorkout`, `openWorkoutForEdit`, `initWorkoutSheet`. |
| `js/entry-text.js` | `entryText` takes `kind` (type label) and `chips` (array; `chip` still works). New `entryLabel(entry, { meta, time })` builds card aria-labels. |
| `js/entries.js` | Workout source. Entries now carry `kind` and `chips` (meals and fasts moved from `chip` to `chips`). |
| `js/home.js`, `js/diary.js` | Use `entryLabel`; Diary passes the whole entry to `entryText`. |
| `js/fab.js`, `js/app.js`, `index.html` | FAB action, init, sheet markup. |
| `js/restore.js` | Workout validation and summary note; `workouts-changed` after an import. |
| `js/backup-ui.js`, `js/backup-reminder.js` | Listen to `workouts-changed`. |
| `js/db.js` | Comment: the workouts shape. |
| `css/app.css`, `css/tokens.css` | Hollow workout dot, `.entry-kind`; comment only in tokens. |
| `sw.js`, `js/version.js` | 2 new shell files; version `2026.12.05-2`. |

## Decisions

- **Record:** `{ id, takenAt, title, durationMin?, effort?, note? }`. This replaces the first sketch's `{ date, name }`, which was never written by any version. The sheet still drops `date` and `name` if a record ever has them.
- **No DB version bump.** The store's only index is the old, unused `date`. Range reads and Diary paging use `getAll` + filter, as fasts do. That's fine for thousands of records; add a `takenAt` index (DB version 2) if it's ever needed.
- **Duration:** whole minutes, 1-1440 (1440 is a sanity cap I chose). Decimals round to the nearest minute (12.5 → 13), and the sheet says so; 0.4 rounds to 0 and is refused. iOS's numeric keypad has no decimal point anyway; this covers pasted values and desktop.
- **Save rule:** Save needs a title, and it's also disabled while a field shows an error (future time, bad duration), the same as the fast sheet.
- **Time:** an untouched time field keeps the exact timestamp from when the sheet opened, the same rule the meal sheet uses (`timeFromInput`).
- **Effort chip** shows the label alone ("Hard"), like the meal feeling chip.
- **Restore validation** (`isValidWorkoutRecord`), applied only to workouts:
  - `id` is a non-empty string, `takenAt` is a number, and `title` is a non-empty string;
  - `durationMin` is absent or a positive integer, `effort` is absent or an integer 1-5, and `note` is absent or a string.
  - Anything else is skipped and counted in the summary ("8 workouts are missing a title or time, or have invalid values, and won't be imported."). A malformed record in another store still rejects the backup as damaged (unchanged).
- **The type label is only on workouts.** Meals are the default type, and fasts are already distinct by their title ("Fasted …") and green dot.

## Gotchas

- **The same dev service-worker staleness as before:** unregister it and delete the caches after editing.
- **Calling `readBackup` + `importBackup` directly** from the console is a quick way to test refreshes while Home or Diary is showing (the restore UI lives on Settings).

## Tests run (in-app browser, 390px and 375px)

- **Sheet:**
  - Save is disabled when empty and with spaces only; a title enables it.
  - Duration: blank is OK; 0, -5 and 0.4 are refused; 2000 is refused (max 1440); 12.5 is saved as 13 with the hint; 45 is OK.
  - A future time is refused.
  - Saving with only a title stored `{ takenAt, title }` and no other fields.
  - Everything filled and backdated 26 h: effort set to Hard, tapped again to clear ("Optional"), set to Very hard; end labels "Very easy" / "Very hard"; the note kept both lines.
- **Edit:** the fields pre-filled correctly. After changing the title, duration and effort, then reloading, the sheet reopened in edit mode with all the edited values. Save kept the exact original `takenAt`.
- **Delete:** cancelling the confirm kept the record and the sheet; confirming removed it from Diary.
- **Timeline and Diary order** (yesterday: meal 08:00, workout 12:30, fast ended 13:00, photo meal 19:00, workout 19:01): correct on Home and in Diary. Long titles clamp to 2 lines. No overflow at 375px.
- **Diary paging** with 30 workouts and meals over 40 days (a 9-day gap): 14 days first → 8 Nov → 26 Oct, and then no more "Load more".
- **FAB:** Log meal, Log workout and Start fast are all enabled; Log workout opens "New workout".
- **Backup:** 12 meals, 1 fast and 32 workouts → cleared → restored. The workout records were identical, and the counts and summary included workouts. Restoring again: "0 new, 45 already on this device…", and everything was skipped.
- **Invalid records:** no title, blank title, duration 0, duration 1.5, effort 6, numeric note, string time and numeric id. All 8 were skipped with the note, and the valid one was imported. The singular wording was checked too.
- **Refresh:** a workouts-only import fired all three change events. With Home showing, the imported workout appeared in Today; with Diary showing, it appeared there.
- **Regression:** a meal was added with a feeling (its aria-label is unchanged, with no type label), edited and deleted. A fast was started from the card and ended from the FAB ("End fast"), and it appeared in Today.
- **Offline:** with the server stopped (confirmed down), a reload ran from cache (`2026.12.05-2`); Home showed the workouts and the sheet opened.
- **Cleanup:** the database, localStorage, sessionStorage, caches and the service worker were all cleared.

## Not testable here (iPhone)

The iOS number keypad for duration (`inputmode="numeric"`), the iOS datetime picker, draft restore after a real iOS reload, and VoiceOver reading the cards.

## Next steps

v1 is feature-complete. v2 starts with weight entry and the 7-day rolling average (the `weighIns` store already exists and is backed up). A style pass is also due now that the features work.

## iPhone test list

1. Settings → Check for updates → "Update ready, tap to reload" → version `2026.12.05-2`.
2. + → Log workout: Save is greyed out. Type "Push-ups" → Save. It shows in Today with a "WORKOUT" label and a hollow dot.
3. + → Log workout with everything filled: a title, the time set back to yesterday evening, duration 45, "How did you feel?" → 4 (Hard), and two lines of details. It shows under Yesterday at that time, with "45 min" and "Hard" chips and the first line of details.
4. In the duration field: the keypad is numeric; 0 shows an error and disables Save; clearing it is fine.
5. Try setting the time to later today: the error shows and Save is disabled.
6. Tap Hard again: the rating clears to "Optional".
7. Open a workout, change the title, then switch to another app and back (or let iOS reload the app): the sheet is still open with your change. Save.
8. Delete a workout (confirm): it disappears from Home and Diary.
9. Diary: workouts, meals and fasts are mixed in time order, and workout rows are easy to tell from meals.
10. Back up, then Restore the same file: "0 new … already on this device", nothing changes.
11. The meal sheet and the fast still work as before (log a meal; start and end a fast).
12. Airplane mode: log a workout, close and reopen the app; it's still there.
