# Handoff 06: Fasting timer

App version: `2026.12.05-1`. Commit: "Add fasting timer" (not pushed when this was written). Builds on handoff 05 (backup and restore). Planned from `docs/trace-fast-timer.md`.

## What shipped

- **Home Fast card** (`js/fast-card.js`), replacing the placeholder:
  - **Not fasting:** "Not fasting", "Last fast ended 3 hours ago" (or "No fasts yet"), "Default protocol: 16:8" and a Start fast button. Chip: Eating window.
  - **Fasting:** a compact ring (176px, `--ring-size-compact`) with elapsed H:MM:SS inside, then "12:59:19 remaining", "16:8 fast · goal 16h", "Eating window opens at 13:47" (or "tomorrow at …", a weekday, or a date), and Edit + End fast. Chip: Fasting.
  - **Goal reached:** the ring is full in the success colour (`--ring-complete`), its label reads "Goal reached", the line below shows "+1:01:05 over goal" and "Eating window opened at …". End fast and Edit stay. Chip: Goal reached.
- **Fast sheet** (`js/fast-sheet.js`, `<dialog id="fast-sheet">`), one dialog with four modes:
  - **Start:** protocol picker (defaults to the setting, can be overridden for this fast) and a start time (defaults to now; may be earlier; never in the future). A live line says when the eating window opens.
  - **End:** "Started …, 16:8", an end time (defaults to now; after the start; never in the future) and a live line: "17h 0m fast (16:8): goal reached." or "…: ended early, 7h 0m short of the goal."
  - **Edit (active):** start time and protocol; Discard (with a confirm) deletes a fast started by mistake.
  - **Edit (ended):** start, end and protocol; Delete (with a confirm). `completed` is recomputed on save.
- **Timeline and Diary:** ended fasts appear at their `endedAt` as "Fasted 16h 12m", "16:8", a "Goal reached" / "Ended early" chip and "Fri 20:00 – Sat 12:16". The active fast is only on the Home card. Fasts have a green timeline dot.
- **Diary** now loads every entry type from the shared entry sources in 14-day windows. The first window ends on the day of the newest entry; "Load more" (was "Show older") adds the 14 days ending on the next older entry, so empty stretches are skipped. The meal grid and row look is unchanged; fasts are full-width rows.
- **FAB:** the third item is live. It reads "Start fast" or "End fast" (refreshed every time the menu opens) and opens the matching sheet.
- **Settings › Fasting:** the read-only row is now a picker (16:8 / 18:6 / 20:4 / Custom, plus "Fasting hours (1–48)" for Custom). It saves as you pick; invalid hours show an error and save nothing.
- **Shared sheet code** (`js/sheet.js`): `createSheet` (open/close, backdrop, `[data-sheet-close]`, Escape, onClosed once per open), `createDraftStore` (sessionStorage draft) and `timeFromInput` (keep the exact stored time while the minute shown is unchanged). The meal sheet now uses it; its behaviour is unchanged.
- **Backup/restore:** `customFastHours` is in the backup settings allowlist. Restore validates fast records and never creates a second active fast (rules below). Any import that added something refreshes every view.

## Files

| File | Change |
|---|---|
| `js/fasts.js` (new) | Data layer: `PROTOCOLS`, `protocolMinutes`, `protocolLabel`, `protocolFromMinutes`, `defaultProtocol`, `fastProgress`, `isCompleted`, `describeFast`, `isValidFastRecord`, reads (`loadFastState`, `getActiveFast`, `listEndedFastsInRange`, `latestEndedFastBefore`), writes (`startFast`, `endFast`, `editFast`, `deleteFast`, `importFasts`), `FASTS_CHANGED`, `peekActiveFast` cache, `FastError`. |
| `js/fast-card.js` (new) | Home card, tick loop, resume handling. |
| `js/fast-sheet.js` (new) | The four-mode sheet; `openFastAction`, `openEditActiveFast`, `openFastForEdit`. |
| `js/fast-settings.js` (new) | Settings › Fasting picker. |
| `js/protocol-picker.js` (new) | Segmented protocol control + custom hours, used by the sheet and Settings. |
| `js/sheet.js` (new) | Shared sheet plumbing (see above). |
| `js/meal-sheet.js` | Moved onto `js/sheet.js`; no behaviour change. |
| `js/entries.js` | Fast source; every source now also has `latestBefore(ms)` and entries carry `metaWithTime` (Diary has no time rail). New `latestEntryBefore`. |
| `js/diary.js` | Rewritten onto entry sources with 14-day windows. |
| `js/fab.js` | Live fast item with a state label. |
| `js/meals.js` | `latestMealBefore`. |
| `js/time.js` | `formatDuration`, `formatWhen`, `formatTimeRange`. |
| `js/settings.js` | `customFastHours` (default 24); `setSetting` fires `settings-changed`. |
| `js/restore.js`, `js/backup.js`, `js/backup-ui.js`, `js/backup-reminder.js` | Fast restore rules and notes; allowlist; counts and reminder listen to `fasts-changed`. |
| `js/app.js`, `js/home.js` | Init calls; the boot-time protocol text dump is gone. |
| `index.html`, `css/app.css`, `css/tokens.css` | Card header with chip, fast sheet markup, Settings picker, styles. New tokens `--ring-size-compact`, `--text-ring-compact`, `--ring-complete`, `--input-narrow`. `--ring-track` is now `--border` in both themes (it vanished against cards in dark mode). `.link-button` has a 44px minimum width. |
| `sw.js`, `js/version.js` | 6 new shell files; version `2026.12.05-1`. |

