# Handoff 05: Backup and restore, storage status, backup reminder

App version: `2026.12.04-5`. Commit: "Add backup and restore" (not pushed when this was written). Builds on handoff 04 (meal titles and feelings), which is live.

## What shipped

- **Settings › Backup and restore** (replaces the "coming soon" Data card):
  - **Last backup:** relative and absolute time, or "Never".
  - **On this device:** "30 entries · 25 photos".
  - **Storage:** "Protected" / "Not guaranteed" from `navigator.storage.persisted()`, plus "Using X MB" from `estimate()`.
  - **Protect** button when storage isn't persistent. It calls `persist()` and reports the real result. If declined, it says so and suggests keeping the app on the Home Screen and backing up.
  - **Back up** and **Restore from backup** buttons, full width and stacked, so they fit at 375px.
- **Back up (two taps):**
  - "Back up" builds the zip, with progress ("Preparing backup… 12 of 25 photos").
  - Then a "Share backup (0.6 MB)" button opens the share sheet with the file.
  - Without file sharing (`canShare` false, or no `navigator.share`), a "Download backup (X MB)" link offers the same file.
  - If the share fails with anything other than a cancel or "not allowed", the download link is offered instead.
- **Restore:**
  - Pick a .zip, then the app checks it with progress ("Checking backup… 12 of 25 meals with photos").
  - A summary follows: "Backup from …", counts per type with photos, and "N new, M already on this device".
  - Import or Cancel. Import runs in batches with progress, then reports "Imported 5 meals, skipped 25 already present."
- **Home reminder** "Back up your diary":
  - Shows when there is at least one entry and there's no backup, or the last one is more than 7 days old.
  - "Back up" opens Settings, scrolled to the section with Back up focused.
  - × snoozes it for 24 hours.
- **Shared layer:**
  - The install hint's styling is now a shared `.notice` class, which the reminder reuses.
  - `.compact` is now a generic small button, no longer limited to settings rows.
  - Link buttons (`a.button`) lose the underline, and `.button.primary` works on links too.

## Files

| File | Change |
|---|---|
| `js/vendor/fflate.js` (new) | fflate 0.8.3, the npm `esm/browser.js` build, byte-identical. npm integrity `sha512-tbZNuJrLwGUp3zshBtdy4W+ORxZuIh8a5ilyIEQDC5rY1f3U20JMry0Ll3WBzU58EZKsEuJFXhb5gwv8CsPvgA==` (verified against the downloaded tarball). The only URLs in it are in comments. |
| `js/vendor/fflate.LICENSE` (new) | Its MIT licence, verbatim. |
| `js/backup.js` (new) | `createBackup({ onProgress })` builds `{ blob, fileName, counts }`. Also format constants, `BACKUP_SETTINGS_KEYS`, `countEntries()`, `BACKUP_SAVED` event, `loadZipLibrary()` (the only `import()` of fflate). |
| `js/restore.js` (new) | `readBackup(file)` validates and returns a plan. `importBackup(plan)` does the merge. `BackupError` carries a user-facing message. Includes a CRC-32 check and a small central-directory reader for the CRCs. |
| `js/backup-ui.js` (new) | Settings section: status rows, Protect, the backup and share flow, the restore flow. `revealBackupSection()` for the reminder. |
| `js/backup-reminder.js` (new) | Home banner; `reminderDue()` is the pure rule. |
| `js/db.js` | New helpers: `getAllKeys`, `getMany`, `count`, `countMatching`, `addMany` (adds only and skips existing ids via ConstraintError). |
| `js/settings.js` | New key `backupBannerSnoozedUntil`. |
| `js/meals.js` | `notifyMealsChanged` is exported (was private), so restore can fire `meals-changed`. |
| `js/time.js` | `formatDateTime`, `formatRelative`, `fileStamp`. |
| `index.html`, `css/app.css`, `js/app.js` | Markup, styles (tokens only) and init calls for the section and the banner. |
| `sw.js`, `js/version.js` | 5 new shell files (including `js/vendor/fflate.js`); version `2026.12.04-5`. |

## Backup format (formatVersion 1)

