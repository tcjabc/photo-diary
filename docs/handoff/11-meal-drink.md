# Handoff 11: Drink field and photo on meals

App version: `2026.12.05-6`. Commit: "Add drink field and photo to meals" (not pushed). It builds on handoff 10, and the plan is shared, in `docs/plan-eating-window-drink.md`. There is no IndexedDB change.

## What shipped

- **Data** (`js/meals.js`): meals gain an optional `drink`, plus `drinkPhotoBlob` and `drinkThumbBlob`.
  - `drink` is trimmed and capped at `DRINK_MAX` = 120 characters (`normalizeDrink`).
  - The drink photo uses the same pipeline as the meal photo (`processPhoto`: 1600px at 0.8, and a 360px thumb at 0.7).
  - A meal needs at least one of a title, a photo, a drink or a drink photo (`hasMealContent`).
  - Older meals are untouched, and drinks never count as water.
- **Meal sheet:** a Drink section sits below the meal photo.
  - "What did you drink?" is 16px, `maxlength` 120, and Return closes the keyboard.
  - "Add drink photo" is one file input without `capture`; on iOS that offers the camera and the library. Once picked, it shows as a 4rem thumbnail with **Replace** and **Remove** (each 130×49 at 375).
  - The thumbnail's blob URL is revoked on replace, remove and close.
  - Edit mode keeps the existing drink data. Clearing the text or removing the photo deletes those fields on save, and Delete removes the whole meal.
  - The draft restores the drink text. A drink photo picked but not saved is lost on an iOS reload, like the meal photo, and the sheet says "…the new drink photo was lost. Please add it again."
- **Display:**
  - **Title fallback** (`describeMeal`) is the title, then the drink, then an older entry's note first line, then the slot.
  - **Home rows:** the collapsed row stays one line, and a drink-only meal shows its drink as the title. Expanded rows have a "Drink" fact with the text and the drink thumbnail, created on expand and revoked on collapse (rows now keep a list of URLs).
  - **Diet cards:** a "🥤 Sparkling water" line (one line, with an ellipsis).
    - It reads "🥤 Drink" when the drink is already the title or there's only a drink photo.
    - A small drink thumb sits on the right when the card image is the meal photo.
    - With no meal photo, the drink photo is the card's tile image.
  - **Screen-reader labels** add "drink …" and "with photo and drink photo".
- **Backup** (`js/backup.js`):
  - `drinkPhoto` and `drinkThumb` paths point at `photos/<id>-drink.jpg` and `thumbs/<id>-drink.jpg`, stored uncompressed. The drink text sits on the meal in `data.json`.
  - One `MEAL_IMAGES` table drives the export. formatVersion stays 1.
- **Restore** (`js/restore.js`, `checkDrink`):
  - Over-long text is cut to 120 characters, and a non-string drink is dropped.
  - A missing drink image file is skipped.
  - Each case gets a summary note, and the meal still imports.
  - Backups without drinks restore unchanged. A damaged drink image is still refused, like any damaged image.

## Decisions I made

- **The cup emoji is 🥤** (cup with straw), shown on Diet cards only. Home rows use the word "Drink" as the fact label.
- **The drink beats an older entry's note as the fallback title.** A meal with a drink and Details but no title shows the drink and keeps Details as details. The edit sheet's legacy split (first note line into Title) skips meals that have a drink.
- **A drink-only meal's expanded row still shows "Drink: Green tea",** even though that's also the row's title, so every drink has the same place in the panel.
- **A photo-only drink shows just the thumbnail** in the Home panel, and "🥤 Drink" on its Diet card.
- **Photo counts include drink photos:** Settings "N photos", "Backup ready: …, N photos" and the restore summary "4 meals (2 photos)".
- **A missing drink file isn't "incomplete".** Unlike meal photos, it's skipped with a note, as the brief asked. If only the drink thumb survives, the meal keeps the thumb; the sheet treats it as a drink photo, so editing that meal no longer drops it.
- **The drink is kept to one line on cards** with an ellipsis; the full text is in the Home panel and the sheet.
- **The drink field's 120-character limit** is enforced by `maxlength` as you type, and again by `normalizeDrink` on save and restore.

