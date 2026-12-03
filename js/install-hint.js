// "Add to Home Screen" hint. Safari can evict data of sites used in a
// normal browser tab, so the app should run installed. iOS has no install
// prompt event: we can only explain the Share > Add to Home Screen steps.
import { getSetting, setSetting } from './settings.js';

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

export function initInstallHint() {
  const hint = document.getElementById('install-hint');
  if (!hint) return;

  if (isStandalone() || getSetting('installHintDismissed')) {
    hint.hidden = true;
    return;
  }

  hint.hidden = false;
  hint.querySelector('[data-dismiss]').addEventListener('click', () => {
    hint.hidden = true;
    setSetting('installHintDismissed', true);
  });
}
