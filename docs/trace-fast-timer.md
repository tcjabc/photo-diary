# Trace: fasting timer (read-only)

Date: 2026-12-05. App version at trace time: `2026.12.04-5`. Nothing was changed except this file.

## Key findings

1. **Nothing fast-related exists yet beyond scaffolding.** The pieces are:
   - an empty `fasts` store;
   - a display-only ring that nothing uses;
   - `formatHMS`;
   - a static Fast card placeholder;
   - a disabled FAB item;
   - a read-only protocol string in Settings.

   There is no `fasts.js`, no fast queries, no `fasts-changed` event and no timer loop anywhere in the app (no `setInterval` in `js/`).
2. **Home's timeline is plug-in ready, Diary is not.** Adding one object to `SOURCES` in `js/entries.js` puts completed fasts into Home's Today and Yesterday lists. Diary doesn't use entry sources: it pages through meals only (`listMealsNewestFirst`) and renders meal tiles. Fasts in Diary therefore need real changes in `diary.js`.
3. **There is no `endedAt` index, and IndexedDB can't index `null`.** "The active fast" has to be found by scanning the store. "At most one active fast" has to be enforced inside one readwrite transaction (pattern in §3). A new `endedAt` index would only contain *ended* fasts, which is useful for timeline range queries.
4. **Restore can create two active fasts.** It merges by id with no fast-specific checks and never fires a fast change event (§8).
5. **The protocol setting can't hold a custom value.** `'custom'` is a value with nowhere to store the hours, and the Settings row is a one-time text dump set at boot.

---

## 1. Home view, Fast card, timeline sources

### Fast card placeholder

- **Markup:** `index.html:66-72`. The structure is `<section class="home-section card home-fast" id="home-fast">`, then `<h2 id="home-fast-title">Fast</h2>`, then `<div id="home-fast-body"><p class="placeholder">Fasting timer coming soon</p></div>`. It sits on Home after the backup reminder and before Today.
- **CSS:** `css/app.css:704-712` has only `.home-fast h2` (margin) and `.home-fast .placeholder` (left-aligned, no margin). `.card` and `.placeholder` are at `app.css:118+`.
- **JS:** none. `home.js` doesn't touch `#home-fast`. A new module should own `#home-fast-body` entirely.

### How Home refreshes (`js/home.js`)

- `render()` loads today `[todayStart, todayEnd)` and yesterday via `listEntries()`. It ignores stale results with `renderToken`, then tears down and rebuilds both `<ol>`s.
- It is triggered by:
  - entering Home (`viewchange`, `home.js:128-138`), which sets `active = true`; leaving sets `active = false` and runs `teardown()`, which revokes thumbnail blob URLs;
  - every event in `ENTRY_CHANGE_EVENTS` (`home.js:120`);
  - `visibilitychange` → visible (`home.js:124-126`); the comment says it must never touch the meal sheet.
- The Fast card is outside the re-rendered lists, so a Home re-render won't clobber it. The fast module needs its **own** lifecycle with the same triggers: viewchange to/from Home, `visibilitychange`, and its change event.

### Entry-source interface (`js/entries.js`)

Each source in `SOURCES` is:

```js
{
  type: 'fast',                    // also becomes CSS class timeline-fast
  changeEvent: 'fasts-changed',    // window event name; deduped into ENTRY_CHANGE_EVENTS
  async list(startMs, endMs) {     // entries with startMs <= at < endMs
    return [{ type, id, at, title, meta, chip, details, thumbBlob }];
  },
  open(id) { /* open the edit sheet */ },
}
```

- `listEntries()` runs every source's `list()` in parallel, flattens the results and sorts by `at` ascending (`entries.js:46-49`). Nothing else orders entries.
- **Rendering (`home.js:67-101`):**
  - The rail shows `formatTime(entry.at)`.
  - The card is a `<button class="timeline-card">` holding `entryText({title, meta, chip, details})` from `js/entry-text.js`.
  - A thumbnail is shown only if `thumbBlob` is set; fasts pass `null`.
  - The `li` gets class `timeline-${type}`, so a fast can be styled (for example a different dot colour) without JS changes.
  - Taps go through `entriesByKey` (`"type:id"`) → `openEntry()` → `source.open(id)`.
