# Roadmap: Photo Diary

Status key: [ ] planned, [~] in progress, [x] live

## v1
- [ ] Repo scaffold (`photo-diary`): copy PWA shell, manifest, service worker, theme from the workout PWA; GitHub Pages deploy; iOS standalone meta tags and install prompt
- [x] Fasting timer: start now or at a set time, end/discard, edit active and ended fasts, protocols (16:8, 18:6, 20:4, custom hours 1-48), progress ring on the Home card, state derived from timestamps and recomputed on open/resume
- [x] In-app eating window open/closed indicator (no notifications on iOS): status chip Fasting / Goal reached / Eating window, "Eating window opens at …"
- [x] Ended fasts in the Home timeline and the Diet tab; lists load in 14-day windows with "Load more"
- [x] Photo meal entry: iOS-reliable file input capture, resize on save, timestamp, optional note, meal slot
- [x] Day-grouped grid/archive view
- [x] Home ("My day") screen: Fast card placeholder, Today/Yesterday timeline built from entry sources, link to the full diary
- [x] Quick-log FAB (Home, Diet, Workouts): Log meal, Log workout, Start fast / End fast
- [x] App version in Settings (`js/version.js`), Check for updates, "Update ready, tap to reload"
- [x] Entry titles and feelings: meal title ("What did you have?"), optional "How did you feel?" 5-step rating, note relabelled "Details"; cards show the title, slot and time, a feeling chip and one details line
- [x] Quick workout log: title, time, optional minutes, optional effort ("How did you feel?", Very easy … Very hard), optional details; in the Home timeline and Diary with a "Workout" label
- [x] Backups: persistent storage request and status, zip + share sheet to Files/iCloud (download fallback), 7-day in-app reminder with 24 h snooze, merge-only restore/import
- [x] Navigation restructure: tabs Home / Diet / Workouts / Settings (`#diary` redirects to `#diet`); a shared day list (`js/day-list.js`) for Diet (meals + fasts) and Workouts; scroll to top on tab change and on re-tapping the active tab; FAB on Home, Diet and Workouts
- [x] Home timeline as collapsed one-line rows (time, title, feeling emoji column) that expand for details, photo and Edit
- [x] Feeling emoji on both scales (`js/feelings.js`); the rating shows emoji; one 24-hour time format everywhere
- [x] Water log: quick-add bottle sizes with a 5 s Undo toast, a water sheet (amount, time, edit, delete), "Log water" in the FAB, a daily goal, bottle sizes in Settings, per-day water rows in Diet, water in backups
- [x] Home dashboard widgets: Fast (compact, expands to the full card), Water, Meals and Workouts (this week, Mon-Sun), refreshed on every change, on resume and at midnight
- [x] Eating window in the Fast widget: phases Fasting (blue ring fills, counts up) / Eating window (amber ring drains, counts down) / Window closed / Not fasting, from one helper (`getFastPhase`); "N meals this window"
- [x] Drink on meals: optional "What did you drink?" text and its own photo; shown in Home rows and Diet cards; in backups as `photos/<id>-drink.jpg`
- [x] Water by bottle level: a daily bottle (name, capacity) whose level you log; intake derived per day (assumed refills flagged); Refill with Undo; "Add ml" kept for other drinks; meals can log the bottle level ("Water bottle") and/or a custom drink; Diet rows "Level 600 ml (−400 ml)"; levels in backups

## v2
- [x] Weight entry + 7-day rolling average: weight sheet (kg, comma accepted, Undo), Home Weight widget (7-day average, change vs last week, sparkline), per-day weight rows in Diet, weigh-ins in backups (DB version 3)
- [x] Weekly review (`#review`): Mon-Sun cards for fasting, eating, workouts, water and weight, week navigation, a Home widget with a Monday "Review last week" nudge
- [x] Weekly adjustment rule: one rule per week (140 characters, examples), "Did you follow it?" Yes / Partly / No, rules in backups
- [x] Eating window flags on meals: "During fast" / "After window" chips on Home rows, Diet cards and the meal sheet, derived from the fasts (`getMealWindowFlag`); drink-only meals never flagged; "2 of 3 in window" on the Meals widget; a Settings switch to hide them
- [x] Empty ring contrast (closed phase, --ring-empty)
- [x] Block overlapping fasts (start, edit, end, restore)
- [x] End sheet: end at goal time, end then start a new fast
- [x] Bottle level carries over midnight (derived)
- [x] Review nudge lasts all week until last week's review is opened
- [x] CSV export (zip of seven CSVs, not a backup)
- [x] Home: Today sunrise-sunset icon, Yesterday collapsed
- [x] Home: Today timeline moved above Workouts

