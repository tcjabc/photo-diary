# Plan: weekly review and weekly rule

There is no IndexedDB version change. The `rules` store and its `weekStart` index have existed since version 1 and were never written to. The rule is the only stored thing: every figure is computed from existing data.

## Data (`js/rules.js`)

- **Rule:** `{ id, weekStart ('YYYY-MM-DD', a local Monday), text (1-140 characters, trimmed), followed ('yes' | 'partly' | 'no' | null) }`.
  - `id` is `rule-<weekStart>`, so there's one rule per week by construction, and a restore can't add a second rule for a week (merge by id skips it).
  - The old sketch shape `{ id, weekStart, text }` is a subset, and no such records exist.
- **Helpers:** `getRule(weekStart)`, `saveRuleText`, `setFollowed`, `deleteRule` and `listRules`. Every write fires `rules-changed` (`{ action, weekStart }`).
- **Backup:** the store is already in `PLAIN_STORES`. Restore validates rules with `isValidRuleRecord` (in `SKIP_INVALID`, skipped with a note) and fires `rules-changed` after an import. Older backups have no rules and restore unchanged.

## Metrics (`js/review-metrics.js`, pure; throwaway node test)

- **Weeks:** `weekKey(ms)` (the Monday) and `weekBounds(key)` (calendar maths, so DST weeks are exact).
  - In the current week, only days up to today count ("This week so far").
- **Fasting:** fasts that ended in the week, the same day they show in the timeline.
  - "completed" is the app's `completed` (goal reached), shown as "3 of 4 completed" plus that share as a percentage (the goal-hit rate).
  - Also: average length, longest, and a running fast as "1 in progress".
- **Eating:** meals in the week.
  - The share inside the window uses `getMealWindowFlag` (only meals with fast context, only while flags are on).
  - The average feeling is the mean rounded to the nearest step (emoji and word), with its count.
- **Workouts:** count, total minutes, average effort (rounded step).
- **Water:** derived day totals (`deriveWater`) for days with any water record.
  - Shows the average per logged day and "goal met on N of M days" (hidden when the goal is 0).
- **Weight:** the 7-day average (`rollingAverage`) at the week's last day (Sunday, or today in the current week), and the change against the average 7 days earlier.
  - "Not enough data" when the average is null.
- **Headline:** fasting ("3 of 4 fasts completed"), else meals, workouts, water, weight; else "Nothing logged yet".

## Review screen (`#review`, `js/review.js`)

- **Route:** `#review` for the current week and `#review/YYYY-MM-DD` for another week.
  - There's no tab: the Home tab stays highlighted and the FAB is hidden.
  - The back button returns to the previous in-app view (`history.back()`), or replaces the hash with `#home` when opened directly.
  - Week navigation replaces the hash (no history spam). Previous stops at the week of the oldest entry or rule; Next stops at the current week.
- **Cards:** Fasting, Eating, Workouts, Water and Weight, each with an empty state and neutral wording (no grades, no streaks).
- **Rule section:**
  - The viewed week's rule ("This week's rule" or "Last week's rule") with "Did you follow it?": Yes / Partly / No toggle chips. Tapping the selected one clears it.
  - The rule for the following week as a text field (140 characters, counter), 3 example chips that fill the field, Save, and Delete with a confirm.

## Home widget

- Full width, after Weight. It shows the current week's rule (or "Set a rule for this week") and the headline, and the whole body links to `#review`.
- **Monday nudge:** when last week had data and this week has no rule, the title reads "Review last week" and the link goes to `#review/<last Monday>`. No badge, no notification.
- It refreshes on every entry change, `rules-changed`, `day-changed` and resume.

## Housekeeping

- Add `js/rules.js`, `js/review-metrics.js` and `js/review.js` to `APP_SHELL`, bump the version, use tokens only, keep targets at 44px, and avoid overflow at 375px.
- Docs: CLAUDE.md, ROADMAP.md and handoff 15.
