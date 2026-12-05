// Home Fast widget (the first dashboard widget): owns the status chip
// #home-fast-chip, the compact row and the expandable full card
// #home-fast-body.
//
// Compact row (always shown): a toggle <button aria-expanded> with a mini
// ring and one summary line, "Fasting · 0:59:45 left" / "Goal reached ·
// +0:42" / "Not fasting" (+ the last fast's length). When not fasting and
// collapsed, an inline Start fast button sits next to it (outside the
// toggle, so it never toggles). Tapping the toggle expands the full card
// below (grid-rows transition in CSS, none with reduced motion). The
// expanded state lasts for the session (sessionStorage).
//
// Full card states:
// States (all derived from the stored record and Date.now(), never from a
// running counter):
//   none     "Not fasting", time since the last fast ended, the default
//            protocol, Start fast. Chip: Eating window.
//   fasting  ring with elapsed H:MM:SS, remaining time, protocol, "Eating
//            window opens …", End fast + Edit. Chip: Fasting.
//   goal     ring full in the success colour, "Goal reached", overtime
//            "+0:42:10", End fast + Edit. Chip: Goal reached.
//
// Ticking: a timer aligned to the next whole second runs only while Home
// is showing AND the page is visible AND a fast is active. On resume
// (visibilitychange, pageshow, focus) the state is reloaded from IndexedDB
// and repainted at once, so a long background period can't drift. The
// ring's accessible text changes about once a minute (no aria-live on
// the ticking numbers, or VoiceOver would read them every second).
import {
  FASTS_CHANGED, loadFastState, fastProgress, protocolLabel, defaultProtocol,
} from './fasts.js';
import { openFastAction, openEditActiveFast } from './fast-sheet.js';
import { createRing, updateRing } from './ring.js';
import { SETTINGS_CHANGED } from './settings.js';
import { formatHMS, formatDuration, formatWhen, formatRelative } from './time.js';

const EXPANDED_KEY = 'photo-diary.fastWidgetExpanded';

const CHIP = {
  none: 'Eating window',
  fasting: 'Fasting',
  goal: 'Goal reached',
};

let els = null;
let homeActive = false;
let state = null;      // { active, lastEnded } from loadFastState()
let loadToken = 0;
let timer = null;
let phase = null;      // phase currently rendered
let parts = null;      // live nodes of the rendered phase
let lastA11yMinute = null;
let mini = null;       // the compact row's ring

// "0:42" (H:MM) for the compact goal line.
function formatHM(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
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
  paintCompact(Date.now());
}

function isExpanded() {
  return els.widget.classList.contains('is-expanded');
}

// The compact row: mini ring, summary line, inline Start button.
function paintCompact(now) {
  if (!state) return;
  const active = state.active;
  els.mini.hidden = !active;
  els.start.hidden = Boolean(active) || isExpanded();
  if (!active) {
    els.main.textContent = 'Not fasting';
    const { lastEnded } = state;
    els.sub.textContent = lastEnded
      ? `Last fast ${formatDuration(lastEnded.endedAt - lastEnded.startedAt)}`
      : 'No fasts yet';
    return;
  }
  const p = fastProgress(active, now);
  updateRing(mini, { fraction: p.fraction });
  mini.classList.toggle('is-complete', p.goalReached);
  els.main.textContent = p.goalReached
    ? `Goal reached · +${formatHM(p.overtime)}`
    : `Fasting · ${formatHMS(p.remaining, { ceil: true })} left`;
  els.sub.textContent = `${protocolLabel(active.protocolMinutes)} fast`;
}

