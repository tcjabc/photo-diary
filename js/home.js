// Home ("My day"): Today and Yesterday timelines, under the dashboard
// widgets (js/fast-card.js, js/dashboard.js).
//
// - Timelines are built from js/entries.js (TIMELINE_TYPES: every source
//   except rollups), so new entry types appear here without changes to
//   this file. Water is a rollup: it never gets rows here; the Yesterday
//   header shows the day's water total instead (Today's is in the water
//   widget).
// - Each row is collapsed to one line: time (HH:MM), the dot on the rail,
//   the title (one line, ellipsis) and a fixed-width feeling-emoji column
//   (kept empty when there is no feeling, so emojis line up). The row is a
//   <button aria-expanded aria-controls>; tapping it toggles its panel.
//   Several rows can be open.
// - The panel shows the slot/type label, the facts (duration, fast times…),
//   the feeling as "emoji word", a "Drink" line (text and a small thumbnail)
//   for meals with a drink, a "Water" line ("600 ml left (−200 ml)") for a
//   bottle level logged with the meal, the full details, the photo for photo meals and
//   an Edit button that opens the entry's edit sheet. A meal without a
//   title shows its drink as the row title.
// - Eating window flags (js/window-flags.js): a collapsed meal row shows the
//   flag's glyph after the title, the open panel its chip ("During fast",
//   "After window") next to the label; the row's aria-label says the words.
// - Expanded rows are remembered only in memory while Home is showing (so
//   a row stays open after editing it) and forgotten when Home is left.
// - Photos (meal and drink): blob URLs are created when a row expands and
//   revoked when it collapses, on every re-render and when Home is left.
// - Today's heading has a sunrise-to-sunset icon (index.html): the list runs
//   morning to night, oldest first, like Yesterday's.
// - Yesterday is collapsed by default behind a disclosure button (label,
//   "3 entries", the water total, a chevron). Its rows are only built while
//   it is open, so a collapsed Yesterday holds no rows and no blob URLs;
//   collapsing it revokes its rows' photos and forgets their open state.
//   The open state lives in memory while Home shows: it survives re-renders
//   (edits, change events, resume) and resets to collapsed when Home is left
//   and when the date rolls over (DAY_CHANGED).
// - Re-renders on entering Home, on any entry change event, when the app
//   comes back to the foreground and when the date rolls over (DAY_CHANGED).
import { listEntries, openEntry, ENTRY_CHANGE_EVENTS, TIMELINE_TYPES } from './entries.js';
import { waterTotal, formatMlNumber } from './water.js';
import { windowFlagChip, windowFlagMarker, FLAG_TEXT } from './window-flags.js';
import { DAY_CHANGED } from './day-watch.js';
import { dateKey, dayRange, formatTime } from './time.js';

let els = null;
let active = false;
let renderToken = 0;
const entriesByKey = new Map(); // "type:id" -> entry
const expanded = new Set();     // keys of open rows (in memory only)
const photoUrls = new Map();    // key -> blob URLs of an open row's photos
let yesterdayOpen = false;      // Yesterday disclosure (in memory only)
let yesterdayEntries = [];      // last loaded Yesterday entries

function revokePhoto(key) {
  for (const url of photoUrls.get(key) ?? []) URL.revokeObjectURL(url);
  photoUrls.delete(key);
}

function photoUrl(key, blob) {
  const url = URL.createObjectURL(blob);
  if (!photoUrls.has(key)) photoUrls.set(key, []);
  photoUrls.get(key).push(url);
  return url;
}

