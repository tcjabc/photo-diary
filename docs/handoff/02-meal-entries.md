# Handoff 02: meal entries and day view

- **Date:** 2026-12-04
- **Commit:** "Add meal entries and day view" (on `main`, not yet pushed at time of writing)
- **Roadmap:** ticked "Photo meal entry" and "Day-grouped grid/archive view"
- **Trace it was built from:** `docs/trace-meal-entries.md`

## What shipped

- **Diary tab:**
  - "Add meal" button.
  - Entries grouped by local calendar day, newest day first; entries within a day in time order.
  - Day headings: "Today · Fri 4 Dec", "Yesterday · …", then "Wed 2 Dec" (the year is added outside the current year).
  - Photo entries are tiles in a 2-column grid, with slot + time beneath and the note cut to 2 lines.
  - Text-only entries are full-width rows (slot, time, note cut to 3 lines).
  - Empty state.
  - Paged newest-first, 30 entries at a time, with a "Show older" button.
- **Add/edit sheet** (`<dialog id="meal-sheet">`, outside `<main>`):
  - "Take photo" (`capture="environment"`) and "Choose photo" (library), shown as `<label class="button">` wrapping hidden file inputs.
  - Preview of the full 1600px photo, plus "Remove photo".
  - Slot segmented control (radios): Breakfast / Lunch / Dinner / Snack.
  - Time: `datetime-local`, defaults to now, editable for backdating.
  - Note textarea, optional.
  - Save is disabled until there's a photo or a non-empty note, and while a photo is processing or saving.
  - Edit mode (tap any entry): change the note, slot or time; replace or remove the photo; Delete (with `confirm()`).
  - Closes with Cancel, ×, Escape or a backdrop tap.
- **Photo pipeline** (`js/image.js`):
  - Decode with `createImageBitmap(file, { imageOrientation: 'from-image' })`. If that throws, fall back to `<img>` + `decode()`.
  - Draw to a canvas: longest edge 1600px, JPEG 0.8 → `photoBlob`.
  - Make the thumbnail from that 1600px canvas: 360px, JPEG 0.7 → `thumbBlob`.
  - Canvases are reset to 0×0 and bitmaps closed afterwards. Transparent areas become white.
- **Draft safety:**
  - While the sheet is open, the note, slot, time, mode and id are mirrored to `sessionStorage['photo-diary.mealDraft']`.
  - On load, a draft switches to `#diary` and reopens the sheet.
  - The draft is cleared on any close.
  - If a new photo had been picked but not saved, the sheet says it was lost.
- **Persistent storage:** `navigator.storage.persist()` is requested once per app load, on the first successful save. The result is ignored.

## Files

| File | Change |
|---|---|
| `js/diary.js` | **new**: list rendering, paging, blob-URL lifecycle, sheet, draft |
| `js/meals.js` | **new**: `SLOTS`, `slotLabel`, `defaultSlotFor`, get/save/delete, `listMealsNewestFirst`, `requestPersistOnce` |
| `js/image.js` | **new**: `processPhoto(file) → { photoBlob, thumbBlob }` |
| `js/time.js` | + `dateKey`, `dayRange`, `formatTime`, `formatDayHeading`, `toDateTimeLocal`, `fromDateTimeLocal`; `todayString()` now = `dateKey(Date.now())` |
| `js/db.js` | + `getPageByIndex(store, index, {range, direction, limit})` (cursor-based); schema comment updated. **DB version unchanged (1)** |
| `js/app.js` | imports `initDiary()`; `showView()` dispatches a `viewchange` CustomEvent (`detail.view`) |
| `index.html` | Diary header + list + "Show older"; the sheet `<dialog>` |
| `css/tokens.css` | + form, sheet, overlay (per theme) and diary tokens |
| `css/app.css` | + `.button`, `.visually-hidden`, `.link-button`, `.view-header`, `.field*`, `.input`, `.form-error`, `.segmented`, `.sheet*`, `.photo-*`, `.day-group`, `.meal-*`, `.load-more` (tokens only) |
| `sw.js` | `VERSION` `v1` → `v2`; `APP_SHELL` + `diary.js`, `image.js`, `meals.js` |
| `pages.yml` | unchanged (it copies `js/` and `css/` whole) |

## Decisions

- An entry needs a photo **or** a note; everything else is optional.
- `takenAt` is always epoch ms. If the time field still shows the original minute, the exact original timestamp (seconds and ms) is kept. That way, saving without touching the time keeps the exact capture time, and editing only the note doesn't round the time.
- Slot default by local time: before 10:30 breakfast, 10:30–15:00 lunch, 15:00–17:00 snack, 17:00–21:30 dinner, otherwise snack.
  - For a **new** entry, changing the time re-picks the slot until you pick a slot yourself.
  - In **edit** mode the stored slot is kept.
