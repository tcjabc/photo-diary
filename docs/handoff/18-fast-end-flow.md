# Handoff 18: Ending a forgotten fast

App version: `2026.12.06-3`. Commit: "End a forgotten fast at its goal time" (not pushed). This builds on handoff 17 (overlapping fasts are blocked). It's no conflict dialog: it just makes the right end time one tap away.

There's no IndexedDB, backup, restore or settings change. Phases, flags, the review, the FAB, the Fast widget and Home are untouched.

## Why

Only one fast can run. A fast forgotten for hours and ended with the default "now" gets stretched to now. A new fast started at its real earlier time is then refused as an overlap. Ending at the goal time, or ending and starting straight away, avoids that.

## What shipped (`js/fast-sheet.js`, `index.html`, `css/app.css`)

- **End-time chips** (end mode only), under the End time field:
  - "Now" and "End at goal time (07:22)". The pair shows only when the running fast's goal time (`startedAt + protocolMinutes * 60000`) is **30 minutes or more** in the past (`GOAL_CHIP_AFTER_MS`). Otherwise the whole pair is hidden and the sheet looks as before.
  - The label is "HH:MM" when the goal is today, else `formatShortDayTime` ("Sat 22:22", or "Sat 21 Nov 22:22" more than 6 days back). That's the same helper the overlap message uses.
  - **Now** is pressed by default and is today's behaviour: an untouched field means the moment of the tap.
  - **The goal chip** puts the goal time in the field, and the save uses the goal's **exact** ms (seconds included), so the fast is exactly its target and `completed` is true.
    - The live line shows the result ("16h 0m fast (16:8): goal reached.").
    - Choosing Now again restores the untouched field (the minute the sheet opened).
    - Editing the field by hand unpresses the goal chip. Typing back to the opening minute presses Now again.
  - Both are `<button class="chip-button" aria-pressed>` in a `role="group"` named "Quick end time". The text is the accessible name, they're 44px tall, and they reuse the existing chip tokens. No new colours and no transitions.
- **"End fast, then start a new one"**: a full-width secondary button under Cancel / End fast (end mode only, new `.sheet-secondary` style).
  - It runs the same save as End fast: the chosen time, all validation, the transaction re-check.
  - Only after the end is saved does it close the sheet, which clears the end draft at once (`js/sheet.js`), and call `openFastAction()`. The same dialog opens as Start fast with "now" untouched and the default protocol.
  - If the end is refused, the sheet stays with its error and nothing opens. It's disabled whenever End fast is.
  - Cancelling the start sheet keeps the end.
  - A start before the just-ended fast's end shows the existing overlap message (unchanged).
- **Draft:** the end draft also stores `endChoice`. After an iOS reload the goal chip is pressed again only while the field still shows the goal time.

## Decisions

These were made in the brief:

- The chip appears at 30 minutes or more past the goal.
- Now is the default.
- The goal ends at the exact goal time.
- One button for end then start, with that label.
- The overlap check is unchanged.
- No other changes.

Choices I made:

- **The whole pair is hidden when the goal chip is.** A lone "Now" chip would offer no choice, and this keeps the End sheet as it was for normal ends.
- **Tapping a chip that's already pressed does nothing.** It acts like a radio pair; "Now" is how you leave the goal time.
- **The live line keeps its existing wording** ("16h 0m fast (16:8): goal reached.") rather than "Fasted 16h 0m, goal reached". It states the same length and outcome, and the sheet's other modes use that wording.
- **The 30-minute rule is re-checked on every sheet update** (each input and each fasts reload), not only when the sheet opens. A sheet left open past the threshold shows the chip on its next update. The label's date part also follows the record if another window changes the start.
- **The secondary button goes through `openFastAction()`** (which re-reads the active fast) rather than opening start mode directly. If another window had started a fast meanwhile, the End sheet for that one would open instead of a second Start.

## Gotchas

