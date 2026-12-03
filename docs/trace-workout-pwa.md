# Trace: workout PWA → reuse map for photo-diary

- **Source traced:** `C:\Users\tcjab\workoutpwa` (remote `tcjabc/workoutpwa`, branch `main`, 2 commits, last `5f7b927` on 2026-07-31). Working tree clean.
- **Mode:** read-only. Nothing in the workout repo was changed. No `git fetch` was run, so if `origin/main` has newer commits than this local clone, they are **not** covered here.
- **Date:** 2026-12-03

## Headline findings (read these first)

1. **Timer state is not persisted.** It lives only in module variables in `js/session.js`. A reload resets the session to `idle`. There is nothing to "restore after reload". The fasting timer needs a new timestamp-based state layer.
2. **There is no export/import code** and no settings helper. The only `localStorage` use is the theme key.
3. **There are no notifications.** "Alerts" are Web Audio beeps (`js/sound.js`) and `navigator.vibrate`. That's in line with the photo-diary "no notifications in v1" decision.
4. **There is no GitHub Actions / Pages setup** (no `.github/` folder). There's no base-path handling either, because every path is relative (`./`). That alone makes it subpath-safe on Pages.
5. **The iOS tags are minimal.** There's only an `apple-touch-icon` (192px) and `viewport-fit=cover`. There are no `apple-mobile-web-app-*` tags and no `env(safe-area-inset-*)` padding.

---

## 1. File structure and organisation

Vanilla HTML/CSS/ES modules. There's no build step, no bundler and no runtime dependencies. Node is used only for dev scripts.

```
index.html            Home: list of workouts (cardio / strength <details> sections)
workout.html          Workout detail: step list + "Start Workout"
session.html          Session: ring timer, controls, reps/weight inputs, summary
manifest.json         Web app manifest
sw.js                 Service worker (precache + network-first)
css/styles.css        All styles, one file (theme tokens at top)
js/home.js            Renders workout cards from WORKOUTS
js/workout-detail.js  Renders one workout's steps (?id=)
js/session.js         Timer state machine, ring rendering, wake lock, session logging
js/sound.js           Web Audio beep synth (work/rest/done/tick)
js/theme.js           Light/dark toggle + persistence
js/sw-register.js     Registers ./sw.js
js/db.js              Hand-rolled IndexedDB wrapper
js/workouts.js        GENERATED (3,979 lines) ES module: export const WORKOUTS = [...]
workouts.json         Source data: 14 workouts (8 Insanity cardio, 6 Kettlebell strength)
scripts/generate-workouts.js   workouts.json -> js/workouts.js (validate, slug ids)
scripts/generate-icons.js      Zero-dep PNG writer, draws placeholder dumbbell icons
server.js             Zero-dep Node static dev server (npm start, port 8080)
icons/                icon-192, icon-512, icon-maskable-512 (PNG)
```

**Entry points / navigation:** this is a multi-page app (MPA), not a SPA. Three HTML pages linked with plain `<a href>` and `location.href`. The selected workout is passed as a query string: `index.html → workout.html?id=<slug> → session.html?id=<slug>`. There's no router.

**Per-page boot:** each page has the same `<head>`: an inline theme-flash script, the manifest, icon links and the stylesheet. Each page then loads three modules: its page script, `theme.js` and `sw-register.js`.

**State:**
- Workout definitions: static, imported from `js/workouts.js`.
- Timer: in-memory module variables in `session.js` (see §3).
- Session logs (reps/weight): IndexedDB `sessions` store, written on step advance.
- Theme: `localStorage['workoutpwa.theme']`.

---

## 2. Ring SVG countdown timer

**Markup:** `session.html:46-55`

```html
<div class="ring-wrap">
  <svg class="ring-svg" viewBox="0 0 240 240">
    <circle class="ring-track" cx="120" cy="120" r="108" />
    <circle class="ring-progress" id="ring-progress" cx="120" cy="120" r="108" />
  </svg>
  <div class="ring-center">
    <div class="timer-phase" id="phase-label">Ready</div>
    <div class="timer-clock" id="clock">00:00</div>
  </div>
</div>
```