## Decisions

- **One active fast.** `startFast` scans the store and adds in one readwrite transaction (IndexedDB serialises those per store, also across tabs). The sheet never offers Start while a fast runs; the FAB and the card open the End sheet instead.
- **No `endedAt` index, no DB version bump.** The active fast and timeline ranges come from `getAll` + filter. Fasts are about one small record a day, so this is cheap for years of data.
- **Everything is derived.** Elapsed, remaining, overtime and the eating-window time come from `startedAt`, `protocolMinutes` and `Date.now()`. The window time is `startedAt + protocolMinutes * 60000`, so DST never shifts it.
- **Ticking** runs only while Home is showing, the page is visible and a fast is active. The timeout is aligned to just past the next whole second. Resume (visibilitychange, pageshow, focus) reloads from IndexedDB and repaints at once.
- **Accessibility:** the ring's `aria-valuetext` ("5h 12m fasted, 10h 48m remaining") changes once a minute. No `aria-live` on the ticking numbers.
- **"Now" fields:** in start and end mode, a time field left as it opened means the moment Start / End fast is tapped, not the minute shown. In edit modes, an untouched field keeps the exact stored timestamp (seconds included).
- **Protocol labels:** presets and custom targets under 24 h in whole hours read "16:8" / "22:2"; longer ones read "30h". An edited fast keeps its exact `protocolMinutes` unless the picker is touched.
- **Custom hours default to 24.** The setting is only the default for the next fast; changing it never touches past or running fasts.
- **Restore rules** (`planFasts` in `restore.js`):
  - Invalid fast records (non-number `startedAt`; `endedAt` not null and not greater than `startedAt`; `protocolMinutes` not a positive integer) are skipped and counted in the summary.
  - If this device already has an active fast, the backup's active fast is skipped and the summary says so. `importFasts` checks again inside the write transaction, in case a fast was started after the summary.
  - With no local active fast, a backup's active fast that started more than 48 h before the import is imported as ended at the backup's `exportedAtMs` (completed computed). If `exportedAtMs` is missing or not after the start, it ends at its target or now, whichever is earlier. A newer one is imported as active.
  - Only the newest active fast in a backup is considered; any others are skipped and reported.
  - `completed` is recomputed for imported fasts.
- **Refresh after import:** any import that added records fires both `meals-changed` and `fasts-changed`.
- **Overlapping fasts aren't prevented** when editing ended fasts (for example moving a start back over an earlier fast). Not in scope; mention if it should be.

## Gotchas

- **The dev service worker serves stale modules.** After editing, unregister it and delete the `photo-diary-*` caches before reloading (same as handoff 05).
- **In the in-app browser the dialog `close` event can arrive late** (it waits for a rendering frame while the pane is in the background). A test that closes a sheet and checks the draft at once can see it still there; it clears when the event fires. Real taps aren't affected.
- **`time.js` formatters are built once at load,** so a time-zone change while the app stays alive keeps the old zone for clock text until a reload (noted in the trace, unchanged).
- **The `Date.now()` mock pattern** for tests: override `Date.now` in the page, then dispatch `visibilitychange`; the card reloads and repaints from the stored timestamps.

## Tests run (in-app browser, 390px and 375px)

