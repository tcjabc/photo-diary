# Handoff 15: Weekly review and weekly rule

App version: `2026.12.05-10`. Commit: "Add weekly review and weekly rule" (not pushed). The plan is in `docs/plan-weekly-review.md`. This builds on handoff 14 (window flags).

**There's no IndexedDB version change.** The rule goes into the `rules` store, which has existed with a `weekStart` index since version 1 and was never written to. Everything else is computed from existing data.

## What shipped

- **Rule data** (`js/rules.js`): `{ id: 'rule-<weekStart>', weekStart (a local Monday), text (trimmed, 1-140 characters), followed ('yes' | 'partly' | 'no' | null) }`.
  - The helpers are `getRule`, `listRules`, `saveRuleText` (which keeps `followed`), `setFollowed` and `deleteRule`.
  - Every write fires `rules-changed`.
- **Figures** (`js/review-metrics.js`, pure):
  - **Weeks:** `weekKey` and `weekWindow` run Monday to Sunday by calendar date. The current week only counts the days up to today.
  - **Summaries:** `fastingSummary`, `eatingSummary`, `workoutSummary`, `waterSummary` and `weightSummary`, plus `headline` and `weekSummary`.
  - **Reused helpers:**
    - `isCompleted` and `getMealWindowFlag` (`js/fasts.js`);
    - `deriveWater` (`js/water-levels.js`);
    - `rollingAverage` (`js/weight.js`);
    - `feelingStep` (`js/feelings.js`).
- **Review screen** (`#review`, `#review/YYYY-MM-DD`; `js/review.js`):
  - **Header:** a Back button, the title, and week navigation ("This week so far", "Last week" or "Week of 16 Nov", with the dates "30 Nov – 6 Dec").
  - **Cards:**

    | Card | Shows | Empty state |
    |---|---|---|
    | Fasting | "2 of 3 fasts completed", "Goal reached in 67%", average, longest, in progress | "No fasts ended this week." |
    | Eating | "5 meals", "In window 2 of 4 meals" (flags on, meals with fast context), "Feeling 😊 Satisfied (average of 3)" | "No meals logged this week." |
    | Workouts | "3 workouts", total time, "Effort 🙂 Easy (average of 2)" | "No workouts logged this week." |
    | Water | "1,417 ml a day", "Average over 3 logged days", "Goal met 1 of 3 days" | "No water logged this week." |
    | Weight | "77.0 kg", "7-day average on Sun 29 Nov", "−2.2 kg vs the week before" | "Not enough data …" |

  - **Rules:**
    - "This week's rule" or "Last week's rule", with "Did you follow it?" Yes / Partly / No. It's optional, and tapping the selected answer again clears it.
    - "Rule for next week" (or "Rule for this week" when reviewing last week) has a 140-character field with a counter, three example chips that fill the field, Save, and Delete with a confirm.
- **Routing** (`js/app.js`):
  - `#review/<key>` is parsed as view plus parameter, and `TAB_FOR` keeps Home highlighted.
  - `viewchange` now carries `param` and `previous`.
  - The FAB stays hidden: `review` isn't in `VIEWS_WITH_FAB`.
- **Home widget** (full width, after Weight):
  - It shows "Rule: …" or "Set a rule for this week", plus "This week: 1 of 1 fast completed" or "Nothing logged yet this week". The whole widget links to `#review`.
  - **Monday nudge:** when last week had data and this week has no rule, it reads "Review last week" with "Last week: … Then set a rule for this week." and links to last week.
- **Backup and restore:**
  - Rules were already in `PLAIN_STORES`, so they're exported.
  - Restore validates them (`isValidRuleRecord` in `SKIP_INVALID`) and fires `rules-changed`.
  - Older backups have no rules and restore unchanged.

## Files

| File | Change |
|---|---|
| `js/rules.js` (new) | Rule records, validation, writes, examples. |
| `js/review-metrics.js` (new) | All weekly figures (pure). |
| `js/review.js` (new) | `loadWeek`, the review screen. |
| `js/app.js` | `review` route, `TAB_FOR`, `param` and `previous` in `viewchange`, init. |
| `js/dashboard.js` | Weekly review widget. |
| `js/restore.js`, `js/db.js` | Rule validation, `rules-changed`, comments. |
| `index.html` | Review view, widget skeleton. |
| `css/app.css` | Back button, week nav, review cards and rule form (existing tokens only). |
| `sw.js`, `js/version.js` | Three new shell files; `2026.12.05-10`. |

