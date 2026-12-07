# Handoff 22: Today icon, Yesterday collapsed

App version: `2026.12.07-1`. Commit: "Mark Today and collapse Yesterday on Home" (not pushed). It's a small Home-only change.

There's no IndexedDB change (still version 3), no backup or CSV change and no new setting. No new app-shell files.

## Why

On the iPhone the Home timeline read confusingly:

- **The clock jumped back.** Today and Yesterday both run oldest to newest, so going down the page it went from 11:46 at the end of Today to 14:06 at the start of Yesterday.
- **An ended fast sat next to meals eaten during it,** at its end time.

The fix makes Today read as the day in progress (morning to night) and tucks Yesterday away until it's wanted.

## What shipped

- **Today heading** (`index.html`): a sunrise-to-sunset icon before "Today".
  - It's an inline SVG in the tab-icon stroke style (24-unit viewBox, `--icon-stroke`, round caps and joins, `currentColor`, so it's muted like the h2). It's drawn at `--day-icon` (1.125rem, about 18px).
  - The drawing is a horizon line, an arc rising from the left and setting on the right, and a filled sun on the rising side.
  - `aria-hidden="true"`, `focusable="false"`, so the heading's name is still "Today".
- **Yesterday disclosure** (`index.html`, `js/home.js`):
  - The h2 holds a real `<button id="home-yesterday-toggle" aria-expanded aria-controls="home-yesterday">`, full width and at least `--tap-target` (44px) tall. It contains:
    - the "Yesterday" label (still the section's `aria-labelledby`);
    - the entry count in muted text ("3 entries", "1 entry");
    - the derived water total on the right when non-zero ("Water 1,660 ml", as before);
    - a chevron pointing right, which turns down when open (`--chevron-disclosure-rotate: 90deg`).
  - The list `#home-yesterday` uses `hidden` while collapsed.
  - The button's name is its content: "Yesterday 3 entries Water 1,660 ml".
  - Collapsed by default.
- **Rows only while open.** A collapsed Yesterday has an empty list, so it holds no rows and no blob URLs. Opening it builds the rows from the last loaded entries.
  - Inside, the rows are exactly as before: rail, dots, one-line rows that expand, and Edit. Order is unchanged, oldest first.
  - Collapsing it revokes the photo URLs of its rows, removes their keys from `expanded` (so they come back collapsed) and empties the list (`collapseYesterday`).
- **State** (`yesterdayOpen`, in memory only):
  - It survives re-renders: edits, change events and resume (`visibilitychange`).
  - It resets to collapsed when Home is left (`viewchange`) and on `day-changed`.
  - It also resets when Yesterday has no timeline entries left (the section hides).
- **Styles** (`css/app.css`, shared tokens only):
  - `.day-heading` and `.day-icon` for Today.
  - `.day-toggle`, `.day-toggle-meta` and `.day-toggle-water` for the button. It keeps the h2 look; the count and total are not uppercase.
  - The now-unused `.section-head` rules were replaced. `.section-note` is kept.
  - New tokens in `css/tokens.css`: `--day-icon`, `--chevron-disclosure-rotate`.

## Decisions

These were made in the brief:

- Order in both sections stays oldest to newest. Fasts stay at their end time.
- The Today header gets a small decorative sunrise-to-sunset SVG, muted, in the tab-icon stroke style. The text stays "Today".
- Yesterday is collapsed by default behind a disclosure button (label, count, water total, chevron), with `aria-expanded`, `aria-controls` and a `hidden` panel. The count and total are part of the button's name.
- The expanded content is exactly the old Yesterday list.
- The Yesterday section still hides when it has no timeline entries. Water alone doesn't show it.
- The open state is in memory while Home shows. It survives re-renders and resets on leave and on `day-changed`.
- A collapsed Yesterday holds no blob URLs. Collapsing revokes them and collapses the rows.
- No animation (instant), so reduced motion needs nothing.
- Nothing else changes.

Choices I made:

- **The button sits inside the h2,** the usual disclosure pattern, so the heading still shows in a screen reader's heading list. Its name includes the count and the total.
- **`aria-controls` points at the `<ol>` itself** (`home-yesterday`), which is the panel. There's no wrapper element.
- **Rows aren't built at all while collapsed,** rather than built and hidden. That's the simplest way to guarantee no photo URLs and no hidden row panels. Collapsing also forgets the open state of Yesterday's rows, so reopening shows them all collapsed.
- **Non-breaking spaces** in "12 entries" and "12,345 ml" keep the number with its unit when the header wraps at large text sizes. The only break left is after "Water". The text reads the same, and the water amount uses `formatMlNumber` plus " ml" (same output as `formatMl`).
- **Wrapping:** the count and total share a wrapping flex group between the label and the chevron. At very large text sizes the total drops to its own line, right-aligned, instead of overlapping. The chevron always stays at the right edge.
- **The sun is filled** (`.day-icon-sun`). An outlined circle was unreadable at 18px. The arc starts just past the sun, with a small gap, so the two read separately.
- **The brief mentions the one-minute refresh.** `js/home.js` has none (that's the dashboard). The resume and change-event re-renders keep the state, as required.

## Gotchas

- **Revoking a blob URL while its image is still loading** logs `net::ERR_FILE_NOT_FOUND` in the console. It happened only when a script expanded a photo row and collapsed Yesterday in the same tick. At a human pace there's no error. Collapsing a row behaves the same way, as it did before.
- **Midnight with Yesterday open:** `day-changed` collapses it at once, then re-renders. What was Today becomes the new, collapsed Yesterday. A row that was open in Today drops its open state, because it isn't rendered while collapsed.
- **Moving an entry from Today to yesterday by editing its time** while Yesterday is collapsed drops that row's open state (it isn't rendered). That's harmless.
- **Dev service-worker staleness:** unregister the worker and clear the caches after edits.

## Tests run (in-app browser, Chromium; cleared before and after)

Seeded: yesterday had 2 meals (one with a photo), an ended fast, a workout and 1,660 ml of water. Today had a meal (with a photo) and a workout.

1. **Load (dark, desktop):**
   - Today showed the icon before "TODAY".
   - Yesterday was collapsed, showing "4 entries" and "Water 1,660 ml", with the chevron pointing right.
   - `aria-expanded="false"`, the list hidden, 0 rows, 0 `blob:` URLs in the DOM.
   - The button was 44px tall.
   - Tapping opened it: 4 rows, oldest first (08:15 meal, 12:00 fast, 13:00 meal, 18:00 workout), the chevron rotated to down (`matrix(0, 1, -1, 0, 0, 0)`), `aria-expanded="true"`. Tapping again collapsed it.
2. **Edit inside Yesterday:**
   - With Yesterday open and two rows expanded (the photo meal and "Chicken curry"), I tapped Edit on Chicken curry, renamed it and saved through the meal sheet.
   - Yesterday stayed open, both rows stayed expanded and the new title showed.
   - **Blob URLs**, counted by wrapping `URL.createObjectURL` / `revokeObjectURL` and with `blob:` in the DOM:
     - 1 live with the photo row open (the old one was revoked on re-render);
     - 0 after collapsing Yesterday;
     - reopening showed every row collapsed.
3. **Reset:**
   - Diet and back: Yesterday was collapsed. (The 2 live URLs while on Diet were Diet's own photo tiles.)
   - Dispatching `day-changed` while open with a photo row expanded collapsed it at once, with 0 live URLs.
   - A `visibilitychange` and a `water-changed` while open kept it open.
4. **Empty and singular:**
   - After deleting yesterday's meals and fast, the header read "1 entry".
   - After deleting the workout too (water only), the section was hidden.
5. **Keyboard and name:**
   - Tab from the last Today row reached the toggle, with the 2px accent focus ring visible.
   - Enter opened it (12 rows) and Space closed it.
   - The accessibility tree gives the heading the name "Yesterday 12 entries Water 12,345 ml" (from the button's content). The section's region name is "Yesterday".
6. **Layout:**
   - With 12 entries and "Water 12,345 ml" at 390px (light theme), nothing overlapped (label 16–100, count 108–156, water 266–346, chevron 354–374).
   - At 320px it was the same, with no horizontal overflow.
   - With the root font size at 150%, the total wrapped to a second line, right-aligned.
   - At 200%, before the non-breaking spaces, it broke inside "12 / entries" and "12,345 / ml". After the fix it reads "12 entries", then "Water" / "12,345 ml".
   - The rest of the app is cramped at 200%, as before.
   - On iOS, Dynamic Type doesn't scale this app's rem sizes, so this mainly matters for Display Zoom (320px) and browser zoom.
7. **Motion and console:**
   - The transition duration is 0s on the chevron, the button and the list.
   - Console: no errors at a human pace. The only errors were the same-tick revoke case under Gotchas, reproduced on purpose.
   - Cleanup: database, localStorage, sessionStorage, caches and service worker cleared; viewport reset.

## iPhone test list

1. Update to `2026.12.07-1` ("Update ready, tap to reload" in Settings, or fully close and reopen).
2. **Collapsed on open:** Home shows the small sunrise icon before "Today". Below Today, "Yesterday" shows as one line with "N entries", the water total if any, and a right-pointing chevron. No Yesterday rows are visible.
3. **Expand and collapse:** tap the Yesterday line. The rows appear in the same order as before and the chevron points down. Tap again: they're hidden.
4. **Edit inside Yesterday:** open Yesterday, expand a meal, tap Edit, change the title and save. Yesterday stays open and the row stays expanded.
5. **Leave and return:** with Yesterday open, go to Diet, then back to Home. Yesterday is collapsed again.
6. **After midnight:** leave the app open on Home (or reopen it) after midnight. Today's entries move under a collapsed Yesterday, and Today starts empty.
7. **Larger text:** with Display Zoom (Settings › Display & Brightness › Display Zoom › Larger Text), the Yesterday line doesn't overlap.
