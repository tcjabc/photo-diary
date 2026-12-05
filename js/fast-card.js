// Home Fast widget (the first dashboard widget): owns the status chip
// #home-fast-chip, the compact row and the expandable full card
// #home-fast-body.
//
// Everything shown comes from getFastPhase(now, fasts) in js/fasts.js (one
// pure helper, no stored or memory-only state):
//   fasting  blue. The ring FILLS toward the goal and the clock COUNTS UP:
//            "Fasting · 12:03:10", "Goal 19:00 (16h)". End fast + Edit.
//   goal     still fasting, target passed: the ring stays full in green,
//            "Goal reached · +0:42" overtime.
//   eating   amber. The eating window after the last ended fast (opens at
//            its end, lasts 24 h minus its target). The ring starts full
//            and DRAINS; the clock COUNTS DOWN: "Eating window · 5:41:20
//            left", "Closes 21:50". Start fast + Edit last fast, and
//            "N meals this window" in the card.
//   closed   the window has ended (shown for 24 h): empty ring, "Window
//            closed · +0:42", Start fast.
//   idle     "Not fasting" (no fasts, an old one, or a target of 24 h+).
// The compact row's mini ring carries a glyph (hourglass / fork and
// knife), so the phase never depends on colour alone.
//
// Compact row: a toggle <button aria-expanded> with the mini ring and two
// lines; tapping it expands the full card (grid-rows transition in CSS,
// none with reduced motion). The expanded state lasts for the session
// (sessionStorage). Start fast sits outside the toggle when not fasting
// and collapsed.
//
// Ticking: a timer runs only while Home is showing AND the page is visible
// AND the phase isn't idle. It fires just after each whole second, or
// right at the next phase boundary (goal time, window end, end of
// "closed") if that comes first, so the phase flips without a reload. On
// resume (visibilitychange, pageshow, focus) the fasts are reloaded from
// IndexedDB and repainted at once. Screen-reader text (the toggle's label
// and the ring's value text) is in words and changes at most once a
// minute; the ticking numbers themselves are not announced.
import {
  FASTS_CHANGED, loadFastState, getFastPhase, protocolLabel, defaultProtocol,
} from './fasts.js';
import { MEALS_CHANGED, listMealsInRange } from './meals.js';
import { openFastAction, openEditActiveFast, openFastForEdit } from './fast-sheet.js';
import { createRing, updateRing } from './ring.js';
import { SETTINGS_CHANGED } from './settings.js';
import { formatHMS, formatDuration, formatWhen, formatRelative } from './time.js';

const EXPANDED_KEY = 'photo-diary.fastWidgetExpanded';
const MINUTE = 60000;

const CHIP = {
  fasting: 'Fasting',
  goal: 'Goal reached',
  eating: 'Eating window',
  closed: 'Window closed',
  idle: 'Not fasting',
};

let els = null;
let homeActive = false;
let fasts = null;      // every fast record, from loadFastState()
let loadToken = 0;
let timer = null;
let view = null;       // view key currently rendered in the card
let parts = null;      // live nodes of the rendered view
let a11yKey = null;    // view + minute of the last screen-reader update
let mini = null;       // the compact row's ring
let mealCount = null;  // { start, end, count } for the current window