- The comment placeholder for fasts is already at `entries.js:39`.
- **Choice of `at` for a fast:** `endedAt` is my suggestion; `startedAt` is the alternative. With `endedAt`, an overnight fast (20:00 → 12:00) appears under Today at 12:00, the moment it finished. With `startedAt` it appears under Yesterday at 20:00. Either way `list(start, end)` needs a range query on that field (see §3).
- **Card text for a fast:** title "16h 12m fast" (needs `formatDuration`, §2), meta "16:8" or "Started 20:00", chip "Completed" or "Ended early". `entryText` handles all of these.

### Diary

`js/diary.js` is **meals-only** and does **not** use `entries.js`:

- It pages by meal count (`PAGE_SIZE = 30`) over the `takenAt` index, newest first.
- It handles ties with an inclusive bound.
- It groups by `dateKey(takenAt)`.
- It renders `.meal-card` tiles (thumbnail or `.is-text`).
- It reloads on `MEALS_CHANGED` only (`diary.js:159`).

To show completed fasts in Diary, the cleanest approach that keeps paging correct is:

- After each meal page, fetch fasts whose `at` falls in `[oldestLoadedMeal.takenAt, +∞)`. When `hasMore` is false, fetch all of them.
- Merge them into the same day groups and render them as `.meal-card.is-text` tiles with `entryText`. Taps route through `openEntry()` / the fast sheet.
- Listen to `fasts-changed` too.

The alternative is a generic "entries newest-first page" API in `entries.js` that both views use. That is cleaner long term, but it's a bigger refactor of working code.

## 2. `js/ring.js` and `js/time.js`

### Ring

- **Display-only. It holds no state and no timer.** It is not imported anywhere yet.
  - `createRing({ label, value, ariaLabel })` returns a `div.ring` (`role="progressbar"`, SVG track and progress, centre label and value).
  - `updateRing(el, { fraction, label, value })` clamps `fraction` to [0, 1] and sets `aria-valuenow` (0-100). It only updates label or value when they are passed.
- **CSS:** `app.css:226-283`.
  - `--ring-size: min(260px, 72vw)` makes it large for a Home card. If it should be smaller there, add a token such as `--ring-size-compact` in `tokens.css`, not a literal.
  - `.ring-progress` has `transition: stroke-dashoffset var(--duration-ring) linear` (0.3s). After a long time in the background, the first update animates the jump, which is harmless.
- **Overtime:** past the target, the fraction clamps at 1 (full ring). Anything that shows overtime ("+1:12 over target") has to come from the label or value text.

### `time.js`: what exists

| Helper | Use for fasts |
|---|---|
| `formatHMS(ms, {ceil})` | `H:MM:SS`, hours unpadded and uncapped; negative input clamps to 0. Floor suits elapsed time; `{ceil:true}` suits remaining time. |
| `formatTime(ms)` | Local "HH:MM" (or "h:mm AM", by locale). Use for "opens at". |
| `formatDateTime(ms)` | "Fri 4 Dec 2026, 19:40". |
| `formatRelative(ms)` | Past times only. |
| `dateKey` / `dayRange` | DST-safe day bounds. |
| `toDateTimeLocal` / `fromDateTimeLocal` | Values for "start at a set time" and edit fields; `fromDateTimeLocal` returns null for an emptied iOS field. |
| `formatDayHeading` | "Today · …", "Yesterday · …". |

### `time.js`: what's missing

- `formatDuration(ms)` → "16h 12m" (and "45m" under an hour). Hand-roll it for consistent output rather than relying on `Intl.DurationFormat` support across iOS versions.
- A day-aware "opens at" helper, such as `formatClockWithDay(ms, now)`. It would return "12:00" for today, "tomorrow 12:00", or "Sat 12:00" further out, because a fast started at 20:00 ends tomorrow. Build it from `dateKey` plus `formatTime`. `Intl.RelativeTimeFormat` with `numeric:'auto'` can supply the word "tomorrow" in the right locale.
- Protocol parsing such as `'16:8' → 960` minutes. This belongs in `fasts.js`, not `time.js`.

## 3. `js/db.js` and the fasts store

- **Store:** `fasts`, keyPath `id` (string from `newId()`), one non-unique index `startedAt` (`db.js:30`). Documented shape: `{ id, startedAt, endedAt|null, protocolMinutes, completed }` (`db.js:11`, CLAUDE.md). Nothing in the code reads or writes the store except backup and restore (`getAll` / `addMany`).
- **No `endedAt` index.** In IndexedDB, `null` and `undefined` are not valid keys, so a record with `endedAt: null` is simply **left out** of an `endedAt` index. As a result:
  - An `endedAt` index can't find the active fast.
  - It is a natural "ended fasts only" index for timeline and Diary range queries (`getAllByIndex(fasts, 'endedAt', IDBKeyRange.bound(start, end, false, true))`).
  - Adding it means `DB_VERSION = 2` plus `['endedAt', 'endedAt']` in `SCHEMA`. `onupgradeneeded` is idempotent and creates only what's missing (`db.js:45-59`), so the upgrade is safe. `onversionchange` already closes old connections.
  - Without the index, a range query on `startedAt` widened by a maximum fast length, then filtered in JS, also works. It is fiddlier and depends on a guessed maximum.
