# Roadmap: Photo Diary

Status key: [ ] planned, [~] in progress, [x] live

## v1
- [ ] Repo scaffold (`photo-diary`): copy PWA shell, manifest, service worker, theme from the workout PWA; GitHub Pages deploy; iOS standalone meta tags and install prompt
- [ ] Fasting timer: start now or at a set time, cancel/complete, protocols (16:8, 18:6, 20:4, custom), progress ring, state persisted and recomputed on open/resume
- [ ] In-app eating window open/closed indicator (no notifications on iOS)
- [x] Photo meal entry: iOS-reliable file input capture, resize on save, timestamp, optional note, meal slot
- [x] Day-grouped grid/archive view
- [ ] Quick workout log (date, name, optional minutes, optional note)
- [ ] Backups: persistent storage request, one-tap zip + share sheet to Files/iCloud, 7-day in-app reminder, restore/import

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
- Workout log: quick note + duration only
- Primary device: iPhone installed PWA
- No notifications in v1 (iOS needs a push server)
- Photos: stored as two re-encoded JPEGs, 1600px @ 0.8 (photoBlob) + 360px @ 0.7 (thumbBlob); the original file is never stored
- Meal entry: photo OR note required, everything else optional; slots Breakfast / Lunch / Dinner / Snack pre-selected by time
- Camera: two buttons, "Take photo" (capture) and "Choose photo" (library)

## Open questions
- None open for meal entries (resize target decided: 1600px / JPEG 0.8)
