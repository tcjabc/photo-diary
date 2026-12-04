# Roadmap: Photo Diary

Status key: [ ] planned, [~] in progress, [x] live

## v1
- [ ] Repo scaffold (`photo-diary`): copy PWA shell, manifest, service worker, theme from the workout PWA; GitHub Pages deploy; iOS standalone meta tags and install prompt
- [x] Fasting timer: start now or at a set time, end/discard, edit active and ended fasts, protocols (16:8, 18:6, 20:4, custom hours 1-48), progress ring on the Home card, state derived from timestamps and recomputed on open/resume
- [x] In-app eating window open/closed indicator (no notifications on iOS): status chip Fasting / Goal reached / Eating window, "Eating window opens at …"
- [x] Ended fasts in the Home timeline and Diary; Diary loads all entry types in 14-day windows with "Load more"
- [x] Photo meal entry: iOS-reliable file input capture, resize on save, timestamp, optional note, meal slot
- [x] Day-grouped grid/archive view
- [x] Home ("My day") screen: Fast card placeholder, Today/Yesterday timeline built from entry sources, link to the full diary
- [x] Quick-log FAB (Home and Diary): Log meal, Log workout, Start fast / End fast
- [x] App version in Settings (`js/version.js`), Check for updates, "Update ready, tap to reload"
- [x] Entry titles and feelings: meal title ("What did you have?"), optional "How did you feel?" 5-step rating, note relabelled "Details"; cards show the title, slot and time, a feeling chip and one details line
- [x] Quick workout log: title, time, optional minutes, optional effort ("How did you feel?", Very easy … Very hard), optional details; in the Home timeline and Diary with a "Workout" label
- [x] Backups: persistent storage request and status, zip + share sheet to Files/iCloud (download fallback), 7-day in-app reminder with 24 h snooze, merge-only restore/import

## v2
- [ ] Weight entry + 7-day rolling average
- [ ] Weekly review: fasting adherence %, entry count, avg eating window, weight trend arrow
- [ ] Weekly adjustment-rule field
- [ ] Flag meals taken inside the fasting window

## Later
- [ ] AI check (off by default, user's own endpoint/key, per-entry analyze, editable estimate text)
- [ ] Filters by meal slot and date range
- [ ] Charts
- [ ] Optional getUserMedia in-app camera

## Decisions
- Repo name: photo-diary (public, tcjabc, GitHub Pages)
- Workout log: title (required), time, optional duration in whole minutes, optional effort 1-5 (`EFFORT_LABELS`), optional details; no photo; record `{ id, takenAt, title, durationMin?, effort?, note? }`; no DB version bump; invalid workout records are skipped on restore
- Primary device: iPhone installed PWA
- No notifications in v1 (iOS needs a push server)
- Photos: stored as two re-encoded JPEGs, 1600px @ 0.8 (photoBlob) + 360px @ 0.7 (thumbBlob); the original file is never stored
- Meal entry: title OR photo required (was photo OR note), everything else optional; slots Breakfast / Lunch / Dinner / Snack pre-selected by time
- Feeling: 1 Hungry, 2 Slightly hungry, 3 Satisfied, 4 Full, 5 Bloated, stored as integer `feeling`; wording in one constant (`FEELING_LABELS`). The rating control is reusable for a workout effort rating later
- Camera: two buttons, "Take photo" (capture) and "Choose photo" (library)
- Navigation: tab bar Home / Diary / Settings; Home is the default; adding things goes through the FAB (no per-view Add buttons)
- Backups: zip via vendored fflate, formatVersion 1 (`data.json` + `photos/` + `thumbs/`); two taps (prepare, then share) for iOS; restore merges by id and never overwrites; settings in a backup are ignored on restore (v1)
- Fasting protocol setting: `protocol` ('16:8' | '18:6' | '20:4' | 'custom') + `customFastHours` (integer 1-48); only the default for the next fast, each fast stores its own `protocolMinutes`; customFastHours is in the backup settings allowlist
- One active fast at a time; no `endedAt` index (no DB version bump); completed fasts sit at their `endedAt` in timelines; `completed` = target reached at end time
- No "Still fasting?" hint: Goal reached with overtime covers a forgotten fast
- Restore and fasts: invalid fast records are skipped; a backup's active fast is skipped when one is running locally; with none running, a backup's active fast older than 48 h is imported as ended at the backup's export time; all reported in the summary
- Versioning: one `APP_VERSION` (`YYYY.MM.DD-N`) in `js/version.js`, shared by the page and the service worker; updates wait for a tap instead of auto-activating

## Open questions
- None open for meal entries (resize target decided: 1600px / JPEG 0.8)
