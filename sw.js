// Service worker: cache-first app shell, no runtime caching.
//
// BUMP VERSION whenever any file in APP_SHELL changes (or is added/removed).
// The new worker installs a fresh cache, activates, and deletes old ones.
// Without a bump, installed copies keep serving the old files.
const VERSION = 'v2';
const CACHE_PREFIX = 'photo-diary-';
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;

// Every file the app needs to run offline. Paths are relative to this file,
// so the app works at any base path (e.g. /photo-diary/ on GitHub Pages).
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/tokens.css',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/diary.js',
  './js/image.js',
  './js/install-hint.js',
  './js/meals.js',
  './js/ring.js',
  './js/settings.js',
  './js/sw-register.js',
  './js/theme.js',
  './js/time.js',
  './icons/apple-touch-icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // cache: 'reload' skips the HTTP cache so a new VERSION never captures
    // stale copies (GitHub Pages sends max-age=600).
    await cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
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
