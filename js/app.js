// App shell: tab navigation between the four views, plus boot wiring.
// One page, views are <section data-view> toggled by the URL hash
// (#home, #diet, #workouts, #settings) so the back button and Home Screen
// relaunch behave predictably. Unknown or empty hashes show Home; the old
// #diary is replaced by #diet (no extra history entry). No feature logic
// lives here: feature modules export init*() and listen for 'viewchange'.
//
// Scrolling: the document (window) is the only scroller; the tab bar and
// FAB are position: fixed. Changing views starts the new view at the top.
// Tapping the tab of the view already showing scrolls it back to the top
// (smoothly, or instantly with reduced motion).
import { initTheme } from './theme.js';
import { initInstallHint } from './install-hint.js';
import { initMealSheet } from './meal-sheet.js';
import { initFastSheet } from './fast-sheet.js';
import { initWorkoutSheet } from './workout-sheet.js';
import { initWaterSheet } from './water-sheet.js';
import { initWeightSheet } from './weight-sheet.js';
import { initWaterSettings } from './water-settings.js';
import { initDashboard } from './dashboard.js';
import { initDayWatch } from './day-watch.js';
import { showToast } from './toast.js';
import { openDB, DB_VERSION_CHANGE, DB_BLOCKED } from './db.js';
import { initFastCard } from './fast-card.js';
import { initFastSettings } from './fast-settings.js';
import { initWindowFlagSetting } from './window-flags.js';
import { initReview } from './review.js';
import { initDayList } from './day-list.js';
import { initHome } from './home.js';
import { initFab } from './fab.js';
import { initUpdates } from './updates.js';
import { initBackupUi } from './backup-ui.js';
import { initBackupReminder } from './backup-reminder.js';

const VIEWS = ['home', 'diet', 'workouts', 'settings', 'review'];
const DEFAULT_VIEW = 'home';
// Old hashes that now live elsewhere.
const REDIRECTS = { diary: 'diet' };
// Views without a tab of their own, and the tab that stays highlighted
// (the weekly review opens from Home).
const TAB_FOR = { review: 'home' };

let currentView = null;
let previousView = null;

// The view in the hash: '#review/2026-11-30' -> 'review' (the part after
// the slash is the view's own parameter, see routeParam()).
function viewFromHash() {
  const name = location.hash.replace(/^#/, '').split('/')[0];
  if (REDIRECTS[name]) {
    history.replaceState(history.state, '', `#${REDIRECTS[name]}`);
    return REDIRECTS[name];
  }
  return VIEWS.includes(name) ? name : DEFAULT_VIEW;
}

const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');

function scrollToTop({ smooth = false } = {}) {
  const behavior = smooth && !reducedMotion?.matches ? 'smooth' : 'auto';
  window.scrollTo({ top: 0, left: 0, behavior });
}

// The view's parameter from the hash ('2026-11-30' in '#review/2026-11-30'),
// or ''.
function routeParam() {
  return location.hash.replace(/^#/, '').split('/').slice(1).join('/');
}

function showView(name) {
  const changed = name !== currentView;
  if (changed) previousView = currentView;
  currentView = name;
  for (const section of document.querySelectorAll('[data-view]')) {
    section.hidden = section.dataset.view !== name;
  }
  for (const tab of document.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === (TAB_FOR[name] ?? name)) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  const title = document.querySelector(`[data-view="${name}"] h1`);
  document.title = title ? `${title.textContent} · Photo Diary` : 'Photo Diary';
  // A new view starts at the top. Before 'viewchange', so a module can
  // still scroll somewhere else (Settings › Backup from the Home reminder).
  if (changed) scrollToTop();
  // Lifecycle hook for feature modules (render on enter, free memory on
  // leave, FAB visibility). `param` is the hash's part after the view name;
  // `previous` the view shown before (null on first load), so a view
  // without a tab can go "Back" with history.back() or fall back to Home.
  window.dispatchEvent(new CustomEvent('viewchange', {
    detail: { view: name, param: routeParam(), previous: previousView },
  }));
}

// Database upgrades (js/db.js): a newer copy of the app in another window
// closed this page's connection, or an older window is holding up this
// page's upgrade. Both are sticky toasts.
function initDbNotices() {
  let shown = false;
  window.addEventListener(DB_VERSION_CHANGE, () => {
    if (shown) return;
    shown = true;
    showToast('Photo Diary was updated in another window. Reload to continue.', {
      duration: 0,
      action: { label: 'Reload', run: () => location.reload() },
    });
  });
  window.addEventListener(DB_BLOCKED, () => {
    const toast = showToast('Updating… close Photo Diary in other windows or tabs to finish.', { duration: 0 });
    openDB().then(() => toast.dismiss(), () => {});
  });
}

function initTabBar() {
  const tabbar = document.querySelector('.tabbar');
  tabbar?.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-tab]');
    if (!tab || tab.dataset.tab !== currentView) return; // other tabs: the hash link navigates
    event.preventDefault();
    scrollToTop({ smooth: true });
  });
}

initDbNotices();
initTheme();
initInstallHint();
initMealSheet();
initFastSheet();
initWorkoutSheet();
initWaterSheet();
initWeightSheet();
initDayWatch();
// Feature modules before the first showView, so they hear the first
// 'viewchange'.
initDayList({
  view: 'diet',
  types: ['meal', 'fast', 'water', 'weight'],
  listId: 'diet-list',
  loadMoreId: 'diet-load-more',
  emptyText: 'Nothing logged yet. Tap + to log a meal, water or your weight, or start a fast.',
  errorText: "Couldn't load your meals, fasts, water and weight. Try reopening the app.",
  filters: { slot: true, range: true }, // js/diet-filter.js
});
initDayList({
  view: 'workouts',
  types: ['workout'],
  listId: 'workouts-list',
  loadMoreId: 'workouts-load-more',
  emptyText: 'No workouts yet. Tap + to log one.',
  errorText: "Couldn't load your workouts. Try reopening the app.",
  showKind: false, // every row is a workout
});
initHome();
initReview();
initFastCard();
initDashboard();
initFab();
initUpdates();
initBackupUi();
initBackupReminder();
initFastSettings();
initWindowFlagSetting();
initWaterSettings();
initTabBar();

window.addEventListener('hashchange', () => showView(viewFromHash()));
showView(viewFromHash());
