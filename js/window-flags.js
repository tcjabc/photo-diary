// Eating window flags on meals: wording, glyphs and the setting. The rule
// itself is getMealWindowFlag() in js/fasts.js (pure, derived from the
// fast records at render time; nothing is stored).
//
// Shown (only while the "Show eating window flags" setting is on):
//   - Diet cards and Home's expanded rows: a chip, "During fast" (the fast
//     tint, an hourglass) or "After window" (neutral, a clock).
//   - Home's collapsed rows: the glyph alone after the title; the row's
//     aria-label says the words.
//   - The meal sheet: a line under Time that follows the time field.
//   - The Meals widget: "2 of 3 in window" for today.
// Meals inside their window get no chip. Wording stays neutral: a fact
// about timing, never a judgement. The glyphs and words carry the meaning;
// colour only repeats it.
import { WINDOW_FLAG, getMealWindowFlag, protocolLabel } from './fasts.js';
import { getSetting, setSetting } from './settings.js';
import { formatTime, formatDayTime, dateKey } from './time.js';

// Fired on window when the setting changes, so every view showing meals
// re-renders (js/entries.js lists it as a meal change event).
export const WINDOW_FLAGS_CHANGED = 'window-flags-changed';

export const FLAG_TEXT = Object.freeze({
  [WINDOW_FLAG.DURING]: 'During fast',
  [WINDOW_FLAG.AFTER]: 'After window',
});

// SVG paths (24×24, stroked): an hourglass, as on the Fast widget, and a
// clock.
const GLYPHS = Object.freeze({
  [WINDOW_FLAG.DURING]: 'M6 3h12M6 21h12M8 3v3.5a4 4 0 0 0 8 0V3M8 21v-3.5a4 4 0 0 1 8 0V21',
  [WINDOW_FLAG.AFTER]: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0',
});

export function windowFlagsShown() {
  return getSetting('showWindowFlags') !== false;
}

export function setWindowFlagsShown(on) {
  const ok = setSetting('showWindowFlags', Boolean(on));
  window.dispatchEvent(new CustomEvent(WINDOW_FLAGS_CHANGED, { detail: { shown: Boolean(on) } }));
  return ok;
}

// The flag to show for a meal: 'during-fast', 'after-window' or null
// (inside the window, no fast context, drink-only, or flags off).
export function shownFlag(meal, fasts) {
  const result = getMealWindowFlag(meal, fasts, { showWindowFlags: windowFlagsShown() });
  return result && FLAG_TEXT[result.flag] ? result.flag : null;
}

export function flagGlyph(flag, className = 'flag-glyph') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', GLYPHS[flag]);
  svg.append(path);
  return svg;
}

// The chip: glyph plus "During fast" / "After window" (Diet cards, Home's expanded rows).
export function windowFlagChip(flag) {
  const chip = document.createElement('span');
  chip.className = 'chip chip-window';
  chip.dataset.flag = flag;
  chip.append(flagGlyph(flag), FLAG_TEXT[flag]);
  return chip;
}

// The glyph alone (Home's collapsed rows), hidden from screen readers.
export function windowFlagMarker(flag) {
  const marker = document.createElement('span');
  marker.className = 'window-marker';
  marker.dataset.flag = flag;
  marker.setAttribute('aria-hidden', 'true');
  marker.append(flagGlyph(flag));
  return marker;
}

// A time on the meal's day as "18:00", otherwise "Tue 18:00".
function timeNear(ms, mealAt) {
  return dateKey(ms) === dateKey(mealAt) ? formatTime(ms) : formatDayTime(ms);
}

// The meal sheet's line under Time, or null (nothing to say).
//   "During a 16:8 fast that started Tue 20:10"
//   "After the eating window, which closed at 18:00"
//   "In the eating window, open until 18:00"
export function windowFlagLine(result, mealAt) {
  if (!result) return null;
  if (result.flag === WINDOW_FLAG.DURING) {
    return {
      flag: result.flag,
      text: `During a ${protocolLabel(result.fast.protocolMinutes)} fast that started ${timeNear(result.fast.startedAt, mealAt)}`,
    };
  }
  if (result.flag === WINDOW_FLAG.AFTER) {
    return { flag: result.flag, text: `After the eating window, which closed at ${timeNear(result.windowEnd, mealAt)}` };
  }
  return { flag: result.flag, text: `In the eating window, open until ${timeNear(result.windowEnd, mealAt)}` };
}

// Settings › Fasting: the "Show eating window flags" switch.
export function initWindowFlagSetting() {
  const button = document.getElementById('setting-window-flags');
  if (!button) return;
  const text = button.querySelector('[data-switch-text]');
  const render = () => {
    const on = windowFlagsShown();
    button.setAttribute('aria-checked', String(on));
    text.textContent = on ? 'On' : 'Off';
  };
  button.addEventListener('click', () => setWindowFlagsShown(!windowFlagsShown()));
  window.addEventListener(WINDOW_FLAGS_CHANGED, render);
  window.addEventListener('viewchange', (event) => {
    if (event.detail?.view === 'settings') render();
  });
  render();
}
