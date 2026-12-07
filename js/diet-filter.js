// Diet tab filters: meal slot and date range (js/day-list.js mounts this
// when initDayList gets `filters`; only Diet does).
//
// State: { slot, preset, from?, to? } in sessionStorage (FILTER_KEY), never
// in localStorage, settings, IndexedDB, backups or the CSV export. It
// survives tab switches and an iOS reload, and is gone once the app is
// fully closed. A broken stored value is ignored.
//   slot    - null (All) or a slot id from SLOTS ('lunch')
//   preset  - 'all' | 'this-week' | 'last-7' | 'this-month' | 'last-30' |
//             'custom'; stored as an id, never as dates, and resolved to
//             [start, end) whenever it is used (so "Last 7 days" moves with
//             the date)
//   from/to - 'YYYY-MM-DD', only with 'custom' (a valid range: both set,
//             from <= to, neither in the future)
//
// Ranges are whole local days from js/time.js calendar helpers (dayRange,
// addDays, weekRange, monthStart), never 24 h steps, so DST days are exact.
// Presets end at the end of today; Monday starts the week.
//
// UI (markup in index.html): the "Filter" button in the Diet header opens a
// bottom sheet (js/sheet.js) with two fieldsets of native radios, Meal and
// Dates (plus From/To date inputs for Custom). Choices apply live; Done
// closes. While a filter is on, a summary line under the header shows
// "Lunch · Last 30 days" with Clear; its polite live region is updated by
// loaded() once a load finishes, never per tap.
//
// Hidden-after-save toast: while Diet is showing and a filter is on, a save
// (meal, fast start/end/edit, water, weight; never deletes, discards,
// imports or unlinks) whose record the filter would hide shows "Saved. It's
// hidden by your Diet filter." with "Show all" (clears the filter). Water
// logged with a meal is judged by its meal, so it never toasts on its own.
import { SLOTS, slotLabel, MEALS_CHANGED } from './meals.js';
import { FASTS_CHANGED } from './fasts.js';
import { WATER_CHANGED } from './water.js';
import { WEIGHT_CHANGED } from './weight.js';
import { STORES, get } from './db.js';
import { createSheet } from './sheet.js';
import { showToast } from './toast.js';
import { dateKey, addDays, dayRange, weekRange, monthStart } from './time.js';

export const FILTER_KEY = 'photo-diary.dietFilter';

export const PRESETS = Object.freeze([
  { id: 'all', label: 'All time' },
  { id: 'this-week', label: 'This week' },
  { id: 'last-7', label: 'Last 7 days' },
  { id: 'this-month', label: 'This month' },
  { id: 'last-30', label: 'Last 30 days' },
  { id: 'custom', label: 'Custom' },
]);

export const DEFAULT_FILTER = Object.freeze({ slot: null, preset: 'all' });

const SLOT_IDS = SLOTS.map((s) => s.id);
const PRESET_IDS = PRESETS.map((p) => p.id);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A real calendar date in 'YYYY-MM-DD' form.
export function isDateKey(value) {
  const match = DATE_RE.exec(value ?? '');
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

// Custom range check: { from, to, start, end } or { error } (words).
export function validateCustom(from, to, now = Date.now()) {
  if (!from) return { error: 'Choose a From date.' };
  if (!to) return { error: 'Choose a To date.' };
  if (!isDateKey(from) || !isDateKey(to)) return { error: 'Enter the dates as full dates.' };
  const today = dateKey(now);
  if (from > today || to > today) return { error: "The dates can't be in the future." };
  if (from > to) return { error: 'From must be on or before To.' };
  return { from, to, start: dayRange(from)[0], end: dayRange(to)[1] };
}

// The default Custom range: the last 30 days.
export function customDefaults(now = Date.now()) {
  const to = dateKey(now);
  return { from: addDays(to, -29), to };
}

// A filter object from anything (a stored value), or null when broken.
// A custom range in the future (a changed device clock) still reads; it
// just matches nothing until the date catches up.
export function normalizeFilter(value) {
  if (!value || typeof value !== 'object') return null;
  const slot = value.slot ?? null;
  if (slot !== null && !SLOT_IDS.includes(slot)) return null;
  if (!PRESET_IDS.includes(value.preset)) return null;
  if (value.preset === 'custom') {
    if (!isDateKey(value.from) || !isDateKey(value.to) || value.from > value.to) return null;
    return { slot, preset: 'custom', from: value.from, to: value.to };
  }
  return { slot, preset: value.preset };
}

export function isFilterOn(filter) {
  return Boolean(filter.slot) || filter.preset !== 'all';
}

export function sameFilter(a, b) {
  return a.slot === b.slot && a.preset === b.preset && a.from === b.from && a.to === b.to;
}

// [start, end) of the filter's dates as { start, end }, or null (All time).
export function resolveRange(filter, now = Date.now()) {
  const today = dateKey(now);
  const end = dayRange(today)[1];
  switch (filter.preset) {
    case 'this-week': return { start: weekRange(now)[0], end };
    case 'last-7': return { start: dayRange(addDays(today, -6))[0], end };
    case 'this-month': return { start: monthStart(now), end };
    case 'last-30': return { start: dayRange(addDays(today, -29))[0], end };
    case 'custom': return { start: dayRange(filter.from)[0], end: dayRange(filter.to)[1] };
    default: return null;
  }
}

const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const shortDateYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function formatKey(key, now) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return (y === new Date(now).getFullYear() ? shortDate : shortDateYear).format(date);
}

