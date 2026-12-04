// Diary tab: every entry (meals and ended fasts, from the shared entry
// sources in js/entries.js), grouped by day, newest day first.
//
// - Loads by time window: the 14 calendar days ending on the day of the
//   newest entry, then "Load more" adds the 14 days ending on the day of the
//   next older entry (so empty stretches are skipped). Each window is one
//   listEntries(start, end) call.
// - Photo meals are grid tiles; entries without a photo (text meals,
//   fasts) are full-width rows.
// - Thumbnails go through a shared lazy loader (js/thumbs.js): blob URLs
//   only near the viewport, all revoked on re-render and when the tab is
//   left (the list DOM is emptied then too).
// - Tapping an entry opens its sheet via openEntry(). Adding is done from
//   the FAB. Any entry change event reloads the loaded range if showing.
import { listEntries, latestEntryBefore, openEntry, ENTRY_CHANGE_EVENTS } from './entries.js';
import { entryText, joinMeta } from './entry-text.js';
import { createThumbLoader } from './thumbs.js';
import { dateKey, formatDayHeading } from './time.js';

const WINDOW_DAYS = 14;

let els = null;
let active = false;          // Diary tab is showing
let loaded = [];             // entries loaded so far, newest first
let windowStart = null;      // ms; everything with at >= windowStart is loaded
let hasMore = false;
let renderToken = 0;         // ignores stale async loads
const thumbs = createThumbLoader();
const entriesByKey = new Map(); // "type:id" -> entry, for tap handling

// Local midnight WINDOW_DAYS - 1 days before the day of `ms` (DST-safe).
function windowStartFor(ms) {
  const [y, m, d] = dateKey(ms).split('-').map(Number);
  return new Date(y, m - 1, d - (WINDOW_DAYS - 1)).getTime();
}

function newestFirst(entries) {
  return entries.slice().sort((a, b) => b.at - a.at);
}

function teardownList() {
  thumbs.reset();
  entriesByKey.clear();
  els.list.replaceChildren();
  els.loadMore.hidden = true;
}

// Reloads everything from `start` (or the newest window) up to the end
// of time, then works out whether anything older exists.
async function loadFrom(start) {
  let from = start;
  if (from === null) {
    const newest = await latestEntryBefore(Infinity);
    if (newest === null) return { entries: [], from: null, more: false };
    from = windowStartFor(newest);
  }
  const [entries, older] = await Promise.all([listEntries(from, Infinity), latestEntryBefore(from)]);
  return { entries: newestFirst(entries), from, more: older !== null };
}

async function reloadList({ keepRange = false } = {}) {
  if (!active) return;
  const token = ++renderToken;
  let result;
  try {
    result = await loadFrom(keepRange ? windowStart : null);
  } catch (err) {
    console.warn('Could not load the diary:', err);
    if (token !== renderToken || !active) return;
    teardownList();
    els.list.append(messageCard("Couldn't load your diary. Try reopening the app."));
    return;
  }
  if (token !== renderToken || !active) return;
  loaded = result.entries;
  windowStart = result.from;
  hasMore = result.more;
  renderList();
}

async function loadOlder() {
  if (windowStart === null) return;
  els.loadMore.disabled = true;
  const token = renderToken;
  try {
    const older = await latestEntryBefore(windowStart);
    if (older !== null) {
      const from = windowStartFor(older);
      const [entries, beyond] = await Promise.all([listEntries(from, windowStart), latestEntryBefore(from)]);
      if (token !== renderToken || !active) return;
      loaded = loaded.concat(newestFirst(entries));
      windowStart = from;
      hasMore = beyond !== null;
    } else {
      hasMore = false;
    }
  } catch (err) {
    console.warn('Could not load older entries:', err);
  } finally {
    els.loadMore.disabled = false;
  }
  if (token === renderToken && active) renderList();
}

function messageCard(text) {
  const div = document.createElement('div');
  div.className = 'card placeholder';
  div.textContent = text;
  return div;
}

function renderList() {
  teardownList();

  if (loaded.length === 0) {
    els.list.append(messageCard('Nothing logged yet. Tap + to log a meal or start a fast.'));
    return;
  }

  // Group by local day; `loaded` is newest first, so groups come out newest
  // day first. Within a day, show entries in time order (oldest first).
  const groups = new Map();
  for (const entry of loaded) {
    const key = dateKey(entry.at);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }

  const frag = document.createDocumentFragment();
  for (const [key, entries] of groups) {
    const section = document.createElement('section');
    section.className = 'day-group';
    const heading = document.createElement('h2');
    heading.textContent = formatDayHeading(key);
    const grid = document.createElement('div');
    grid.className = 'meal-grid';
    for (let i = entries.length - 1; i >= 0; i -= 1) grid.append(entryCard(entries[i]));
    section.append(heading, grid);
    frag.append(section);
  }
  els.list.append(frag);
  els.loadMore.hidden = !hasMore;
}

function entryCard(entry) {
  const key = `${entry.type}:${entry.id}`;
  entriesByKey.set(key, entry);

  const card = document.createElement('button');
  card.type = 'button';
  card.className = `meal-card diary-${entry.type}`;
  card.dataset.entryKey = key;

  const meta = entry.metaWithTime ?? entry.meta;
  if (entry.thumbBlob) {
    const img = document.createElement('img');
    img.className = 'meal-thumb';
    img.alt = '';
    img.decoding = 'async';
    card.append(img);
    thumbs.observe(img, entry.thumbBlob);
  } else {
    card.classList.add('is-text');
  }

  card.append(entryText({ title: entry.title, meta, chip: entry.chip, details: entry.details }));
  card.setAttribute('aria-label', `Edit ${entry.title}, ${joinMeta(meta, entry.chip)}${entry.thumbBlob ? ', with photo' : ''}`);
  return card;
}

export function initDiary() {
  els = {
    list: document.getElementById('meal-list'),
    loadMore: document.getElementById('meal-load-more'),
  };
  if (!els.list) return;

  els.loadMore.addEventListener('click', loadOlder);
  els.list.addEventListener('click', (event) => {
    const card = event.target.closest('.meal-card');
    const entry = card && entriesByKey.get(card.dataset.entryKey);
    if (entry) openEntry(entry);
  });

  for (const name of ENTRY_CHANGE_EVENTS) {
    window.addEventListener(name, () => reloadList({ keepRange: true }));
  }

  // View lifecycle from app.js: render on enter, free everything on leave.
  window.addEventListener('viewchange', (event) => {
    const isDiary = event.detail?.view === 'diary';
    if (isDiary && !active) {
      active = true;
      reloadList();
    } else if (!isDiary && active) {
      active = false;
      renderToken += 1;
      teardownList();
    }
  });
}
