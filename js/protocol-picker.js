// Fasting protocol picker: segmented 16:8 / 18:6 / 20:4 / Custom, plus a
// whole-hours field (1-48) shown only for Custom. Used by the fast sheet
// (per-fast target) and Settings (the default). Put it inside a <fieldset>
// whose <legend> names it.
//
// mountProtocolPicker(container, { idPrefix, onChange }) returns
//   value    get/set { protocol, hours } (setting does not call onChange)
//   minutes  the target in minutes, or null while custom hours are invalid
import { PROTOCOLS, CUSTOM, CUSTOM_HOURS_MIN, CUSTOM_HOURS_MAX, protocolMinutes } from './fasts.js';

export function mountProtocolPicker(container, { idPrefix, onChange = () => {} } = {}) {
  const segmented = document.createElement('div');
  segmented.className = 'segmented';
  const options = [...PROTOCOLS.map((p) => ({ id: p.id, label: p.id })), { id: CUSTOM, label: 'Custom' }];
  for (const option of options) {
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = `${idPrefix}-protocol`;
    input.value = option.id;
    input.id = `${idPrefix}-protocol-${option.id.replace(':', '-')}`;
    input.className = 'visually-hidden';
    const label = document.createElement('label');
    label.htmlFor = input.id;
    label.textContent = option.label;
    segmented.append(input, label);
  }

  const hoursField = document.createElement('div');
  hoursField.className = 'protocol-hours';
  const hoursId = `${idPrefix}-protocol-hours`;
  const hoursLabel = document.createElement('label');
  hoursLabel.className = 'field-label';
  hoursLabel.htmlFor = hoursId;
  hoursLabel.textContent = `Fasting hours (${CUSTOM_HOURS_MIN}–${CUSTOM_HOURS_MAX})`;
  const hours = document.createElement('input');
  hours.className = 'input input-narrow';
  hours.type = 'number';
  hours.id = hoursId;
  hours.inputMode = 'numeric';
  hours.min = String(CUSTOM_HOURS_MIN);
  hours.max = String(CUSTOM_HOURS_MAX);
  hours.step = '1';
  hoursField.append(hoursLabel, hours);

  container.replaceChildren(segmented, hoursField);

  const selected = () => segmented.querySelector('input:checked')?.value ?? PROTOCOLS[0].id;
  const hoursValue = () => {
    const text = hours.value.trim();
    return /^\d+$/.test(text) ? Number(text) : null;
  };
  const sync = () => {
    hoursField.hidden = selected() !== CUSTOM;
  };

  segmented.addEventListener('change', () => {
    sync();
    if (selected() === CUSTOM && hoursValue() === null) hours.focus();
    onChange();
  });
  hours.addEventListener('input', () => onChange());

  const api = {
    get value() {
      return { protocol: selected(), hours: hoursValue() };
    },
    set value({ protocol, hours: h }) {
      const input = segmented.querySelector(`input[value="${protocol}"]`) || segmented.querySelector('input');
      input.checked = true;
      hours.value = Number.isInteger(h) ? String(h) : '';
      sync();
    },
    get minutes() {
      return protocolMinutes(selected(), hoursValue());
    },
  };
  return api;
}
