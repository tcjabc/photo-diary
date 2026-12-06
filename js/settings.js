// Small settings store in localStorage (settings only; app data lives in
// IndexedDB, see db.js). All keys live in one JSON object so a backup can
// export/import them in one go.
//
// The inline theme script in index.html <head> reads SETTINGS_KEY directly
// (before modules load) to avoid a flash; keep its key name in sync.

export const SETTINGS_KEY = 'photo-diary.settings';

// Fired on window after setSetting() stored a value (detail { key }), so
// anything showing a setting (Settings, the Home fast card) can refresh.
export const SETTINGS_CHANGED = 'settings-changed';

export const DEFAULTS = Object.freeze({
  theme: null,              // 'light' | 'dark' | null (follow the system)
  protocol: '16:8',         // default for the next fast: '16:8' | '18:6' | '20:4' | 'custom'
  customFastHours: 24,      // whole hours 1-48, used when protocol is 'custom'
  waterBottles: Object.freeze([ // quick amounts in the water sheet's "Add ml" form: 1-8 of { name (may be ''), ml 50-5000 }
    Object.freeze({ name: 'Glass', ml: 250 }),
    Object.freeze({ name: 'Bottle', ml: 500 }),
  ]),
  waterGoalMl: 2000,        // daily water goal in ml; 0 = no goal
  dailyBottle: Object.freeze({ name: 'Daily bottle', capacityMl: 1000 }), // the bottle whose level is logged (100-5000 ml)
  lastBackupAt: null,       // ms timestamp of the last successful backup
                            // (share resolved, or fallback download tapped)
  backupBannerSnoozedUntil: null, // ms; Home backup reminder hidden until then
  reviewNudgeSeenWeek: null, // 'YYYY-MM-DD' Monday of the week whose review was shown as
                             // "last week" (ends the Home nudge; js/review.js). UI state, not in backups
  installHintDismissed: false,
  showWindowFlags: true,    // mark meals logged during a fast / after the eating window (js/window-flags.js)
});

function readAll() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(obj) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(obj));
    return true;
  } catch (err) {
    // Private mode or quota: settings are non-critical, keep running.
    console.warn('Could not save settings:', err);
    return false;
  }
}

export function getSettings() {
  return { ...DEFAULTS, ...readAll() };
}

export function getSetting(key) {
  return getSettings()[key];
}

export function setSetting(key, value) {
  if (!(key in DEFAULTS)) throw new Error(`Unknown setting: ${key}`);
  const next = { ...readAll(), [key]: value };
  const ok = writeAll(next);
  if (ok) window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED, { detail: { key } }));
  return ok;
}

// Replaces stored settings with a known-keys subset of `obj` (for restore).
export function replaceSettings(obj) {
  const next = {};
  for (const key of Object.keys(DEFAULTS)) {
    if (obj && key in obj) next[key] = obj[key];
  }
  return writeAll(next);
}