A zip named `photo-diary-backup-YYYY-MM-DD-HHMM.zip` (local time of the backup).

| Entry | Compression | Content |
|---|---|---|
| `photos/<meal id>.jpg` | stored | the meal's `photoBlob` bytes, unchanged |
| `thumbs/<meal id>.jpg` | stored | the meal's `thumbBlob` bytes, unchanged |
| `data.json` | deflate (level 6) | see below; written last |

`data.json`:

```json
{
  "formatVersion": 1,
  "app": "photo-diary",
  "appVersion": "2026.12.04-5",
  "exportedAt": "2026-12-04T11:59:03.232Z",
  "exportedAtMs": 1796385543232,
  "counts": { "meals": 30, "fasts": 0, "workouts": 0, "weighIns": 0, "rules": 0, "photos": 25, "thumbs": 25 },
  "stores": {
    "meals": [
      { "id": "…", "takenAt": 1796385521585, "slot": "breakfast", "title": "…", "feeling": 3, "note": "…",
        "photo": "photos/<id>.jpg", "thumb": "thumbs/<id>.jpg" }
    ],
    "fasts": [], "workouts": [], "weighIns": [], "rules": []
  },
  "settings": { "theme": null, "protocol": "16:8" }
}
```

- Meal records are written as stored, except that `photoBlob`/`thumbBlob` (and any other Blob field) are dropped and replaced by `photo`/`thumb` paths when present. Meals are sorted by `takenAt`.
- `settings` is an allowlist (`BACKUP_SETTINGS_KEYS`: theme, protocol). It never includes `lastBackupAt` or future AI endpoint/key fields. Restore ignores it in v1.
- Since handoff 09 (water): `stores.water` holds `{ id, takenAt, ml }` records and `counts.water` their number; the settings allowlist adds `waterBottles` and `waterGoalMl`. Both are additions within formatVersion 1: a backup without `stores.water` restores as before, and invalid water records are skipped with a note.
- Since handoff 12 (weight): `stores.weighIns` holds `{ id, takenAt, kg }` records (kg 20-400, at most one decimal) and `counts.weighIns` their number. The store was always in backups (empty until now). Invalid weigh-ins (including the old `{ id, date, kg }` scaffold shape) are skipped with "N weigh-ins have an invalid time or weight and won't be imported."; backups without weigh-ins restore unchanged, and formatVersion stays 1.
- Since handoff 11 (drinks): meals may have a `drink` string (max 120 characters) and `drinkPhoto` / `drinkThumb` paths to `photos/<id>-drink.jpg` / `thumbs/<id>-drink.jpg` (stored, like meal photos). Still formatVersion 1. On restore an over-long drink is cut to 120, a non-string one is dropped, and a missing drink file is skipped, each with a note; the meal still imports.
- Since handoff 13 (water levels): water records may carry `kind` (`'amount'` or missing, `'level'`, `'refill'`), `levelMl`, `capacityMl`, `mealId` and `createdAt`, written as stored; the settings allowlist adds `dailyBottle`. Restore checks the kind, `ml` (integer 1-5000) for amounts, `levelMl` (integer 0-5000) for levels, `mealId` (a non-empty string), `capacityMl` and `createdAt`; anything else is skipped with "N water entries have an invalid time, kind, amount or level and won't be imported.". A `mealId` is kept even when the meal isn't in the backup or on the device. Older backups restore unchanged; formatVersion stays 1.
- Since handoff 15 (weekly review): `stores.rules` holds `{ id: 'rule-<weekStart>', weekStart (a Monday), text (1-140 characters, trimmed), followed ('yes' | 'partly' | 'no' | null) }` and `counts.rules` their number. The store was always in backups (empty until now). Invalid rules (a wrong id, not a Monday, empty or too long text, an unknown answer) are skipped with "N weekly rules have an invalid week, text or answer and won't be imported."; an import fires `rules-changed`. formatVersion stays 1.
- A reader must refuse `formatVersion` greater than it knows. A future format change bumps `formatVersion`, and the restore code then handles older versions explicitly.

## Decisions

