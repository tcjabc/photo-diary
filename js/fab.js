// Floating "+" button with a quick-log menu (Home, Diet and Workouts;
// hidden on Settings). The same menu everywhere, rendered from MENU_ITEMS:
// Log meal (the meal sheet), Log water (the water sheet), Log weight (the
// weight sheet), Log workout (the workout sheet) and Start fast / End fast
// (the fast sheet).
//
// Adding an item is one more object in MENU_ITEMS:
//   action    - unique id (data-action)
//   label     - the text
//   run       - called when chosen (omit with soon: true)
//   liveLabel - optional { now(): label from cached state,
//                          load(): Promise<label> }, refreshed every time
//               the menu opens
//   soon      - shown disabled with a "Soon" badge (not built yet)
//
// Closes on: choosing an item, a tap outside, Escape (focus returns to the
// FAB), or leaving to a view without the FAB.
import { openNewMeal } from './meal-sheet.js';
import { openFastAction } from './fast-sheet.js';
import { openNewWorkout } from './workout-sheet.js';
import { openNewWater } from './water-sheet.js';
import { openNewWeight } from './weight-sheet.js';
import { peekActiveFast, getActiveFast } from './fasts.js';

const VIEWS_WITH_FAB = new Set(['home', 'diet', 'workouts']);

const fastLabel = (active) => (active ? 'End fast' : 'Start fast');

const MENU_ITEMS = [
  { action: 'log-meal', label: 'Log meal', run: openNewMeal },
  { action: 'log-water', label: 'Log water', run: openNewWater },
  { action: 'log-weight', label: 'Log weight', run: openNewWeight },
  { action: 'log-workout', label: 'Log workout', run: openNewWorkout },
  {
    action: 'fast',
    label: 'Start fast',
    run: openFastAction,
    liveLabel: {
      now: () => fastLabel(peekActiveFast()),
      load: () => getActiveFast().then(fastLabel),
    },
  },
];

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

function renderMenu() {
  els.menu.replaceChildren(...MENU_ITEMS.map((def) => {
    const li = document.createElement('li');
    li.setAttribute('role', 'none');
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'fab-menu-item';
    item.setAttribute('role', 'menuitem');
    item.dataset.action = def.action;
    const label = document.createElement('span');
    label.className = 'fab-menu-label';
    label.textContent = def.label;
    item.append(label);
    if (def.soon) {
      item.setAttribute('aria-disabled', 'true');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = 'Soon';
      item.append(badge);
    }
    li.append(item);
    return li;
  }));
}

function refreshLabels() {
  for (const def of MENU_ITEMS) {
    if (!def.liveLabel) continue;
    const label = els.menu.querySelector(`[data-action="${def.action}"] .fab-menu-label`);
    if (!label) continue;
    label.textContent = def.liveLabel.now();
    def.liveLabel.load().then((text) => {
      label.textContent = text;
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
  MENU_ITEMS.find((def) => def.action === item.dataset.action)?.run?.();
}

export function initFab() {
  els = {
    wrap: document.getElementById('fab-wrap'),
    fab: document.getElementById('fab'),
    menu: document.getElementById('fab-menu'),
  };
  if (!els.fab) return;

  renderMenu();
  els.fab.addEventListener('click', () => (isOpen() ? closeMenu() : openMenu()));
  els.menu.addEventListener('click', onMenuClick);

  window.addEventListener('viewchange', (event) => {
    const show = VIEWS_WITH_FAB.has(event.detail?.view);
    if (!show) closeMenu();
    els.wrap.hidden = !show;
  });
}