## Decisions I made

- **The rule id is `rule-<weekStart>`.** One rule per week is guaranteed by the key rather than by a check. A restore (merge by id) then keeps the local rule for a week instead of adding a second. Restore also rejects a rule whose id doesn't match its week.
- **Reshaped, not version-bumped.** The unused `{ id, weekStart, text }` sketch gained `followed`. The existing `weekStart` index isn't needed (reads are by id), so it stays unused.
- **"Completed" means the goal was reached** (the app's `completed` field). "Completed fasts of total" and the "goal-hit rate" are therefore the same share. It's shown once as "2 of 3 fasts completed", with "Goal reached in 67%" under it.
- **A fast belongs to the week it ended in,** the same as the timeline (a Sunday-night fast ending Monday counts for the new week). A running fast that started in the week shows as "In progress".
- **Water averages over logged days,** not all 7, so a few unlogged days don't read as "no water". The number of days is always shown. A day with only a refill counts as logged with 0 ml. "Goal met" is hidden when the goal is 0.
- **The current week counts days up to today.** Weight uses the 7-day average ending today ("7-day average today"); past weeks use the average ending on Sunday.
- **Average feeling and effort** round the mean to the nearest step (3.5 rounds up), shown as "emoji word (average of N)". The emoji is hidden from screen readers via the aria-label wording.
- **Eating "In window"** uses the window flags, so it's hidden while flags are off, and counts only meals with fast context (drink-only meals never count).
- **Navigation limits:** Next stops at the current week. Previous stops at the week of the oldest entry (meal, fast start, workout, water, weigh-in) or rule; with no data, both are disabled. A bad, non-Monday or future week in the hash shows the current week and corrects the hash.
- **Week changes replace the hash,** so Back always leaves the review in one step. Back uses `history.back()` when the review was opened from another view, otherwise it replaces the hash with `#home`.
- **Rule section wording follows the viewed week:**
  - Viewing this week: "This week's rule" and "Rule for next week".
  - Viewing last week: "Last week's rule" and "Rule for this week".
  - Older weeks: "That week's rule" and "Rule for the following week".

  Rules for past weeks stay editable.
- **"Did you follow it?" shows on any week that has a rule,** including the current one (it's optional).
- **Examples replace the field's text** (they don't append), then focus the field so it can be edited.
- **Saving** shows "Rule saved" and **deleting** shows "Rule deleted". Neither has Undo; Delete has a confirm instead. An empty Save says "Write a short rule first." (or "Write a rule, or delete it." for an existing rule).
- **Headline order:** fasting, then meals, workouts, water and weight. The first with data wins, and nothing logged gives "Nothing logged yet this week".
- **The Monday nudge** looks at last week's data only, and stops as soon as this week has a rule. Not reviewing doesn't keep it going after Monday: no streaks or guilt.
- **Wording stays neutral:** no grades, scores, streaks or colours for good and bad; the weight change is plain text.

## Gotchas

- **`viewchange` now has `param` and `previous`.** Week navigation uses `history.replaceState`, which doesn't fire `hashchange`, so `js/review.js` re-renders by itself.
- **`#review/<key>` links from elsewhere must use a Monday.** Anything else falls back to the current week.
- **The Home widget loads two weeks on Mondays** (this week and last week), with about 7 small reads each. That's fine at current data sizes.
- **Mocked clocks:** the review and widget read `Date.now()`. To test the nudge, mock it and fire `day-changed`.
- **Dev service-worker staleness:** unregister the worker and delete the caches after edits.

## Tests run

- **Throwaway node script** (32 checks, all passing in Europe/Berlin, America/New_York and Australia/Sydney):
  - **Weeks:** `weekKey` on Monday 00:00 and Sunday 23:59; year-end weeks (2026-12-28 → 2027-01-03, and 2025-12-29 for 1 Jan 2026); the current, past and future week; DST weeks of 167 h and 169 h (Berlin).
  - **Summaries and cases:** an empty week; fasting across week edges; an active fast; eating with window flags on and off; rounding of 3.5; workouts at Sunday 23:59 versus Monday 00:00; water with levels, a refill, a legacy amount and the goal on or off.
  - **Weight:** weight with two readings a day, not enough data, and the current week ending today.
  - **Headline:** every headline variant.
  - **Rule validation:** Monday keys, id match, empty, padded and 140/141-character text, an unknown answer.
  - **Speed:** 2,000 meals take about 0.5 ms per summary.
- **In-app browser** (390 dark, 375 light), with two weeks seeded by hand (fasts, meals including a drink-only one, workouts, water levels plus legacy amounts, weigh-ins from the week before):
  - **This week** (Sat 5 Dec), matching my hand calculations:
    - Fasting: "1 of 1 fast completed", 100%, 16h 0m, in progress 1.
    - Eating: 1 meal, in window 0 of 1, 😖 Bloated.
    - Workouts and Water: empty states.
    - Weight: 76.3 kg, "−1.0 kg vs the week before".
  - **Last week:**
    - Fasting: 2 of 3, 67%, average 16h 0m, longest 18h 0m.
    - Eating: 5 meals, in window 2 of 4, 😊 Satisfied (average of 3).
    - Workouts: 3, 75 min, 🙂 Easy (average of 2).
    - Water: 1,417 ml a day over 3 days, goal met 1 of 3.
    - Weight: 77.0 kg on Sun 29 Nov, −2.2 kg.
  - **Week of 16 Nov:** empty cards and a weight average of 79.2 kg. Previous is disabled there, Next is disabled on the current week, and the history length didn't change.
  - **Routing:**
    - The widget opened `#review` with the Home tab highlighted, the FAB hidden and the title "Weekly review · Photo Diary".
    - Back returned to Home. On a direct reload of `#review/2026-11-23`, Back replaced it with `#home`.
    - `#review/2026-12-01` (a Tuesday), a future week and `#review/garbage` all showed the current week with the hash corrected.
    - The Home tab left the review.
  - **Rules:**
    - An empty Save showed the error. An example chip filled the field (22 / 140), and Save showed "Rule saved", then "Save changes" and Delete.
    - This week's rule showed with the answers: Partly, then tapping it again cleared it, then Yes was stored.
    - Next week's rule was saved trimmed, then edited. Cancelling the confirm kept it; confirming deleted it and emptied the field.
    - `maxlength` is 140.
  - **Monday nudge** (mocked Mon 7 Dec):
    - The widget read "Review last week" with "Last week: 1 of 1 fast completed. Then set a rule for this week." and linked to `#review/2026-11-30`.
    - After saving a rule from there, it showed "Rule: Log water before lunch".
    - On Tuesday with no rule: "Set a rule for this week", no nudge.
  - **Live update:** logging a workout while the review was open updated the Workouts card.
  - **Backup:**
    - **Round trip:** both rules came back identical after deleting them, and `rules-changed` fired.
    - **Invalid rules:** 5 of 6 were skipped with "5 weekly rules have an invalid week or text …" (the wording now also says "or answer"). The valid one was imported.
    - **Old backup:** one without `stores.rules` read with no notes.
  - **Regression:** Diet (22 cards with water and weight rows), Workouts and Settings render, with the right tab highlighted.
  - **Layout:** no overflow at 375 on the review and Home. Every review control is at least 44px, and the field is 16px.
  - **Offline:** the three new files were in cache `photo-diary-2026.12.05-10`. With the server stopped, a reload on `#review` rendered all five cards.
  - **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the viewport was reset.

## Not testable here (iPhone)

- The standalone app's own back gesture (edge swipe) on `#review`, which should behave like Back.
- VoiceOver on the cards (the feeling and effort read as words) and on the Yes / Partly / No toggles.
- The keyboard covering the rule field and the Save button.

## iPhone test list

1. Update to `2026.12.05-10`. Home shows a "Weekly review" widget under Weight.
2. Tap it: the review opens on "This week so far", the Home tab stays highlighted, and there's no + button.
3. Check each card against what you logged this week. Use Previous to go back a week and check again. Next stops at this week.
4. Under "Rule for next week", tap an example, edit it and Save. Delete it, then save one again.
5. Go to last week, set "Rule for this week", and answer "Did you follow it?" on last week's rule if it had one.
6. Tap Back: you're on Home, and the widget shows "Rule: …".
7. On Monday morning, with no rule for the new week, the widget says "Review last week" and opens last week.
8. Swipe back from the left edge on the review screen: you return to Home.
9. Back up and restore the same file: "N weekly rules", 0 new.