// "0:42" (H:MM).
function formatHM(ms) {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

// "16h", "16h 30m" (no trailing " 0m").
function shortDuration(ms) {
  return formatDuration(ms).replace(/ 0m$/, '');
}

// "19:00", "tomorrow at 07:00", "Thu at 07:00".
function clock(ms, now) {
  return formatWhen(ms, now).replace(/^at /, '');
}

// "5 hours 41 minutes" (screen readers; whole minutes, rounded down).
function durationWords(ms) {
  const total = Math.floor(Math.max(0, ms) / MINUTE);
  if (total === 0) return 'less than a minute';
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hours = h ? `${h} ${h === 1 ? 'hour' : 'hours'}` : '';
  const minutes = m ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : '';
  return [hours, minutes].filter(Boolean).join(' ');
}

function viewOf(info) {
  if (info.phase === 'fasting') return info.goalReached ? 'goal' : 'fasting';
  return info.phase;
}

// When the phase next changes on its own (goal time, window end, end of
// "closed"), or null.
function nextBoundary(info, now) {
  if (info.phase === 'fasting') return info.goalReached ? null : info.progress.windowOpensAt;
  if (info.phase === 'eating') return info.windowEnd;
  if (info.phase === 'closed') return now - info.sinceEnd + 24 * 60 * MINUTE;
  return null;
}

function readExpanded() {
  try {
    return sessionStorage.getItem(EXPANDED_KEY) === '1';
  } catch {
    return false;
  }
}

function setExpanded(open, { save = true } = {}) {
  els.widget.classList.toggle('is-expanded', open);
  els.toggle.setAttribute('aria-expanded', String(open));
  if (save) {
    try {
      sessionStorage.setItem(EXPANDED_KEY, open ? '1' : '0');
    } catch {
      // best effort
    }
  }
  paint();
}

function isExpanded() {
  return els.widget.classList.contains('is-expanded');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, className, onClick) {
  const btn = el('button', className, label);
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

function editLastFast() {
  const last = fasts && getFastPhase(Date.now(), fasts).lastEnded;
  if (last) openFastForEdit(last.id);
}

// --- Meals in the current window -------------------------------------------------

async function loadMealCount(start, end) {
  try {
    const meals = await listMealsInRange(start, end);
    mealCount = { start, end, count: meals.length };
  } catch (err) {
    console.warn('Could not count meals in the eating window:', err);
    mealCount = { start, end, count: null };
  }
  paint();
}

// "3 meals this window" once loaded; starts the load when the window changed.
function mealsLine(info, phrase) {
  const { windowStart: start, windowEnd: end } = info;
  if (!mealCount || mealCount.start !== start || mealCount.end !== end) {
    mealCount = { start, end, count: undefined };
    loadMealCount(start, end);
    return '';
  }
  const n = mealCount.count;
  if (n === undefined || n === null) return '';
  return `${n === 0 ? 'No' : n} ${n === 1 ? 'meal' : 'meals'} ${phrase}`;
}

// --- Compact row -----------------------------------------------------------------

function paintCompact(info, key, now) {
  const showRing = key !== 'idle';
  els.mini.hidden = !showRing;
  els.mini.dataset.phase = key;
  els.mini.dataset.glyph = key === 'fasting' || key === 'goal' ? 'fast' : 'eat';
  els.start.hidden = info.phase === 'fasting' || isExpanded();

  let main;
  let sub;
  let words;
  if (key === 'fasting' || key === 'goal') {
    const p = info.progress;
    const target = shortDuration(p.target);
    updateRing(mini, { fraction: p.fraction });
    mini.dataset.phase = 'fasting';
    mini.classList.toggle('is-complete', key === 'goal');
    if (key === 'goal') {
      main = `Goal reached · +${formatHM(p.overtime)}`;
      sub = `${formatHMS(p.elapsed)} of ${target}`;
      words = `Fasting, goal reached, ${durationWords(p.elapsed)} fasted, ${durationWords(p.overtime)} over the ${durationWords(p.target)} goal`;
    } else {
      main = `Fasting · ${formatHMS(p.elapsed)}`;
      sub = `Goal ${clock(p.windowOpensAt, now)} (${target})`;
      words = `Fasting, ${durationWords(p.elapsed)} of ${durationWords(p.target)}, goal at ${clock(p.windowOpensAt, now)}`;
    }
  } else if (key === 'eating') {
    updateRing(mini, { fraction: info.remaining / info.windowLength });
    mini.dataset.phase = 'eating';
    mini.classList.remove('is-complete');
    main = `Eating window · ${formatHMS(info.remaining, { ceil: true })} left`;
    sub = `Closes ${clock(info.windowEnd, now)}`;
    words = `Eating window, ${durationWords(info.remaining)} left, closes at ${clock(info.windowEnd, now)}`;
  } else if (key === 'closed') {
    updateRing(mini, { fraction: 0 });
    mini.dataset.phase = 'closed';
    mini.classList.remove('is-complete');
    main = `Window closed · +${formatHM(info.sinceEnd)}`;
    sub = `Closed ${clock(info.windowEnd, now)}`;
    words = `Eating window closed ${durationWords(info.sinceEnd)} ago, at ${clock(info.windowEnd, now)}`;
  } else {
    const last = info.lastEnded;
    main = 'Not fasting';
    sub = last ? `Last fast ${formatDuration(last.endedAt - last.startedAt)}` : 'No fasts yet';
    words = `Not fasting, ${sub}`;
  }
  els.main.textContent = main;
  els.sub.textContent = sub;
  return words;
}

// --- Full card -------------------------------------------------------------------

function renderIdle() {
  const status = el('p', 'fast-status', 'Not fasting');
  const last = el('p', 'fast-detail');
  const protocol = el('p', 'fast-detail');
  const start = button('Start fast', 'primary fast-wide', openFastAction);
  els.body.replaceChildren(status, last, protocol, start);
  return { last, protocol };
}

// The ring view for fasting, goal, eating and closed.
function renderRing(key) {
  const fastingSide = key === 'fasting' || key === 'goal';
  const ring = createRing({ ariaLabel: fastingSide ? 'Fast progress' : 'Eating window' });
  ring.classList.add('fast-ring');
  ring.dataset.phase = fastingSide ? 'fasting' : key;
  const primary = el('p', 'fast-remaining');
  const line1 = el('p', 'fast-detail');
  const line2 = el('p', 'fast-detail');
  const line3 = el('p', 'fast-detail');
  const actions = el('div', 'fast-actions');
  if (fastingSide) {
    actions.append(
      button('Edit', 'link-button', openEditActiveFast),
      button('End fast', 'primary', openFastAction),
    );
  } else {
    actions.append(
      button('Edit last fast', 'link-button', editLastFast),
      button('Start fast', 'primary', openFastAction),
    );
  }
  els.body.replaceChildren(ring, primary, line1, line2, line3, actions);
  return { ring, primary, line1, line2, line3 };
}

function setLine(node, text) {
  node.textContent = text;
  node.hidden = !text;
}

function paintCard(info, key, now, words) {
  if (key !== view) {
    view = key;
    parts = key === 'idle' ? renderIdle() : renderRing(key);
    a11yKey = null;
    els.body.classList.toggle('is-active', key !== 'idle');
    els.chip.textContent = CHIP[key];
    els.chip.dataset.state = key;
  }

  if (key === 'idle') {
    const last = info.lastEnded;
    parts.last.textContent = last ? `Last fast ended ${formatRelative(last.endedAt, now)}` : 'No fasts yet';
    parts.protocol.textContent = `Default protocol: ${protocolLabel(defaultProtocol().minutes)}`;
    return;
  }

  if (key === 'fasting' || key === 'goal') {
    const fast = info.active;
    const p = info.progress;
    const goal = key === 'goal';
    updateRing(parts.ring, { fraction: p.fraction, label: goal ? 'Goal reached' : 'Fasting', value: formatHMS(p.elapsed) });
    parts.ring.classList.toggle('is-complete', goal);
    parts.primary.textContent = goal ? `+${formatHMS(p.overtime)} over goal` : `of ${shortDuration(p.target)}`;
    setLine(parts.line1, `Started ${formatWhen(fast.startedAt, now)}`);
    setLine(parts.line2, `${goal ? 'Goal reached' : 'Goal'} ${formatWhen(p.windowOpensAt, now)}`);
    setLine(parts.line3, `${protocolLabel(fast.protocolMinutes)} fast · goal ${shortDuration(p.target)}`);
  } else {
    const last = info.lastEnded;
    const eating = key === 'eating';
    updateRing(parts.ring, eating
      ? { fraction: info.remaining / info.windowLength, label: 'Eating window', value: formatHMS(info.remaining, { ceil: true }) }
      : { fraction: 0, label: 'Window closed', value: `+${formatHMS(info.sinceEnd)}` });
    parts.primary.textContent = `${eating ? 'Closes' : 'Closed'} ${formatWhen(info.windowEnd, now)}`;
    setLine(parts.line1, `Opened ${formatWhen(info.windowStart, now)}`);
    setLine(parts.line2, `After a ${protocolLabel(last.protocolMinutes)} fast (${formatDuration(last.endedAt - last.startedAt)})`);
    setLine(parts.line3, mealsLine(info, eating ? 'this window' : 'in that window'));
  }

  // Words for screen readers, at most once a minute (and on a new view).
  const key2 = `${key}:${Math.floor(now / MINUTE)}`;
  if (key2 !== a11yKey) {
    a11yKey = key2;
    parts.ring.setAttribute('aria-valuetext', words);
  }
}

function paint() {
  if (!els || !fasts) return;
  const now = Date.now();
  const info = getFastPhase(now, fasts);
  const key = viewOf(info);
  const words = paintCompact(info, key, now);

  // The toggle's accessible name: the phase in words, once a minute.
  const labelKey = `${key}:${Math.floor(now / MINUTE)}:${isExpanded()}`;
  if (els.toggle.dataset.a11y !== labelKey) {
    els.toggle.dataset.a11y = labelKey;
    els.toggle.setAttribute('aria-label', `${words}. ${isExpanded() ? 'Hide' : 'Show'} details`);
  }

  paintCard(info, key, now, words);
  return info;
}

// --- Ticking ------------------------------------------------------------------------

function stopTicking() {
  clearTimeout(timer);
  timer = null;
}

function schedule(info) {
  stopTicking();
  if (!homeActive || document.visibilityState !== 'visible' || !info || info.phase === 'idle') return;
  const now = Date.now();
  // Just past the next whole second, so H:MM:SS never skips or repeats;
  // sooner if the phase changes before that.
  let delay = 1000 - (now % 1000) + 20;
  const boundary = nextBoundary(info, now);
  if (boundary !== null && boundary > now) delay = Math.min(delay, boundary - now + 1);
  timer = setTimeout(() => schedule(paint()), Math.max(delay, 1));
}

// Reloads from IndexedDB, repaints and (re)starts the tick if needed.
async function refresh() {
  const token = ++loadToken;
  try {
    const next = await loadFastState();
    if (token !== loadToken) return;
    fasts = next.fasts;
  } catch (err) {
    console.warn('Could not load the fast:', err);
    if (token !== loadToken) return;
    stopTicking();
    fasts = null;
    view = null;
    els.chip.textContent = '';
    els.main.textContent = "Couldn't load your fast.";
    els.sub.textContent = 'Try reopening the app.';
    els.mini.hidden = true;
    els.start.hidden = true;
    els.body.replaceChildren();
    return;
  }
  schedule(paint());
}

function onResume() {
  if (document.visibilityState !== 'visible') {
    stopTicking();
    return;
  }
  refresh();
}

export function initFastCard() {
  els = {
    widget: document.getElementById('home-fast'),
    body: document.getElementById('home-fast-body'),
    chip: document.getElementById('home-fast-chip'),
    toggle: document.getElementById('home-fast-toggle'),
    mini: document.getElementById('home-fast-mini'),
    main: document.getElementById('home-fast-main'),
    sub: document.getElementById('home-fast-sub'),
    start: document.getElementById('home-fast-start'),
  };
  if (!els.body) return;

  // Decorative: the toggle's label says the same in words.
  mini = createRing({ ariaLabel: 'Fast progress' });
  mini.classList.add('ring-mini');
  mini.removeAttribute('role');
  mini.setAttribute('aria-hidden', 'true');
  els.mini.prepend(mini);

  els.toggle.addEventListener('click', () => setExpanded(!isExpanded()));
  els.start.addEventListener('click', openFastAction);
  setExpanded(readExpanded(), { save: false });

  window.addEventListener(FASTS_CHANGED, refresh);
  window.addEventListener(MEALS_CHANGED, () => {
    mealCount = null; // recount for the current window
    paint();
  });
  window.addEventListener(SETTINGS_CHANGED, () => {
    if (view === 'idle') paint();
  });
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('pageshow', onResume);
  window.addEventListener('focus', onResume);

  window.addEventListener('viewchange', (event) => {
    homeActive = event.detail?.view === 'home';
    if (homeActive) refresh();
    else stopTicking();
  });

  refresh();
}