- Only `photoBlob` and `thumbBlob` are stored, never the original `File`. Re-encoding strips EXIF, including GPS (checked: no APP1 segment in the stored JPEG).
- Add/edit is a `<dialog>`, not a route. `viewFromHash()` would send an unknown hash to Fast.
- `meals.js` was added beyond the planned `diary.js` / `image.js`, to keep IndexedDB and slot logic out of the UI module.

## Gotchas

- **Bump `js/version.js` (`APP_VERSION`) on every deploy that changes a shell file** (replaced the old `VERSION` constant in `sw.js` in handoff 03). It's cache-first, so without a bump installed iPhones keep the old JS/CSS. During local testing, unregister the SW and clear caches after edits, or the old files keep being served.
- **Blob URLs:**
  - Thumbnails get a URL only when an IntersectionObserver sees them near the viewport (300px margin).
  - All list URLs are revoked on every re-render and when leaving the Diary tab, which also empties the list.
  - The sheet preview URL is revoked when the photo changes or the sheet closes.
  - Check: after leaving the tab, 0 live URLs; on screen, only visible tiles had URLs (3 of 36).
- **`dialog` `close` event is async** (and heavily delayed in a hidden/background tab). `closeSheet()` runs the cleanup right away; the `close` listener runs it again (idempotent) and ignores a late event if the sheet was reopened.
- **Paging uses an inclusive upper bound plus de-duplication by id.** Backdated entries are minute-precise, so several meals can share a `takenAt`. Tested with 70 seeded meals including 3-way ties: 30 → 60 → 72, no duplicates.
- **`db.transaction()` work must stay synchronous:** `processPhoto()` runs before `saveMeal()`.
- **The install hint covers the bottom of the list** until dismissed (it's fixed above the tab bar; `.app-main` bottom padding doesn't include it). It existed before this feature; consider adding hint height to the padding if it gets in the way.
- **Draft restore depends on `sessionStorage` surviving an iOS web-process reload.** It does in Safari tabs; it's unverified in a standalone Home Screen app (see test list).

## Verified in the desktop in-app browser (375×812)

Text-only entry; photo-only entry; photo + note; backdated entry (moved to "Yesterday", slot auto → Dinner); edit (slot, note, time; blobs and exact `takenAt` kept); remove photo disables Save when there's no note; delete with confirm; Cancel / backdrop / Escape close and clear the draft; draft restore after reload; unreadable file shows an error; offline reload (server stopped) serves the shell from the `photo-diary-v2` cache and renders the list; EXIF orientation 6 test JPEG (3000×2000) → stored 1067×1600 + 240×360, upright; paging and blob-URL counts as above. Test data cleared afterwards.

**Not verifiable on desktop:** iOS camera/library pickers, HEIC handling, iOS memory limits, standalone-mode reload during camera use, keyboard over the bottom sheet.

## Test on iPhone (installed Home Screen app, after deploy)

1. **Update arrives:** after deploying, open the app twice. The second launch should show the Diary "Add meal" button (`v2` cache).
2. **Take photo:** the camera opens directly. Portrait and landscape shots, and the front camera, come out **upright** in the preview and tile.
3. **Choose photo:** the library opens. Pick a HEIC photo, a Live Photo, a screenshot (PNG) and a large 48 MP photo if your phone has one. Each should save, or show "Couldn't read that photo", never fail silently.
4. **Several big photos in a row** (5–10), then scroll the Diary: no reload, no crash.
5. **Draft restore:** type a note, tap Take photo, and while the camera is open force-quit or wait for iOS to unload the app. On return, the sheet should reopen with the note (and a "photo was lost" message if a photo had been taken but not saved).
6. **Keyboard:** with the sheet open, tap Note. The field and the Save button stay reachable (scroll inside the sheet). No zoom on focus.
7. **Time picker:** set the time to yesterday evening; the entry appears under "Yesterday" and the slot switched to Dinner.
8. **Edit/delete:** tap a tile, change the slot, save; delete with the confirm dialog.
9. **Escape-equivalents:** tap the dark backdrop above the sheet to close it.
10. **Offline:** airplane mode, relaunch, add a text-only entry and a photo entry.
11. **Storage:** in Safari Web Inspector (Mac) run `await navigator.storage.persisted()` and `await navigator.storage.estimate()` after a few saves.
12. **Memory (optional, Mac Web Inspector):** switch between Diary and Fast a few times; memory should drop when leaving Diary.

## Next steps

- Fasting timer (roadmap next), which will use `formatHMS` and the ring, and needs a `visibilitychange` recompute that must **not** close or re-render the meal sheet.
- Backups: include `photoBlob` + `thumbBlob` per meal; `putMany({ meals }, { replace: true })` already restores in one transaction.
- v2: "Flag meals taken inside the fasting window" can use `fastId` (indexed, currently unused) or compare `takenAt` with fasts.
- Optional: a full-screen photo viewer (today the sheet preview shows the full 1600px image with `object-fit: contain`).
