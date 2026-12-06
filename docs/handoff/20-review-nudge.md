# Handoff 20: Review nudge lasts all week

App version: `2026.12.06-5`. Commit: "Keep the review nudge until last week is reviewed" (not pushed). This is gap 2 of the gap trace. Gaps 5, 1 and 3 shipped in handoffs 16, 17 and 19, and the fast end flow in 18. CSV export (gap 4) is untouched.

There's no IndexedDB version change (still 3), no backup change (formatVersion 1, allowlist unchanged) and no change to the review screen's figures or layout.

## Why

- **The nudge only showed on Mondays.** The Home "Review last week" nudge needed `isMonday`. If the app wasn't opened on Monday, there was no nudge for the rest of the week.
- **Mondays loaded two weeks.** The widget called `loadWeek` twice, 14 IndexedDB requests including full reads of the fasts and workouts stores. That happened on every render: entering Home, every change event, every resume and every minute.
- **The next week's rule was always fetched,** though the widget never used it.

## What shipped

- **Nudge rule** (`renderReview`, `js/dashboard.js`). It shows on any day, Monday to Sunday, when all three hold:
  - this week has no rule;
  - last week had data (`summary.hasData`);
  - the review hasn't shown last week yet.

  It reads "Review last week", with "Last week: … Then set a rule for this week.", and links to `#review/<last Monday>`, as before. Otherwise the widget is unchanged: this week's rule or "Set a rule for this week", and the headline. There's no badge, notification or dismiss.
- **Seen marker:** a new setting `reviewNudgeSeenWeek` (`js/settings.js`, default null). It holds the 'YYYY-MM-DD' Monday of the week the review showed as "last week".
  - It's UI state, like `backupBannerSnoozedUntil`. It isn't in `BACKUP_SETTINGS_KEYS`, and restore never reads settings.
  - `js/review.js` sets it with `markNudgeSeen(key)`, which only writes when `key` equals last week (`addDays(weekKey(now), -7)`) and the marker isn't already that week. It's called from the `viewchange` handler (entering `#review/...`, or a hash change) and from `goToWeek` (Previous / Next). It isn't called from `render`, so re-renders on change events don't touch it.
  - `isNudgeSeen(lastWeek)` is exported for the widget.
  - A new week needs no cleanup: the stored older week no longer matches.
- **Live updates:** the dashboard re-renders on `rules-changed` (as before) and on `settings-changed` for `reviewNudgeSeenWeek`. Since it only renders while Home is showing, the visible effect comes from the render on returning to Home. Either way, no reload is needed.
- **Load less:**
  - `loadWeek(key, now, { rules })`: with `rules: false`, the week's rule and the next week's rule aren't read (both null). The review screen still calls it with the default `rules: true`.
  - The widget reads `getRule(thisWeek)` alongside this week's `loadWeek(..., { rules: false })` (for the headline).
  - Only when there's no rule and last week isn't seen does it then load last week (`{ rules: false }`).
  - The next week's rule is never read by the widget.

## Request counts (one dashboard render)

Counted by temporarily wrapping the `IDBObjectStore` and `IDBIndex` request methods in the browser and firing one `rules-changed` on Home. Requests were attributed to the widget by the call stack (`review.js` / `renderReview`). The instrumentation wasn't committed.

| Case | Before: whole dashboard | Before: review widget | After: whole dashboard | After: review widget |
|---|---|---|---|---|
| Nudge showing (Monday before; any day after) | 22 | 14 | 19 | 11 |
| Nudge cleared (last week seen), Tue–Sun | 15 | 7 | 14 | 6 |
| Nudge cleared, Monday | 22 | 14 | 14 | 6 |
| This week's rule set, Monday | 22 | 14 | 14 | 6 |
| This week's rule set, Tue–Sun | 15 | 7 | 14 | 6 |

- **Before**, a non-Monday never showed the nudge, at 7 requests.
- **After**, the nudge case costs 11, with the extra 5 only while the nudge can show. Once it's dealt with (seen or rule set), every render is 6.
- **No rule, not seen, last week empty:** the widget still loads last week to learn that it's empty (11). That stops once a rule is set or last week is opened, and a new week starts over.

The other 8 requests per render are the Water, Meals, Workouts and Weight widgets, unchanged.

## Decisions

These were made in the brief:

- The nudge shows on any day of the current week while there's no rule, last week has data, and last week's review hasn't been shown.
- Same wording and link. No badge, notification or dismiss.
- "Seen" means the review displayed last week. The current or older weeks don't count. A rule also ends the nudge.
- The marker is `reviewNudgeSeenWeek`, a Monday key, and isn't in backups.
- The widget checks the rule and the marker first, loads last week only when needed, and never reads the next rule.
- Nothing else changes.

