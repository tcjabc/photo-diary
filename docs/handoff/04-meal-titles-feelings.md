# Handoff 04: Meal titles, details and feeling rating

App version: `2026.12.04-4`. Commits: "Add meal titles, details and feeling rating" (`2026.12.04-3`, pushed) and "Pre-fill title when editing older meals" (`2026.12.04-4`). Builds on handoff 03 (Home, FAB, version display), which is live.

## What shipped

- **Meal sheet fields, in order:**
  1. "What did you have?" (title), placeholder "e.g. Chicken curry and rice".
  2. Take photo / Choose photo.
  3. Meal slot (unchanged, pre-selected by time).
  4. Time (unchanged).
  5. "How did you feel?" rating.
  6. "Details" (the old note field, placeholder "Portion, ingredients, where… (optional)").
- **Save rule:** enabled when there is a title OR a photo (was: note or photo). Title and details are trimmed; empty ones are not stored.
- **Feeling rating:** optional, 5 steps, stored as integer `feeling` (1-5).
  - Labels: 1 Hungry, 2 Slightly hungry, 3 Satisfied, 4 Full, 5 Bloated.
  - Five numbered steps in a row. The end labels sit under the row, and the selected label (or "Optional") shows below.
  - Tapping the selected step clears it.
  - Steps are 44px tall (62px wide at 375px). Arrow keys, Home and End also work.
- **Cards (Diary and Home timeline):**
  - The title is the main text, clamped to 2 lines.
  - Secondary text is the slot and time. On Home only the slot shows, because the time is already on the timeline rail.
  - The feeling shows as a small chip when set.
  - Details show as one truncated line, only on cards that have a real title.
- **Older entries** (note only, no title) show the note's first line as the title. A photo-only entry with no title shows its slot as the title.
- **Edit and draft:** the edit sheet loads and saves title, feeling and details. The sessionStorage draft mirrors them too.

## Files

| File | Change |
|---|---|
| `js/rating.js` (new) | `mountRating(container, { labels, labelledBy, emptyText, onChange })` returns `{ value }` (get/set). Generic: no meal knowledge. |
| `js/entry-text.js` (new) | `entryText({ title, meta, chip, details })` builds a card's text block; `joinMeta(...)` makes "Lunch · 12:40". |
| `js/meals.js` | `FEELING_LABELS` (the one place the wording lives), `feelingLabel(v)`, `describeMeal(meal)` (title / slot / details / feeling for a card, including the legacy fallback). Record comment updated. |
| `js/meal-sheet.js` | Title input, rating control, Details; save rule; draft fields. Return in the title closes the keyboard instead of saving. `els.title` was renamed `els.heading` (the sheet heading). |
| `js/diary.js`, `js/home.js`, `js/entries.js` | Cards use `describeMeal` + `entryText`. Timeline entries are now `{ title, meta, chip, details, thumbBlob }` instead of `{ label, note }`. |
| `index.html` | Sheet fields in the new order. |
| `css/app.css`, `css/tokens.css` | `.entry-text/-title/-meta/-details`, `.chip`, `.rating*`. Tokens: `--title-lines`, `--details-lines`, `--rating-step-size`. `--note-lines` and `--note-lines-row` were removed, along with the old `.meal-meta/.meal-slot/.meal-note` and `.timeline-text/.timeline-note` rules. |
| `sw.js`, `js/version.js` | `rating.js` and `entry-text.js` added to `APP_SHELL`; version `2026.12.04-3`, then `2026.12.04-4` for the legacy pre-fill. |

## Decisions

- **The stored field stays `note`**, and there's no DB version bump: `title` and `feeling` are not indexed.
- **The steps show numbers 1-5 and only the selected step is highlighted.** The scale isn't "more is better" (3 is the comfortable middle), so filling steps up to the selection would mislead.
- **The rating is a radio group** (`role="radiogroup"`, roving tabindex), so VoiceOver reads it as "3, Satisfied, selected". Clearing by tapping the selected step isn't standard radio behaviour, which is why it's built from buttons rather than `<input type="radio">`.
- **For a workout effort rating later:** add a label constant (for example `EFFORT_LABELS` in a `workouts.js`) and call `mountRating` with it. The CSS is shared.

## Gotchas

- **Editing an older note-only entry pre-fills the form:** the note's first line goes into the title and the remaining lines into Details (`splitLegacyNote` in `js/meals.js`, which the lists also use). Saving it gives the entry a real title, so it can be re-saved without adding anything. Nothing changes in storage until the user taps Save.
- **The CLAUDE.md/ROADMAP.md sections the build prompt mentioned** ("Logging prompts", the updated meals data model, "Entry titles and feelings") weren't in the repo when this was built. I added them from the build prompt's wording.
- After this deploy, Settings → Check for updates should show "Update ready, tap to reload". That's the first real test of the update flow from handoff 03 (iPhone test 12 there).

## Next steps

Unchanged from handoff 03: fasting timer in the Home Fast card and "Start fast", then the quick workout log (with an effort rating via `mountRating`), then backups.

## iPhone test list

1. Settings → Check for updates shows "Update ready, tap to reload". Tap it: the app reloads once and shows "Version 2026.12.04-4". (This also confirms Safari detects a `version.js`-only change.)
2. + → Log meal. The fields appear in this order: What did you have?, photo buttons, Meal, Time, How did you feel?, Details. Nothing sticks out past the right edge, including the Time field.
3. Save stays disabled until you type a title or add a photo.
4. Tap the 3: "Satisfied" appears below. Tap 3 again: it clears to "Optional". The steps are easy to hit.
5. Type a title, set a feeling and details, then tap Take photo. If iOS reloads the app while the camera is open, the sheet comes back with the title, feeling and details still filled in.
6. Save a title-only meal, a photo-only meal, and one with both. On Home and in Diary, the title is the main text, the slot (and time in Diary) is underneath, the feeling chip appears when set, and details show as one line.
7. An older meal logged before this update shows its note's first line as the title. Open it: the title holds that first line, Details holds the rest, and Save is enabled.
8. Edit a meal, change or clear its feeling, and save. The card updates. Delete one: it disappears from both Home and Diary.
9. Airplane mode: close and reopen the app. Everything still loads.