// "Last 30 days", "3 Nov – 2 Dec" (custom; the year when not this year),
// or '' for All time.
export function rangeText(filter, now = Date.now(), { spoken = false } = {}) {
  if (filter.preset === 'all') return '';
  if (filter.preset === 'custom') {
    const from = formatKey(filter.from, now);
    const to = formatKey(filter.to, now);
    if (filter.from === filter.to) return from;
    return spoken ? `${from} to ${to}` : `${from} – ${to}`;
  }
  const label = PRESETS.find((p) => p.id === filter.preset).label;
  return spoken ? label.toLowerCase() : label;
}

// Visible summary: "Lunch · Last 30 days", "Lunch", "Last 30 days".
export function summaryText(filter, now = Date.now()) {
  return [filter.slot ? slotLabel(filter.slot) : '', rangeText(filter, now)].filter(Boolean).join(' · ');
}

// Words for screen readers: "Lunch, last 30 days".
export function spokenText(filter, now = Date.now()) {
  return [filter.slot ? slotLabel(filter.slot) : '', rangeText(filter, now, { spoken: true })]
    .filter(Boolean).join(', ');
}

// The "nothing matches" line.
export function noMatchText(filter, now = Date.now()) {
  const what = filter.slot ? 'No meals match' : 'No entries match';
  return `${what} ${summaryText(filter, now)}.`;
}

// Whether a saved record of `type` would be listed under `filter`
// (Diet: meals, ended fasts, water and weight). `record` is the stored record.
export function wouldShow(type, record, filter, now = Date.now()) {
  if (type === 'water' && record.mealId) return true; // judged by its meal
  if (filter.slot && (type !== 'meal' || record.slot !== filter.slot)) return false;
  const range = resolveRange(filter, now);
  if (!range) return true;
  const at = type === 'fast' ? record.endedAt : record.takenAt;
  if (at == null) return true; // a running fast is never listed; not the filter's doing
  return at >= range.start && at < range.end;
}

// --- State (sessionStorage) ---------------------------------------------------------

export function readFilter() {
  try {
    return normalizeFilter(JSON.parse(sessionStorage.getItem(FILTER_KEY) || 'null')) ?? { ...DEFAULT_FILTER };
  } catch {
    return { ...DEFAULT_FILTER };
  }
}

function writeFilter(filter) {
  try {
    if (isFilterOn(filter)) sessionStorage.setItem(FILTER_KEY, JSON.stringify(filter));
    else sessionStorage.removeItem(FILTER_KEY);
  } catch {
    // Best effort: the filter still works for this page.
  }
}

// --- UI -------------------------------------------------------------------------

// Change events that can mean "a record was saved", with the store to read
// it from and the actions that count as a save.
const SAVE_EVENTS = [
  { event: MEALS_CHANGED, type: 'meal', store: STORES.meals, actions: ['save'] },
  { event: FASTS_CHANGED, type: 'fast', store: STORES.fasts, actions: ['start', 'end', 'edit'] },
  { event: WATER_CHANGED, type: 'water', store: STORES.water, actions: ['save'] },
  { event: WEIGHT_CHANGED, type: 'weight', store: STORES.weighIns, actions: ['save'] },
];

