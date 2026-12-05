# Plan: eating window phase (A) and drink on meals (B)

No IndexedDB version change in either part.

## A. Eating window

1. `js/fasts.js`: a pure `getFastPhase(now, fasts)`.
   - It returns `{ phase: 'fasting' | 'eating' | 'closed' | 'idle', goalReached, active, lastEnded, ... }`.
   - Eating window fields: `windowStart = lastEnded.endedAt`, `windowLength = 24h - protocolMinutes`, `windowEnd`, `remaining`.
   - A window length of 0 or less means no window (idle).
   - `closed` lasts until 24 h after `windowEnd`; after that the phase is idle.
   - The phase changes exactly at `windowEnd`: `now === windowEnd` is closed.
   - `loadFastState()` also returns `fasts` (the full scan).
2. A throwaway node script in the scratchpad checks the edge cases. It is not committed.
3. Tokens:
   - `--fast` (the current blue), `--eat` (amber), each with a soft tint, for light and dark.
   - `--ring-complete` stays green.
   - Status chips and the ring take their colour from the phase.
4. `js/fast-card.js` uses only `getFastPhase`:
   - **Fasting:** the ring fills and the clock counts up. Compact: "Fasting · 12:03:10", "Goal 19:00 (16h)".
   - **Goal reached:** the ring is full and green, with "+H:MM" overtime.
   - **Eating window:** the ring drains. Compact: "Eating window · 5:41:20 left", "Closes 21:50", plus Start fast.
   - **Window closed:** an empty ring, "Window closed · +0:42", Start fast.
   - **Idle:** as now.
   - The compact row has a glyph per phase: an hourglass (fast) or a fork and knife (eating).
   - Expanded card:
     - Eating: the window times, the protocol, "N meals this window" (refreshed on meals-changed), Start fast and Edit last fast.
     - Fasting: start and goal times, End fast and Edit.
   - Ticks once a second while visible and not idle, and resyncs on resume.
   - Screen-reader text (the toggle's aria-label and the ring's valuetext) changes at most once a minute.
   - Reduce Motion turns off the ring transition.
5. The FAB, the timeline and Diet are unchanged.

## B. Drink on meals

1. Meal record: optional `drink` (trimmed, max 120 characters), plus `drinkPhotoBlob` and `drinkThumbBlob` (same sizes as the meal photo, made by `processPhoto`). A meal is valid with a title, a photo, a drink or a drink photo.
2. Meal sheet: a "Drink" section under the photo, with "What did you drink?" (maxlength 120) and "Add drink photo", a single input without `capture` (iOS offers camera or library). Once a photo is chosen it shows a thumbnail with Replace and Remove, and the blob URL is revoked on close.
   - The draft keeps the drink text. As with the meal photo, a drink photo can't be restored, and the sheet says so.
3. `describeMeal`: the title falls back through the title, the legacy first line, the drink, then the slot. It also returns `drink`.
4. Entries: `thumbBlob` is the meal photo, or the drink photo when there's no meal photo. A new `drink: { text, thumbBlob, isTitle }` field holds the drink.
   - **Diet cards:** a "🥤 text" line, with a small lazy drink thumbnail when the card image is the meal photo.
   - **Home rows:** the expanded row has a "Drink" fact with the text and thumbnail. Each row keeps a list of its blob URLs, all revoked on collapse.
5. Backup: `drinkPhoto` and `drinkThumb` paths point to `photos/<id>-drink.jpg` and `thumbs/<id>-drink.jpg` (stored).
   - Restore truncates a drink over 120 characters and drops one that isn't a string; both get a note.
   - A missing drink file is skipped with a note. Damaged files are still refused.

## Order

Build A and test it, then commit A. Build B, test B plus regression, write the docs, then commit B (with the shared docs). The version is bumped in each commit.
