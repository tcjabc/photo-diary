// Home ("My day"): Fast card (placeholder), Today and Yesterday timelines,
// and a link to the full Diary.
//
// - Timelines are built from js/entries.js (all entry sources merged), so
//   new entry types appear here without changes to this file.
// - Thumbnails use the shared lazy loader: blob URLs only near the
//   viewport, all revoked on re-render and when Home is left.
// - Re-renders on entering Home, on any entry change event, and when the
//   app comes back to the foreground (the day may have changed).
import { listEntries, openEntry, ENTRY_CHANGE_EVENTS } from './entries.js';
import { createThumbLoader } from './thumbs.js';
import { dateKey, dayRange, formatTime } from './time.js';

let els = null;
let active = false;
let renderToken = 0;
const thumbs = createThumbLoader();
const entriesByKey = new Map(); // "type:id" -> entry, for tap handling

function teardown() {
  thumbs.reset();
  entriesByKey.clear();
  els.today.replaceChildren();
  els.yesterday.replaceChildren();
}

async function render() {
  if (!active) return;
  const token = ++renderToken;

  const [todayStart, todayEnd] = dayRange(dateKey(Date.now()));
  const [yesterdayStart] = dayRange(dateKey(todayStart - 1));

  let today;
  let yesterday;
  try {
    [today, yesterday] = await Promise.all([
      listEntries(todayStart, todayEnd),
      listEntries(yesterdayStart, todayStart),
    ]);
  } catch (err) {
    console.warn('Could not load the timeline:', err);
    if (token !== renderToken || !active) return;
    teardown();
    els.todayEmpty.textContent = "Couldn't load today's entries.";
    els.todayEmpty.hidden = false;
    els.yesterdaySection.hidden = true;
    return;
  }
  if (token !== renderToken || !active) return;

  teardown();
  fillTimeline(els.today, today);
  els.todayEmpty.textContent = 'Nothing logged today';
  els.todayEmpty.hidden = today.length > 0;
  fillTimeline(els.yesterday, yesterday);
  els.yesterdaySection.hidden = yesterday.length === 0;
}

function fillTimeline(list, entries) {
  const frag = document.createDocumentFragment();
  for (const entry of entries) frag.append(timelineItem(entry));
  list.append(frag);
}

function timelineItem(entry) {
  const key = `${entry.type}:${entry.id}`;
  entriesByKey.set(key, entry);
  const time = formatTime(entry.at);

  const li = document.createElement('li');
  li.className = `timeline-item timeline-${entry.type}`;

  const timeEl = document.createElement('span');
  timeEl.className = 'timeline-time';
  timeEl.textContent = time;

  const dot = document.createElement('span');
  dot.className = 'timeline-dot';
  dot.setAttribute('aria-hidden', 'true');

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'timeline-card';
  card.dataset.entryKey = key;
  card.setAttribute('aria-label', `Edit ${entry.label}, ${time}${entry.note ? `: ${entry.note}` : ''}`);

  const text = document.createElement('span');
  text.className = 'timeline-text';
  const label = document.createElement('span');
  label.className = 'meal-slot';
  label.textContent = entry.label;
  text.append(label);
  if (entry.note) {
    const note = document.createElement('span');
    note.className = 'timeline-note';
    note.textContent = entry.note;
    text.append(note);
  }
  card.append(text);

  if (entry.thumbBlob) {
    const img = document.createElement('img');
    img.className = 'timeline-thumb';
    img.alt = '';
    img.decoding = 'async';
    card.append(img);
    thumbs.observe(img, entry.thumbBlob);
  }

  li.append(timeEl, dot, card);
  return li;
}

export function initHome() {
  els = {
    today: document.getElementById('home-today'),
    todayEmpty: document.getElementById('home-today-empty'),
    yesterday: document.getElementById('home-yesterday'),
    yesterdaySection: document.getElementById('home-yesterday-section'),
  };
  if (!els.today) return;

  const onTap = (event) => {
    const card = event.target.closest('.timeline-card');
    const entry = card && entriesByKey.get(card.dataset.entryKey);
    if (entry) openEntry(entry);
  };
  els.today.addEventListener('click', onTap);
  els.yesterday.addEventListener('click', onTap);

  for (const name of ENTRY_CHANGE_EVENTS) window.addEventListener(name, render);

  // Coming back to the app (possibly on a new day): refresh. This never
  // touches the meal sheet, which may be open over Home.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') render();
  });

  window.addEventListener('viewchange', (event) => {
    const isHome = event.detail?.view === 'home';
    if (isHome && !active) {
      active = true;
      render();
    } else if (!isHome && active) {
      active = false;
      renderToken += 1;
      teardown();
    }
  });
}
