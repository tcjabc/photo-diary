// Bottle level control, shared by the water sheet and the meal sheet's
// "Water bottle" drink. mountLevelControl(root, { id, onChange }) renders:
//   - a bottle graphic whose fill follows the level (decorative),
//   - "Level (ml left)": a number field (16px, inputmode numeric, any whole
//     ml from 0 to the capacity) with "of 1,000 ml",
//   - a range slider (10 ml steps) with spoken "600 ml left",
//   - chips Full, ¾, ½, ¼, Empty (aria-pressed when they match),
//   - one line for the change ("−200 ml since last log"), set by the caller.
// Returns { value, capacity, read(), setCapacity(ml), setChange(text), focus() }:
//   value     the level as a number (getter/setter; null while the field is
//             blank or invalid)
//   read()    { value } or { error } for the field as typed
// onChange(value) runs on every edit (typing, slider, chip).
import { LEVEL_STEP, formatMl } from './water.js';

const FRACTIONS = [
  { label: 'Full', fraction: 1 },
  { label: '¾', word: 'three quarters', fraction: 0.75 },
  { label: '½', word: 'half', fraction: 0.5 },
  { label: '¼', word: 'a quarter', fraction: 0.25 },
  { label: 'Empty', fraction: 0 },
];

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

// The bottle graphic: an outline with a fill scaled to `fraction` (also
// used by the Home water widget, with the `bottle-sm` size).
export function bottleGraphic(className = '') {
  const bottle = el('span', `bottle ${className}`.trim(), { 'aria-hidden': 'true' });
  const fill = el('span', 'bottle-fill');
  bottle.append(el('span', 'bottle-neck'), fill);
  return bottle;
}

export function setBottleFill(bottle, fraction) {
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  bottle.querySelector('.bottle-fill').style.transform = `scaleY(${f})`;
  bottle.classList.toggle('is-empty', f === 0);
}

export function mountLevelControl(root, { id, onChange = () => {} }) {
  let capacity = 1000;

  const wrap = el('div', 'level-control');
  const main = el('div', 'level-main');
  const bottle = bottleGraphic();
  const readout = el('div', 'level-readout');
  const label = el('label', 'field-label', { for: `${id}-ml` });
  label.textContent = 'Level (ml left)';
  const row = el('div', 'level-input-row');
  const input = el('input', 'input level-input', {
    type: 'number', id: `${id}-ml`, inputmode: 'numeric', min: '0', step: String(LEVEL_STEP), enterkeyhint: 'done',
  });
  const of = el('span', 'level-of');
  row.append(input, of);
  const change = el('p', 'level-change', { id: `${id}-change` });
  input.setAttribute('aria-describedby', change.id);
  readout.append(label, row, change);
  main.append(bottle, readout);

  const range = el('input', 'level-range', {
    type: 'range', min: '0', step: String(LEVEL_STEP), 'aria-label': 'Level', 'aria-describedby': change.id,
  });
  const chips = el('div', 'chip-row level-chips', { role: 'group', 'aria-label': 'Quick levels' });
  for (const { label: text, word, fraction } of FRACTIONS) {
    const chip = el('button', 'chip-button', { type: 'button', 'data-fraction': String(fraction) });
    chip.textContent = text;
    if (word) chip.setAttribute('aria-label', word);
    chips.append(chip);
  }
  wrap.append(main, range, chips);
  root.replaceChildren(wrap);

  const chipValue = (fraction) => Math.round((capacity * fraction) / LEVEL_STEP) * LEVEL_STEP;

  function read() {
    if (input.validity.badInput) return { error: 'Enter the level as a number of millilitres.' };
    const text = input.value.trim();
    if (text === '') return { error: 'Enter how much is left in the bottle.' };
    const n = Number(text);
    if (!Number.isInteger(n)) return { error: 'Enter whole millilitres.' };
    if (n < 0 || n > capacity) return { error: `Enter a level from 0 to ${formatMl(capacity)}.` };
    return { value: n };
  }

  // Graphic, slider and chips follow the value (not the field while typing).
  function sync(value) {
    const ok = value !== null && value !== undefined;
    setBottleFill(bottle, ok ? value / capacity : 0);
    if (ok) {
      range.value = String(value);
      range.setAttribute('aria-valuetext', `${formatMl(value)} left`);
    }
    for (const chip of chips.children) {
      chip.setAttribute('aria-pressed', String(ok && chipValue(Number(chip.dataset.fraction)) === value));
    }
  }

  function emit() {
    const { value = null } = read();
    sync(value);
    onChange(value);
  }

  input.addEventListener('input', emit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    }
  });
  range.addEventListener('input', () => {
    input.value = range.value;
    emit();
  });
  chips.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-fraction]');
    if (!chip) return;
    input.value = String(chipValue(Number(chip.dataset.fraction)));
    emit();
  });

  const api = {
    get value() {
      return read().value ?? null;
    },
    set value(ml) {
      input.value = ml === null || ml === undefined ? '' : String(ml);
      sync(read().value ?? null);
    },
    // The raw field text (for drafts).
    get text() {
      return input.value;
    },
    set text(value) {
      input.value = value ?? '';
      sync(read().value ?? null);
    },
    get capacity() {
      return capacity;
    },
    read,
    setCapacity(ml) {
      capacity = ml;
      input.max = String(ml);
      range.max = String(ml);
      of.textContent = `of ${formatMl(ml)}`;
      sync(read().value ?? null);
    },
    setChange(text) {
      change.textContent = text;
      change.hidden = !text;
    },
    focus() {
      input.focus();
    },
  };
  api.setCapacity(capacity);
  api.setChange('');
  return api;
}
