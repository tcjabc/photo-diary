// Fires DAY_CHANGED on window when the local date changes while the app is
// open, so "today" and "this week" views (Home timeline, dashboard
// widgets) can rebuild.
//
// - A timer aims at the next local midnight (just after it) while the page
//   is visible.
// - iOS pauses timers in the background, so the date is also checked on
//   visibilitychange, pageshow and focus; the timer is re-aimed then too.
// detail: { key } (the new 'YYYY-MM-DD').
import { dateKey, dayRange } from './time.js';

export const DAY_CHANGED = 'day-changed';

let lastKey = null;
let timer = null;

function check() {
  const key = dateKey(Date.now());
  if (lastKey !== null && key !== lastKey) {
    lastKey = key;
    window.dispatchEvent(new CustomEvent(DAY_CHANGED, { detail: { key } }));
  }
  lastKey = key;
}

function aim() {
  clearTimeout(timer);
  timer = null;
  if (document.visibilityState !== 'visible') return;
  const now = Date.now();
  const [, nextMidnight] = dayRange(dateKey(now));
  // A little after midnight; capped so a clock change can't leave it
  // waiting far too long (setTimeout also overflows past ~24.8 days).
  const delay = Math.min(nextMidnight - now + 500, 60 * 60 * 1000);
  timer = setTimeout(() => {
    check();
    aim();
  }, Math.max(delay, 1000));
}

function onResume() {
  check();
  aim();
}

export function initDayWatch() {
  lastKey = dateKey(Date.now());
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('pageshow', onResume);
  window.addEventListener('focus', onResume);
  aim();
}
