# Trace: meal entries (photo and/or text, day-grouped view)

- **Repo state traced:** `main` at `663d57f` (clean working tree). Read: `CLAUDE.md`, `ROADMAP.md`, `index.html`, `js/*.js`, `css/*.css`, `sw.js`, `.github/workflows/pages.yml`.
- **Mode:** read-only. This report is the only file written.
- **Date:** 2026-12-04

## Summary

- **The schema is already in place.** The `meals` store exists in DB version 1 with `keyPath: 'id'` and indexes `takenAt` and `fastId`. **No DB version bump is needed** for this feature.
- **The view system is a hash switcher with a fixed list of views.** A hash that isn't in the list (for example `#diary/new`) silently falls back to **Fast**. So use a `<dialog>` sheet for "add entry", not a sub-route.
- **CSS has no form styles at all.** There are no `input`, `textarea`, `select` or `label` rules, and no grid, sheet or segmented control. `app.css` uses tokens only (confirmed below).
- **`time.js` only has `todayString()` (today only) and `formatHMS()`.** Day grouping needs new helpers: a date key for any timestamp, a day's time range, time formatting and day headings.
- **Adding a JS/CSS file under `js/` or `css/` needs no workflow change,** because `pages.yml` copies those folders whole. It does need an `APP_SHELL` entry and a bump of `APP_VERSION` in `js/version.js` (since handoff 03; this trace predates it and said "`VERSION` in `sw.js`"). A CSS file also needs a `<link>` in `index.html`.
- **Nothing in the current code blocks storing Blobs in IndexedDB, `blob:` object URLs, or `<input type="file">`.** The main risk is **memory**: drawing a grid from 1600px `photoBlob`s. A small thumbnail Blob per meal would fix that, but it's a data-model change (see Questions).

---

## 1. Views, the Diary view, and where an add-entry form fits

**Structure (`index.html:42-83`):** one page. `<main class="app-main">` holds four `<section data-view="…">` elements: fast, diary, workout, settings. All but the first carry `hidden`. The tab bar (`index.html:94-111`) is plain links: `<a class="tab" href="#diary" data-tab="diary">`.

**Diary view today (`index.html:49-52`):**
```html
<section data-view="diary" aria-labelledby="diary-title" hidden>
  <h1 id="diary-title">Diary</h1>
  <div class="card placeholder">Photo meal entries will appear here.</div>
</section>
```

**Switching (`js/app.js`):**
- `VIEWS = ['fast','diary','workout','settings']` and `DEFAULT_VIEW = 'fast'` (`:11-12`).
- `viewFromHash()` (`:14-17`) returns the hash only if it's in `VIEWS`. **Anything else maps to `fast`.**
- `showView(name)` (`:19-29`) toggles `hidden` on each `[data-view]`, sets `aria-current="page"` on the matching tab, and sets `document.title` from the view's `<h1>`.
- `hashchange` calls `showView` (`:52-53`).
- Boot (`:47-50`) runs `initTheme()`, `initInstallHint()`, `mountFastPlaceholder()` and `renderSettingsPlaceholder()`. The header comment says "No feature logic lives here."

**What's missing for a feature view:** there's no lifecycle hook. Nothing runs when a view is shown or hidden, and there's no `visibilitychange` handler yet. The Diary list has to render at boot and re-render after a save or delete. Freeing thumbnail URLs when you leave the view would also need a hook (see §6).

**Recommendation for the add-entry form: a `<dialog>` bottom sheet, not a separate view.**
- A separate view (`#diary/new` or `#meal`) would need `VIEWS` extended and `viewFromHash()` taught about sub-routes. Otherwise it lands on Fast, and the tab bar would show no current tab.
- A `<dialog>` inside the Diary section works with the code as it is:
  - `showModal()` gives a backdrop, keeps keyboard focus inside the sheet and closes on Esc (iOS Safari 15.4+).
  - `<form method="dialog">` closes it on Cancel without extra code.
  - Its open/closed state is the `open` attribute, so it doesn't clash with the global `[hidden] { display: none !important }` (`app.css:54-56`).
- Wiring that fits the current pattern:
  - New module `js/diary.js` exporting `initDiary()`.
  - `app.js` imports it and calls it in the boot block, like `initInstallHint()`.
  - Add an "Add" button to the Diary header (an `.icon-button` or `button.primary`). It calls `dialog.showModal()`.
  - On save: `put(STORES.meals, record)`, close the dialog, re-render the list.