Choices I made:

- **The marker is written when the review is entered or navigated to last week,** not after its figures finish loading. The brief puts it in the `viewchange` handler and the navigation path. If loading fails (the review shows "Couldn't load this week"), the week still counts as seen. That's rare and harmless.
- **`markNudgeSeen` skips the write when the marker already matches,** so revisiting doesn't fire `settings-changed` again.
- **The rule read runs in parallel with this week's load,** and last week's load waits for it. A render that needs last week takes one extra round trip; one that doesn't saves 5 requests.
- **The rule comes from the widget's own `getRule(thisWeek)`,** not from `loadWeek`, so the rule shown and the nudge decision use the same read.
- **The roadmap's v2 line about the Monday nudge was left as is.** It's a feature line, not a Decisions line, and the brief says not to otherwise edit the roadmap. The new line describes the change.

## Gotchas

- **The marker is per device.** It's in localStorage and not in backups, so a restored device shows the nudge again until last week is opened there.
- **Deleting this week's rule** brings the nudge back only if last week hasn't been seen.
- **The first week (no earlier data) never nudges:** last week has no data.
- **A week whose "last week" is empty** loads that empty week on every render until a rule is set. That's 11 requests instead of 6, about what a non-Monday cost before.
- **Opening last week from the review's Previous button counts as seen.** That's the intended "the review displayed last week".
- **Changing the device date** (or the date override in testing) can start an extra render from the day watch. One test reading of 33 requests was two overlapping renders; measured alone, it's 19.
- **Dev service-worker staleness:** unregister the worker and clear the caches after JS edits.

## Tests run (in-app browser, Chromium; cleared before and after)

Seeded in the week of Mon 30 Nov – Sun 6 Dec: 3 meals, 2 ended fasts (one completed) and 1 workout, with no rules. "Today" was moved by overriding `Date` in the console (the real date was Sun 6 Dec).

- **Every day:** with today set to Mon 7, Wed 9 and Sun 13 Dec, all three showed "Review last week", "Last week: 1 of 2 fasts completed. Then set a rule for this week.", and the link `#review/2026-11-30`. Before the change, Wed and Sun showed "Set a rule for this week".
- **Open it (Wed):** tapping the nudge opened the review on "Last week, 30 Nov – 6 Dec" with its figures, and set `reviewNudgeSeenWeek` to "2026-11-30". Back to Home showed "Set a rule for this week" and "Nothing logged yet this week", linking to `#review`, with one page load. After a reload it was still gone. Setting the marker to "2026-11-23" (stale) brought the nudge back at once.
- **Rule:**
  - Saving this week's rule showed "Rule: Finish eating by 19:00".
  - Deleting it while last week was unseen brought the nudge back.
  - With last week seen, saving then deleting the rule left "Set a rule for this week".
- **No data:**
  - With today in the week of 14 Dec (last week 7–13 Dec, empty) on Mon 14, Wed 16 and Sun 20, there was no nudge.
  - On the first week (Wed 2 Dec, last week empty), there was no nudge, and the widget showed "This week: 1 of 1 fast completed".
- **Other weeks:**
  - Opening `#review` (this week) left the marker null.
  - Opening `#review/2026-11-23` (older) left it null, and Home still nudged.
  - Previous from this week onto last week set it. Next from 23 Nov onto last week set it.
- **Request counts:** see the table above.
- **By reading:**
  - `js/backup.js` copies only `BACKUP_SETTINGS_KEYS` (unchanged: theme, protocol, customFastHours, waterBottles, waterGoalMl, dailyBottle, showWindowFlags).
  - `js/restore.js` never reads or writes settings.
- **Console:** no errors.
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the Date override was gone after a reload.

## iPhone test list

1. Update to `2026.12.06-5`.
2. **Nudge on a non-Monday:** with last week logged and no rule for this week, open the app on a Tuesday or later. The Weekly review widget says "Review last week".
3. **Open it, go back:** tap it. The review shows last week. Tap Back: the widget now says "Set a rule for this week". Close and reopen the app: still gone.
4. **Setting a rule ends it:** from the nudge, on last week's review, fill in "Rule for this week" and Save, then go Back. The widget shows "Rule: …". On the phone, this week's rule can only be set from last week's review, so opening it already counts as seen. The rule-only path was tested in the desktop browser.
5. **Comes back next week:** the following Monday, if the week just ended has data and has no rule yet, "Review last week" shows again.

The case "only the current week's review doesn't count" can't be reached on the phone while the nudge shows: the widget links to last week, and an installed app has no address bar. It was tested in the desktop browser.
