// Floating "+" button with a quick-log menu (Home and Diary; hidden on
// Settings). Menu items: Log meal (opens the shared meal sheet), Log
// workout and Start fast (disabled, "Soon").
//
// Closes on: choosing an item, a tap outside, Escape (focus returns to the
// FAB), or leaving to a view without the FAB.
import { openNewMeal } from './meal-sheet.js';

const VIEWS_WITH_FAB = new Set(['home', 'diary']);

const ACTIONS = {
  'log-meal': openNewMeal,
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

function openMenu() {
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
