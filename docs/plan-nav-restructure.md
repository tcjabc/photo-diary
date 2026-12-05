# Plan: navigation restructure, collapsed timeline, emoji feelings

Build plan for handoff 08. Short by design; the decisions made along the way are in `docs/handoff/08-nav-restructure.md`.

## What scrolls

`html`/`body` have `height: 100%`, but nothing sets `overflow`, so the **document** (window) scrolls in every view. The tab bar and FAB are `position: fixed`. Scroll to top is therefore `window.scrollTo`, which also works in the installed iOS PWA.

## Steps

1. **Feeling scales** (`js/feelings.js`, new, no imports):
   - `FEELING_LABELS` and `EFFORT_LABELS` become frozen `{ emoji, word }` steps, defined in one place.
   - `meals.js` and `workouts.js` re-export them, so existing imports keep working.
   - Helpers: `feelingStep(kind, value)`, `feelingEmoji(kind, value)` and `feelingText(kind, value)` ("😤 Hard"); `kind` is `'meal' | 'workout'`.
   - Stored values stay 1-5.
2. **Rating** (`js/rating.js`): each step shows its emoji, the end labels show the words, and the value line shows "emoji word". `aria-label` is the word.
3. **Time**: `formatTime` becomes a hand-rolled 24-hour `HH:MM`, used by every time in the app. New `formatDayTime` ("Thu 20:00").
4. **Entries** (`js/entries.js`):
   - Sources can be filtered by type: `listEntries(start, end, types)`, `latestEntryBefore(ms, types)` and `changeEventsFor(types)`.
   - Entries gain `feeling` (a step or null), `label` (slot/type), `facts` (`[{ term, value }]`) and `note` (full details) for Home's expanded rows.
   - `chips` no longer hold the feeling; `entryText` and `entryLabel` add it, as "emoji word" and as the word respectively.
5. **Shared day list** (`js/day-list.js`, replaces `js/diary.js`): `initDayList({ view, types, listId, loadMoreId, emptyText, showKind })`. The Diary logic is unchanged (14-day windows, Load more, lazy thumbs, tap opens the edit sheet). It's mounted twice: Diet `['meal', 'fast']` and Workouts `['workout']`.
6. **Navigation** (`index.html`, `js/app.js`):
   - Views are home, diet, workouts and settings.
   - `#diary` is replaced by `#diet` (`history.replaceState`).
   - Four tabs, with new fork-and-knife and dumbbell icons; the camera icon is removed.
   - Changing views scrolls to the top instantly (before `viewchange`, so the backup reminder's `scrollIntoView` still wins). Tapping the active tab smooth-scrolls to the top, or jumps there with reduced motion.
   - The Home "View full diary" link is removed.
7. **FAB** (`js/fab.js`):
   - The menu is rendered from one `MENU_ITEMS` array (`{ action, label, run, liveLabel?, soon? }`), so a new item is one entry.
   - Shown on Home, Diet and Workouts.
8. **Home timeline** (`js/home.js`):
   - Each row is a `<button aria-expanded aria-controls>` with the time, dot, a one-line title and a fixed emoji column.
   - The panel holds the label badge, a facts `<dl>`, the full details, the photo (a blob URL created on expand and revoked on collapse or re-render) and an Edit button that opens the sheet.
   - Expanded keys stay in memory while Home is showing (they survive re-renders after an edit) and are cleared on leave.
9. **CSS**:
   - Timeline rows, panel, facts and emoji column; rating emoji.
   - New tokens for the feeling column, the expanded photo and the end-of-list clearance.
   - Bottom clearance checked against the FAB.
10. **Housekeeping**:
    - `sw.js` `APP_SHELL`: `diary.js` out; `day-list.js` and `feelings.js` in.
    - Version `2026.12.05-3`.
    - CLAUDE.md, ROADMAP.md, handoff 08.
11. **Test** at 390 and 375 px, in light and dark; clean up; commit (no push).