// Mounts the Diet filter controls. `onChange()` runs when the applied
// filter changes; `isActive()` says whether the Diet tab is showing.
// Returns { filter, query(now), loaded(), emptyState(), clear() }.
export function mountDietFilter({ onChange, isActive }) {
  const els = {
    open: document.getElementById('diet-filter-open'),
    summary: document.getElementById('diet-filter-summary'),
    status: document.getElementById('diet-filter-status'),
    clear: document.getElementById('diet-filter-clear'),
    dialog: document.getElementById('diet-filter-sheet'),
    form: document.getElementById('diet-filter-form'),
    slots: document.getElementById('diet-filter-slots'),
    ranges: document.getElementById('diet-filter-ranges'),
    custom: document.getElementById('diet-filter-custom'),
    from: document.getElementById('diet-filter-from'),
    to: document.getElementById('diet-filter-to'),
    error: document.getElementById('diet-filter-error'),
  };
  if (!els.open || !els.dialog) return null;

  let filter = readFilter();
  let announced = null; // the filter the summary line last showed
  const sheet = createSheet(els.dialog);

  function radio(name, value, label) {
    const id = `diet-filter-${name}-${value}`;
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.id = id;
    input.className = 'visually-hidden';
    const text = document.createElement('label');
    text.htmlFor = id;
    text.textContent = label;
    return [input, text];
  }
  els.slots.replaceChildren(...radio('slot', 'all', 'All'), ...SLOTS.flatMap((s) => radio('slot', s.id, s.label)));
  els.ranges.replaceChildren(...PRESETS.flatMap((p) => radio('range', p.id, p.label)));

  const checked = (name) => els.form.querySelector(`input[name="${name}"]:checked`)?.value;

  function setMax(now = Date.now()) {
    const today = dateKey(now);
    els.from.max = today;
    els.to.max = today;
  }

  function showError(message) {
    els.error.textContent = message;
    els.error.hidden = !message;
    for (const input of [els.from, els.to]) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  // The Filter button: "Filter · on" and its name in words while on.
  function renderButton() {
    const on = isFilterOn(filter);
    els.open.textContent = on ? 'Filter · on' : 'Filter';
    if (on) els.open.setAttribute('aria-label', `Filter, ${spokenText(filter)}`);
    else els.open.removeAttribute('aria-label');
    if (!on) {
      els.summary.hidden = true;
      els.status.replaceChildren();
      announced = null;
    }
  }

  function apply(next) {
    if (sameFilter(next, filter)) return;
    filter = next;
    writeFilter(filter);
    renderButton();
    onChange();
  }

  // Sheet controls from the applied filter (on open).
  function syncSheet() {
    setMax();
    els.form.querySelector(`input[name="slot"][value="${filter.slot ?? 'all'}"]`).checked = true;
    els.form.querySelector(`input[name="range"][value="${filter.preset}"]`).checked = true;
    const dates = filter.preset === 'custom' ? filter : customDefaults();
    els.from.value = dates.from;
    els.to.value = dates.to;
    els.custom.hidden = filter.preset !== 'custom';
    showError('');
  }

  // Applies the Custom dates if they are valid; otherwise says why and
  // keeps the filter that is applied now.
  function applyCustom() {
    const result = validateCustom(els.from.value, els.to.value);
    if (result.error) {
      showError(result.error);
      return;
    }
    showError('');
    apply({ slot: filter.slot, preset: 'custom', from: result.from, to: result.to });
  }

  els.slots.addEventListener('change', () => {
    const value = checked('slot');
    apply({ ...filter, slot: value === 'all' ? null : value });
  });
  els.ranges.addEventListener('change', () => {
    const preset = checked('range');
    els.custom.hidden = preset !== 'custom';
    if (preset === 'custom') {
      applyCustom();
    } else {
      showError('');
      apply({ slot: filter.slot, preset });
    }
  });
  for (const input of [els.from, els.to]) {
    input.addEventListener('change', () => {
      if (checked('range') === 'custom') applyCustom();
    });
  }
  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    sheet.close();
  });
  els.open.addEventListener('click', () => {
    syncSheet();
    sheet.open();
  });

  function clear() {
    apply({ ...DEFAULT_FILTER });
    els.open.focus();
  }
  els.clear.addEventListener('click', clear);

  // Hidden-after-save toast.
  for (const { event, type, store, actions } of SAVE_EVENTS) {
    window.addEventListener(event, async (e) => {
      const { action, id } = e.detail ?? {};
      if (!id || !actions.includes(action) || !isActive() || !isFilterOn(filter)) return;
      const shownFilter = filter;
      let record;
      try {
        record = await get(store, id);
      } catch {
        return;
      }
      if (!record || !isActive() || !sameFilter(shownFilter, filter)) return;
      if (wouldShow(type, record, filter)) return;
      showToast("Saved. It's hidden by your Diet filter.", {
        action: { label: 'Show all', run: () => apply({ ...DEFAULT_FILTER }) },
      });
    });
  }

  renderButton();

  return {
    get filter() {
      return filter;
    },
    // What to load now: { slot, start, end, key } (start/end ±Infinity for
    // All time; key changes whenever the resolved range or slot does).
    query(now = Date.now()) {
      setMax(now);
      const range = resolveRange(filter, now);
      const start = range ? range.start : -Infinity;
      const end = range ? range.end : Infinity;
      return { slot: filter.slot, start, end, key: `${filter.slot}|${start}|${end}` };
    },
    // A load finished: show (and announce, if it changed) the summary.
    loaded() {
      if (!isFilterOn(filter)) return;
      els.summary.hidden = false;
      if (announced && sameFilter(announced, filter)) return;
      announced = filter;
      const hidden = document.createElement('span');
      hidden.className = 'visually-hidden';
      hidden.textContent = 'Showing ';
      els.status.replaceChildren(hidden, summaryText(filter));
    },
    // "No meals match Lunch · Last 30 days." with Clear.
    emptyState() {
      const div = document.createElement('div');
      div.className = 'card placeholder filter-empty';
      const text = document.createElement('p');
      text.textContent = noMatchText(filter);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'compact';
      button.textContent = 'Clear';
      button.setAttribute('aria-label', 'Clear filters');
      button.addEventListener('click', clear);
      div.append(text, button);
      return div;
    },
    clear,
  };
}
