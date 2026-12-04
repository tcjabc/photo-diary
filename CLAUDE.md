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
- Estimates, not scores: AI output is editable text; weight is shown as a 7-day rolling average, never single readings.
- Persist "window ends at HH:MM" style state as timestamps and recompute on open.

## Stack
- Vanilla HTML/CSS/JS, IndexedDB (photos as Blobs, entries), localStorage for settings only, service worker precaching the app shell.
- Hosting: public repo `tcjabc/photo-diary`, GitHub Pages via GitHub Actions. The repo must never contain personal data.

## Backups (low-friction, still zero-data-exit)
- Request persistent storage (`navigator.storage.persist()`) on first meaningful use: done on the first meal save of each app load (result ignored).
- One-tap "Back up" button: builds a bundle (JSON + images, zipped with a vendored library) and opens the share sheet via `navigator.share({files})`, so the user can save to Files / iCloud Drive. Fallback: normal download.
- Gentle in-app reminder when the last backup is older than 7 days (shown on open, not a notification).
- Import/restore from a bundle.
- Optionally encrypt the AI key with a passphrase (later, with the AI check).

## Reuse from the workout PWA (copy, don't link)
Reuse: ring SVG timer, timer state machine (running/paused/completed, persisted), settings + export patterns, manifest and service-worker scaffolding, dark/light theme. Drop its notification plumbing unless it works on iOS.
Rebuild fresh: the data model (timestamped media + notes), anything tied to interval rounds or beeps. The workout PWA repo stays untouched.

## Data model (sketch)
- fasts: id, startedAt, endedAt|null, protocolMinutes, completed
- meals: id, takenAt (epoch ms), slot ('breakfast'|'lunch'|'dinner'|'snack'), note?, photoBlob?, thumbBlob?, aiAnalysis?, fastId? (at least one of note / photoBlob)
- workouts: id, date, name, durationMin?, note? (quick note + duration only)
- weighIns: id, date, kg
- rules: weekStart, text
- settings: protocol, aiEndpoint, aiKey, theme, lastBackupAt

## Scope
- v1: fast timer, photo entries, day grid, quick workout log, backup/restore.
- v2: weight trend, weekly review, in-fasting-window flags on meals.
- Later: AI check (user's own endpoint/key), filters, charts.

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