- **The ended fast's end usually has seconds.** Both "now" and the goal time inherit seconds from the start. So a new start typed at the same minute (07:23 for an end at 07:23:02) counts as before the end and shows the overlap message. The next minute (07:24) works, and the default "now" start always works. That's the unchanged half-open rule from handoff 17.
- **The chip pair lives in the End time field,** which edit-ended mode also shows. `paintEndChoice` hides it outside end mode (the goal time is null there).
- **`save()` replaced the body of `onSubmit`.** The form's submit (Enter) and the secondary button share it; `thenStart` only acts in end mode.
- **Dev service-worker staleness:** unregister the worker and clear the caches after edits.

## Tests run (in-app browser, Chromium; cleared before and after)

- **Ending at the goal time:** an active 16:8 fast started 21 h (and 17 s) ago.
  - The End sheet showed "Now" (pressed) and "End at goal time (07:22)", matching the goal clock.
  - The goal chip set the field to 07:22, with "16h 0m fast (16:8): goal reached.". Now again set the field back to 12:22 and "21h 0m".
  - Goal again plus End fast: `endedAt` was exactly the goal ms, `completed` true, the sheet closed and the draft was cleared.
  - Home's row read "07:22 Fasted 16h 0m", and expanded "Protocol 16:8 · Started Sat 15:22 · Ended Sun 07:22 · Result Goal reached".
- **Date prefix:** a fast started 30 h ago showed "End at goal time (Sat 22:22)". Ending it with Now untouched ended it at the moment of the tap (`completed` true).
- **Thresholds:** 10 h elapsed and 16 h 20 m gave no chips; 16 h 29 m 59 s gave none; exactly 16 h 30 m showed them.
- **Hand edits:** typing another time unpressed both chips (live line "18h 59m …"). Typing back to the opening minute pressed Now. A future time gave "The end can't be in the future." with both End fast and the secondary button disabled.
- **End fast, then start a new one:**
  - **Refused (future time):** the disabled button did nothing; the fast stayed running and the sheet stayed in end mode.
  - **Refused in the transaction** (an overlapping fast written silently after opening): "Overlaps your fast …", still running, still the End sheet, no Start sheet.
  - **Success with the goal chip:** the end was saved at the goal (`completed` true). The same dialog reopened as "Start fast" with the start field at now, the protocol shown, no end field, no chips and no secondary button. The draft was now the start one.
  - **Start too early:** setting the start an hour before the ended fast's end gave "Overlaps your fast Sat 15:23 – Sun 07:23." with Start disabled.
  - **Same minute as the end:** a start at the end's minute was refused (seconds, see Gotchas); one minute later saved.
  - **Cancel:** closing the start sheet kept the end, left no active fast and no draft.
  - **Untouched now:** End fast, then start a new one, then Start with the field untouched started a new fast after the end.
- **Keyboard:** Tab reaches Now and the goal chip after the date field, and Space toggles them (`aria-pressed` follows).
- **Accessible names:** "Now", "End at goal time (07:23)", "End fast, then start a new one".
- **Sizes:** chips 44px tall; the secondary button 49px, full width.
- **Themes:** dark (the pressed chip is accent-filled, the secondary is a bordered button) and light, both checked.
- **Console:** no errors.
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the theme was reset.

## iPhone test list

1. Update to `2026.12.06-3`.
2. **Forgotten fast ended at goal time:** with a 16:8 fast started yesterday evening and now well past the goal, tap End fast. "Now" and "End at goal time (HH:MM)" show. Tap the goal chip: the line says "16h 0m fast … goal reached". End it. Home shows "Fasted 16h 0m", Goal reached.
3. **Chip hidden under 30 min overtime:** end a fast less than 30 minutes after its goal. No chips, the sheet looks as before. At 30 minutes or more they appear.
4. **End then start:** on a forgotten fast, tap the goal chip, then "End fast, then start a new one". The fast ends and Start fast opens at now with your default protocol. Start it.
5. **Cancel the second sheet:** do the same but close the Start sheet. The ended fast stays ended, and nothing is running.
6. **Overlap message when the new start is too early:** in that Start sheet, move the start before the fast you just ended. It says "Overlaps your fast … – …." and Start is disabled. A minute after its end works.
7. **iOS reload:** with the goal chip chosen, switch apps for a while and come back. The goal time is still chosen.
8. **VoiceOver:** the chips read as toggle buttons, "Now, selected" or "End at goal time …".
