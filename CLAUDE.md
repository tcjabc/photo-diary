# Project Instructions: Photo Diary (Fast & Eat Tracker)

## Role of this chat
Planning, plus writing Trace and Build prompts for Claude Code (CC), which runs in the repo. Also maintain three docs, editable on request: these Project Instructions, ROADMAP.md, and handoff docs (written when a session nears its context limit or a feature goes live).

## What the app is
A zero-data-exit PWA: intermittent fasting timer, photo food diary, simple workout log. Everything stays on-device. No accounts, no sync, no telemetry, no runtime CDNs. Optional AI photo check is off by default (later phase).

## Target platform
**iPhone, installed to the Home Screen, is the primary device.** Design and test for iOS Safari/WebKit first. Implications:
- Installed (standalone) PWA only. Browser-tab Safari can evict site data, so the app should detect a non-installed state and prompt to Add to Home Screen.
- No true background timers or scheduled local notifications. Web push needs a push server, which breaks zero-data-exit, so v1 has no notifications. Use an in-app open/closed indicator and recompute fast state from stored timestamps on every open/resume (visibilitychange).
- Camera: two file inputs, the reliable path on iOS. "Take photo" = `<input type="file" accept="image/*" capture="environment">` (camera only); "Choose photo" = the same without `capture` (Photos library / Files). getUserMedia is optional polish.
- No File System Access API. Backups go through the Web Share API (share sheet), see Backups.
- Keep IndexedDB writes small and frequent; resize photos on capture to save quota: photoBlob 1600px longest edge JPEG 0.8, thumbBlob 360px JPEG 0.7. Never store the original File (re-encoding also strips EXIF/GPS).
- iOS can reload the app while the camera is open: the meal sheet mirrors note/slot/time to sessionStorage and restores them on load (the unsaved photo can't be restored).

## Principles
- Offline-first. Every feature works in airplane mode except the optional AI check.
- Minimal friction: no mandatory fields. A photo alone is a valid meal entry.
- Logging prompts: a meal is logged by answering short questions, in this order: "What did you have?" (title), photo, meal slot, time, "How did you feel?" (optional 5-step rating), "Details" (optional). Save needs a title OR a photo; everything else is optional.
- Estimates, not scores: AI output is editable text; weight is shown as a 7-day rolling average, never single readings.
- Persist "window ends at HH:MM" style state as timestamps and recompute on open.

## Stack
- Vanilla HTML/CSS/JS, IndexedDB (photos as Blobs, entries), localStorage for settings only, service worker precaching the app shell.
- Hosting: public repo `tcjabc/photo-diary`, GitHub Pages via GitHub Actions. The repo must never contain personal data.

## Backups (low-friction, still zero-data-exit)
- Persistent storage: requested on the first meal save of each app load (result ignored). Settings › Backup and restore shows "Protected" / "Not guaranteed" (`navigator.storage.persisted()`), usage from `estimate()`, and a Protect button that reports the real result (iOS may decline).
- Zip library: fflate (MIT), vendored as `js/vendor/fflate.js` (the npm ESM browser build, byte-identical) with `js/vendor/fflate.LICENSE`. Loaded with `import()` only when a backup or restore starts; precached in `APP_SHELL`. Never load it from a CDN.
- Back up is two taps, because iOS needs a fresh tap for `navigator.share()`: "Back up" builds the zip (with progress), then "Share backup (X MB)" calls `navigator.share({ files: [file] })` (files only, no title/text) after `canShare`. Without file sharing: a download link with the same file. `lastBackupAt` is set only when the share resolves or the download link is tapped; a cancelled share sheet (AbortError) changes nothing.
- Format (formatVersion 1, spec in `docs/handoff/05-backups.md`): `photo-diary-backup-YYYY-MM-DD-HHMM.zip` with `data.json` (deflated) and `photos/<id>.jpg` / `thumbs/<id>.jpg` (stored). Meal records list `photo`/`thumb` paths instead of blobs. Settings in the backup are an allowlist (`BACKUP_SETTINGS_KEYS` in `js/backup.js`: theme, protocol); never add secrets to it.
- Restore is merge-only: validate everything first (zip, data.json, app, formatVersion, record shapes, every image present with the right size, CRC-32 and JPEG start), show a summary (date, counts, new vs already present), then add new ids in batches of 25; existing ids are skipped, nothing is deleted or overwritten. Backup settings are ignored. Fires `meals-changed` so Home and Diary refresh.
- Home reminder "Back up your diary": at least one entry and no backup in 7 days; × snoozes it for 24 h (`backupBannerSnoozedUntil`). In-app only, no notifications.
- Modules: `js/backup.js` (build), `js/restore.js` (validate + import), `js/backup-ui.js` (Settings section), `js/backup-reminder.js` (Home banner).
- Optionally encrypt the AI key with a passphrase (later, with the AI check).

## Reuse from the workout PWA (copy, don't link)
Reuse: ring SVG timer, timer state machine (running/paused/completed, persisted), settings + export patterns, manifest and service-worker scaffolding, dark/light theme. Drop its notification plumbing unless it works on iOS.
Rebuild fresh: the data model (timestamped media + notes), anything tied to interval rounds or beeps. The workout PWA repo stays untouched.

## Data model (sketch)
- fasts: id, startedAt, endedAt|null, protocolMinutes, completed
- meals: id, takenAt (epoch ms), slot ('breakfast'|'lunch'|'dinner'|'snack'), title?, feeling? (integer 1-5), note? (shown as "Details"), photoBlob?, thumbBlob?, aiAnalysis?, fastId?
  - New and edited meals have a title or a photo. Older entries may have only a note: lists show its first line as the title, and the edit sheet pre-fills Title with that line and Details with the rest (`splitLegacyNote`).
  - Feeling labels live in one constant, `FEELING_LABELS` in `js/meals.js` (1 Hungry, 2 Slightly hungry, 3 Satisfied, 4 Full, 5 Bloated).
  - title and feeling aren't indexed, so adding them needed no DB version bump.
- workouts: id, date, name, durationMin?, note? (quick note + duration only)
- weighIns: id, date, kg
- rules: weekStart, text
- settings (localStorage, `js/settings.js`): protocol, theme, lastBackupAt, backupBannerSnoozedUntil, installHintDismissed; later aiEndpoint, aiKey (never in backups)

## Scope
- v1: fast timer, photo entries, day grid, quick workout log, backup/restore.
- v2: weight trend, weekly review, in-fasting-window flags on meals.
- Later: AI check (user's own endpoint/key), filters, charts.

## Navigation and layout
- Tab bar: **Home, Diary, Settings** (hash routes `#home`, `#diary`, `#settings`). Home is the default; unknown or empty hashes show Home. Views are `<section data-view>` toggled by `js/app.js`, which fires a `viewchange` event (`detail.view`) that feature modules use to render on enter and free memory (blob URLs) on leave.
- Home ("My day"): Fast card (placeholder; the fasting timer renders into `#home-fast-body`), then a Today timeline, a Yesterday section (hidden when empty) and a "View full diary" link. The timeline is built from entry sources in `js/entries.js` (meals today; workouts and completed fasts are added there as new sources).
- Adding entries goes through the floating "+" (FAB, `js/fab.js`) on Home and Diary, not per-view Add buttons. Its menu holds Log meal, Log workout and Start fast; unbuilt items stay visible as disabled "Soon".
- One shared add/edit sheet per entry type, outside `<main>` (meals: `js/meal-sheet.js`). Saving or deleting dispatches a change event (`meals-changed`) that every view listens to, so whatever is showing refreshes.
- Shared building blocks: `js/rating.js` (`mountRating`, a reusable N-step rating; meals use it for feeling, a workout effort rating will reuse it with its own labels) and `js/entry-text.js` (card text: title, meta "Slot · time", chip, one details line), used by both Diary and the Home timeline.
- The install hint sits at the top of `<main>` in the page flow, so it never covers the FAB or lists.

## Deploys and versioning
- **On every deploy that changes any app-shell file, bump `js/version.js` only** (`self.APP_VERSION = 'YYYY.MM.DD-N'`, N = deploy number that day). `sw.js` imports it and derives its cache name from it; the browser byte-compares imported scripts, so the bump alone triggers an update. Don't add a separate version constant anywhere else.
- New shell files go in `APP_SHELL` in `sw.js` (paths relative). `pages.yml` copies `css/`, `js/` and `icons/` whole, so new files there need no workflow change.
- A new service worker waits. Settings shows "Update ready, tap to reload" (SKIP_WAITING, then one reload on controllerchange). It also activates by itself once the app is fully closed.

## Design
Functional first: clean, neutral, dark/light. Respect iOS safe areas and standalone display. A style pass comes after the features work. No branding work yet.

## Workflow
1. Plan the feature here. Update ROADMAP.md as needed.
2. Write a **Trace prompt** (CC maps the relevant code, reports back, changes nothing), then a **Build prompt** (CC implements). One feature per CC session.
3. Always deliver prompts in code blocks for copy-paste.
4. User does git commits and pushes manually. CC does not commit or push unless asked. No git worktrees.
5. When a feature is live, archive the CC session and write a handoff doc (what shipped, decisions, gotchas, next steps) for the next session. Keep handoffs in `docs/handoff/` in the repo.
6. Environment: Windows, PowerShell, repos under GitHubLocal. Personal GitHub uses the SSH alias remote: git@github.com-second:tcjabc/photo-diary.git
7. iOS testing happens on the real iPhone via the deployed GitHub Pages URL; desktop browsers can't reproduce iOS storage and camera behavior.

## Chat conventions
Concise and direct. Flag assumptions and open questions instead of guessing silently. Don't expand scope beyond the roadmap without asking.
