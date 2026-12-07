// Service worker: cache-first app shell, no runtime caching.
//
// The cache name comes from APP_VERSION in js/version.js. BUMP js/version.js
// whenever any file in APP_SHELL changes (or is added/removed). The browser
// byte-compares imported scripts during its update check, so changing
// version.js alone installs a new worker with a fresh cache.
//
// Updates: a new worker installs and then WAITS (no automatic skipWaiting).
// Settings shows "Update ready, tap to reload", which posts SKIP_WAITING;
// the page reloads once on controllerchange. A waiting worker also takes
// over by itself once every window of the app is closed.
importScripts('./js/version.js');

const CACHE_PREFIX = 'photo-diary-';
const CACHE_NAME = `${CACHE_PREFIX}${self.APP_VERSION}`;

// Every file the app needs to run offline. Paths are relative to this file,
// so the app works at any base path (e.g. /photo-diary/ on GitHub Pages).
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/tokens.css',
  './css/app.css',
  './js/version.js',
  './js/workout-sheet.js',
  './js/workouts.js',
  './js/app.js',
  './js/backup.js',
  './js/backup-reminder.js',
  './js/backup-ui.js',
  './js/csv-export.js',
  './js/dashboard.js',
  './js/day-list.js',
  './js/diet-filter.js',
  './js/day-watch.js',
  './js/db.js',
  './js/entries.js',
  './js/entry-text.js',
  './js/fab.js',
  './js/fast-card.js',
  './js/fast-settings.js',
  './js/fast-sheet.js',
  './js/fasts.js',
  './js/feelings.js',
  './js/home.js',
  './js/image.js',
  './js/install-hint.js',
  './js/meal-sheet.js',
  './js/meals.js',
  './js/protocol-picker.js',
  './js/rating.js',
  './js/restore.js',
  './js/ring.js',
  './js/settings.js',
  './js/sheet.js',
  './js/sw-register.js',
  './js/theme.js',
  './js/thumbs.js',
  './js/time.js',
  './js/toast.js',
  './js/updates.js',
  './js/water.js',
  './js/water-settings.js',
  './js/water-sheet.js',
  './js/water-levels.js',
  './js/level-control.js',
  './js/window-flags.js',
  './js/rules.js',
  './js/review-metrics.js',
  './js/review.js',
  './js/weight.js',
  './js/weight-sheet.js',
  './js/vendor/fflate.js',
  './icons/apple-touch-icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // cache: 'reload' skips the HTTP cache so a new version never captures
    // stale copies (GitHub Pages sends max-age=600).
    await cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// "Update ready, tap to reload" in Settings.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Single-page app: every navigation gets the cached shell (query strings
    // and hashes ignored), falling back to the network if it isn't cached.
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      return shell || fetch(request);
    }

    // Shell assets from cache; anything else straight from the network and
    // NOT stored, so the cache never grows beyond APP_SHELL.
    const cached = await cache.match(request, { ignoreSearch: true });
    return cached || fetch(request);
  })());
});
