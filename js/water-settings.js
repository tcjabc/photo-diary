// Settings › Water: the daily bottle (settings.dailyBottle: { name,
// capacityMl 100-5000 }, whose level is logged), the daily goal
// (settings.waterGoalMl, 0 = no goal) and the quick amounts for the water
// sheet's "Add ml" form (settings.waterBottles: 1-8 of { name, ml }).
//
// Values are saved as soon as they are valid; while something is invalid
// an error shows and nothing is saved (the last valid value stays in use).
// Bottle rows: an optional name, the size in ml (50-5000) and Remove
// (disabled on the last row); "Add amount" is disabled at 8. The daily
// bottle's name is optional (blank shows "Daily bottle").
import { setSetting, SETTINGS_CHANGED } from './settings.js';
import {
  getBottles, getWaterGoal, isValidGoal, isValidBottle, getDailyBottle, isValidDailyBottle,
  BOTTLES_MAX, BOTTLE_ML_MIN, BOTTLE_ML_MAX, BOTTLE_NAME_MAX, GOAL_MAX, CAPACITY_MIN, CAPACITY_MAX,
} from './water.js';
import { DEFAULTS } from './settings.js';

const NEW_BOTTLE = { name: '', ml: 330 };

let els = null;
let saving = false;

// --- Daily bottle -------------------------------------------------------------------

function renderDailyBottle() {
  const bottle = getDailyBottle();
  els.dailyName.value = bottle.name === DEFAULTS.dailyBottle.name ? '' : bottle.name;
  els.dailyMl.value = String(bottle.capacityMl);
  els.dailyError.hidden = true;
  els.dailyMl.removeAttribute('aria-invalid');
}

function saveDailyBottle() {
  const text = els.dailyMl.value.trim();
  const bottle = { name: els.dailyName.value.trim(), capacityMl: /^\d+$/.test(text) ? Number(text) : NaN };
  const ok = isValidDailyBottle(bottle);
  els.dailyError.textContent = ok ? '' : `Enter a bottle size from ${CAPACITY_MIN} to ${CAPACITY_MAX} ml.`;
  els.dailyError.hidden = ok;
  if (ok) els.dailyMl.removeAttribute('aria-invalid');
  else els.dailyMl.setAttribute('aria-invalid', 'true');
  if (ok) withSaving(() => setSetting('dailyBottle', bottle));
}

// --- Goal ---------------------------------------------------------------------------

function renderGoal() {
  els.goal.value = String(getWaterGoal());
  els.goalError.hidden = true;
  els.goal.removeAttribute('aria-invalid');
}

function saveGoal() {
  const text = els.goal.value.trim();
  const n = /^\d+$/.test(text) ? Number(text) : NaN;
  const ok = isValidGoal(n);
  els.goalError.textContent = ok ? '' : `Enter whole millilitres from 0 to ${GOAL_MAX}.`;
  els.goalError.hidden = ok;
  if (ok) els.goal.removeAttribute('aria-invalid');
  else els.goal.setAttribute('aria-invalid', 'true');
  if (ok) withSaving(() => setSetting('waterGoalMl', n));
}

// --- Bottles ------------------------------------------------------------------------

function bottleRow(bottle, index) {
  const li = document.createElement('li');
  li.className = 'bottle-row';

  const name = document.createElement('input');
  name.className = 'input bottle-name';
  name.type = 'text';
  name.maxLength = BOTTLE_NAME_MAX;
  name.placeholder = 'Name (optional)';
  name.autocomplete = 'off';
  name.autocapitalize = 'sentences';
  name.enterKeyHint = 'done';
  name.value = bottle.name;
  name.setAttribute('aria-label', `Amount ${index + 1} name`);

  const ml = document.createElement('input');
  ml.className = 'input bottle-ml';
  ml.type = 'number';
  ml.inputMode = 'numeric';
  ml.min = String(BOTTLE_ML_MIN);
  ml.max = String(BOTTLE_ML_MAX);
  ml.step = '1';
  ml.value = bottle.raw ?? String(bottle.ml); // raw: the text as typed
  ml.setAttribute('aria-label', `Amount ${index + 1} in ml`);

  const unit = document.createElement('span');
  unit.className = 'bottle-unit';
  unit.textContent = 'ml';
  unit.setAttribute('aria-hidden', 'true');

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'icon-button';
  removeBtn.dataset.remove = String(index);
  removeBtn.textContent = '×';
  removeBtn.setAttribute('aria-label', `Remove ${bottle.name || `amount ${index + 1}`}`);

  li.append(name, ml, unit, removeBtn);
  return li;
}

