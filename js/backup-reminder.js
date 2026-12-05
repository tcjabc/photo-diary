// Home "Back up your diary" reminder. In-app only (no notifications): shown
// on Home when there is at least one entry and the last backup is missing
// or older than 7 days. × snoozes it for 24 hours
// (settings.backupBannerSnoozedUntil). "Back up" opens Settings at the
// backup section.
import { getSetting, setSetting } from './settings.js';
import { MEALS_CHANGED } from './meals.js';
import { FASTS_CHANGED } from './fasts.js';
import { WORKOUTS_CHANGED } from './workouts.js';
import { WATER_CHANGED } from './water.js';
import { WEIGHT_CHANGED } from './weight.js';
import { countEntries, BACKUP_SAVED } from './backup.js';
import { revealBackupSection } from './backup-ui.js';
import { formatRelative } from './time.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const REMIND_AFTER_MS = 7 * DAY_MS;
export const SNOOZE_MS = DAY_MS;

// Pure rule, so it can be checked with any "now".
export function reminderDue({ entryCount, lastBackupAt, snoozedUntil, now = Date.now() }) {
  if (entryCount < 1) return false;
  if (Number.isFinite(snoozedUntil) && now < snoozedUntil) return false;
  return !Number.isFinite(lastBackupAt) || now - lastBackupAt > REMIND_AFTER_MS;
}

let els = null;
let onHome = false;
let token = 0;

async function update() {
  const mine = ++token;
  if (!onHome) return;
  let entryCount = 0;
  try {
    entryCount = await countEntries();
  } catch (err) {
    console.warn('Could not count entries:', err);
  }
  if (mine !== token || !onHome) return;
  const lastBackupAt = getSetting('lastBackupAt');
  const due = reminderDue({
    entryCount,
    lastBackupAt,
    snoozedUntil: getSetting('backupBannerSnoozedUntil'),
  });
  els.detail.textContent = Number.isFinite(lastBackupAt)
    ? `Last backup ${formatRelative(lastBackupAt)}.`
    : 'Save a copy to Files or iCloud Drive in case this device loses its data.';
  els.root.hidden = !due;
}

export function initBackupReminder() {
  const root = document.getElementById('backup-reminder');
  if (!root) return;
  els = {
    root,
    detail: document.getElementById('backup-reminder-detail'),
    go: document.getElementById('backup-reminder-go'),
    dismiss: root.querySelector('[data-dismiss]'),
  };

  els.go.addEventListener('click', revealBackupSection); // the link then goes to #settings
  els.dismiss.addEventListener('click', () => {
    setSetting('backupBannerSnoozedUntil', Date.now() + SNOOZE_MS);
    root.hidden = true;
  });

  window.addEventListener(MEALS_CHANGED, update);
  window.addEventListener(FASTS_CHANGED, update);
  window.addEventListener(WORKOUTS_CHANGED, update);
  window.addEventListener(WATER_CHANGED, update);
  window.addEventListener(WEIGHT_CHANGED, update);
  window.addEventListener(BACKUP_SAVED, update);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') update();
  });
  window.addEventListener('viewchange', (event) => {
    onHome = event.detail?.view === 'home';
    if (onHome) update();
  });
}