## Later
- [ ] AI check (off by default, user's own endpoint/key, per-entry analyze, editable estimate text)
- [x] Filters by meal slot and date range (Diet tab)
- [ ] Charts
- [ ] Optional getUserMedia in-app camera

## Decisions
- Repo name: photo-diary (public, tcjabc, GitHub Pages)
- Workout log: title (required), time, optional duration in whole minutes, optional effort 1-5 (`EFFORT_LABELS`), optional details; no photo; record `{ id, takenAt, title, durationMin?, effort?, note? }`; no DB version bump; invalid workout records are skipped on restore
- Primary device: iPhone installed PWA
- No notifications in v1 (iOS needs a push server)
- Photos: stored as two re-encoded JPEGs, 1600px @ 0.8 (photoBlob) + 360px @ 0.7 (thumbBlob); the original file is never stored
- Meal entry: title OR photo required (was photo OR note), everything else optional; slots Breakfast / Lunch / Dinner / Snack pre-selected by time
- Feeling: 1 Hungry, 2 Slightly hungry, 3 Satisfied, 4 Full, 5 Bloated, stored as integer `feeling`; wording and emoji in one constant (`FEELING_LABELS`, `js/feelings.js`). The rating control is shared with the workout effort rating
- Camera: two buttons, "Take photo" (capture) and "Choose photo" (library)
- Navigation: tab bar Home / Diet / Workouts / Settings (was Home / Diary / Settings; `#diary` redirects to `#diet`); Home is the default; adding things goes through the FAB (no per-view Add buttons) on Home, Diet and Workouts
- Home timeline: collapsed rows; tapping a row expands it, editing is the Edit button inside; open rows aren't persisted
- Feeling scales: an emoji per step (`{ emoji, word }` in `js/feelings.js`), stored values unchanged; cards show "emoji word", Home rows the emoji alone; screen readers get the words
- Times: one 24-hour "HH:MM" format everywhere, independent of the device's 12/24 h setting
- Backups: zip via vendored fflate, formatVersion 1 (`data.json` + `photos/` + `thumbs/`); two taps (prepare, then share) for iOS; restore merges by id and never overwrites; settings in a backup are ignored on restore (v1)
- Fasting protocol setting: `protocol` ('16:8' | '18:6' | '20:4' | 'custom') + `customFastHours` (integer 1-48); only the default for the next fast, each fast stores its own `protocolMinutes`; customFastHours is in the backup settings allowlist
- One active fast at a time; no `endedAt` index (no DB version bump); completed fasts sit at their `endedAt` in timelines; `completed` = target reached at end time
- No "Still fasting?" hint: Goal reached with overtime covers a forgotten fast
- Restore and fasts: invalid fast records are skipped; a backup's active fast is skipped when one is running locally; with none running, a backup's active fast older than 48 h is imported as ended at the backup's export time; all reported in the summary
- Water: record `{ id, takenAt, ml (integer 1-5000) }` in a new `water` store (DB version 2, the first version bump); quick-add saves at once with Undo; bottle sizes (1-8, 50-5000 ml) and the daily goal (0 = none) are settings and in the backup allowlist; water isn't shown entry by entry on Home, and Diet shows one collapsible row per day
- Home dashboard: fixed order (Fast, Water + Meals side by side, the Today timeline, Workouts, Weight, Weekly review, then Yesterday), no customisation; weeks run Monday to Sunday on the local calendar
- Eating window: derived, never stored; opens when the most recent fast ends and lasts 24 h minus that fast's target (16:8 -> 8 h; a target of 24 h or more has no window); "Window closed" shows for 24 h after it ends, then "Not fasting"
- Water levels: records gain optional `kind` ('amount' default, 'level', 'refill'), `levelMl`, `capacityMl`, `mealId`, `createdAt` (no DB version bump); intake is derived, never stored; each day starts from the previous day's last level-or-refill record (a level on the same bottle size carries over, a refill or nothing means full; one day back only); a higher level without a refill is an assumed refill (capacity minus level); a reading on a bottle of another size starts from full; `dailyBottle` is in the backup allowlist; old amount records count as before
- Window flags: derived at render time, never stored (`meal.fastId` ignored); neutral wording; a meal at the exact window end is "After window"; no flag more than 24 h after a window closes (same as the widget's "Not fasting"), before the first fast or after a 24 h+ target; drink-only meals are exempt, legacy note-only meals count as titled
- Weekly review: every figure is derived; only the rule is stored, in the existing `rules` store (no DB version bump), with id `rule-<weekStart>` (one per week); a fast belongs to the week it ended in; water averages over logged days; the current week counts days up to today; no grades or streaks
- Drink: a meal field (`drink`, max 120 characters, plus `drinkPhotoBlob`/`drinkThumbBlob`), not a separate entry type, and not counted as water; a meal can be just a drink
- Weight: record `{ id, takenAt, kg (20-400, 1 decimal) }` in the existing `weighIns` store (DB version 3 adds its `takenAt` index); kg only; each day counts once (its last reading); the headline is the 7-day average (needs 2+ days), never a single reading; change = vs the average 7 days earlier; not in the Home timeline, one row per day in Diet
- Diet filters: Diet only (Workouts, Home, the review, CSV and backups ignore them); one meal slot (All / Breakfast / Lunch / Dinner / Snack) and one date range (All time, This week Mon-today, Last 7 days, This month, Last 30 days, Custom From/To); a slot shows only meals of that slot (no fasts, water or weight; meals with a missing or unknown slot only under All); ranges are stored as preset ids and re-resolved on load, resume and day change with calendar maths; kept in sessionStorage (`photo-diary.dietFilter`) only, never in settings or backups; no index or DB version bump (a predicate cursor finds the latest matching meal); a save that the filter hides shows a toast with "Show all"
- Versioning: one `APP_VERSION` (`YYYY.MM.DD-N`) in `js/version.js`, shared by the page and the service worker; updates wait for a tap instead of auto-activating

## Open questions
- None open for meal entries (resize target decided: 1600px / JPEG 0.8)