function teardown() {
  for (const key of [...photoUrls.keys()]) revokePhoto(key);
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
  let yesterdayWater;
  try {
    [today, yesterday, yesterdayWater] = await Promise.all([
      listEntries(todayStart, todayEnd, TIMELINE_TYPES),
      listEntries(yesterdayStart, todayStart, TIMELINE_TYPES),
      waterTotal(yesterdayStart, todayStart),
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
  yesterdayEntries = yesterday;
  if (yesterday.length === 0) yesterdayOpen = false;
  showYesterday();
  els.yesterdaySection.hidden = yesterday.length === 0;
  // Non-breaking spaces keep "12 entries" and "12,345 ml" whole when the
  // header wraps at large text sizes (it may only break after "Water").
  els.yesterdayCount.textContent = yesterday.length === 1 ? '1\u00a0entry' : `${yesterday.length}\u00a0entries`;
  els.yesterdayWater.textContent = yesterdayWater > 0 ? `Water ${formatMlNumber(yesterdayWater)}\u00a0ml` : '';
  els.yesterdayWater.hidden = yesterdayWater === 0;

  // Forget open rows whose entry is gone (deleted, or moved off these days).
  for (const key of [...expanded]) if (!entriesByKey.has(key)) expanded.delete(key);
}

// Applies the Yesterday disclosure state: builds the rows while open,
// keeps the list empty (no rows, no blob URLs) while collapsed.
function showYesterday() {
  els.yesterdayToggle.setAttribute('aria-expanded', String(yesterdayOpen));
  els.yesterday.hidden = !yesterdayOpen;
  if (yesterdayOpen) fillTimeline(els.yesterday, yesterdayEntries);
}

// Collapses Yesterday: revokes its rows' photos, forgets their open state.
function collapseYesterday() {
  yesterdayOpen = false;
  if (!els) return;
  for (const li of els.yesterday.querySelectorAll('.timeline-item')) {
    const key = li.dataset.entryKey;
    revokePhoto(key);
    expanded.delete(key);
    entriesByKey.delete(key);
  }
  els.yesterday.replaceChildren();
  els.yesterday.hidden = true;
  els.yesterdayToggle.setAttribute('aria-expanded', 'false');
}

function onYesterdayToggle() {
  if (yesterdayOpen) {
    collapseYesterday();
  } else {
    yesterdayOpen = true;
    els.yesterday.replaceChildren();
    showYesterday();
  }
}

function fillTimeline(list, entries) {
  const frag = document.createDocumentFragment();
  for (const entry of entries) frag.append(timelineItem(entry));
  list.append(frag);
}

function span(className, text = '') {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

function timelineItem(entry) {
  const key = `${entry.type}:${entry.id}`;
  entriesByKey.set(key, entry);
  const time = formatTime(entry.at);
  const panelId = `timeline-panel-${entry.type}-${entry.id}`;

  const li = document.createElement('li');
  li.className = `timeline-item timeline-${entry.type}`;
  li.dataset.entryKey = key;

  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'timeline-row';
  row.setAttribute('aria-controls', panelId);
  // Words only (no emoji): "09:03, Chicken curry, Lunch, Satisfied".
  const label = entry.label === entry.title ? '' : entry.label;
  const drink = entry.drink && !entry.drink.isTitle && entry.drink.text ? `drink ${entry.drink.text}` : '';
  const water = entry.water ? `water ${entry.water}` : '';
  const flag = entry.windowFlag ? FLAG_TEXT[entry.windowFlag] : '';
  row.setAttribute('aria-label', [time, entry.title, label, flag, entry.feeling?.word, drink, water].filter(Boolean).join(', '));

  const dot = span('timeline-dot');
  dot.setAttribute('aria-hidden', 'true');
  const body = span('timeline-body');
  const feeling = span('timeline-feeling', entry.feeling?.emoji ?? '');
  feeling.setAttribute('aria-hidden', 'true');
  body.append(span('timeline-title', entry.title));
  if (entry.windowFlag) body.append(windowFlagMarker(entry.windowFlag));
  body.append(feeling);
  row.append(span('timeline-time', time), dot, body);

  const panel = document.createElement('div');
  panel.className = 'timeline-panel';
  panel.id = panelId;

  li.append(row, panel);
  setExpanded(li, expanded.has(key));
  return li;
}

// Fills (open) or empties (closed) a row's panel.
function setExpanded(li, open) {
  const key = li.dataset.entryKey;
  const entry = entriesByKey.get(key);
  const row = li.querySelector('.timeline-row');
  const panel = li.querySelector('.timeline-panel');
  row.setAttribute('aria-expanded', String(open));
  li.classList.toggle('is-expanded', open);
  panel.hidden = !open;
  revokePhoto(key);
  if (open) {
    expanded.add(key);
    panel.replaceChildren(...panelContent(entry, key));
  } else {
    expanded.delete(key);
    panel.replaceChildren();
  }
}

function panelContent(entry, key) {
  const parts = [];

  const label = span('badge timeline-label', entry.label);
  if (entry.windowFlag) {
    const head = span('timeline-panel-head');
    head.append(label, windowFlagChip(entry.windowFlag));
    parts.push(head);
  } else {
    parts.push(label);
  }

  const facts = [...entry.facts];
  if (entry.feeling) facts.push({ term: 'Feeling', feeling: entry.feeling });
  if (entry.drink) facts.push({ term: 'Drink', drink: entry.drink });
  if (entry.water) facts.push({ term: 'Water', value: entry.water });
  if (facts.length) {
    const dl = document.createElement('dl');
    dl.className = 'entry-facts';
    for (const fact of facts) {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = fact.term;
      const dd = document.createElement('dd');
      if (fact.feeling) {
        const emoji = span('', `${fact.feeling.emoji} `);
        emoji.setAttribute('aria-hidden', 'true');
        dd.append(emoji, fact.feeling.word);
      } else if (fact.drink) {
        dd.className = 'entry-fact-drink';
        if (fact.drink.text) dd.append(span('', fact.drink.text));
        if (fact.drink.thumbBlob) {
          const img = document.createElement('img');
          img.className = 'timeline-drink-photo';
          img.alt = fact.drink.text ? `Photo of ${fact.drink.text}` : 'Drink photo';
          img.decoding = 'async';
          img.src = photoUrl(key, fact.drink.thumbBlob);
          dd.append(img);
        }
      } else {
        dd.textContent = fact.value;
      }
      row.append(dt, dd);
      dl.append(row);
    }
    parts.push(dl);
  }

  if (entry.note) {
    const note = document.createElement('p');
    note.className = 'entry-note';
    note.textContent = entry.note;
    parts.push(note);
  }

  // The meal photo (a drink-only photo is already in the Drink line).
  if (entry.thumbBlob && !entry.photoIsDrink) {
    const img = document.createElement('img');
    img.className = 'timeline-photo';
    img.alt = `Photo of ${entry.title}`;
    img.decoding = 'async';
    img.src = photoUrl(key, entry.thumbBlob);
    parts.push(img);
  }

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'compact timeline-edit';
  edit.dataset.edit = '';
  edit.textContent = 'Edit';
  edit.setAttribute('aria-label', `Edit ${entry.title}`);
  parts.push(edit);

  return parts;
}

function onTimelineClick(event) {
  const li = event.target.closest('.timeline-item');
  if (!li) return;
  if (event.target.closest('[data-edit]')) {
    const entry = entriesByKey.get(li.dataset.entryKey);
    if (entry) openEntry(entry);
    return;
  }
  const row = event.target.closest('.timeline-row');
  if (row) setExpanded(li, row.getAttribute('aria-expanded') !== 'true');
}

export function initHome() {
  els = {
    today: document.getElementById('home-today'),
    todayEmpty: document.getElementById('home-today-empty'),
    yesterday: document.getElementById('home-yesterday'),
    yesterdaySection: document.getElementById('home-yesterday-section'),
    yesterdayWater: document.getElementById('home-yesterday-water'),
    yesterdayCount: document.getElementById('home-yesterday-count'),
    yesterdayToggle: document.getElementById('home-yesterday-toggle'),
  };
  if (!els.today) return;

  els.today.addEventListener('click', onTimelineClick);
  els.yesterday.addEventListener('click', onTimelineClick);
  els.yesterdayToggle.addEventListener('click', onYesterdayToggle);

  for (const name of ENTRY_CHANGE_EVENTS) window.addEventListener(name, render);
  // A new day: what was Today is now Yesterday, shown collapsed.
  window.addEventListener(DAY_CHANGED, () => {
    collapseYesterday();
    render();
  });

  // Coming back to the app (possibly on a new day): refresh. This never
  // touches the sheets, which may be open over Home.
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
      expanded.clear();
      yesterdayOpen = false;
      yesterdayEntries = [];
      teardown();
      els.yesterday.hidden = true;
      els.yesterdayToggle.setAttribute('aria-expanded', 'false');
    }
  });
}
