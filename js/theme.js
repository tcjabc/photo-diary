// Light/dark theme. The inline script in index.html <head> sets
// data-theme before first paint (stored choice, else the system setting);
// this module keeps <meta name="theme-color"> in step with the --bg token
// and wires any [data-theme-toggle] button.
import { getSetting, setSetting } from './settings.js';

const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function currentTheme() {
  return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function syncThemeColor() {
  // Read the resolved token so no colour is duplicated in JS.
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  if (bg) meta.setAttribute('content', bg);
}

function syncToggles(theme) {
  for (const btn of document.querySelectorAll('[data-theme-toggle]')) {
    const label = theme === 'light' ? 'Light' : 'Dark';
    const valueEl = btn.querySelector('[data-theme-value]');
    if (valueEl) valueEl.textContent = label;
    btn.setAttribute('aria-label', `Theme: ${label}. Switch to ${theme === 'light' ? 'dark' : 'light'}`);
  }
}

export function applyTheme(theme) {
  root.setAttribute('data-theme', theme);
  syncThemeColor();
  syncToggles(theme);
}

export function toggleTheme() {
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  setSetting('theme', next);
  applyTheme(next);
}

export function initTheme() {
  applyTheme(currentTheme());

  for (const btn of document.querySelectorAll('[data-theme-toggle]')) {
    btn.addEventListener('click', toggleTheme);
  }

  // Follow the system only while the user hasn't picked a theme.
  systemDark.addEventListener('change', (e) => {
    if (getSetting('theme') == null) applyTheme(e.matches ? 'dark' : 'light');
  });
}
