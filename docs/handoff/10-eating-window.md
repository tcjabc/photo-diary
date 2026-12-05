# Handoff 10: Eating window in the Fast widget

App version: `2026.12.05-5`. Commit: "Add eating window phase to the fast widget" (not pushed). Builds on handoff 09; the plan is in `docs/plan-eating-window-drink.md` (shared with handoff 11). No IndexedDB change.

## What shipped

- **One pure helper,** `getFastPhase(now, fasts)` in `js/fasts.js`, gives the phase:
  - **Fasting:** a fast is active. `goalReached` is true once elapsed >= target.
  - **Eating window:** no active fast. The window opens at the most recent fast's `endedAt` and lasts 24 h minus that fast's `protocolMinutes` (16:8 gives 8 h, 18:6 gives 6 h, custom 22 h gives 2 h).
  - **Window closed:** for 24 h after the window ends.
  - **Idle:** no fasts, older than that, or a target of 24 h or more (no window).

  Nothing new is stored. Ending a fast early still opens a window. Editing the last fast's end or target moves the window; deleting it falls back to the previous fast's window (or none). Starting a fast ends the window at once.
- **Fast widget** (`js/fast-card.js`) uses only that helper:

  | Phase | Ring | Compact row | Card |
  |---|---|---|---|
  | Fasting | blue, fills | "Fasting · 12:03:10", "Goal 19:00 (16h)" | elapsed, "of 16h", start, goal, protocol, Edit, End fast |
  | Goal reached | full, green | "Goal reached · +0:42", "16:42:00 of 16h" | "+0:42:10 over goal", same buttons |
  | Eating window | amber, drains | "Eating window · 5:41:20 left", "Closes 21:50", Start fast | "Closes at 21:50", opened at, "After a 16:8 fast (16h 42m)", "N meals this window", Edit last fast, Start fast |
  | Window closed | empty | "Window closed · +0:42", "Closed 21:50", Start fast | "+H:MM:SS", "Closed at …", "N meals in that window", Edit last fast, Start fast |
  | Not fasting | none | as before | as before |

- **Glyphs** in the 44px mini ring: an hourglass for fasting and goal, a fork and knife for the window phases. Together with the chip words, the phase never depends on colour.
- **Ticking:**
  - Once a second, or right at the next boundary (goal time, window end, end of "closed") if that comes first, so the phase flips without a reload.
  - It runs only while Home and the page are visible and the phase isn't idle.
  - It reloads from IndexedDB on visibilitychange, pageshow and focus.
- **Screen readers:**
  - The toggle's aria-label and the ring's aria-valuetext say the phase and time in words ("Eating window, 5 hours 41 minutes left, closes at 21:50"). They update at most once a minute.
  - The ticking numbers themselves aren't announced.
- **Tokens** (`css/tokens.css`):
  - `--fast`, `--fast-text`, `--fast-soft` and `--eat`, `--eat-text`, `--eat-soft`, in light and dark.
  - `--fast-track` (a lighter dark-mode track, so an empty ring still reads) and `--fast-glyph-size`.
  - Goal reached keeps `--ring-complete` (green).
- **Reduced motion** now also turns off the ring's fill and drain transition.

## Decisions I made

- **Phase names:** `fasting` / `eating` / `closed` / `idle`. Goal reached is `fasting` with `goalReached`, so the helper has the four phases from the brief.
- **Boundaries:**
  - Exactly at the window end it's already "Window closed".
  - "Window closed" lasts exactly 24 h after the window end, then "Not fasting".