- Optional: add `showView` hooks (for example a `view:shown` CustomEvent dispatched from `showView`) so `diary.js` can refresh or clean up when the view changes. It's a 2–3 line change in `app.js`.

---

## 2. `js/db.js`

**Exports:**

| Export | Signature | Notes |
|---|---|---|
| `STORES` | frozen `{fasts, meals, workouts, weighIns, rules}` | use `STORES.meals` rather than the string |
| `openDB()` | `→ Promise<IDBDatabase>` | opened once and reused; resets on error or `versionchange` |
| `transaction(storeNames, mode, work)` | `work(stores)` must be **synchronous**; resolves on `tx.oncomplete` with `work`'s return value (an `IDBRequest` is unwrapped to its `.result`) | the general multi-store helper |
| `get(store, id)` | `→ record \| undefined` | |
| `getAll(store)` | `→ record[]` (key order) | loads **every** record, Blobs included (handles, see §6) |
| `getAllByIndex(store, index, range)` | `range` = `IDBKeyRange` or exact value; **ascending only, no count/limit** | |
| `put(store, record)` | `→ key` after commit | insert or replace |
| `remove(store, id)` | `→ undefined` after commit | |
| `putMany(recordsByStore, {replace})` | one transaction over all listed stores; `replace` clears each store first; `→ count` | rejects for an unknown store name |
| `newId()` | `crypto.randomUUID()`, with a v4 fallback from `getRandomValues` | string ids, so restores keep them |

