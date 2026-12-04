// Settings > About: shows APP_VERSION and the service-worker update status.
//
// States: "Up to date" | "Checking…" | "Update ready, tap to reload" |
// "Couldn't check for updates" | "Updates unavailable".
// A new worker waits (sw.js has no automatic skipWaiting). Tapping
// "Update ready" posts SKIP_WAITING to it, and the page reloads exactly
// once when it takes control. Reloads only happen after that tap, so the
// first install's clients.claim() never triggers one (no reload loops).

let els = null;
let reloadRequested = false;
let reloading = false;

function setStatus(text) {
  els.status.replaceChildren(document.createTextNode(text));
}

function setReady(registration) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'link-button';
  btn.textContent = 'Update ready, tap to reload';
  btn.addEventListener('click', () => applyUpdate(registration));
  els.status.replaceChildren(btn);
}

function reflect(registration) {
  if (registration?.waiting && navigator.serviceWorker.controller) setReady(registration);
  else setStatus('Up to date');
}

function applyUpdate(registration) {
  const waiting = registration.waiting;
  if (!waiting) {
    reflect(registration);
    return;
  }
  reloadRequested = true;
  setStatus('Updating…');
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

// Resolves once a worker that is installing has finished (installed or
// failed), so the status reflects the outcome of an update check.
function settleInstalling(registration) {
  const worker = registration.installing;
  if (!worker) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', done);
        resolve();
      }
    };
    worker.addEventListener('statechange', done);
    done();
  });
}

function watch(registration) {
  registration.addEventListener('updatefound', async () => {
    await settleInstalling(registration);
    reflect(registration);
  });
}

async function checkForUpdates() {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    setStatus('Updates unavailable');
    return;
  }
  els.check.disabled = true;
  setStatus('Checking…');
  try {
    await registration.update();
    await settleInstalling(registration);
    reflect(registration);
  } catch (err) {
    console.warn('Update check failed:', err);
    setStatus(navigator.onLine === false ? "Couldn't check: offline" : "Couldn't check for updates");
  } finally {
    els.check.disabled = false;
  }
}

export function initUpdates() {
  els = {
    version: document.getElementById('app-version'),
    status: document.getElementById('update-status'),
    check: document.getElementById('update-check'),
  };
  if (!els.version) return;

  els.version.textContent = self.APP_VERSION ? `Version ${self.APP_VERSION}` : 'Version unknown';

  if (!('serviceWorker' in navigator)) {
    setStatus('Updates unavailable');
    els.check.disabled = true;
    return;
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloadRequested || reloading) return;
    reloading = true;
    location.reload();
  });

  els.check.addEventListener('click', checkForUpdates);

  setStatus('Up to date');
  navigator.serviceWorker.getRegistration().then((registration) => {
    if (!registration) return;
    watch(registration);
    reflect(registration);
  });
}