- **Generic helpers already available:** `get`, `getAll`, `getAllByIndex`, `getPageByIndex` (cursor, direction, limit), `getAllKeys`, `getMany`, `count`, `countMatching`, `put`, `remove`, `addMany`, `putMany`, and `transaction(names, mode, work)`. `transaction` resolves with `work`'s return value on `complete`, and only IndexedDB requests may be awaited inside it.
- **Finding the active fast.** The store gains about one small record per day, so a full scan is cheap. I'd scan everything (`getAll` + filter `endedAt == null`) rather than stopping at the first hit, so that more than one active fast (possible after a restore, §8) is detected and can be handled: newest `startedAt` wins, and the others are offered for ending. A `getPageByIndex(fasts, 'startedAt', {direction:'prev'})` walk is the cheaper variant if the store ever gets large.
- **Enforcing at most one active fast.** Check and insert in **one** readwrite transaction. IndexedDB serialises readwrite transactions on the same store, so this is atomic even across tabs:

  ```js
  // fasts.js (sketch)
  transaction(STORES.fasts, 'readwrite', (s) => {
    const result = { started: false };
    const cursorReq = s.fasts.openCursor();
    cursorReq.onsuccess = () => {
      const c = cursorReq.result;
      if (c) {
        if (c.value.endedAt == null) return; // active exists: stop, add nothing
        c.continue();
        return;
      }
      s.fasts.add(record);
      result.started = true;
    };
    return result;
  });
  ```

  The UI disables "Start" while a fast is active, but this guard is the real rule.
- **Recent fasts.** Use `getPageByIndex(fasts, 'startedAt', {direction:'prev', limit:n})`. It already exists.
- **Meals.** Meals have an indexed but unused `fastId` (for the v2 "inside the fasting window" flag). Not needed now.
- **Open data-model question: `completed`.** It could mean "reached the target" (`endedAt - startedAt >= protocolMinutes`) or "ended normally, as opposed to discarded". If discard simply deletes the record, `completed` can be derived. I'd still store it as "target reached at end time" and recompute it when times are edited.

## 4. Sheet code: reuse for start and end/edit fast

`js/meal-sheet.js` is one module bound to `<dialog id="meal-sheet">` and its element ids. Most of it is meal-specific: photo processing and preview blob URLs, slots, the feeling rating, and legacy note splitting.

**Generic and worth sharing:**

| Part | Where |
|---|---|
| Opening with `showModal()`; per-open `sheet` state; `sheetSession` counter to ignore late async results | `meal-sheet.js:141-176` |
| `closeSheet()` closes and cleans up immediately; an idempotent `onSheetClosed()` also runs on the `close` event (Escape and backdrop) | `:180-199` |
| Backdrop close (`event.target === dialog`, because the form fills the dialog); `[data-sheet-close]` buttons | `:366-398` |
| Draft in `sessionStorage`: `writeDraft` / `readDraft` / `clearDraft`, restored by `restoreDraft()` at init | `:101-136`, `:300-313` |
| "Keep the exact original timestamp while the minute shown is unchanged" for `datetime-local` | `currentTakenAt()`, `:62-66` |
| Markup and CSS: `.sheet`, `.sheet-body`, `.sheet-header`, `.sheet-title`, `.sheet-actions`, `.field`, `.field-label`, `.input`, `.segmented`, `.button-row`, `.form-error`, `button.primary`, `button.danger` | `index.html:192-248`, `app.css:514-566` |

**Recommendation:**

- Add a second dialog, `<dialog class="sheet" id="fast-sheet">`, with its own module, `js/fast-sheet.js`. Give it modes like the meal sheet's new/edit:
  - **start:** start now, or at a time; protocol picker defaulting to the setting.
  - **active:** End now (primary), edit the start time, change the target, Discard (danger, confirm).
  - **edit:** a completed fast, with start and end times, target and Delete.
