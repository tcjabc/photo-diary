// Shared bottom-sheet plumbing for the modal <dialog class="sheet"> forms
// (meal sheet, fast sheet). Each sheet module keeps its own fields and
// state; this module only does what every sheet needs:
//
//   createSheet(dialog, { onClosed })  open/close, backdrop tap,
//       [data-sheet-close] buttons, Escape. onClosed runs once per open,
//       on every way of closing (Save, Delete, Cancel, Escape, backdrop).
//   createDraftStore(key)  sessionStorage mirror of an open sheet, so the
//       sheet can be reopened if iOS reloads the app (e.g. camera open).
//   reopenDraft(drafts, { load, open })  on boot: reopens a draft left by
//       an iOS reload (edit drafts only while their record still exists).
//   timeFromInput(value, originalMs)  datetime-local value -> epoch ms,
//       keeping the exact original timestamp while the minute shown is
//       unchanged (an emptied iOS field falls back to it too).
import { toDateTimeLocal, fromDateTimeLocal } from './time.js';

export function createSheet(dialog, { onClosed = () => {} } = {}) {
  let closedHandled = true;

  // Idempotent: close() calls it right away and the 'close' event calls
  // it again; a late 'close' event after a quick reopen is ignored.
  function handleClosed() {
    if (dialog.open || closedHandled) return;
    closedHandled = true;
    onClosed();
  }

  function open() {
    closedHandled = false;
    if (!dialog.open) dialog.showModal();
  }

  // Cleans up right away instead of waiting for the async 'close' event,
  // so the draft is gone before anything else runs.
  function close() {
    if (dialog.open) dialog.close();
    handleClosed();
  }

  for (const btn of dialog.querySelectorAll('[data-sheet-close]')) {
    btn.addEventListener('click', close);
  }
  // Backdrop tap: the form fills the dialog, so only the backdrop area
  // reports the <dialog> itself as the target.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  // Escape fires 'cancel' and then closes; 'close' does the cleanup.
  dialog.addEventListener('close', handleClosed);

  return {
    open,
    close,
    get isOpen() {
      return dialog.open;
    },
  };
}

// Best-effort JSON draft in sessionStorage (cleared when the tab closes).
export function createDraftStore(key) {
  return {
    read() {
      try {
        const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
        return draft && typeof draft === 'object' ? draft : null;
      } catch {
        return null;
      }
    },
    write(draft) {
      try {
        sessionStorage.setItem(key, JSON.stringify(draft));
      } catch {
        // Draft is best effort.
      }
    },
    clear() {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

// Reopens a sheet from its draft after an iOS reload. `load(id)` reads the
// record being edited; a draft for a record that is gone is dropped.
// `open({ mode, record, draft })` is the sheet's own open function.
export async function reopenDraft(drafts, { load, open }) {
  const draft = drafts.read();
  if (!draft) return;
  if (draft.mode === 'edit') {
    const record = draft.id ? await Promise.resolve(load(draft.id)).catch(() => null) : null;
    if (!record) {
      drafts.clear();
      return;
    }
    open({ mode: 'edit', record, draft });
  } else {
    open({ mode: 'new', draft });
  }
}

// The timestamp a datetime-local field stands for. While it still shows
// the minute of `originalMs`, the exact original (seconds and ms) is kept;
// an emptied or invalid field also falls back to it.
export function timeFromInput(value, originalMs) {
  if (value === toDateTimeLocal(originalMs)) return originalMs;
  return fromDateTimeLocal(value) ?? originalMs;
}
