# Handoff 23: Today timeline above Workouts

App version: `2026.12.07-2`. Commit: "Move Today's timeline above the Workouts widget" (not pushed). It's a small Home-only layout change on top of handoff 22.

There's no IndexedDB change (still version 3), no backup, CSV or settings change and no JS change. No new tokens or app-shell files.

## Why

On the iPhone, Home is a long stack of widgets and the day's actual entries sat far down, below all of them. Today's entries now come right after the Fast, Water and Meals widgets.

## What shipped

New Home order, top to bottom:

1. Fast widget (full width)
2. Water + Meals widgets (side by side)
3. **Today timeline** (heading with the sunrise-to-sunset icon, then the rows or "Nothing logged today")
4. Workouts widget
5. Weight widget
6. Weekly review widget
7. Yesterday section (collapsed disclosure from handoff 22), where it was

- **Markup** (`index.html`): the single `.widgets` grid is split into two grids around the Today section.
  - `.widgets.widgets-top` holds Fast, Water and Meals.
  - `section.home-section.home-today` follows, unchanged inside apart from the added `home-today` class.
  - The second `.widgets` holds Workouts, Weight and Weekly review.
  - Yesterday follows as before.
  - DOM order equals visual order; no CSS `order` is used.
  - The comment above the grids describes the order.
- **Spacing** (`css/app.css`): `.widgets-top` and `.home-today` get `margin-bottom: var(--widget-gap)`, the same 12px as between widgets. The second grid keeps the existing `.widgets` `margin-bottom: var(--space-6)` before Yesterday, so that gap (24px) is unchanged.
- **No JS changes.** `js/dashboard.js`, `js/fast-card.js` and `js/home.js` find their elements by id, never by the grid or by position. So what re-renders, and when, is exactly as before, and neither module touches the other's DOM.

## Decisions

These were made in the brief:

- Only the Today timeline moves. Yesterday stays last, below the Weekly review widget. Nothing else is moved, changed or restyled.
- The timeline's content, order (oldest to newest), icon, empty state, rows, expand behaviour, Edit and photo blob handling are unchanged.
- DOM order equals visual order: the markup moved, not CSS `order`.
- Widget and timeline refreshes are unchanged, and one never clears or rebuilds the other.
- The Today block uses the same vertical rhythm as the widgets, with existing tokens.
- No data, setting, DB, backup or CSV changes, and no new tokens.

Choices I made:

- **Two grids, not one grid with the section inside.** Putting the Today `<section>` inside the widget grid as a full-width item would also have worked. Splitting the grid keeps the timeline out of the "widgets" container, keeps `.widgets` meaning widgets only, and needs no grid rules for a non-widget child.
- **Gap above and below Today is `--widget-gap` (12px).** The heading has no card around it, so 12px above it reads as a section break without touching the Meals card. The last timeline row is a card, so 12px below it matches the cards that follow.
- **The ROADMAP Decisions line** now lists the full order, including Weight, Weekly review and Yesterday. The old line only went up to Workouts.

## Checked for structural dependencies

- **Anything that scrolls to or measures Home:** nothing does. The only `scrollIntoView` (`js/backup-ui.js`) targets Settings › Backup.
- **Install hint** (`#install-hint`): still the first child of `<main>`, above Home.
- **Backup reminder** (`#backup-reminder`): still above the Fast widget, inside the Home view, before the first grid.
- **No CSS relies on the grid's children:** no `nth-child`, sibling or `.widgets >` selectors.
- **The gap above Yesterday:** before, Yesterday followed the Today section, so `.home-section + .home-section` gave it 24px. Now it follows the second grid, so that rule no longer applies. The grid's own `margin-bottom: var(--space-6)` gives the same 24px (measured). The rule stays for any future adjacent sections.
- **There's no "link to the full diary" in the Today header.** The heading is plain text with the icon.
- **`.app-main` bottom padding** (`--scroll-end-clearance`): unchanged. Yesterday is still last and scrolls clear of the FAB.

## Gotchas

- **A new Home widget** now has to go in the right grid: `.widgets-top` if it belongs above Today, the second `.widgets` if below.
- **A half-width widget in the second grid** would pair with the next half-width one there. Only Water and Meals are half width, and both are in the top grid.
- **`ERR_FILE_NOT_FOUND` in the console** only shows if a script expands a photo row and collapses it (or Yesterday) in the same tick. It's the known case from handoff 22. At a human pace there were no errors.
- **Dev service-worker staleness:** unregister the worker and clear the caches after edits.