function renderBottles(list = getBottles()) {
  els.bottles.replaceChildren(...list.map(bottleRow));
  const single = list.length <= 1;
  for (const btn of els.bottles.querySelectorAll('[data-remove]')) btn.disabled = single;
  els.add.disabled = list.length >= BOTTLES_MAX;
  els.add.textContent = list.length >= BOTTLES_MAX ? `Add amount (max ${BOTTLES_MAX})` : 'Add amount';
  els.bottlesError.hidden = true;
}

// The rows as typed: { list, invalidRows }.
function readRows() {
  const list = [];
  const invalidRows = [];
  [...els.bottles.children].forEach((li, i) => {
    const name = li.querySelector('.bottle-name');
    const ml = li.querySelector('.bottle-ml');
    const text = ml.value.trim();
    const bottle = { name: name.value.trim(), ml: /^\d+$/.test(text) ? Number(text) : NaN, raw: ml.value };
    const ok = isValidBottle(bottle);
    if (ok) ml.removeAttribute('aria-invalid');
    else ml.setAttribute('aria-invalid', 'true');
    if (!ok) invalidRows.push(i + 1);
    list.push(bottle);
  });
  return { list, invalidRows };
}

function saveBottles() {
  const { list, invalidRows } = readRows();
  const ok = invalidRows.length === 0;
  els.bottlesError.textContent = ok
    ? ''
    : `Amount ${invalidRows.join(', ')}: enter a size from ${BOTTLE_ML_MIN} to ${BOTTLE_ML_MAX} ml.`;
  els.bottlesError.hidden = ok;
  if (ok) withSaving(() => setSetting('waterBottles', list.map(({ name, ml }) => ({ name, ml }))));
  return ok;
}

function withSaving(fn) {
  saving = true;
  try {
    fn();
  } finally {
    saving = false;
  }
}

// --- Wiring -------------------------------------------------------------------------

function render() {
  renderDailyBottle();
  renderGoal();
  renderBottles();
}

export function initWaterSettings() {
  els = {
    dailyName: document.getElementById('setting-daily-bottle-name'),
    dailyMl: document.getElementById('setting-daily-bottle-ml'),
    dailyError: document.getElementById('setting-daily-bottle-error'),
    goal: document.getElementById('setting-water-goal'),
    goalError: document.getElementById('setting-water-goal-error'),
    bottles: document.getElementById('setting-bottles'),
    bottlesError: document.getElementById('setting-bottles-error'),
    add: document.getElementById('setting-bottle-add'),
  };
  if (!els.goal) return;

  els.goal.addEventListener('input', saveGoal);
  els.dailyName.addEventListener('input', saveDailyBottle);
  els.dailyMl.addEventListener('input', saveDailyBottle);
  for (const input of [els.dailyName, els.dailyMl]) {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      }
    });
  }
  els.bottles.addEventListener('input', saveBottles);
  els.bottles.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('input')) {
      event.preventDefault();
      event.target.blur();
    }
  });
  els.bottles.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn || btn.disabled) return;
    const { list } = readRows();
    if (list.length <= 1) return;
    list.splice(Number(btn.dataset.remove), 1);
    renderBottles(list);
    // Saved only if every remaining row is valid; otherwise the error shows.
    saveBottles();
    const rows = els.bottles.querySelectorAll('[data-remove]');
    (rows[Math.min(Number(btn.dataset.remove), rows.length - 1)] ?? els.add).focus();
  });
  els.add.addEventListener('click', () => {
    const { list } = readRows();
    if (list.length >= BOTTLES_MAX) return;
    list.push({ ...NEW_BOTTLE });
    renderBottles(list);
    saveBottles();
    const names = els.bottles.querySelectorAll('.bottle-name');
    names[names.length - 1]?.focus();
  });

  render();

  // Changed elsewhere (restore never touches settings, but keep in sync):
  // show it, unless this section is the one saving.
  window.addEventListener(SETTINGS_CHANGED, (event) => {
    const key = event.detail?.key;
    if (saving) return;
    if (key === 'waterGoalMl') renderGoal();
    if (key === 'dailyBottle') renderDailyBottle();
    if (key === 'waterBottles') renderBottles();
  });
  window.addEventListener('viewchange', (event) => {
    if (event.detail?.view === 'settings') render();
  });
}
