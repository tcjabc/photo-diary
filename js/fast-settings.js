// Settings › Fasting: the default protocol for new fasts
// (settings.protocol + settings.customFastHours). A preset is saved as soon
// as it is picked; custom hours are saved while they are valid (whole
// hours 1-48), otherwise an error shows and nothing is saved. Each fast
// stores its own target, so this never changes past or running fasts.
import { getSettings, setSetting, SETTINGS_CHANGED } from './settings.js';
import { CUSTOM, isValidCustomHours } from './fasts.js';
import { mountProtocolPicker } from './protocol-picker.js';

let picker = null;
let errorEl = null;
let saving = false;

function render() {
  const { protocol, customFastHours } = getSettings();
  picker.value = { protocol, hours: customFastHours };
  errorEl.hidden = true;
}

function save() {
  const { protocol, hours } = picker.value;
  const invalid = protocol === CUSTOM && !isValidCustomHours(hours);
  errorEl.textContent = invalid ? 'Enter whole hours from 1 to 48.' : '';
  errorEl.hidden = !invalid;
  if (invalid) return;
  saving = true;
  try {
    if (protocol === CUSTOM) setSetting('customFastHours', hours);
    setSetting('protocol', protocol);
  } finally {
    saving = false;
  }
}

export function initFastSettings() {
  const container = document.getElementById('setting-protocol');
  if (!container) return;
  errorEl = document.getElementById('setting-protocol-error');
  picker = mountProtocolPicker(container, { idPrefix: 'setting', onChange: save });
  render();

  // Changed elsewhere in the app: show it, unless this picker is the one
  // saving (re-rendering would fight the typing in the hours field).
  window.addEventListener(SETTINGS_CHANGED, (event) => {
    const key = event.detail?.key;
    if (!saving && (key === 'protocol' || key === 'customFastHours')) render();
  });
  window.addEventListener('viewchange', (event) => {
    if (event.detail?.view === 'settings') render();
  });
}
