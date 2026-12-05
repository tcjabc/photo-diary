// Toasts: short messages with an optional action ("Added 250 ml · Undo").
//
// One live region (<div class="toast-region" role="status">, created on
// first use) fixed above the FAB and the tab bar, inside the safe areas.
// Toasts stack upwards: the newest sits nearest the FAB, and at most
// MAX_TOASTS show (the oldest goes first).
//
// showToast(message, { action: { label, run }, duration })
//   duration in ms (default 5000); 0 = stays until dismissed or its action
//   is used. The countdown pauses while the toast has focus or a pointer
//   over it, so the action can't vanish under a finger.
// Returns { dismiss() }.
//
// showUndoToast(message, { undo, undoneMessage }) is the shared "Added
// 250 ml · Undo" pattern (water quick-add, new weigh-ins): Undo runs
// undo() (a Promise) and then shows undoneMessage briefly.

const MAX_TOASTS = 3;
const DEFAULT_DURATION = 5000;

let region = null;

function ensureRegion() {
  if (region) return region;
  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  document.body.append(region);
  return region;
}

export function showToast(message, { action = null, duration = DEFAULT_DURATION } = {}) {
  const root = ensureRegion();

  const toast = document.createElement('div');
  toast.className = 'toast';
  const text = document.createElement('p');
  text.className = 'toast-text';
  text.textContent = message;
  toast.append(text);

  let timer = null;
  let remaining = duration;
  let startedAt = 0;
  let gone = false;

  function dismiss() {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    toast.remove();
  }

  function start() {
    if (!duration || gone) return;
    clearTimeout(timer);
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
  }

  function pause() {
    if (!duration || !timer) return;
    clearTimeout(timer);
    timer = null;
    remaining = Math.max(1000, remaining - (Date.now() - startedAt));
  }

  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      dismiss();
      action.run();
    });
    toast.append(btn);
  }

  toast.addEventListener('pointerenter', pause);
  toast.addEventListener('pointerleave', start);
  toast.addEventListener('focusin', pause);
  toast.addEventListener('focusout', start);

  root.append(toast);
  while (root.children.length > MAX_TOASTS) root.firstElementChild.remove();
  start();
  return { dismiss };
}

export function showUndoToast(message, { undo, undoneMessage }) {
  return showToast(message, {
    action: {
      label: 'Undo',
      run: () => Promise.resolve()
        .then(undo)
        .then(() => showToast(undoneMessage, { duration: 3000 }))
        .catch((err) => console.warn('Undo failed:', err)),
    },
  });
}
