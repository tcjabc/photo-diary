// Shared day-grouped entry list, mounted once per list tab:
//   Diet     - initDayList({ view: 'diet', types: ['meal', 'fast', 'water', 'weight'], … })
//   Workouts - initDayList({ view: 'workouts', types: ['workout'], … })
// Entries come from the shared sources in js/entries.js, filtered by
// `types`; newest day first.
//
// - Loads by time window: the 14 calendar days ending on the day of the
//   newest entry, then "Load more" adds the 14 days ending on the day of the
//   next older entry (so empty stretches are skipped). Each window is one
//   listEntries(start, end, types) call.
// - Photo meals are grid tiles; entries without a photo (text meals,
//   workouts, fasts) are full-width rows.
// - Thumbnails go through a shared lazy loader (js/thumbs.js): blob URLs
//   only near the viewport, all revoked on re-render and when the tab is
//   left (the list DOM is emptied then too).
// - Rollup types (water, weight, see js/entries.js) aren't cards: each day
//   gets one collapsible row per type under its cards, "Water · 1,250 ml",
//   "Weight · 72.4 kg". Expanding it
//   lists that day's entries (time, amount) as buttons that open the edit
//   sheet. Open rows are remembered while the tab shows (so a row stays
//   open after an edit) and forgotten when it is left.
// - Tapping an entry opens its edit sheet via openEntry(). Adding is done
//   from the FAB. A change event for one of `types` reloads the loaded
//   range if the tab is showing.
import {
  listEntries, latestEntryBefore, openEntry, changeEventsFor, rollupFor, ROLLUP_ORDER,
} from './entries.js';
import { entryText, entryLabel } from './entry-text.js';
import { createThumbLoader } from './thumbs.js';
import { dateKey, formatDayHeading, formatTime } from './time.js';

const WINDOW_DAYS = 14;

// Local midnight WINDOW_DAYS - 1 days before the day of `ms` (DST-safe).
function windowStartFor(ms) {
  const [y, m, d] = dateKey(ms).split('-').map(Number);
  return new Date(y, m - 1, d - (WINDOW_DAYS - 1)).getTime();
}

function newestFirst(entries) {
  return entries.slice().sort((a, b) => b.at - a.at);
}

function messageCard(text) {
  const div = document.createElement('div');
  div.className = 'card placeholder';
  div.textContent = text;
  return div;
}