- **Two-tap backup:** iOS only allows `share()` right after a user tap, and building the zip awaits IndexedDB and Blob reads, so the original tap's activation would be gone by the time `share()` runs.
- **Share only the file** (no `title`/`text`): on iOS, adding text makes "Save to Files" save an extra text file.
- **`lastBackupAt` is set only on success:**
  - when `share()` resolves, or when the download link is tapped;
  - not on cancel (AbortError), and not just because the zip was built.
- **Merge-only restore uses `add()`, not `put()`:**
  - Existing ids are counted as skipped at summary time.
  - If an id appears between the summary and the write, `addMany` swallows that ConstraintError, so nothing is ever overwritten.
- **Validation happens before the database is touched,** including reading every image once. This costs some time on large backups, but a damaged file is refused up front instead of failing halfway through an import.
- **The CRC check is my addition:**
  - fflate doesn't verify CRCs when it unzips. A file damaged in the middle (for example a half-synced iCloud copy) would otherwise import a broken photo.
  - The check reads CRCs from the central directory itself. If it can't (zip64, which these backups never are), it skips the CRC check and keeps the size and JPEG checks.
- **fflate lives in `js/vendor/`**, not a top-level `vendor/`, so `pages.yml` (which copies `css/ js/ icons/`) needed no change.
- **Settings in a backup are ignored on restore** (per the build prompt).

## Gotchas

- **The test for a bad CRC must flip bytes inside the original zip.** Re-zipping modified files with fflate writes a fresh, matching CRC. I made this mistake once while testing.
- **The dev service worker serves stale files** after edits until it is unregistered or the version changes. When testing locally, unregister it and delete the `photo-diary-*` caches after each edit.
- **On desktop Chromium in the in-app browser there is no `navigator.share`,** so the download link appears. That is expected.
- **The download link:** tapping it sets `lastBackupAt` straight away, because the browser gives no "saved" signal. Its click handler only changes text (the Cancel button becomes "Done") and never moves the link, which could cancel the download.

## Scalability notes

- **Restore reads the whole zip into memory once** (`File.arrayBuffer()`); fflate's `unzipSync` needs it in one array.
  - Images are extracted 25 meals at a time with `filter`, so decoded images stay bounded.
  - The zip bytes themselves don't: a 300 MB backup needs about 300 MB of RAM, plus each batch.
  - On an iPhone, a very large backup (hundreds of MB) could make WebKit kill the page during restore.
  - The fix, when needed: read the central directory and each entry with `File.slice()` instead of loading the whole file. `restore.js` already parses the central directory for CRCs, so this is a contained change.