**JS:** `js/session.js`
- `:33-35`: `RING_RADIUS = 108` (must match `r` in the markup), `RING_CIRCUMFERENCE = 2πr`, and `strokeDasharray = circumference` set once at load.
- `render()` `:289-326`: computes `ringFraction = remaining / stepDurationMs`, clamped to 0..1 (1 when idle). It sets `strokeDashoffset = C * (1 - fraction)`. So the ring **drains** from full to empty. It also swaps the ring's class by step type (`ringClassForType`, `:68-73`).
- `formatClock(ms)` `:42-47`: `MM:SS`, ceiling seconds, clamped at 0. Minutes are not capped, so 16 h shows as `960:00`. Fasting needs an `H:MM:SS` variant.
- `sizeClassForLabel()` `:60-66`: shrinks long step names inside the ring.

**How it's driven:** `setInterval(tick, 200)` (`startTicking`, `:269-272`). Each tick computes `remaining = stepEndsAt - Date.now()`. That's wall-clock based, so the display never drifts while the page is in the foreground. The CSS transition (`stroke-dashoffset 0.2s linear`) smooths it between ticks.

**CSS dependencies:** `css/styles.css`
- `.ring-wrap` `:384-389` (size `min(260px, 80vw)`, `aspect-ratio: 1`)
- `.ring-svg` `:391-395` (`rotate(-90deg)` so progress starts at 12 o'clock)
- `.ring-track` `:397-401`, `.ring-progress` `:403-409`, `.ring-progress.rest|warmup|cooldown` `:411-421`
- `.ring-center` `:423-431`, `.timer-phase` (+ `.text-md/sm/xs`, step-type colours) `:301-344`, `.timer-clock` `:346-352`
- Light-mode overrides: `:root[data-theme="light"] .ring-track` `:35-37`, `.timer-phase` text-shadow `:42-44`
- Tokens used: `--work`, `--rest`, `--warmup`, `--cooldown`, `--bg-elevated`, `--border`

**Workout coupling:** the step-type colour classes and tokens (`--work/--rest/--warmup/--cooldown`), `sizeClassForLabel` (made for long exercise names), and the fact that `render()` mixes ring drawing with step counter, elapsed/remaining totals and "next up" rendering. The ring maths itself has no coupling.

---

## 3. Timer state machine

**Where:** `js/session.js:107-119` and the control handlers at `:382-450`.

```
idle ──Start──▶ active ──(last step ends)──▶ complete
                 │  ▲
           Pause │  │ Resume (Start button relabelled "Resume")
                 ▼  │
          (paused: remainingMsAtPause !== null, tickHandle === null)
Stop (confirm) ─▶ summary shown; tick stopped (state variable stays 'active')
```

- `state`: `'idle' | 'active' | 'complete'`. **Paused is not a state.** It's implied by `remainingMsAtPause !== null` plus `tickHandle === null`. `isRunning()` is just `tickHandle !== null`.
- Timing variables: `stepIndex`, `stepDurationMs`, `stepEndsAt` (an absolute ms timestamp), `remainingMsAtPause`, `elapsedBeforeStep`, `totalDurationMs`.
- Pause (`:410-418`): stores `remaining = stepEndsAt - now`, stops the interval and releases the wake lock. Resume (`:396-402`): `stepEndsAt = now + remainingMsAtPause`.
- Prev/Next while paused keeps the new step paused (`:420-438`).
- `enterComplete()` (`:196-205`) is the only place that sets `'complete'`. An early Stop shows the summary but leaves `state === 'active'` (a small inconsistency).

**Persistence and restore after reload: none.** None of the timer variables are written to storage. On reload the page re-runs init (`:454-463`) and renders `idle`. The only thing that survives is the `sessions` IndexedDB row of reps/weight logged so far. That row is created lazily on the first committed entry (`persistSession`, `:129-135`).

**Backgrounding behaviour (important for iOS):**
- `visibilitychange` (`:374-378`) only re-acquires the wake lock. It doesn't recompute anything.
- iOS suspends `setInterval` in the background. On return, the first tick sees `remaining <= 0` and advances **one** step. `enterStep` then sets `stepEndsAt = Date.now() + duration`, which restarts that step from full. Any background time beyond the current step is lost. The workout effectively pauses in the background with a jump.

**Workout coupling:** heavy. `enterStep` and `advanceStep` are built around `workout.steps[]`, step types, beeps and vibration on every transition, `exerciseForStep` / `logAfter` (reps/weight logging on recovery steps), wake lock and the summary DOM.

---

## 4. Theme (dark/light)

**CSS variables:** `css/styles.css:1-30`

| Token | Dark (default `:root`) | Light (`:root[data-theme="light"]`) |
|---|---|---|
| `--bg` | `#0f172a` | `#f8fafc` |
| `--bg-elevated` | `#1e293b` | `#ffffff` |
| `--border` | `#334155` | `#cbd5e1` |
| `--text` | `#f1f5f9` | `#0f172a` |
| `--text-muted` | `#94a3b8` | `#475569` |
| `--accent` | `#38bdf8` | `#0284c7` |
| `--danger` | `#f87171` | `#dc2626` |
| `--success` | `#4ade80` | `#15803d` |
| `--work` / `--rest` / `--warmup` / `--cooldown` | `#38bdf8` / `#fb923c` / `#fbbf24` / `#a78bfa` | same in both themes (on purpose) |
| `--radius` | `12px` | same in both themes |

**Hard-coded values outside the tokens** (would break the "no one-off colours" rule if copied as-is):
- `#04202f` text on `button.primary` and `.summary-home-btn` (`styles.css:165, 562`)
- `#f8fafc` / `#0f172a` meta theme-color values in `js/theme.js:16` and `<meta name="theme-color">` in each HTML head
- Spacing and font sizes are literal `rem` values throughout. There are no spacing tokens.

**Toggle logic:**
- No-flash: an inline `<head>` script in every page (`index.html:8-15`, same in the other two) reads `localStorage['workoutpwa.theme']` and sets `data-theme` before first paint.
- `js/theme.js`: `currentTheme()` reads the attribute (anything other than `light` counts as dark). `applyTheme()` sets the attribute, updates `meta[name=theme-color]` and sets the button emoji and aria-label. The click handler flips the theme and saves it.
- **Persistence:** `localStorage` key `workoutpwa.theme` = `'light' | 'dark'`. The default is dark when nothing is stored.
- **Not handled:** `prefers-color-scheme` (system theme is ignored). The `theme-color` meta stays dark until the deferred module runs, so a light-mode user gets a brief dark status bar.

---

## 5. Manifest, icons, service worker

**`manifest.json`:** `name`, `short_name: "Workout"`, `start_url: "./index.html"`, `scope: "./"`, `display: standalone`, `orientation: portrait-primary`, `background_color` and `theme_color` `#0f172a`. Icons: 192 `any`, 512 `any`, 512 `maskable`. There's no `id` field.

**Icons:** placeholder dumbbell PNGs made by `scripts/generate-icons.js`, a zero-dependency PNG encoder (CRC32 + zlib). They're workout-branded, but the encoder is generic.

**iOS-specific tags:** only these:
- `<link rel="apple-touch-icon" href="./icons/icon-192.png">`. iOS's preferred size is 180×180; 192 gets scaled.
- `viewport-fit=cover` in the viewport meta, but **no `env(safe-area-inset-*)` anywhere in the CSS**. In standalone mode content can sit under the notch or status bar.
- Missing: `apple-mobile-web-app-capable` / `mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, splash images, any "Add to Home Screen" prompt and any standalone detection (`navigator.standalone` / `display-mode`).

**Service worker (`sw.js`):**
- **Precache list (`APP_SHELL`, `:22-40`):** `./`, the three HTML pages, `manifest.json`, `css/styles.css`, all eight `js/*.js` files including the generated `workouts.js`, and the three icons.
- **Cache versioning (`:5-20`):** the cache name is `workoutpwa-cache-` plus the first 12 hex characters of the SHA-256 of `sw.js`, which the SW fetches from itself with `no-store` when it starts. The fallback name is `...-fallback` when that fetch fails (for example offline at SW startup).
  - Caveats: (a) Changing only `styles.css` or a JS file doesn't change the cache name. Network-first hides this while online. (b) The hash is of the **currently deployed** `sw.js`, not the running script. An old SW that wakes after a deploy can compute the new name. (c) Every SW start makes a network request. (d) An offline start writes into a `-fallback` cache that is only cleaned up when a later activate runs.
- **Install:** `cache.addAll(APP_SHELL)`, then `skipWaiting()`.
- **Activate:** deletes `workoutpwa-cache-*` caches other than the current one, then `clients.claim()`.
- **Fetch (`:68-94`):** same-origin GETs only. It's **network-first**: successful responses are written into the cache (`cache.put` on every OK GET, query strings included, never pruned). Offline it falls back to `caches.match(request)`, then to `./index.html` for navigations. `ignoreSearch` isn't used, so `session.html?id=x` offline only works if that exact URL was visited online. Otherwise you get the home page.
- **Update flow:** silent. A new SW installs, skips waiting and claims clients right away. There's no "update available" UI, no `controllerchange` reload and no manual `registration.update()`. Update checks rely on the browser's default timing (on navigation).
- **Registration (`js/sw-register.js`):** `navigator.serviceWorker.register('./sw.js')` on `load`, only over http(s).
- **Dev server (`server.js`):** sends `Cache-Control: no-cache` for everything. The ternary on `:46-48` returns the same value on both branches.

---

## 6. IndexedDB and settings helpers

**`js/db.js`:** a hand-rolled wrapper with no dependencies.
- **Open/upgrade pattern:** `openDB()` stores one `dbPromise`, so the DB is opened once per page. `DB_NAME = 'workoutpwa'`, `DB_VERSION = 2`. `onupgradeneeded` is idempotent: it checks `objectStoreNames.contains()` before creating each store. For an existing store it gets the store with `request.transaction.objectStore()` and adds any missing index (`indexNames.contains('workoutId')`). This pattern works from any old version without a `switch (oldVersion)`.
- **Missing:** `onblocked` and `db.onversionchange` handlers. A second open tab could block an upgrade with no message.
- **Stores:**
  - `exercises` (`keyPath: id`, autoIncrement; indexes `name`, `category`): unused scaffolding
  - `routines` (`keyPath: id`, autoIncrement): unused scaffolding
  - `sessions` (`keyPath: id`, autoIncrement; indexes `date`, `routineId`, `workoutId`): used by `session.js`
- **Transaction helper:** `runTx(storeName, mode, executor)` resolves on `request.onsuccess`. For writes that comes **before** `tx.oncomplete`, so a caller can treat data as saved before it's committed. It's single-store only (no multi-store transactions) and doesn't handle `tx.onabort`.
- **Generic CRUD:** `getAll`, `get`, `put`, `remove`, wrapped in per-store named exports (`addSession`, `updateSession`, and so on). `getSessionsByDate(date)` uses the `date` index.
- **Date helper:** `todayString()` in `session.js:88-93` gives a local `YYYY-MM-DD` using the timezone-offset trick. It's generic and worth keeping.

**Settings helpers:** none beyond the theme key. There's no settings object, no namespaced get/set wrapper and no defaults.

**Export/import:** **none exists.** No JSON export, no file download, no `navigator.share`, no import parser. (The words "export" and "import" in the code are only ES module syntax and a comment about re-exporting `workouts.json`.)

---

## 7. Notification code

**What exists:** no Notifications API, Push API, `showNotification` or permission request. The feedback channels are:
- `js/sound.js`: Web Audio oscillator beeps (`playWorkStart`, `playRestStart`, `playDone`, `playCountdownTick`). It lazily creates and resumes one `AudioContext`. `unlockAudio()` is called from the Start click to satisfy autoplay rules.
- `vibrate()` in `session.js:49-51`: guarded `navigator.vibrate`.
- Screen Wake Lock (`session.js:349-378`): with an on-page message when it isn't supported.

**Can it work on iOS?**
- `navigator.vibrate`: not supported in iOS Safari. It's a silent no-op thanks to the guard.
- Web Audio beeps: only while the page is in the foreground. Throttled or suspended timers in the background mean no beep at the moment the fast ends. Expect the ringer/silent switch to mute them too (verify on a device).
- Wake Lock: available in iOS Safari since 16.4. Home Screen web apps were reported broken until about iOS 18.4, so check on the target device.
- Nothing here can alert the user while the app is closed. That needs Web Push and a push server, which the photo-diary plan already rules out for v1.

---

## 8. GitHub Actions / Pages deploy and base path

- **No `.github/` directory and no workflow files.** The repo has no CI or deploy config. Only `npm start` (local dev server), `npm run icons` and `npm run workouts`.
- **Base path:** never configured, and it doesn't need to be. Everything is relative:
  - HTML: `./manifest.json`, `./css/styles.css`, `./js/*.js`, `./icons/*`, internal links `./index.html`, `./workout.html?id=…`
  - Manifest: `start_url: "./index.html"`, `scope: "./"`, icon `src` relative to the manifest
  - SW: registered as `./sw.js`, so its scope is the folder it's served from. `APP_SHELL` and the offline fallback are `./`-relative to the SW's URL.
  - So the app works unchanged at `https://<user>.github.io/photo-diary/`. The one rule is to never write an absolute `/path`.
- photo-diary will need a new `.github/workflows/pages.yml`. A static upload of the repo root with `actions/upload-pages-artifact` + `actions/deploy-pages` is enough, since there's no build. It would need a `.nojekyll` or the Actions-based source. Also exclude dev-only files (`scripts/`, `server.js`, `package.json`, `docs/`) from the artifact if you want a clean deploy.

---

## 9. Reuse classification

| # | Area | Verdict | Reasons | Workout coupling to strip |
|---|---|---|---|---|
| 2 | **Ring SVG timer** (markup, `.ring-*` CSS, dasharray/dashoffset maths) | **Copy and adapt** | The maths and markup are small and generic, and the `-90deg` start and light-mode track fix are worth keeping. Pull the ring into its own `setRingProgress(el, fraction)` helper instead of the 40-line `render()`. Fasting probably wants the ring to **fill** with elapsed time (fraction = elapsed/target), plus an `H:MM:SS` formatter and a "past goal" state. | `--work/--rest/--warmup/--cooldown` and the `.rest/.warmup/.cooldown` classes; `sizeClassForLabel` and `.text-md/sm/xs` (made for exercise names); stats row, step counter and "next up" in `render()`. |
| 3 | **Timer state machine** | **Don't reuse** (keep the ideas) | It isn't persisted and doesn't survive a reload. Backgrounding loses time. Pause is an implied flag, not a state. It's built around stepping through `workout.steps[]`. The fasting timer must be **derived from stored timestamps** (`startedAt`, `endedAt`, `protocolMinutes`) on every open and on `visibilitychange`, so it needs a new pure function `fastStatus(now, fast)`. Worth carrying over: wall-clock `endsAt - Date.now()` instead of counting ticks, the 200 ms render loop for the foreground only, and the "confirm before ending" pattern. | Steps, step types, `logAfter`/`exerciseForStep` (reps/weight), beeps and vibration on every transition, Prev/Next, summary DOM, `WORKOUTS` import. |
| 4 | **Theme** | **Copy and adapt** | The pattern is solid: tokens on `:root` + `[data-theme]` override, inline no-flash head script, small toggle module, localStorage persistence. Adapt it: rename the key to `photo-diary.theme`, move `#04202f` and the theme-color hexes into tokens (your rule says no one-off colours), optionally follow `prefers-color-scheme` when nothing is stored, and later read and write through the settings helper if theme moves into `settings`. | Delete the four step-type tokens and the light-mode `.timer-phase` text-shadow rule (made for those fixed colours). |
| 5a | **Manifest** | **Copy and adapt** | The relative `start_url`/`scope`, standalone and icon set are right. Change the name, description and colours, and add `"id": "./"`. | Name and description ("Workout Timer & Logger"). |
| 5b | **Icons + `generate-icons.js`** | **Copy and adapt** (script) / **don't reuse** (PNGs) | The zero-dependency PNG encoder is reusable. Swap `drawDumbbell` for a new mark. Add a 180×180 `apple-touch-icon`. | Dumbbell artwork. |
| 5c | **Service worker** | **Copy and adapt** | The install/activate/claim skeleton and same-origin GET filter are fine. Changes: replace the self-hash cache name with an explicit `const VERSION` (simpler, deterministic, no fetch on startup). Probably switch to **cache-first for the app shell** (offline-first is a core principle; network-first was flagged as dev-only in its own comment). Stop caching every GET forever (never runtime-cache photo blobs or large responses). Use `ignoreSearch` for navigations. Rewrite `APP_SHELL` for the new files. Optionally add an "update ready → reload" prompt instead of silent `skipWaiting`. | `APP_SHELL` entries (`workout.html`, `session.html`, `sound.js`, `workouts.js`, and so on), `workoutpwa-cache-` prefix. |
| 5d | **`sw-register.js`** | **Copy as-is** | 9 generic lines. | None. |
| 5e | **iOS head tags** | **Don't reuse** (nothing to reuse) | Write them new: `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, 180px touch icon, `env(safe-area-inset-*)` padding, standalone detection and the Add to Home Screen prompt. | n/a |
| 6a | **`db.js` open/upgrade + `runTx`** | **Copy and adapt** | The memoised `openDB`, the idempotent `contains()` upgrade and the CRUD helpers are a good base. Fix before relying on it for photos: resolve writes on `tx.oncomplete` (and reject on `onabort`), add `onblocked`/`onversionchange`, and add a multi-store transaction helper (backup restore needs it). Replace the stores with `fasts`, `meals` (Blob), `workouts`, `weighIns`, `rules` and the indexes you need (for example `takenAt`, `startedAt`, `date`). | `exercises`/`routines`/`sessions` stores, `workoutId`/`routineId` indexes, DB name `workoutpwa`. |
| 6b | **Settings helper** | **Don't reuse** (doesn't exist) | Build new: a namespaced localStorage get/set with defaults (protocol, theme, lastBackupAt, …). | n/a |
| 6c | **Export/import** | **Don't reuse** (doesn't exist) | Build new: zip bundle, `navigator.share({files})` with download fallback, restore. | n/a |
| 6d | **`todayString()`** | **Copy as-is** | A generic local-date helper. Move it into a shared util. | None. |
| 7 | **Notifications / sound / vibrate** | **Don't reuse** | There are no notifications. Vibrate doesn't work on iOS. Beeps only play in the foreground and are tied to work/rest transitions. Photo-diary v1 uses an in-app open/closed indicator instead. (`sound.js` could come back later as an optional "fast complete" chime while the app is open. If so, copy `beep()` + `unlockAudio()` only.) The wake-lock block isn't needed for a 16-hour fast. | `playWorkStart`/`playRestStart`/`playCountdownTick`, vibrate patterns per step type. |
| 8 | **Deploy / base path** | **Don't reuse** CI (none exists) / **copy the convention** | Keep the strict `./`-relative-path convention, which is what makes `/photo-diary/` work. Write a new Pages workflow. | n/a |
| — | **`server.js`** (bonus) | **Copy as-is** (optional) | Handy zero-dep local server for SW testing on `localhost`. You could tidy the redundant `Cache-Control` ternary on `:46-48`. | Log message mentions "workoutpwa". |
| — | **`home.js`, `workout-detail.js`, `session.js`, `workouts.js/json`, `generate-workouts.js`** | **Don't reuse** | They're all Insanity/Kettlebell content and step-list UI. | Everything in them. |

### Shared CSS worth lifting with the theme

These rules in `styles.css` are generic and can come over with the tokens: the reset/base (`:46-77`), `.topbar` / `.topbar-back` / `.theme-toggle` (`:81-112`), form controls and `.field` / `.field-row` (`:116-148`), `button` / `.primary` / `.danger` / `:disabled` / `.button-row` (`:151-187`), `.stats-row` / `.stat*` (`:354-382`) and `.empty-note`. Leave out the home, detail, step-list, next-up, log-inputs and summary-log sections.

### Things not verified

- On-device iOS behaviour (Wake Lock in standalone mode, Web Audio and the silent switch, safe-area clipping) was judged from the code and known platform behaviour, not tested.
- Whether `origin/main` of `tcjabc/workoutpwa` is ahead of this local clone. No fetch was run.
