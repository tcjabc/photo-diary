// Home Fast card: owns #home-fast-body and the status chip #home-fast-chip.
//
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
    els.body.replaceChildren(el('p', 'placeholder', "Couldn't load your fast. Try reopening the app."));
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
    body: document.getElementById('home-fast-body'),
    chip: document.getElementById('home-fast-chip'),
  };
  if (!els.body) return;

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
