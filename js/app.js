// App shell: tab navigation between the four views, plus boot wiring.
// One page, views are <section data-view> toggled by the URL hash
// (#fast, #diary, #workout, #settings) so the back button and Home Screen
// relaunch behave predictably. No feature logic lives here: feature
// modules export init*() and listen for the 'viewchange' event.
import { initTheme } from './theme.js';
import { initInstallHint } from './install-hint.js';
import { initDiary } from './diary.js';
import { createRing } from './ring.js';
import { formatHMS } from './time.js';
import { getSetting } from './settings.js';

const VIEWS = ['fast', 'diary', 'workout', 'settings'];
const DEFAULT_VIEW = 'fast';

function viewFromHash() {
  const name = location.hash.replace(/^#/, '');
  return VIEWS.includes(name) ? name : DEFAULT_VIEW;
}

function showView(name) {
  for (const section of document.querySelectorAll('[data-view]')) {
    section.hidden = section.dataset.view !== name;
  }
  for (const tab of document.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === name) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  const title = document.querySelector(`[data-view="${name}"] h1`);
  document.title = title ? `${title.textContent} · Photo Diary` : 'Photo Diary';
  // Lifecycle hook for feature modules (e.g. diary.js frees memory on leave).
  window.dispatchEvent(new CustomEvent('viewchange', { detail: { view: name } }));
}

// Static placeholder ring so the Fast view shows its layout. No timer yet.
function mountFastPlaceholder() {
  const host = document.getElementById('fast-ring');
  if (!host) return;
  host.replaceWith(createRing({
    label: 'Not fasting',
    value: formatHMS(0),
    ariaLabel: 'Fast progress',
  }));
}

function renderSettingsPlaceholder() {
  const protocolEl = document.getElementById('setting-protocol');
  if (protocolEl) protocolEl.textContent = getSetting('protocol');
}

initTheme();
initInstallHint();
initDiary(); // before the first showView, so it hears the first 'viewchange'
mountFastPlaceholder();
renderSettingsPlaceholder();

window.addEventListener('hashchange', () => showView(viewFromHash()));
showView(viewFromHash());