- **Window length:** "24 h minus the target" uses exact milliseconds, so a 16h 30m custom target gives 7h 30m.
- **No window for targets of 24 h or more.** It shows plain "Not fasting" with the last fast's length, as the brief asked.
- **Compact goal-reached sub-line:** the elapsed clock "16:42:00 of 16h", so the clock keeps counting up.
- **"Goal 19:00":** the time alone when it's today, otherwise "Goal tomorrow at 07:00 (16h)".
- **Meals this window:** meals with `takenAt` from the window's open time up to its close time. "Window closed" shows the same count as "N meals in that window".
- **Edit last fast** opens the existing edit-ended fast sheet; Delete is in there.
- **The inline Start fast** shows in the eating, closed and idle phases while collapsed. When expanded, the card's Start fast is the one to use, as before.
- **Light theme `--fast-text` is darker than `--accent`** (#0369a1): the accent is only 4.1:1 on white. The ring keeps the accent.
- **Light `--eat-text` is #92400e,** because #b45309 measured 4.42:1 on the chip tint.

## Gotchas

- **`getFastPhase` falls back to the previous fast's window** when the last one is deleted. A fast deleted by mistake can therefore show "Window closed" from an older fast.
- **Mocking the clock:** the widget reads `Date.now()` everywhere. Replace `Date.now` and fire a `focus` event to make it reload.
- **Dev service-worker staleness** (as in handoffs 08 and 09): unregister the worker and delete the caches after edits.

## Tests run (in-app browser, 390 and 375px, dark and light)

- **Throwaway node script** (22 cases, all passing): no fasts; active before and after goal; an active fast beating a recent ended one; just ended; 1 ms before and exactly at the window end; 42 min closed; 1 ms before and at 24 h after; an early-ended fast; 18:6; custom 22 h, 24 h and 36 h; 16h 30m; the newest end wins; an edited end; an edited target; the deleted last fast; the deleted only fast.
- **Browser:**
  - Idle; fasting (10:03:10, "Goal 19:57 (16h)", ring 63%); goal reached ("+0:42", ring full and green).
  - End fast through the sheet went straight to "Eating window · 8:00:00 left".
  - Logging a meal turned "No meals this window" into "1 meal this window".
  - Clock set 2.5 s before the window end: it counted 0:00:03 → 0:00:01, then flipped to "Window closed" without a reload.
  - A simulated 5 h gap gave "+5:07"; 24 h + 1 min gave "Not fasting".
  - Start fast worked from closed (card button) and from the eating window (inline button).
  - Early-ended fast: 7:30 left. Custom 22 h: 1:50 left. Custom 36 h: "Not fasting".
  - Edit last fast with an earlier end moved it to "Window closed · +1:00"; Delete moved it to the older fast's window.
  - The FAB still says Start fast / End fast; the timeline still shows "Fasted 16h 1m".
- **Contrast** (chip text on its tint, glyph, ring):
  - Light: fasting chip 5.2, goal 5.0, eating chip 6.2 after the fix, closed 7.6.
  - Dark: fasting 5.2, goal 8.4, eating 6.5, closed 5.7.
  - Rings are 3.2:1 or more, except the light fasting ring at 4.1.
  - Tracks are 1.5 (light) and 1.9 (dark). They're decorative; the empty ring's meaning is in the words.
- **Reduced motion:** the rule is present; it can't be emulated here.
- **Layout:** no overflow at 375. "Eating window · 5:40:57 left" wraps after the "·" next to Start fast.

## iPhone test list

1. Update to `2026.12.05-5` or later. With no fasts, the Fast widget says "Not fasting".
2. Start a fast. The chip says "Fasting" in blue; the mini ring shows an hourglass, the clock counts up, and the second line reads "Goal HH:MM (16h)". Open the card: the big ring fills, with "of 16h".
3. Let a short custom fast pass its goal (or edit the start back): green ring, "Goal reached · +0:01".
4. Tap End fast. It flips straight to the amber "Eating window · 7:59:59 left" with a fork and knife. The ring starts full and slowly empties; "Closes HH:MM" is right.
5. Log a meal: the card shows "1 meal this window".
6. Leave the app for a while and come back: the countdown is right straight away.
7. Edit last fast and move the end back past the window: it shows "Window closed · +H:MM". Start fast from there works.
8. Try a 20:4 fast (4 h window) and a custom 30 h fast (no window: "Not fasting").
9. Check both themes: blue, amber and green are easy to tell apart, and the grey empty ring is visible in dark mode.
10. With VoiceOver, the widget reads "Eating window, 5 hours 41 minutes left, closes at …". With Reduce Motion on, the ring changes without animating.
