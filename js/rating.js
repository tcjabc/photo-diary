// Reusable step rating: N tappable steps in a row, optional, value 1..N or
// null. Used for the meal "How did you feel?" (FEELING_LABELS) and the
// workout one (EFFORT_LABELS), both from js/feelings.js: steps are
// { emoji, word }.
//
// - Each step shows its emoji; its accessible name is the word.
// - Accessible as a radio group (role="radiogroup", roving tabindex, arrow
//   keys / Home / End move and select).
// - Tapping the selected step clears the rating.
// - Under the row: the two end words, and the selected step as
//   "emoji word" (or `emptyText` when nothing is selected).
//
// mountRating(container, { labels, labelledBy, emptyText, onChange })
// returns { value } (get/set; setting does not call onChange).

let instances = 0;

export function mountRating(container, { labels, labelledBy, emptyText = 'Optional', onChange } = {}) {
  instances += 1;
  const valueId = `rating-value-${instances}`;
  let value = null;

  const steps = document.createElement('div');
  steps.className = 'rating-steps';
  steps.setAttribute('role', 'radiogroup');
  if (labelledBy) steps.setAttribute('aria-labelledby', labelledBy);
  steps.setAttribute('aria-describedby', valueId);

  const buttons = labels.map((step, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rating-step';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', step.word);
    btn.dataset.value = String(i + 1);
    btn.textContent = step.emoji;
    steps.append(btn);
    return btn;
  });

  const ends = document.createElement('div');
  ends.className = 'rating-ends';
  ends.setAttribute('aria-hidden', 'true');
  const first = document.createElement('span');
  first.textContent = labels[0].word;
  const last = document.createElement('span');
  last.textContent = labels[labels.length - 1].word;
  ends.append(first, last);

  const output = document.createElement('p');
  output.className = 'rating-value';
  output.id = valueId;
  output.setAttribute('aria-live', 'polite');

  const root = document.createElement('div');
  root.className = 'rating';
  root.append(steps, ends, output);
  container.replaceChildren(root);

  function render() {
    for (const btn of buttons) {
      const selected = Number(btn.dataset.value) === value;
      btn.setAttribute('aria-checked', String(selected));
    }
    // Roving tabindex: the selected step (or the first) is the tab stop.
    const tabStop = value ? buttons[value - 1] : buttons[0];
    for (const btn of buttons) btn.tabIndex = btn === tabStop ? 0 : -1;
    // "emoji word"; the emoji is hidden from screen readers (the word says it).
    if (value) {
      const emoji = document.createElement('span');
      emoji.setAttribute('aria-hidden', 'true');
      emoji.textContent = `${labels[value - 1].emoji} `;
      output.replaceChildren(emoji, labels[value - 1].word);
    } else {
      output.textContent = emptyText;
    }
    output.classList.toggle('is-empty', !value);
  }

  function normalise(v) {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= labels.length ? n : null;
  }

  function choose(next, { focus = false } = {}) {
    value = normalise(next);
    render();
    if (focus) (value ? buttons[value - 1] : buttons[0]).focus();
    onChange?.(value);
  }

  steps.addEventListener('click', (event) => {
    const btn = event.target.closest('.rating-step');
    if (!btn) return;
    const tapped = Number(btn.dataset.value);
    choose(tapped === value ? null : tapped);
  });

  steps.addEventListener('keydown', (event) => {
    const current = value ?? 0;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(current + 1, labels.length);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(current - 1, 1);
    else if (event.key === 'Home') next = 1;
    else if (event.key === 'End') next = labels.length;
    if (next === null) return;
    event.preventDefault();
    choose(next, { focus: true });
  });

  render();

  return {
    get value() {
      return value;
    },
    set value(v) {
      value = normalise(v);
      render();
    },
  };
}
