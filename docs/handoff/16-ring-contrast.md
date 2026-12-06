# Handoff 16: Empty fast-ring contrast (Window closed)

App version: `2026.12.06-1`. Commit: "Make the closed fast ring visible" (not pushed). This is gap 5 of the gap trace. The other four gaps (fast overlaps, review nudge, water day start, CSV export) are untouched.

There's no IndexedDB, backup, settings or JS change: tokens and CSS only.

## What shipped

- **New tokens** (`css/tokens.css`, next to `--fast-track`):
  - `--ring-empty: var(--text-muted)`: the colour of the closed ring.
  - `--ring-empty-dash: 18.8496 9.4248`: 24 dashes on the expanded ring.
  - `--ring-empty-dash-mini: 37.6991 18.8496`: 12 dashes on the 44px mini ring.
- **Closed-phase ring** (`css/app.css`, after the phase colour rules):
  - `.ring[data-phase="closed"] .ring-track` draws in `--ring-empty`, dashed, with butt caps.
  - `.ring-mini[data-phase="closed"] .ring-track` switches to the mini dash pattern.
  - `.ring[data-phase="closed"] .ring-progress` is hidden (see the stray dot below).
- **Unchanged:**
  - the track while fasting, at goal and in the eating window (`--fast-track`, solid);
  - every arc colour and every other token value;
  - the water meter;
  - the chip "Window closed" and the ring's aria-valuetext.

## Decisions

- **Only the closed phase changes.** A 3:1 track would cost the arc its contrast against the track; the dark theme can't have both.
- **`--ring-empty` is `var(--text-muted)`.** The requested values (dark #94a3b8, light #475569) are exactly the current `--text-muted` values.
  - It's defined once in `:root`. The light block overrides `--text-muted` on the same element, so `--ring-empty` resolves to #475569 in light without a second definition. The browser confirmed it: rgb(71, 85, 105) light, rgb(148, 163, 184) dark.
- **Dash geometry** (`js/ring.js`): r = 108 in a 240 viewBox, so the circumference is 678.584 user units.
  - Dash + gap is exactly 1/24 of the circle (expanded ring) and 1/12 (mini ring), at 2:1 dash to gap. The pattern repeats a whole number of times, so there's no short dash or seam at 12 o'clock, where the path starts (the SVG is rotated −90°).
  - Values are rounded to 4 decimals; the total error is under 0.001 units.
  - **Expanded ring (176px):** dashes about 13.8px, gaps about 6.9px.
  - **Mini ring (44px, stroke 28):** 24 dashes would leave 1.7px gaps, which blur together. With 12, the gaps are about 3.5px at the middle of the stroke (3.0px at its inner edge), and the dashes stay clearly separate.
- **The stray dot was real and is fixed.** The fraction-0 progress circle (round linecap, dashoffset = circumference) painted an amber dot at 12 o'clock on the closed ring.
  - It showed after a live change from the eating window to closed. A fresh load at 0 didn't show it in Chromium.
  - The closed ring is always empty, so its progress circle is now `visibility: hidden`. That's robust in any engine and needs no JS.
- **No transition was added.** The track's transition duration is 0s. The existing `prefers-reduced-motion` rules are unchanged.

## Contrast (WCAG 2 relative luminance, (L1 + 0.05) / (L2 + 0.05), a node script reading `css/tokens.css`)

| Theme | `--ring-empty` | `--bg-elevated` | Ratio | Before (plain track) |
|---|---|---|---|---|
| Dark | #94a3b8 | #1e293b | **5.71:1** | #475569, 1.93:1 |
| Light | #475569 | #ffffff | **7.58:1** | #cbd5e1, 1.48:1 |

Both pass 1.4.11 (3:1 for non-text UI). Only the three closed-phase rules in `css/app.css` read the new tokens (checked with grep).

## Tests run

- There's no test or lint step in the repo (`package.json` only has `start` and `icons`).
- **In-app browser** (Chromium, local server, service worker and caches cleared first). The seed was a 16:8 fast ended 10 h ago, so its window had closed 2 h before.
  - **Dark:** both rings showed the dashed grey ring. The mini ring had 12 separate dashes; the expanded ring had 24 even dashes with "WINDOW CLOSED +2:00:xx".
  - **Light:** the same, in dark slate.
  - **Stray dot:** at 3× zoom the amber dot showed at 12 o'clock before the fix and was gone after it, including after an eating → closed change.
  - **Other phases**, both themes, both rings (computed styles):

    | Phase | Track | Dash | Caps |
    |---|---|---|---|
    | Fasting | `--fast-track` (light #cbd5e1, dark #475569) | none | butt |
    | Goal reached | same | none | butt |
    | Eating window | same | none | butt |
    | Closed | `--ring-empty` | dashed | butt |

  - **Text:** the chip still says "Window closed", and the aria-valuetext still says "Eating window closed 2 hours ago, at 09:52".
- **Cleanup:** the database, localStorage, sessionStorage, caches and service worker were cleared, and the theme and zoom were reset.

## Gotchas

- **Dev service-worker staleness bit again:** after a reload, the old `app.css` came from the cache. Unregister the worker and delete the caches after CSS edits.
- **The dash values assume r = 108 in a 240 viewBox.** If `RADIUS` or `VIEWBOX` in `js/ring.js` changes, recompute both dash tokens (circumference / N, split 2:1).
- **The mini ring has its own dash token.** A new ring size with a very thick stroke may need its own too.
- **Light `--eat` (#d97706) is 3.19:1 against white.** That's the slimmest margin among the arcs. It's unchanged here, but don't lighten it.

## iPhone test list

1. Update to `2026.12.06-1` (Settings › Check for updates).
2. With a fast whose eating window has closed (less than 24 h ago), Home's Fast widget shows "Window closed" with a dashed grey ring at 44px. The dashes should be clearly separate, not a blur.
3. Expand the card: the large ring is dashed and evenly spaced, with no amber dot at the top.
4. Switch Settings › Theme to light and dark: the closed ring is clearly visible on the card in both, in the installed PWA.
5. Start a fast (blue arc on a solid track), let or edit it past the goal (green), end it (amber, draining): none of these rings is dashed or looks different from before.
6. With VoiceOver, the closed widget still reads "Window closed …".