function phaseOf(now) {
  if (!state?.active) return 'none';
  return fastProgress(state.active, now).goalReached ? 'goal' : 'fasting';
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

// --- Rendering ----------------------------------------------------------------------

function renderNone() {
  const status = el('p', 'fast-status', 'Not fasting');
  const last = el('p', 'fast-detail');
  const protocol = el('p', 'fast-detail');
  const start = button('Start fast', 'primary fast-wide', openFastAction);
  els.body.replaceChildren(status, last, protocol, start);
  return { last, protocol };
}

function renderActive() {
  const ring = createRing({ ariaLabel: 'Fast progress' });
  ring.classList.add('fast-ring');
  const primary = el('p', 'fast-remaining');
  const protocol = el('p', 'fast-detail');
  const windowLine = el('p', 'fast-detail');
  const actions = el('div', 'fast-actions');
  actions.append(
    button('Edit', 'link-button', openEditActiveFast),
    button('End fast', 'primary', openFastAction),
  );
  els.body.replaceChildren(ring, primary, protocol, windowLine, actions);
  return { ring, primary, protocol, windowLine };
}

function paint() {
  if (!els || !state) return;
  const now = Date.now();
  paintCompact(now);
  const next = phaseOf(now);
  if (next !== phase) {
    phase = next;
    parts = next === 'none' ? renderNone() : renderActive();
    lastA11yMinute = null;
    els.body.classList.toggle('is-active', next !== 'none');
    els.chip.textContent = CHIP[next];
    els.chip.dataset.state = next;
  }

  if (phase === 'none') {
    const { lastEnded } = state;
    parts.last.textContent = lastEnded ? `Last fast ended ${formatRelative(lastEnded.endedAt, now)}` : 'No fasts yet';
    parts.protocol.textContent = `Default protocol: ${protocolLabel(defaultProtocol().minutes)}`;
    return;
  }

  const fast = state.active;
  const p = fastProgress(fast, now);
  const goal = phase === 'goal';
  updateRing(parts.ring, {
    fraction: p.fraction,
    label: goal ? 'Goal reached' : 'Elapsed',
    value: formatHMS(p.elapsed),
  });
  parts.ring.classList.toggle('is-complete', goal);
  parts.primary.textContent = goal ? `+${formatHMS(p.overtime)} over goal` : `${formatHMS(p.remaining, { ceil: true })} remaining`;
  parts.protocol.textContent = `${protocolLabel(fast.protocolMinutes)} fast · goal ${formatDuration(p.target).replace(/ 0m$/, '')}`;
  parts.windowLine.textContent = `Eating window ${goal ? 'opened' : 'opens'} ${formatWhen(p.windowOpensAt, now)}`;

  const minute = Math.floor(p.elapsed / 60000);
  if (minute !== lastA11yMinute) {
    lastA11yMinute = minute;
    parts.ring.setAttribute('aria-valuetext', goal
      ? `Goal reached, ${formatDuration(p.elapsed)} fasted, ${formatDuration(p.overtime)} over goal`
      : `${formatDuration(p.elapsed)} fasted, ${formatDuration(p.remaining)} remaining`);
  }
}

// --- Ticking ------------------------------------------------------------------------

function shouldTick() {
  return homeActive && document.visibilityState === 'visible' && Boolean(state?.active);
}

function stopTicking() {
  clearTimeout(timer);
  timer = null;
}

function schedule() {
  stopTicking();
  if (!shouldTick()) return;
  // Just past the next whole second, so H:MM:SS never skips or repeats.
  timer = setTimeout(() => {
    paint();
    schedule();
  }, 1000 - (Date.now() % 1000) + 20);
}

// Reloads from IndexedDB, repaints and (re)starts the tick if needed.
async function refresh() {
  const token = ++loadToken;
  try {
    const next = await loadFastState();
    if (token !== loadToken) return;
    state = next;
  } catch (err) {
    console.warn('Could not load the fast:', err);
    if (token !== loadToken) return;
    stopTicking();
    state = null;
    phase = null;
    els.chip.textContent = '';
    els.main.textContent = "Couldn't load your fast.";
    els.sub.textContent = 'Try reopening the app.';
    els.mini.hidden = true;
    els.start.hidden = true;
    els.body.replaceChildren();
    return;
  }
  paint();
  schedule();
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

  // Decorative: the summary line says the same in words.
  mini = createRing({ ariaLabel: 'Fast progress' });
  mini.classList.add('ring-mini');
  mini.removeAttribute('role');
  mini.setAttribute('aria-hidden', 'true');
  els.mini.replaceChildren(mini);

  els.toggle.addEventListener('click', () => setExpanded(!isExpanded()));
  els.start.addEventListener('click', openFastAction);
  setExpanded(readExpanded(), { save: false });

  window.addEventListener(FASTS_CHANGED, refresh);
  window.addEventListener(SETTINGS_CHANGED, () => {
    if (phase === 'none') paint();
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