**`meals` store definition (`:28-35`, created at `:49-58`):**
- `keyPath: 'id'`, no `autoIncrement`, so the caller supplies `id: newId()`.
- Indexes: `takenAt` (keyPath `takenAt`, non-unique) and `fastId` (keyPath `fastId`, non-unique).
- **The `takenAt` index already exists.** Store `takenAt` as a **number (ms epoch)** every time. Index order follows key type (numbers sort before strings and Dates), so mixing types would split the order.
- Records where `fastId` is missing or `null` are simply left out of the `fastId` index (an invalid key isn't indexed). That's fine for optional fields.
- `photoBlob` isn't indexed, which is correct.

**Multi-store helper:** `transaction([...names], 'readwrite', (stores) => { … })`, or `putMany` for bulk writes and restore. Constraint (comment at `:90-91`): **nothing may be awaited inside `work`**, or the transaction auto-commits. **Resize the photo first, then call `put`.**

**How errors surface:**
- Write and read promises **reject** with the `DOMException` from the failing request (`ConstraintError`, `QuotaExceededError`, `DataError`, …) through `tx.onerror` (`:115`). An abort with no request error rejects with `tx.error` or an `AbortError` (`:116`).
- If `work` throws synchronously, the transaction is aborted and the promise rejects with that error (`:102-108`).
- `openDB` rejects on open failure. A **blocked upgrade only does `console.warn`** (`:72-74`), with nothing shown to the user.
- **There's no error UI in the app** (no toast or banner component). `diary.js` has to `catch` and show something. A failed photo save (quota) must not close the sheet and lose the user's input.

**If a version bump is ever needed** (for example a `slot` index, or a separate `thumbs` store):
1. Add the entry to `SCHEMA` (a new store name, or a new `[indexName, keyPath]` pair).
2. Bump `DB_VERSION` from 1 to 2.
3. That's all. `onupgradeneeded` only creates what's missing and works out existing stores through `request.transaction`.

The catch: an open older tab gets `versionchange`, closes its connection and sets `dbPromise = null`. That tab's next call reopens at the old version, fails with `VersionError` and **can't recover without a reload**. On iPhone, with one standalone instance, this is unlikely. Data migration (rewriting existing records) would need extra code in `onupgradeneeded`. None exists yet.

**Not present, possibly wanted:** newest-first or paged reads (a cursor with `'prev'`, or `getAll(range, count)`), `count()`, and delete-by-range. For v1 volumes (a few meals a day), `getAllByIndex(STORES.meals, 'takenAt', IDBKeyRange.bound(from, to))` and a reverse in JS are enough.

---

## 3. `js/settings.js` and `js/time.js`

**`settings.js`:**
- `SETTINGS_KEY = 'photo-diary.settings'`, one JSON object in localStorage.
- `DEFAULTS`: `theme`, `protocol`, `lastBackupAt`, `installHintDismissed`.
- API: `getSettings()`, `getSetting(key)`, `setSetting(key, value)` (**throws for a key not in `DEFAULTS`**), `replaceSettings(obj)`.
- Nothing meal-related exists yet. A setting such as "last used slot" would need a new key in `DEFAULTS` first, or `setSetting` throws.

**`time.js`:**
- `todayString()`: local `YYYY-MM-DD` for **now only** (the timezone-offset + `toISOString` trick).
- `formatHMS(ms, {ceil})`: a duration as `H:MM:SS`. It's for timers, not times of day.

**What meal entries need (new, pure helpers in `time.js`):**

| Helper | Purpose | Note |
|---|---|---|
| `dateKey(ms)` → `'YYYY-MM-DD'` (local) | group meals by day | generalise `todayString()` to take a timestamp; `todayString = () => dateKey(Date.now())` |
| `dayRange(dateKey)` → `[startMs, endMs)` | `IDBKeyRange.bound(start, end, false, true)` for one day or a range | build with `new Date(y, m-1, d)` and `new Date(y, m-1, d+1)`, **not** `start + 86400000` (DST days are 23 or 25 h) |
| `formatTime(ms)` → e.g. `12:45` / `12:45 PM` | time on each row or tile | `Intl.DateTimeFormat(undefined, {hour:'numeric', minute:'2-digit'})` follows the phone's 12/24 h setting; create the formatter once |
| `formatDayHeading(dateKey)` → `Today` / `Yesterday` / `Wed 3 Dec` | day group headers | compare with `dateKey(now)`; `Intl` for the weekday and date |
| `toDateTimeLocal(ms)` / `fromDateTimeLocal(str)` | editing `takenAt` with `<input type="datetime-local">` | that input takes a local string with no timezone; convert both ways |

Grouping happens at render time from `takenAt`. The meal record stores no date string (the data model has none), so days always follow the phone's current timezone. That's fine for v1. Travel across timezones can move late-night meals to another day.

---

## 4. CSS: what can be reused and what's missing

**`app.css` uses tokens only:** confirmed. A grep for hex colours, `rgb(a)`, and `px`/`rem`/`em`/`s`/`ms` literals outside `var()` found nothing. The only bare numbers are structural: `0`, `100%`, `1fr`, `flex: 1`, `aspect-ratio: 1`, `rotate(-90deg)`. Two tokens are defined but not used yet: `--radius-pill` and `--duration-fast`. Both suit a segmented control or sheet animation.

**Reusable now:**
- `button` (base), `button.primary`, `button.danger`, `button:disabled`, `.button-row` (equal-width buttons), and `.icon-button` (transparent, tap-target sized) (`:133-181`).
- `.card` (`:118-123`) and `.placeholder` (`:125-129`), for empty states.
- `.settings-list` and `.settings-row` (`:185-211`). Grouped list rows with dividers; a **compact meal row** could copy this pattern (or the rule could be generalised to `.list` / `.list-row`).
- `h2` (`:32-39`): uppercase muted section label, which works as a **day header**.
- The safe-area padding on `.app-main` and `.tabbar`. Anything fixed at the bottom (a floating "+" button) must use the same `calc(var(--tabbar-height) + env(safe-area-inset-bottom) + …)` as `.install-hint` (`:279`).
- `:focus-visible` ring and `[hidden]` utility.

**Missing (add tokens to `tokens.css` first, then components in `app.css`):**

| Need | Missing CSS | Likely new tokens |
|---|---|---|
| **Form** | `label`, `input`, `textarea`, `select`, `.field`, and a `<input type="file">` trigger styled as a button (the input visually hidden, triggered by its `<label>`) | input font size **must be ≥ 16px** (`--text-md` = 1rem), or iOS zooms on focus; possibly `--input-height` (or reuse `--tap-target`) |
| **Sheet / dialog** | `dialog.sheet` (bottom-anchored, top radius, safe-area bottom padding, `max-height` with scroll), `::backdrop` | `--overlay` (backdrop colour, per theme), `--z-sheet` (only matters if not using top-layer `showModal`), `--radius-sheet` or reuse `--radius`, `--duration-sheet` |
| **Photo preview** in the form | `.photo-preview` (`object-fit: cover`, fixed aspect ratio) | `--preview-max-height` |
| **Day-grouped grid** | `.day-group`, `.meal-grid` (`grid-template-columns: repeat(auto-fill, minmax(var(--thumb-size), 1fr))`), `.meal-tile` (square, `object-fit: cover`, time overlay), and a text-only tile for meals without a photo | `--thumb-size`, `--grid-gap` (or reuse `--space-1`/`--space-2`), and an overlay text background for the time on top of photos |
| **Compact rows** (list mode or text-only meals) | `.meal-row` (thumbnail on the left, time + slot + note excerpt, ellipsis) | `--thumb-size-sm` |
| **Segmented control** (meal slot) | `.segmented` built on radio inputs + labels (accessible, no JS state): pill track, selected state from `:checked + label` | reuse `--radius-pill`, `--accent`, `--on-accent`, `--bg-elevated`, `--border`; `--duration-fast` for the transition |
| **Errors** | inline `.field-error` or a toast | reuse `--danger` |

---

## 5. Adding a new JS/CSS file: exact checklist

1. **`sw.js` `APP_SHELL` (`:12-30`):** add `'./js/<new>.js'` or `'./css/<new>.css'`. A file missing here won't work offline. If a module it imports isn't cached, the import fails offline and the module never runs.
2. **`sw.js` `VERSION` (`:6`):** change `'v1'` to `'v2'`. Bump it on **every** deploy that changes any shell file, not just when adding one. *(Superseded in handoff 03: the version now lives in `js/version.js` as `APP_VERSION`; bump that file only.)* If you don't, installed iPhones keep serving the old cached files: navigations and shell assets are cache-first (`:64-72`).
3. **`index.html`:**
   - A new **CSS** file needs a `<link rel="stylesheet" href="./css/<new>.css">` after `app.css` (`:37-38`), or a rule added to the existing files.
   - A new **JS** module needs nothing here if it's imported from `app.js`. Only `app.js` and `sw-register.js` are loaded directly (`:113-114`).
4. **`.github/workflows/pages.yml` (`:41-42`):** **no change** for files under `js/`, `css/` or `icons/`, since `cp -R css js icons _site/` copies the whole folders. You only change the `cp` lines when adding a **new top-level file or folder** (for example `vendor/` for the zip library at backup time, or a new root `.html`).
5. Relative paths only (`./…`). No leading `/`.

Fast check before a commit: every `import … from './x.js'` and every `<link>`/`<script>` path should appear in `APP_SHELL`.

---

## 6. Conflicts with Blobs, object URLs and the file-input flow

**Nothing in the current code blocks them:**
- **Blobs in IndexedDB:** `put` and `putMany` pass records through unchanged, so Blobs are structured-cloned into the store. WebKit stores them as files on disk. The only rule is the `transaction()` one: get the resized Blob **before** calling `put` (canvas `toBlob` is async and can't run inside `work`).
- **Object URLs:** the service worker isn't involved. Fetch events only fire for http(s) requests, so `blob:` URLs never reach `sw.js`. There's no Content-Security-Policy, so `<img src="blob:…">` is allowed. If a CSP is added later, it needs `img-src 'self' blob:`.
- **`<input type="file" accept="image/*" capture>`:** no global handler interferes. Navigations are served from cache, but picking a file doesn't navigate.

**Things to design around (code-related, not blockers):**
- **No view lifecycle to free object URLs.** `diary.js` must track the URLs it creates (for example a `Set`) and call `URL.revokeObjectURL` on each one before re-rendering, when removing a tile, and for the form preview when the sheet closes. Without a `showView` hook (§1) there's no natural moment to free memory when leaving the Diary tab.
- **`getAll(STORES.meals)` returns every meal with its Blob.** Blob handles are cheap until read. The cost is decoding images for display (§7). Load a bounded date range with `getAllByIndex('takenAt', range)` rather than the whole store.
- **The data model has only `photoBlob`.** A grid of N tiles would decode N images at full size (up to 1600px).
- **Future `visibilitychange` work** (fast-timer recompute) must not re-render the Diary or close the sheet. The camera and photo picker take the app to the background and back, which fires `visibilitychange`.
- **`change` doesn't fire if the same file is picked twice.** Reset `input.value = ''` after handling.
- **`navigator.storage.persist()` is never called.** CLAUDE.md asks for it "on first meaningful use". The first meal save is the natural point, but the roadmap files it under Backups (see Questions).

---

## 7. iPhone test risks for photo capture and resizing

Only items that apply to how this code will store and display meals:

1. **Camera vs library.** With the `capture` attribute, iOS opens the **camera only**, with no option to pick from Photos. Without it, iOS offers Take Photo / Photo Library / Choose File. Test both, and decide the UI (see Questions).
2. **EXIF orientation.** Camera JPEGs are usually stored landscape with an orientation tag. Current WebKit applies the tag for `<img>` and for `drawImage` of an `<img>`. Test that portrait shots resize **upright**:
   - Decode via `<img>` + `img.decode()` from an object URL (well supported). Don't rely on `createImageBitmap` options that Safari may ignore.
   - Test portrait, landscape and front-camera (mirrored) shots.
3. **HEIC from the library.** With `accept="image/*"`, iOS usually hands the page a **JPEG conversion** of HEIC photos. Check `file.type` and `file.name` on the device:
   - If a `image/heic` file arrives, check that Safari can still decode it to canvas.
   - Live Photos should come through as a still image.
   - ProRAW/DNG picked via "Choose File" may not decode at all. Show an error rather than failing silently.
4. **Large photos and memory.**
   - 48 MP library photos (8064×6048) decode to about 195 MB of RGBA before you scale them down. Older iPhones may kill the page.
   - The resize canvas itself is small (1600px), but release it after `toBlob` (`canvas.width = canvas.height = 0`). WebKit keeps canvas memory longer than you'd expect.
   - Test several big photos in a row.
5. **Page reload after the camera.** Under memory pressure, an iOS standalone PWA can be **reloaded** while the camera is open. The open sheet and its typed note are then lost. Test with a long note typed before tapping "Take photo". The way around it is to do the photo step first and save right after.
6. **Grid memory.** Each 1600px tile decodes to about 7–8 MB. Thirty tiles is about 230 MB.
   - Test scrolling a few weeks of entries.
   - Use `loading="lazy"` and `decoding="async"` on the `<img>`s.
   - A stored thumbnail (about 320–400px) would fix it properly.
7. **Object URL leaks.** Open and close the Diary tab and the sheet many times, then use **Safari Web Inspector** (Mac, device attached) → Memory/Timelines to check that memory goes back down and the number of `blob:` URLs isn't growing.
8. **Storage quota and eviction.**
   - Check that saves still work after many photos.
   - Check `navigator.storage.estimate()` and `navigator.storage.persisted()` in standalone mode.
   - A browser-tab install can lose everything (the existing install hint covers the warning).
9. **Privacy check, a good side effect.** Re-encoding through canvas **drops EXIF, including GPS location**. Never store the original `File`, or location data would end up in IndexedDB and later in backups. Confirm on the device that saved Blobs are the resized JPEGs (`type`, `size`).
10. **Typing in the form.** Input text under 16px makes iOS zoom in on focus. The keyboard can cover a bottom sheet; check that the note field and Save button stay reachable (the sheet needs `max-height` and scrolling).

---

## Questions for the Build prompt

1. **Thumbnails:** should meals get a small `thumbBlob` field (data-model change, no DB version bump needed since it isn't indexed)? Or should the grid decode `photoBlob` with lazy loading only?
2. **Camera vs library:** two buttons ("Take photo" with `capture="environment"`, "Choose photo" without it), or camera only as CLAUDE.md says?
3. **Meal slots:** which values? Breakfast / Lunch / Dinner / Snack? Should the slot default from the time of day or be left unset? `slot` is in the data model but not marked optional; the "no mandatory fields" principle says it shouldn't be required.
4. **Editing:** is "edit / delete an entry" in scope for this feature, or add-only plus the day view?
5. **`navigator.storage.persist()`:** request it on the first meal save (CLAUDE.md "first meaningful use"), or leave it for the Backups feature as the roadmap lists?
6. **Day view layout:** a photo grid per day (tiles), compact rows, or both with a toggle? Text-only meals need a tile/row design without an image.
