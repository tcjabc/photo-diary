// Lazy thumbnail loader for the Diet and Workouts lists (js/day-list.js).
//
// Memory rule (iPhone): a blob URL is created only when an <img> scrolls
// near the viewport, and every URL a loader created is revoked by reset().
// Views call reset() before re-rendering and when they are left.

const DEFAULT_ROOT_MARGIN = '300px 0px';

export function createThumbLoader({ rootMargin = DEFAULT_ROOT_MARGIN } = {}) {
  const urls = new Set();          // blob URLs this loader created
  const pending = new WeakMap();   // <img> -> Blob, until it gets a URL
  let observer = null;

  function attach(img) {
    const blob = pending.get(img);
    if (!blob || img.getAttribute('src')) return;
    const url = URL.createObjectURL(blob);
    urls.add(url);
    img.src = url;
    pending.delete(img);
  }

  function ensureObserver() {
    if (observer || typeof IntersectionObserver !== 'function') return;
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        attach(entry.target);
        observer.unobserve(entry.target);
      }
    }, { rootMargin });
  }

  return {
    // Shows `blob` in `img` once the image is near the viewport.
    observe(img, blob) {
      if (!blob) return;
      pending.set(img, blob);
      ensureObserver();
      if (observer) observer.observe(img);
      else attach(img); // no IntersectionObserver: load immediately
    },

    // Stops observing and revokes every URL this loader created.
    reset() {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    },

    get liveCount() {
      return urls.size;
    },
  };
}