## Gotchas

- **`entryText` adds an empty `<img class="entry-drink-thumb">`;** `js/day-list.js` fills it through the lazy thumb loader. Any other caller must fill it itself (or pass `thumb: false`).
- **Home `photoUrls` is now `key → [urls]`;** use `photoUrl(key, blob)` to add one.
- **The first `processPhoto` call after a load can take over a second** on desktop. A test that waits a fixed 900 ms can miss it; wait for the status line instead.

## Tests run (in-app browser, 375 and 390px, light and dark)

- **Save rule:**
  - An empty sheet: Save is disabled.
  - Drink text only ("  Green tea  " saved as "Green tea"), a drink photo only, and photo + title + drink + drink photo all saved.
  - A meal with no drink saved unchanged.
  - 150 characters set by script were stored as 120.
- **Sizes:** an 800px drink image was stored at 800×800 with a 360×360 thumb (the same `processPhoto` as meal photos, so larger images are scaled to 1600px).
- **Sheet:** no overflow at 375; the field is 16px; Replace and Remove are 130×49.
- **Draft:** a reload with "Flat white" and a drink photo picked restored the text, with the lost-photo message.
- **Home:**
  - Rows for drink text only, a drink photo only, full, plain and long.
  - Collapsed labels read "14:05, Salmon bowl, Lunch, drink Sparkling water".
  - Expanded rows show the Drink line and thumbnail. Both blob URLs failed to fetch after collapse (revoked).
- **Diet:**
  - Cards for each case, the "🥤" line and the small drink thumb next to a meal photo.
  - The drink-photo-only meal shows as a tile.
  - The 120-character drink is cut with an ellipsis, and there's no overflow.
- **Edit:**
  - Replacing the drink photo swapped the blob and kept the meal photo.
  - Remove plus clearing the text deleted the drink fields.
  - Adding a drink photo to Green tea worked.
  - Clearing the text with a photo still allowed Save; with nothing left, Save was disabled.
  - Delete removed the meal.
- **Backup:**
  - Round trip: two drink photos and their thumbs were stored (compression method 0) as `<id>-drink.jpg`. After clearing the meals and restoring, the text and blob sizes were identical.
  - An older backup (no drink fields or files) imported 4 meals with no notes.
  - A backup missing a drink photo file, with a 200-character drink and a non-string drink, produced three notes in the Settings summary. It imported 4 meals; the drink was cut to 120, the bad one dropped, and the thumb kept.
- **Bug found and fixed:**
  - An untitled drink meal with Details showed the Details line as its title. The fix makes the drink win.
  - An older note-only meal still opens with "Old porridge" in Title and "with honey" in Details.
- **Regression:**
  - Water quick-add, a workout from the widget, and starting and ending a fast from the FAB (it went straight into the eating window).
  - Diet water rollup and fast card.
- **Offline:** with the server stopped, a reload ran from cache at `2026.12.05-6`.
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared.

## iPhone test list

1. Update to `2026.12.05-6`. Open Log meal: under the photo buttons are "What did you drink?" and "Add drink photo". The sheet isn't noticeably taller.
2. Type only a drink ("Latte") and Save. Home shows "Latte" as the row title; Diet shows the card with "🥤 Drink".
3. Log a meal with a title, a meal photo, a drink and a drink photo.
   - "Add drink photo" should offer the camera and the photo library.
   - Diet shows the meal photo tile with "🥤 drink" and a small drink thumbnail.
   - Home: expand the row to see the Drink line with its thumbnail.
4. Log a meal with only a drink photo: its Diet tile is the drink photo.
5. Edit that meal: Replace the drink photo, then Remove it and clear the text. With nothing left, Save is disabled.
6. Start a meal with a drink photo, switch to the Camera app long enough for iOS to reload Photo Diary, and come back: the drink text is still there, and the sheet says the drink photo was lost.
7. Back up, check the zip in Files has `photos/…-drink.jpg`, then restore the same file: "0 new", nothing changes.
8. Water totals don't change when you log drinks.
