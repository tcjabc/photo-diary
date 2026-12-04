// Small settings store in localStorage (settings only; app data lives in
// IndexedDB, see db.js). All keys live in one JSON object so a backup can
// export/import them in one go.
//
// The inline theme script in index.html <head> reads SETTINGS_KEY directly
// (before modules load) to avoid a flash; keep its key name in sync.

export const SETTINGS_KEY = 'photo-diary.settings';

export const DEFAULTS = Object.freeze({
  theme: null,              // 'light' | 'dark' | null (follow the system)
  protocol: '16:8',         // '16:8' | '18:6' | '20:4' | 'custom'
  lastBackupAt: null,       // ms timestamp of the last successful backup
                            // (share resolved, or fallback download tapped)
  backupBannerSnoozedUntil: null, // ms; Home backup reminder hidden until then
  installHintDismissed: false,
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
  return writeAll(next);
}

// Replaces stored settings with a known-keys subset of `obj` (for restore).
export function replaceSettings(obj) {
  const next = {};
  for (const key of Object.keys(DEFAULTS)) {
    if (obj && key in obj) next[key] = obj[key];
  }
  return writeAll(next);
}
