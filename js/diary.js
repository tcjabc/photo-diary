// Diary tab: the full day-grouped meal list (newest day first).
//
// - Loads newest-first in pages (PAGE_SIZE meals); "Show older" loads more.
// - Thumbnails go through a shared lazy loader (js/thumbs.js): blob URLs
//   only near the viewport, all revoked on re-render and when the tab is
//   left (the list DOM is emptied then too).
// - Tapping an entry opens the shared sheet (js/meal-sheet.js). Adding is
//   done from the FAB (js/fab.js). Any save/delete dispatches
//   MEALS_CHANGED, which reloads this list if it is showing.
import { slotLabel, listMealsNewestFirst, MEALS_CHANGED } from './meals.js';
import { openMealForEdit } from './meal-sheet.js';
import { createThumbLoader } from './thumbs.js';
import { dateKey, formatTime, formatDayHeading } from './time.js';

const PAGE_SIZE = 30;

let els = null;
let active = false;          // Diary tab is showing
let loaded = [];             // meals loaded so far, newest first
let loadedIds = new Set();
let hasMore = false;
let renderToken = 0;         // ignores stale async loads
const thumbs = createThumbLoader();

function teardownList() {
  thumbs.reset();
  els.list.replaceChildren();
  els.loadMore.hidden = true;
}

// Loads up to `limit` meals older than (or tied with) the oldest loaded one.
async function fetchPage(limit) {
  const oldest = loaded.length ? loaded[loaded.length - 1].takenAt : Infinity;
  // Inclusive bound: skip meals already loaded that share the timestamp
  // (backdated entries are minute-precise, so ties happen).
  const ties = loaded.filter((m) => m.takenAt === oldest).length;
  const rows = await listMealsNewestFirst({ upper: oldest, limit: limit + ties + 1 });
  const fresh = rows.filter((m) => !loadedIds.has(m.id));
  hasMore = fresh.length > limit;
  for (const meal of fresh.slice(0, limit)) {
    loaded.push(meal);
    loadedIds.add(meal.id);
  }
}

async function reloadList({ keepCount = false } = {}) {
  if (!active) return;
  const token = ++renderToken;
  const limit = keepCount ? Math.max(PAGE_SIZE, loaded.length) : PAGE_SIZE;
  loaded = [];
  loadedIds = new Set();
  try {
    await fetchPage(limit);
  } catch (err) {
    console.warn('Could not load meals:', err);
    if (token !== renderToken || !active) return;
    teardownList();
    els.list.append(messageCard("Couldn't load your meals. Try reopening the app."));
    return;
  }
  if (token !== renderToken || !active) return;
  renderList();
}

async function loadOlder() {
  els.loadMore.disabled = true;
  const token = renderToken;
  try {
    await fetchPage(PAGE_SIZE);
  } catch (err) {
    console.warn('Could not load older meals:', err);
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
    els.list.append(messageCard('No meals yet. Tap + to log a photo or a note.'));
    return;
  }

  // Group by local day; `loaded` is newest first, so groups come out newest
  // day first. Within a day, show entries in time order (oldest first).
  const groups = new Map();
  for (const meal of loaded) {
    const key = dateKey(meal.takenAt);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(meal);
  }

  const frag = document.createDocumentFragment();
  for (const [key, meals] of groups) {
    const section = document.createElement('section');
    section.className = 'day-group';
    const heading = document.createElement('h2');
    heading.textContent = formatDayHeading(key);
    const grid = document.createElement('div');
    grid.className = 'meal-grid';
    for (let i = meals.length - 1; i >= 0; i -= 1) grid.append(mealCard(meals[i]));
    section.append(heading, grid);
    frag.append(section);
  }
  els.list.append(frag);
  els.loadMore.hidden = !hasMore;
}

function mealCard(meal) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'meal-card';
  card.dataset.id = meal.id;

  const thumb = meal.thumbBlob || meal.photoBlob;
  const label = slotLabel(meal.slot);
  const time = formatTime(meal.takenAt);

  if (thumb) {
    const img = document.createElement('img');
    img.className = 'meal-thumb';
    img.alt = `${label} photo, ${time}`;
    img.decoding = 'async';
    card.append(img);
    thumbs.observe(img, thumb);
  } else {
    card.classList.add('is-text');
  }

  const meta = document.createElement('span');
  meta.className = 'meal-meta';
  const slotEl = document.createElement('span');
  slotEl.className = 'meal-slot';
  slotEl.textContent = label;
  const timeEl = document.createElement('span');
  timeEl.textContent = time;
  meta.append(slotEl, timeEl);
  card.append(meta);

  if (meal.note) {
    const note = document.createElement('span');
    note.className = 'meal-note';
    note.textContent = meal.note;
    card.append(note);
  }

  card.setAttribute('aria-label', `Edit ${label}, ${time}${meal.note ? `: ${meal.note}` : ''}`);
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
    if (card) openMealForEdit(card.dataset.id);
  });

  window.addEventListener(MEALS_CHANGED, () => reloadList({ keepCount: true }));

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