// view       - the data-view name this list belongs to
// types      - entry types to show (js/entries.js)
// listId     - container element id; loadMoreId - the "Load more" button id
// emptyText  - shown when there is nothing of these types
// errorText  - shown when loading fails
// showKind   - show the small type label ("Workout") on cards; off when
//              every entry in the list is the same type
export function initDayList({
  view, types, listId, loadMoreId, emptyText, errorText = "Couldn't load your entries. Try reopening the app.",
  showKind = true,
}) {
  const els = {
    list: document.getElementById(listId),
    loadMore: document.getElementById(loadMoreId),
  };
  if (!els.list) return;

  let active = false;          // the tab is showing
  let loaded = [];             // entries loaded so far, newest first
  let windowStart = null;      // ms; everything with at >= windowStart is loaded
  let hasMore = false;
  let renderToken = 0;         // ignores stale async loads
  const thumbs = createThumbLoader();
  const entriesByKey = new Map(); // "type:id" -> entry, for tap handling
  const openRollups = new Set();  // "type:YYYY-MM-DD" of expanded rollup rows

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
      const newest = await latestEntryBefore(Infinity, types);
      if (newest === null) return { entries: [], from: null, more: false };
      from = windowStartFor(newest);
    }
    const [entries, older] = await Promise.all([
      listEntries(from, Infinity, types),
      latestEntryBefore(from, types),
    ]);
    return { entries: newestFirst(entries), from, more: older !== null };
  }

  async function reloadList({ keepRange = false } = {}) {
    if (!active) return;
    const token = ++renderToken;
    let result;
    try {
      result = await loadFrom(keepRange ? windowStart : null);
    } catch (err) {
      console.warn(`Could not load the ${view} list:`, err);
      if (token !== renderToken || !active) return;
      teardownList();
      els.list.append(messageCard(errorText));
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
      const older = await latestEntryBefore(windowStart, types);
      if (older !== null) {
        const from = windowStartFor(older);
        const [entries, beyond] = await Promise.all([
          listEntries(from, windowStart, types),
          latestEntryBefore(from, types),
        ]);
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

  function renderList() {
    teardownList();

    if (loaded.length === 0) {
      els.list.append(messageCard(emptyText));
      return;
    }

    // Group by local day; `loaded` is newest first, so groups come out
    // newest day first. Within a day, entries show in time order (oldest
    // first).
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
      section.append(heading);
      // Oldest first within the day; rollup types collected separately.
      const cards = [];
      const rolled = new Map(); // type -> entries
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i];
        if (rollupFor(entry.type)) {
          if (!rolled.has(entry.type)) rolled.set(entry.type, []);
          rolled.get(entry.type).push(entry);
        } else {
          cards.push(entry);
        }
      }
      if (cards.length) {
        const grid = document.createElement('div');
        grid.className = 'meal-grid';
        for (const entry of cards) grid.append(entryCard(entry));
        section.append(grid);
      }
      // Fixed order (Water, then Weight), whatever was logged first.
      for (const type of ROLLUP_ORDER) {
        if (rolled.has(type)) section.append(rollupRow(type, key, rolled.get(type)));
      }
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
    card.className = `meal-card list-${entry.type}`;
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

    const shown = showKind ? entry : { ...entry, kind: '' };
    // Drink line "🥤 text": just "🥤 Drink" when the drink is already the
    // title or there is only a drink photo; its own small thumb only when
    // the card image is the meal photo.
    const d = entry.drink;
    const drinkThumb = d?.thumbBlob && !entry.photoIsDrink ? d.thumbBlob : null;
    const drink = d ? { text: d.isTitle ? '' : d.text, thumb: Boolean(drinkThumb) } : null;
    const text = entryText({ ...shown, meta, drink, water: entry.water ?? '', windowFlag: entry.windowFlag ?? null });
    const thumbImg = text.querySelector('.entry-drink-thumb');
    if (thumbImg) thumbs.observe(thumbImg, drinkThumb);
    card.append(text);
    card.setAttribute('aria-label', entryLabel(shown, { meta }));
    return card;
  }

  function chevron() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'widget-chevron');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M6 9l6 6 6-6');
    svg.append(path);
    return svg;
  }

  // One row per rollup type and day: a toggle button and a list of entries.
  function rollupRow(type, day, list) {
    const { label, value } = rollupFor(type);
    const rowKey = `${type}:${day}`;
    const panelId = `${listId}-${type}-${day}`;
    const open = openRollups.has(rowKey);

    const wrap = document.createElement('div');
    wrap.className = `rollup rollup-${type}`;
    wrap.classList.toggle('is-expanded', open);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'rollup-toggle';
    toggle.dataset.rollup = rowKey;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-controls', panelId);
    const name = document.createElement('span');
    name.className = 'rollup-label';
    name.textContent = label;
    const total = document.createElement('span');
    total.className = 'rollup-value';
    total.textContent = value(list);
    const count = document.createElement('span');
    count.className = 'rollup-count';
    count.textContent = `${list.length}×`;
    toggle.append(name, total, count, chevron());
    toggle.setAttribute('aria-label', `${label}, ${value(list)}, ${list.length} ${list.length === 1 ? 'entry' : 'entries'}`);

    const items = document.createElement('ul');
    items.className = 'rollup-items';
    items.id = panelId;
    items.hidden = !open;
    for (const entry of list) {
      const key = `${entry.type}:${entry.id}`;
      entriesByKey.set(key, entry);
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rollup-entry';
      btn.dataset.entryKey = key;
      const time = formatTime(entry.at);
      const timeEl = document.createElement('span');
      timeEl.className = 'rollup-time';
      timeEl.textContent = time;
      const amount = document.createElement('span');
      amount.className = 'rollup-amount';
      amount.textContent = entry.title;
      const edit = document.createElement('span');
      edit.className = 'rollup-edit';
      edit.textContent = 'Edit';
      btn.append(timeEl, amount, edit);
      btn.setAttribute('aria-label', `Edit ${label.toLowerCase()}, ${entry.title} at ${time}`);
      li.append(btn);
      items.append(li);
    }

    wrap.append(toggle, items);
    return wrap;
  }

  els.loadMore.addEventListener('click', loadOlder);
  els.list.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-rollup]');
    if (toggle) {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      if (open) openRollups.add(toggle.dataset.rollup);
      else openRollups.delete(toggle.dataset.rollup);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.parentElement.classList.toggle('is-expanded', open);
      document.getElementById(toggle.getAttribute('aria-controls')).hidden = !open;
      return;
    }
    const card = event.target.closest('.meal-card, .rollup-entry');
    const entry = card && entriesByKey.get(card.dataset.entryKey);
    if (entry) openEntry(entry);
  });

  for (const name of changeEventsFor(types)) {
    window.addEventListener(name, () => reloadList({ keepRange: true }));
  }

  // View lifecycle from app.js: render on enter, free everything on leave.
  window.addEventListener('viewchange', (event) => {
    const showing = event.detail?.view === view;
    if (showing && !active) {
      active = true;
      reloadList();
    } else if (!showing && active) {
      active = false;
      renderToken += 1;
      openRollups.clear();
      teardownList();
    }
  });
}