- **Start:** now (via the FAB; `startedAt` equals the tap time), 10 h ago, 3 h ago. A future start shows "The start can't be in the future." and disables Start. Custom hours: empty and 60 rejected; 14 accepted ("14:10 fast").
- **Card:** the ring and times were correct (10 h of 16 h = 62%, remaining, "opens at"). It ticked once a second and stopped while hidden. With the clock advanced 7 h while hidden, showing the page jumped straight to 17:01:02 with no drift: Goal reached, ring full and green, "+1:01:02 over goal", aria-valuetext correct.
- **Guard:** calling `startFast` while one was active threw "A fast is already running…"; the store still held one fast.
- **Edit active:** protocol 16:8 → 18:6 and an earlier start saved; a future start was refused. (This found a bug: the edit passed the wrong key and dropped `protocolMinutes`. Fixed, and `editFast`/`startFast` now validate records.)
- **End:** a future end and an end before the start were refused with messages. An edited end (1 h ago) saved "ended early". Draft restore: change the end time, reload, and the End sheet reopened with the edited value.
- **Discard:** cancelling the confirm kept the fast and the sheet; confirming deleted it, and the card went back to Eating window.
- **Ended fasts:** "Fasted 11h 0m · 18:6 · Ended early · 12:45 – 23:45" in Yesterday at 23:45. Editing an ended fast to 17 h set `completed` true and showed "Goal reached" with "Fri 7:46 – Sat 0:46". Delete from a Diary tap worked; Diary refreshed and kept its loaded range.
- **Diary:** with 36 meals and 18 fasts over 45 days (a 9-day gap): first window 14 days (5 Dec → 22 Nov); Load more → 14 Nov; Load more skipped the gap → 23 Oct; Load more still offered. No active fast in Diary or the timeline. No overflow at 375px.
- **FAB:** "Start fast" with no fast, "End fast" with one; each opened the right sheet.
- **Settings:** 20:4 saved; Custom pre-filled 24 and saved; 0 showed the error and saved nothing; 30 saved. Home showed "Default protocol: 30h", the Start sheet defaulted to Custom 30, and overriding to 18:6 for one fast left the setting alone. Segments and the hours field are 44px tall.
- **Meal regression:** title only, photo only (save enabled after processing), title + photo + feeling 4; edit with the feeling cleared (tap again) and a new title; backdrop close and close both cleared the draft; draft restore after reload (title, feeling 2, details, photo still shown); Delete.
- **Backup round trip:** 38 meals (13 photos) + 20 fasts (1 active) → cleared → restored. The fast records were identical and the active fast kept running ("will continue on this device").
- **Restore cases:**
  - Active-fast conflict: "1 fast in progress won't be imported, because a fast is already running…". The ended fast in the same backup was imported; still exactly one active fast.
  - Stale active (started 60 h ago, backup exported 3 h ago): imported as ended at the export time, completed true; it showed in Yesterday as "Fasted 57h …".
  - Invalid records (end before start, target 0, string start, target 16.5): all 4 skipped and reported; the valid one imported with `completed` computed.
  - Fasts-only import fired `meals-changed` and `fasts-changed`; Settings counts went from 62 to 63 entries.
  - A fresh (5 h) active fast with none locally was imported as active.
- **Helpers:** "at 22:30", "tomorrow at 13:30", "Mon at 13:30", "Tue 15 Dec at 21:30", "yesterday at 23:30"; ranges across days; labels 16:8 / 18:6 / 20:4 / 22:2 / 24h / 30h / 16h 30m.
- **Offline:** with the dev server stopped (confirmed down), a reload ran entirely from the service-worker cache (version `2026.12.05-1`), with the active fast ticking and the timeline intact.
- **Light theme:** the ring track, chip and timeline dots are all visible.
- **Cleanup:** the database, settings, sessionStorage, caches and the service worker were all cleared.

## Not testable here (iPhone)

Real backgrounding and screen lock in the installed app, iOS killing and relaunching it, an overnight fast across real midnight, the iOS datetime picker in the sheets, and VoiceOver on the ring.

## Next steps

Quick workout log (the FAB item is still "Soon"). Add a `workouts` source to `js/entries.js` with `list`, `latestBefore`, `open` and `changeEvent`, and Home and Diary pick it up. Reuse `js/sheet.js` for its sheet and `mountRating` for an effort rating.

## iPhone test list

1. Settings → Check for updates → "Update ready, tap to reload" → version `2026.12.05-1`.
2. Settings › Fasting: pick 18:6, then Custom with 20 hours, then back to 16:8. Each choice sticks after closing and reopening the app.
3. Home card: "Not fasting", "No fasts yet", "Default protocol: 16:8", chip "Eating window".
4. + → Start fast: the sheet opens with 16:8 and now. Tap the start time and try a time later today: the error shows and Start is disabled. Pick 10 hours ago → Start. The ring shows about 10:00:xx, "5:59:xx remaining", and the eating window time is right.
5. Lock the phone for a few minutes, then unlock: the timer is right straight away, with no catch-up counting.
6. Swipe the app away completely, reopen it: the same fast is running at the right time.
7. Edit (on the card): change to 18:6 → Save: the remaining time grows by 2 h.
8. + now reads "End fast". Tap it, set the end time to 30 minutes ago → End fast. The card shows "Not fasting · Last fast ended 30 minutes ago", and Today shows "Fasted …" with Ended early.
9. Tap that fast in Today: edit the start to make it longer than 16 h → Save: the chip turns to Goal reached. Then Delete it (confirm).
10. Start a fast, then Edit → Discard → confirm: the card goes back to Not fasting and nothing appears in Today.
11. **Overnight fast:** start a 16:8 fast in the evening (for example 20:00). Check the card says "Eating window opens tomorrow at 12:00". Leave the app closed overnight. In the morning, open it: elapsed is right, and "opens at 12:00" (no "tomorrow" now). After 12:00, open it: Goal reached, green ring, "+…" overtime. End it: it appears in Today at the end time with "Thu 20:00 – Fri 12:xx".
12. **Backgrounding:** while a fast runs, switch to other apps for an hour (or longer), then come back: the time is correct at once. Also try taking a meal photo with the camera mid-fast and coming back: the fast is unaffected.
13. Diary shows ended fasts as rows among your meals, the running fast does not appear, and "Load more" appears once you have more than 14 days of entries.
14. Back up (with a fast running), then Restore the same file: "already on this device", nothing changes, and still one fast running.
15. VoiceOver on the ring: it reads "x h y m fasted, … remaining" and doesn't chatter every second.