- Extract the small generic parts into a shared `js/sheet.js`, and refactor `meal-sheet.js` onto it in the same build:
  - `wireSheet(dialog, { onClosed })` for the backdrop, close buttons, `close` event and an idempotent close;
  - `draftStore(key)` for sessionStorage read, write and clear with try/catch;
  - `keepExactTime(input, originalMs)`, the `currentTakenAt` logic.

  That follows the "improvements go in the shared layer" rule and avoids copying about 60 lines. The risk is a regression in the meal sheet, which must be re-tested: draft restore, backdrop close, Escape and Save/Delete.
- The lower-risk alternative is to duplicate those few patterns in `fast-sheet.js` and leave the meal sheet alone.
- **Draft restore for fasts** matters much less (there's no camera to trigger an iOS reload) and could be skipped. With `draftStore()` it costs little, though.
- **Don't make one dialog serve both meals and fasts.** Their fields barely overlap, and the meal sheet's state is module-global.

## 5. Settings: the protocol

**Today:**

- **Storage:** `settings.protocol` in localStorage JSON (`photo-diary.settings`).
  - Default `'16:8'`; the comment allows `'16:8' | '18:6' | '20:4' | 'custom'` (`js/settings.js:12`).
  - There is **no key for the custom hours**. `setSetting()` throws on unknown keys, so any new key must be added to `DEFAULTS` first.
- **UI:** a read-only row (`index.html:109-115`, `#setting-protocol`). `renderSettingsPlaceholder()` in `app.js:40-43` writes the raw string **once at boot** and never refreshes it.
- **Backup:** `protocol` is in `BACKUP_SETTINGS_KEYS` (`backup.js:26`). Restore ignores settings in v1.

**To add:**

- **Settings key:** `customFastHours: 16` (or `customFastMinutes`), added to `DEFAULTS`. It's harmless to add to `BACKUP_SETTINGS_KEYS` as well, since it's non-sensitive. Keep `protocol` as the preset id or `'custom'`.
- **Helpers in `fasts.js`:**
  - `PROTOCOLS = [{id:'16:8', minutes:960}, {id:'18:6', …}, {id:'20:4', …}]` as one constant;
  - `protocolMinutes(protocol, customHours)`;
  - `protocolLabel(minutes)`, which gives "16:8" for presets and "22h" or "22:2" for custom.
- **Settings › Fasting UI:**
  - Replace the read-only row with a `.segmented` radio group (the same component as meal slots): 16:8 / 18:6 / 20:4 / Custom.
  - Add a `<input type="number" inputmode="numeric" min="1" max="…">` for hours, shown only for Custom. The range needs deciding: 12-23 for daily windows, or up to 72 for extended fasts.
  - Save on change, and move the logic out of `app.js` into the new module.
- **Model rule:** the setting is only the **default for the next fast**. Each fast stores its own `protocolMinutes`, so changing the setting never rewrites history. The start sheet can override the target per fast.

## 6. FAB menu

- **Markup:** `index.html:179-183`, `<button class="fab-menu-item" role="menuitem" data-action="start-fast" aria-disabled="true">Start fast <span class="badge">Soon</span></button>`.
- **JS (`fab.js`):**
  - `ACTIONS` maps `data-action` to a function; it holds only `'log-meal'` (`fab.js:11-13`).
  - `onMenuClick` ignores items with `aria-disabled="true"` (`:69-74`).
  - `openMenu` focuses the first enabled item.
  - Disabled items stay focusable with the arrow keys so screen readers announce them.
- **To make it dynamic:**
  - Remove `aria-disabled` and the badge, and rename the action to something state-neutral (`data-action="fast"`) or keep `start-fast`.
  - Point `ACTIONS['fast']` at an exported `openFastAction()` in the fast module. It opens the sheet in **start** mode when no fast is active, otherwise in **active** mode (End now).
  - The label ("Start fast" / "End fast") must be correct when the menu opens. Two ways to do that:
    - (a) The fast module keeps a cached synchronous state (`currentActiveFast`, refreshed on load and on `fasts-changed`) and updates the item's text whenever that changes. fab.js needs no knowledge of fasts.
    - (b) fab.js calls an optional `labelFor(action)` hook in `openMenu()`.
  - (a) keeps fab.js generic; a tiny exported `setMenuItemLabel(action, text)` in fab.js avoids the fast module reaching into fab's DOM.
- Import direction stays acyclic: fab → fast-sheet → fasts → db.

## 7. Refresh, lifecycle and the change-event pattern

**Existing handlers:**

| Module | Event | Does |
|---|---|---|
| `home.js:124` | `visibilitychange` (visible) | `render()` timelines |
| `backup-reminder.js:67` | `visibilitychange` (visible) | re-evaluate banner |
| `backup-ui.js:404` | `visibilitychange` (visible, on Settings) | `renderStatus()` |
| `updates.js:103` | `controllerchange` | one reload after "Update ready" tap |
| all views | `viewchange` | render on enter, tear down on leave |

There are **no** `pageshow`, `pagehide`, `focus`, `online` or `setInterval` handlers anywhere.

**The `meals-changed` pattern (`meals.js:17-22`):**

- `export const MEALS_CHANGED = 'meals-changed'`.
- `export function notifyMealsChanged(detail)` dispatches `new CustomEvent(MEALS_CHANGED, { detail })` on `window`.
- `saveMeal` and `deleteMeal` dispatch after the transaction commits, with `{action:'save'|'delete', id}`; restore uses `{action:'import'}`.
- Sheets never refresh views themselves; every view listens.

**Proposed `fasts-changed`:**

- In `js/fasts.js`: `export const FASTS_CHANGED = 'fasts-changed'` and `notifyFastsChanged(detail)`.
- `detail = { action: 'start'|'end'|'edit'|'discard'|'delete'|'import', id }`, dispatched only after the write commits.
- **Listeners:**
  - the Fast card;
  - the FAB label;
  - Home's timeline, automatically once the source is in `SOURCES` with `changeEvent: FASTS_CHANGED`;
  - Diary, once it shows fasts;
  - `backup-reminder.js` (`countEntries()` includes fasts, but today it re-evaluates only on `MEALS_CHANGED` / `BACKUP_SAVED`);
  - `backup-ui.js` counts, which currently listen to `MEALS_CHANGED` only.

## 8. Backup and restore with fasts

- **Export (`backup.js:102-103`, `:166-181`):** `fasts` is one of `PLAIN_STORES`. `getAll(fasts)` goes into `data.json` verbatim, active fast (`endedAt: null`) included, and `counts.fasts` is its length. Nothing to change while fasts hold no Blobs.
- **Validation (`restore.js:150-157`):**
  - A fast only has to be an object with a non-empty string `id`.
  - There are **no shape checks** for fasts: `startedAt` finite, `endedAt` null or ≥ `startedAt`, `protocolMinutes` a positive integer, `completed` boolean.
  - Meals get a `takenAt` check (`:162`); fasts should get the equivalent.
- **Import (`restore.js:226-232`):** `addMany(fasts, fresh)` adds new ids and skips existing ones. There is no awareness of an active fast.
- **What happens with an active fast in the backup:**
  - **Same id as a local fast:** skipped (merge never overwrites). Fine.
  - **Different id while a local fast is active:** both are imported as active, so there are **two active fasts**. This happens, for example, when you restore onto a phone where you already started a new fast, or restore an old backup taken mid-fast after the local record was deleted.
  - **No local active fast:** the backup's fast becomes active and is probably **stale**. A backup from 3 days ago shows a 3-day fast still running.
- **No refresh event.** `importBackup` calls `notifyMealsChanged` only when meals were added (`restore.js:251`). A restore that adds only fasts refreshes nothing. It should also call `notifyFastsChanged({action:'import'})` when `added.fasts > 0`.
- **Suggested rule** (needs a decision, see Questions): during `readBackup`, if the backup has an active fast and the device already has one, or the backup has more than one, don't import the extra active fast(s), and say so in the summary ("1 fast in progress wasn't imported because one is already running"). The alternative is to import it as ended at the next fast's start, or at backup time, which edits the imported record but never touches local data. The fast module should *also* cope with more than one active fast defensively (§3).

## 9. iOS standalone timer risks in this codebase

- **Background throttling and suspension.** iOS suspends JS timers when the app is backgrounded or the screen locks.
  - Never accumulate ticks. Every tick should recompute `elapsed = Date.now() - startedAt` from the stored record, which follows the project's "persist timestamps, recompute on open" rule.
  - Run the tick (`setTimeout` aligned to the next whole second, or `setInterval(…, 1000)`) only while Home is showing **and** `document.visibilityState === 'visible'`. Stop it on `hidden` and on leaving Home; restart it and recompute immediately on return.
  - The workout PWA lost background time because it re-based `stepEndsAt` on resume (`docs/trace-workout-pwa.md` §3). Don't copy that pattern.
- **bfcache and `pageshow`.** As a single-page standalone app with no outbound navigation, bfcache rarely applies. A `pageshow` (persisted) → recompute handler is cheap insurance; nothing exists today. iOS may also kill and reload the app at any time, which is fine as long as init derives everything from IndexedDB.
- **Clock changes.**
  - `Date.now()` is wall-clock. If the user changes the device time, elapsed time jumps accordingly; `formatHMS` clamps negatives to 0.
  - Validate start time ≤ now and end time ≥ start time in the sheet.
  - Don't use `performance.now()` for durations over hours (it can pause during suspend).
- **Time zones.** `time.js` builds its `Intl.DateTimeFormat` objects once at module load with the default zone. After a time-zone change while the app stays alive, `formatTime` may keep using the old zone until a reload, while `new Date().getHours()`-based code (`dateKey`, `defaultSlotFor`) uses the new one. This is minor and already true for meals; note it in the handoff rather than fixing it now.
- **DST.**
  - Durations are epoch differences, so a 16 h fast across a DST change is 16 real hours.
  - Compute "opens at" as `startedAt + protocolMinutes * 60000` and format it, never as `setHours(h + 16)`.
  - `dayRange` is already DST-safe for timeline buckets.
- **Long and overnight fasts.**
  - The ring clamps at 1, so show overtime in text.
  - `formatHMS` grows past 24 h ("72:00:00"); consider `formatDuration` for anything over a day.
  - A fast forgotten for days stays active. Consider a "Still fasting?" hint after, say, 2× the target (scope question).
  - A fast crossing midnight lands in a day bucket decided by the `at` choice (§1).
- **Things that could conflict:**
  - `home.js` and the meal sheet: the fast card's `visibilitychange` work must not close or re-render dialogs. The meal sheet's draft restore can open over Home at boot; that's fine because the card is separate DOM.
  - `.ring-progress` transition: the first paint after resume animates the catch-up (cosmetic).
  - `aria-valuenow` changing every second is fine for `progressbar`. Don't put `aria-live` on the ticking value, or VoiceOver will read it every second.
  - `requestPersistOnce()` currently runs only on the first meal save. Calling it on fast start too would protect fast-only users.
  - The Settings protocol text is set once at boot (§5), so it goes stale as soon as a picker exists elsewhere.
  - There are no notifications and no Wake Lock; neither is needed. The card is purely an on-open indicator.

## 10. APP_SHELL and versioning

- **New modules:** add every new file under `js/` to `APP_SHELL` in `sw.js` (paths `./js/…`), for example `./js/fasts.js`, `./js/fast-card.js`, `./js/fast-sheet.js`, `./js/sheet.js`. Otherwise the app breaks offline, because cache-first only serves what was precached. `pages.yml` copies `css/`, `js/` and `icons/` whole, so the workflow needs no change.
- **Version bump:** bump **only** `js/version.js` (`self.APP_VERSION = 'YYYY.MM.DD-N'`). Today's first deploy would be `2026.12.05-1`. `sw.js` derives its cache name from it.
- **IndexedDB schema:** `DB_VERSION` in `db.js` is a separate IndexedDB schema number, not an app version, so the "one version constant" rule doesn't apply to it. It changes only if the `endedAt` index is added (1 → 2).
- **Dev gotcha:** in dev, the old service worker serves stale modules until it is unregistered and its caches deleted (this happened during the backup build).

---

## Questions to settle before Build

1. **Timeline placement:** should a completed fast sit at `endedAt` (Today at 12:00, as I suggest) or `startedAt`? Does Diary show fasts in v1, or only Home?
2. **`endedAt` index:** add it (DB version 2, clean range queries), or query `startedAt` with a widened window and filter in JS?
3. **`completed` meaning:** "reached target at end time" (my suggestion; discard deletes the record) or something else? Should ending early ask for confirmation?
4. **Custom protocol range:** hours only (whole numbers)? What min and max (12-23, or up to 72 for extended fasts)? Is the custom value added to the backup settings allowlist?
5. **Restore with an active fast:** skip the extra active fast and report it (my suggestion), or import it as ended?
6. **Shared sheet helper:** extract `js/sheet.js` and refactor the meal sheet in this build, or duplicate the patterns in `fast-sheet.js` and refactor later?
7. **Forgotten fasts:** add a "Still fasting?" hint past some threshold, or is that out of scope for v1?
8. **Ring size on the Home card:** full `--ring-size` or a compact token?
