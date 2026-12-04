// Registers the service worker. Safe no-op in browsers without support or
// when served over file:// (no valid origin for SW).
//
// updateViaCache: 'none' makes update checks bypass the HTTP cache for
// sw.js AND its importScripts (js/version.js). GitHub Pages sends
// max-age=600, so without it a version bump could go unseen for minutes.
if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}
