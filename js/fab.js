// Floating "+" button with a quick-log menu (Home and Diary; hidden on
// Settings). Menu items: Log meal (the meal sheet), Log workout (the
// workout sheet) and Start fast / End fast (the fast sheet).
// Labels that depend on state (LABELS) are refreshed every time the menu
// opens: first from the cached active fast, then from IndexedDB.
//
// Closes on: choosing an item, a tap outside, Escape (focus returns to the
// FAB), or leaving to a view without the FAB.
import { openNewMeal } from './meal-sheet.js';
import { openFastAction } from './fast-sheet.js';
import { openNewWorkout } from './workout-sheet.js';
import { peekActiveFast, getActiveFast } from './fasts.js';

const VIEWS_WITH_FAB = new Set(['home', 'diary']);

const ACTIONS = {
  'log-meal': openNewMeal,
  'log-workout': openNewWorkout,
  fast: openFastAction,
};

const fastLabel = (active) => (active ? 'End fast' : 'Start fast');

// data-action -> { now(): label from cached state, load(): Promise<label> }
const LABELS = {
  fast: {
    now: () => fastLabel(peekActiveFast()),
    load: () => getActiveFast().then(fastLabel),
  },
};

let els = null;

function isOpen() {
  return els.fab.getAttribute('aria-expanded') === 'true';
}

function enabledItems() {
  return [...els.menu.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')];
}

function allItems() {
  return [...els.menu.querySelectorAll('[role="menuitem"]')];
}

function refreshLabels() {
  for (const [action, label] of Object.entries(LABELS)) {
    const item = els.menu.querySelector(`[data-action="${action}"]`);
    if (!item) continue;
    item.textContent = label.now();
    label.load().then((text) => {
      item.textContent = text;
    }).catch(() => {});
  }
}

function openMenu() {
  refreshLabels();
  els.menu.hidden = false;
  els.fab.setAttribute('aria-expanded', 'true');
  els.fab.setAttribute('aria-label', 'Close quick log menu');
  enabledItems()[0]?.focus();
  document.addEventListener('pointerdown', onOutsidePointer, true);
  document.addEventListener('keydown', onKeydown);
}

function closeMenu({ restoreFocus = false } = {}) {
  if (!isOpen()) return;
  els.menu.hidden = true;
  els.fab.setAttribute('aria-expanded', 'false');
  els.fab.setAttribute('aria-label', 'Quick log');
  document.removeEventListener('pointerdown', onOutsidePointer, true);
  document.removeEventListener('keydown', onKeydown);
  if (restoreFocus) els.fab.focus();
}

function onOutsidePointer(event) {
  if (!els.wrap.contains(event.target)) closeMenu();
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMenu({ restoreFocus: true });
    return;
  }
  // Arrow keys move between all items (disabled ones stay focusable so
  // screen readers announce them).
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const items = allItems();
    const i = items.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(i + step + items.length) % items.length]?.focus();
  }
}

function onMenuClick(event) {
  const item = event.target.closest('[role="menuitem"]');
  if (!item || item.getAttribute('aria-disabled') === 'true') return;
  closeMenu();
  ACTIONS[item.dataset.action]?.();
}

export function initFab() {
  els = {
    wrap: document.getElementById('fab-wrap'),
    fab: document.getElementById('fab'),
    menu: document.getElementById('fab-menu'),
  };
  if (!els.fab) return;

  els.fab.addEventListener('click', () => (isOpen() ? closeMenu() : openMenu()));
  els.menu.addEventListener('click', onMenuClick);

  window.addEventListener('viewchange', (event) => {
    const show = VIEWS_WITH_FAB.has(event.detail?.view);
    if (!show) closeMenu();
    els.wrap.hidden = !show;
  });
}