- **Backup:** meals are read 25 at a time, and each image is added to the zip as it's read. Zip output is folded into Blob parts every 4 MB, so peak memory is roughly one 4 MB buffer plus one image. Safari may still hold the final Blob in memory, since it doesn't page Blobs to disk the way Chrome does, so the finished backup costs its own size in RAM until it's shared.
- **Each restore batch calls `unzipSync`,** which walks the whole central directory (the cost grows with the square of the file count, but it's tiny at realistic sizes).
- **Format limit:** without zip64, about 65,000 files (about 32,000 meals with photos) and 4 GB per archive.

## Tests run (in-app browser, 390px and 375px)

- 30 generated meals (25 with an 800×600 JPEG and a thumb, mixed titles, feelings, notes and one legacy note-only entry).
- **Backup:** 51 entries; images stored and data.json deflated. My own central-directory parser plus CRC-32 matched every entry. All 25 photos and thumbs were byte-identical to the database. No blob fields in data.json; settings held only theme and protocol. Meals were sorted by time, and the file name used local time.
- **Clear and restore:** the database matched the original exactly: every field, every time, and the type, size and CRC of every image.
- **Restore again:** "Imported 0 meals, skipped 30 already present." Nothing changed.
- **Partial merge:** with 5 meals deleted and one edited, 5 were imported and 25 skipped. The local edit was kept, and the deleted photos came back.
- **Rejected with a clear message, database unchanged:**
  - truncated zip;
  - text file;
  - empty file;
  - zip missing a photo;
  - formatVersion 2;
  - another app's data.json;
  - no data.json;
  - invalid JSON;
  - a photo replaced with non-JPEG bytes;
  - a meal with a bad `takenAt`;
  - a byte flipped inside a photo in the original zip (CRC).

  The buttons were never left stuck.
- **Share (stubbed):**
  - AbortError gives "Share cancelled…", leaves `lastBackupAt` null and keeps the Share button.
  - A successful share sets `lastBackupAt` and shows "Backup saved."
  - A TypeError falls back to the download link; tapping it (with the actual download blocked) sets `lastBackupAt`.
  - The shared data was `{ files: [one application/zip File] }` only.
- **Offline (dev server stopped, network confirmed down):** backup, clear, then restore all worked from the service worker cache, with fflate loaded lazily from the cache.
- **Reminder:**
  - The rule gives these results:

    | Case | Shown? |
    |---|---|
    | No entries | no |
    | Never backed up | yes |
    | Last backup 6 days ago | no |
    | Exactly 7 days ago | no |
    | 8 days ago | yes |
    | Snoozed | no |
    | Snooze over | yes |

  - On the page: it shows "Last backup 8 days ago." The × hides it and sets the snooze 24 h ahead, and it stays hidden on return to Home. It reappears once the snooze has passed (simulated) and stays hidden after a backup 6 days ago or with an empty database. "Back up" scrolls to the section and focuses the button.
- **Storage:** declined `persist()` shows the honest note and "Try again". A granted one (stubbed) shows "Protected" and hides the row.
- **375px:** nothing overflows on Home or Settings, including with a summary open. Buttons are 44px or taller (Back up and Restore 343×49, Protect 72×44, banner Back up 77×44 and × 44×44).
- **Cleanup:** all test data, settings, the temporary cache and the service worker were cleared.

## Not testable here (iPhone)

The real iOS share sheet, Save to Files and iCloud Drive, picking a zip from Files, `persist()` on iOS, memory on a large real backup, and the download fallback in standalone mode (iOS shouldn't need it, because `canShare` with a zip should be true).

## Next steps

Fasting timer in the Home Fast card and "Start fast", then the quick workout log. The backup already includes `fasts`, `workouts`, `weighIns` and `rules`, and the entry counts and reminder cover them, so new stores need no backup changes as long as they hold no Blobs. A new store with Blobs needs the same path treatment meals get.

## iPhone test list

1. Settings → Check for updates → "Update ready, tap to reload" → the version shows `2026.12.04-5`.
2. Settings › Backup and restore: Last backup "Never", the counts match your diary, and Storage shows "Protected" or "Not guaranteed" with a usage figure. If "Not guaranteed", tap Protect and note what it says.
3. Home shows "Back up your diary". Tap Back up: Settings opens at the section.
4. Tap Back up: progress counts your photos, then "Share backup (X MB)" appears.
5. Tap Share backup and close the share sheet without choosing anything. The message says the backup wasn't saved, Last backup is still "Never", and the Share button is still there.
6. Tap Share backup → Save to Files → iCloud Drive (make a folder such as "Photo Diary backups") → Save. "Backup saved." appears and Last backup shows "just now". Also try Save to Files → Cancel inside the Files picker, and note whether the app then says "Backup saved." (iOS may report success once an option is chosen).
7. In the Files app, the zip is there with the expected name and size. Tap it: iOS can preview or unzip it. The photos folder contains your photos, and data.json is present.
8. Home no longer shows the reminder.
9. Restore from backup → pick that zip in Files: the summary shows the date, your counts and "0 new, N already on this device". Import → "Imported 0 meals, skipped N already present."
10. Delete one meal (with a photo) → restore the same zip → "1 new" → Import → the meal is back with its photo, title, feeling and time.
11. Pick a non-zip file (for example a PDF in Files): a plain "isn't a Photo Diary backup" message, and nothing changes.
12. Airplane mode: Back up → Share → Save to Files (On My iPhone) works; restoring from that file works.
13. With your real photo count, note how long Back up and the restore check take, and whether the app stays responsive.
