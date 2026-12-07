// Time and date helpers. Pure functions, no DOM. All "local" means the
// device's current timezone.

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Local calendar date of a timestamp as 'YYYY-MM-DD' (the day-grouping key).
export function dateKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// The 'YYYY-MM-DD' key `n` calendar days after `key` (negative = before).
// Calendar arithmetic, not 24 h steps, so DST days don't shift it.
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, d + n).getTime());
}

// Local calendar date of now as YYYY-MM-DD.
export function todayString() {
  return dateKey(Date.now());
}

function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

// [startMs, endMs) of a local calendar day. Built from calendar dates, not
// start + 24 h, so DST days (23 or 25 hours) are covered exactly.
export function dayRange(key) {
  const { y, m, d } = parseDateKey(key);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

// Time of day as 24-hour "HH:MM" ("09:03"), the one time format used
// everywhere in the app (timelines, lists, fast card, sentences).
// Hand-rolled so it is the same on every device and locale, and so the
// Home timeline's time column lines up (with tabular numerals).
export function formatTime(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const dayFormatWithYear = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
});

// Day heading: "Today · Thu 4 Dec", "Yesterday · Wed 3 Dec", "Mon 1 Dec",
// with the year added for days outside the current year.
export function formatDayHeading(key, now = Date.now()) {
  const { y, m, d } = parseDateKey(key);
  const date = new Date(y, m - 1, d);
  const today = new Date(now);
  const yesterdayKey = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime());
  const label = (y === today.getFullYear() ? dayFormat : dayFormatWithYear).format(date);
  if (key === dateKey(now)) return `Today · ${label}`;
  if (key === yesterdayKey) return `Yesterday · ${label}`;
  return label;
}

// Value for <input type="datetime-local"> ('YYYY-MM-DDTHH:MM', local time).
export function toDateTimeLocal(ms) {
  const d = new Date(ms);
  return `${dateKey(ms)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Parses a datetime-local value back to epoch ms. Returns null if empty or
// invalid (iOS lets the user clear the field).
export function fromDateTimeLocal(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '');
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const ms = new Date(y, mo - 1, d, h, mi).getTime();
  return Number.isFinite(ms) ? ms : null;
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

// Date and time, e.g. "Fri 4 Dec 2026, 19:40" (date in the device's
// locale, time as formatTime).
export function formatDateTime(ms) {
  return `${dayFormatWithYear.format(ms)}, ${formatTime(ms)}`;
}

// "just now", "5 minutes ago", "3 hours ago", "yesterday", "9 days ago".
// Past times only; anything in the future reads as "just now".
const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function formatRelative(ms, now = Date.now()) {
  const seconds = Math.max(0, (now - ms) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return relativeFormat.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relativeFormat.format(-hours, 'hour');
  return relativeFormat.format(-Math.floor(hours / 24), 'day');
}

// Local "YYYY-MM-DD-HHMM" for file names.
export function fileStamp(ms) {
  const d = new Date(ms);
  return `${dateKey(ms)}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

// Duration as "16h 12m", "45m" or "2h 0m" (rounded down to the minute,
// negative clamps to 0). Hand-rolled for the same output on every iOS.
export function formatDuration(ms) {
  const totalMinutes = Math.floor((Number.isFinite(ms) ? Math.max(0, ms) : 0) / 60000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

// Whole local calendar days from the day of `now` to the day of `ms`
// (DST-safe: rounds the 23/25 h days).
function dayOffset(ms, now) {
  const [a] = dayRange(dateKey(now));
  const [b] = dayRange(dateKey(ms));
  return Math.round((b - a) / 86400000);
}

// A clock time with as much day as it needs, for sentences:
// "at 12:00", "tomorrow at 12:00", "yesterday at 12:00", "Sat at 12:00"
// (within 6 days), else "Sat 12 Dec at 12:00".
export function formatWhen(ms, now = Date.now()) {
  const time = formatTime(ms);
  const offset = dayOffset(ms, now);
  if (offset === 0) return `at ${time}`;
  if (offset === 1) return `tomorrow at ${time}`;
  if (offset === -1) return `yesterday at ${time}`;
  if (Math.abs(offset) <= 6) return `${weekdayFormat.format(ms)} at ${time}`;
  return `${dayFormat.format(ms)} at ${time}`;
}

// "Thu 20:00" (short weekday + time).
export function formatDayTime(ms) {
  return `${weekdayFormat.format(ms)} ${formatTime(ms)}`;
}

// "Thu 20:00" within 6 days of `now`, else "Thu 20 Nov 20:00": a moment
// in a short message, unambiguous for older dates.
export function formatShortDayTime(ms, now = Date.now()) {
  if (Math.abs(dayOffset(ms, now)) <= 6) return formatDayTime(ms);
  return `${dayFormat.format(ms)} ${formatTime(ms)}`;
}

// "08:00 – 12:16" on one day, "Thu 20:00 – Fri 12:16" across days.
export function formatTimeRange(startMs, endMs) {
  if (dateKey(startMs) === dateKey(endMs)) return `${formatTime(startMs)} – ${formatTime(endMs)}`;
  return `${formatDayTime(startMs)} – ${formatDayTime(endMs)}`;
}

// The local week (Monday 00:00 to the next Monday 00:00) containing `ms`,
// as [startMs, endMs). Built from calendar dates, so DST weeks are exact.
export function weekRange(ms) {
  const d = new Date(ms);
  const sinceMonday = (d.getDay() + 6) % 7; // Mon 0 … Sun 6
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  return [start.getTime(), end.getTime()];
}

// Local midnight of the 1st of the month containing `ms`. Calendar maths,
// so it is exact on DST days.
export function monthStart(ms) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

// The 7 days (Mon-Sun) of the week containing `ms`: [{ key, label, start }]
// with key 'YYYY-MM-DD', label the short weekday ("Mon").
export function weekDays(ms) {
  const [start] = weekRange(ms);
  const first = new Date(start);
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
    return { key: dateKey(day.getTime()), label: weekdayFormat.format(day), start: day.getTime() };
  });
}

// Compact "time since": "just now", "5m ago", "2h ago", "yesterday",
// "3d ago" (calendar days for anything before today).
export function formatAgo(ms, now = Date.now()) {
  const minutes = Math.floor(Math.max(0, now - ms) / 60000);
  const days = -dayOffset(ms, now);
  if (days === 0 || minutes < 60) {
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.floor(minutes / 60)}h ago`;
  }
  if (days === 1) return 'yesterday';
  return `${days}d ago`;
}
