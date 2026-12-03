// Time and date helpers. Pure functions, no DOM.

// Local calendar date as YYYY-MM-DD (copied from the workout PWA).
export function todayString() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60 * 1000);
  return local.toISOString().slice(0, 10);
}

// Duration as H:MM:SS. Hours are not capped or padded (16 h -> "16:00:00").
// Negative or non-finite input clamps to 0. Rounds down by default (right for
// elapsed time); pass { ceil: true } for countdowns, so "0:00:00" only shows
// once the time is fully up.
export function formatHMS(ms, { ceil = false } = {}) {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = ceil ? Math.ceil(safe / 1000) : Math.floor(safe / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