## Tests run (in-app browser, Chromium; cleared before and after)

Seeded data:

- **Today:** a workout (06:45), an ended fast (07:00), a photo meal (07:30), a meal (08:30) and 250 ml of water.
- **Yesterday:** two meals (one with a photo), an ended fast, a workout and 1,660 ml of water.

1. **Order:**
   - Home's blocks in DOM order were Fast, Water, Meals, Today, Workouts, Weight, Weekly review, Yesterday. Sorting them by on-screen position gives the same order.
   - Yesterday was last and collapsed ("Yesterday 4 entries Water 1,660 ml").
   - Checked at 390px and 320px, dark and light.
2. **Timeline in its new place:**
   - I expanded the photo meal and the 08:30 meal, then tapped Edit on the 08:30 one, renamed it and saved through the meal sheet.
   - Both rows stayed open, the row showed the new title, and the Meals widget showed "Last: Green apple".
   - One photo blob URL was live (counted by wrapping `createObjectURL` / `revokeObjectURL`).
   - Yesterday: open showed 4 rows, a photo row added 1 live URL, and collapsing dropped it to 0 rows and 0 URLs, as in handoff 22.
3. **Refreshes** (timeline rows stayed open through every step):
   - **Water goal changed** (`setSetting('waterGoalMl', …)`, a dashboard-only re-render): the widget showed "250 / 2,500 ml", and the timeline's `<li>` elements were the same objects (tagged before, still tagged after), so nothing was rebuilt.
   - **Refill from the Water widget:** the level read "1,000 ml left".
   - **Add ml → Bottle 500 ml → Save:** 750 ml.
   - **FAB → Log meal → "Banana" → Save:** the Meals widget showed "3 meals today, Last: Banana · just now", and the timeline gained a 12:54 Banana row.
   - **Day change:** with `Date` moved forward a day and `day-changed` dispatched, the widgets showed "No meals yet today" and "0 / 2,500 ml", Today showed "Nothing logged today", and Yesterday showed "5 entries, Water 750 ml", collapsed (it had been open). Restoring `Date` and dispatching again brought everything back.
4. **Empty today** (390px, dark): "TODAY" with the icon, then the "Nothing logged today" card. The gaps were 12px from Meals to the heading, 12px from the card to Workouts, and 12px between widgets. Nothing touches.
5. **Reading order:**
   - No element has a positive tabindex.
   - Focusable elements in DOM order:
     - install hint dismiss;
     - the backup reminder's Back up and "Remind me tomorrow";
     - Fast toggle and buttons;
     - Water link, Log level, Refill, Add ml;
     - Meals link, Log meal;
     - the five Today rows;
     - Workouts link, Log workout;
     - Weight link, Log weight;
     - Weekly review link;
     - the Yesterday toggle;
     - Quick log.
   - Headings: My day, Fast, Water, Meals, Today, Workouts, Weight, Weekly review, Yesterday. Regions in the same order.
   - Real Tab presses: Log meal → the first Today row (with the focus ring), and the last Today row → the Workouts link.
6. **Layout:**
   - At 320px (light) there's no horizontal overflow, and the Today rows fit between Meals and Workouts.
   - Scrolled to the bottom, Yesterday ended at 548px and the FAB started at 572px, so it clears the FAB and the tab bar.
   - At 390px (light), the gaps were 12 / 12 / 12, and 24px before Yesterday.
7. **Console:** no errors after a reload and a human-paced pass (expand, Yesterday open/close, `day-changed`). Cleanup: database, localStorage, sessionStorage, caches and service worker cleared; viewport reset.

## iPhone test list

1. Update to `2026.12.07-2` ("Update ready, tap to reload" in Settings, or fully close and reopen).
2. **New order:** Home reads Fast, then Water and Meals side by side, then Today with its rows, then Workouts, Weight, Weekly review, and Yesterday (collapsed) at the bottom.
3. **Timeline in place:** tap a Today row to expand it, tap Edit, change the title and save. The row stays open with the new title.
4. **A widget refresh doesn't collapse rows:** with a Today row open, tap Refill on the Water widget (or log water). The widget updates and the row stays open. Also try leaving the app and coming back.
5. **Bottom clearance:** scroll to the bottom. The Yesterday line sits fully above the "+" button and the tab bar.
6. **Empty morning:** with nothing logged yet today, "Nothing logged today" sits between Meals and Workouts with even gaps.
