// App shell: tab navigation between the three views, plus boot wiring.
// One page, views are <section data-view> toggled by the URL hash
// (#home, #diary, #settings) so the back button and Home Screen relaunch
// behave predictably. Unknown or empty hashes show Home. No feature logic
// lives here: feature modules export init*() and listen for 'viewchange'.
import { initTheme } from './theme.js';
import { initInstallHint } from './install-hint.js';
import { initMealSheet } from './meal-sheet.js';
import { initDiary } from './diary.js';
import { initHome } from './home.js';
import { initFab } from './fab.js';
import { initUpdates } from './updates.js';
import { initBackupUi } from './backup-ui.js';
import { initBackupReminder } from './backup-reminder.js';
import { getSetting } from './settings.js';

const VIEWS = ['home', 'diary', 'settings'];
const DEFAULT_VIEW = 'home';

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
  // Lifecycle hook for feature modules (render on enter, free memory on
  // leave, FAB visibility).
  window.dispatchEvent(new CustomEvent('viewchange', { detail: { view: name } }));
}

function renderSettingsPlaceholder() {
  const protocolEl = document.getElementById('setting-protocol');
  if (protocolEl) protocolEl.textContent = getSetting('protocol');
}

initTheme();
initInstallHint();
initMealSheet();
// Feature modules before the first showView, so they hear the first
// 'viewchange'.
initDiary();
initHome();
initFab();
initUpdates();
initBackupUi();
initBackupReminder();
renderSettingsPlaceholder();

window.addEventListener('hashchange', () => showView(viewFromHash()));
showView(viewFromHash());
