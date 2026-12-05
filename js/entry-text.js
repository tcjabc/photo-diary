// Text block for an entry card (Diet and Workouts tiles/rows):
//   title    - main text, clamped to --title-lines
//   kind     - small type label shown first in the meta row, e.g.
//              "Workout", so entry types differ by text, not colour (optional)
//   meta     - secondary text, e.g. "Lunch · 12:40" (optional)
//   chips    - small labels such as "45 min" (optional); `chip` (one
//              label) still works
//   feeling  - { emoji, word } (js/feelings.js), shown last as an
//              "emoji word" chip (optional)
//   details  - one truncated muted line (optional)
//   drink    - { text, thumb } (optional): a "🥤 text" line; thumb adds an
//              empty <img class="entry-drink-thumb"> for the caller to fill
//              (lazily, see js/day-list.js)
// Plain DOM, no data access; callers decide what goes in each part.
export const DRINK_EMOJI = '🥤';

export function entryText({
  title, kind = '', meta = '', chip = null, chips = null, feeling = null, details = '', drink = null,
}) {
  const labels = (chips ?? [chip]).filter(Boolean);
  const root = document.createElement('span');
  root.className = 'entry-text';

  const titleEl = document.createElement('span');
  titleEl.className = 'entry-title';
  titleEl.textContent = title;
  root.append(titleEl);

  if (kind || meta || labels.length || feeling) {
    const metaRow = document.createElement('span');
    metaRow.className = 'entry-meta';
    if (kind) {
      const kindEl = document.createElement('span');
      kindEl.className = 'badge entry-kind';
      kindEl.textContent = kind;
      metaRow.append(kindEl);
    }
    if (meta) {
      const metaEl = document.createElement('span');
      metaEl.textContent = meta;
      metaRow.append(metaEl);
    }
    for (const label of labels) {
      const chipEl = document.createElement('span');
      chipEl.className = 'chip';
      chipEl.textContent = label;
      metaRow.append(chipEl);
    }
    if (feeling) metaRow.append(feelingChip(feeling));
    root.append(metaRow);
  }

  if (drink) {
    const drinkEl = document.createElement('span');
    drinkEl.className = 'entry-drink';
    const cup = document.createElement('span');
    cup.setAttribute('aria-hidden', 'true');
    cup.textContent = DRINK_EMOJI;
    const text = document.createElement('span');
    text.className = 'entry-drink-text';
    text.textContent = drink.text || 'Drink';
    drinkEl.append(cup, text);
    if (drink.thumb) {
      const img = document.createElement('img');
      img.className = 'entry-drink-thumb';
      img.alt = '';
      img.decoding = 'async';
      drinkEl.append(img);
    }
    root.append(drinkEl);
  }

  if (details) {
    const detailsEl = document.createElement('span');
    detailsEl.className = 'entry-details';
    detailsEl.textContent = details;
    root.append(detailsEl);
  }
  return root;
}

// "😊 Satisfied" chip; the emoji is hidden from screen readers.
export function feelingChip(feeling) {
  const chip = document.createElement('span');
  chip.className = 'chip chip-feeling';
  const emoji = document.createElement('span');
  emoji.setAttribute('aria-hidden', 'true');
  emoji.textContent = feeling.emoji;
  chip.append(emoji, ` ${feeling.word}`);
  return chip;
}

// Spoken summary of a card for its aria-label: "Edit <title>, <kind>,
// <meta> · <time> · <chips> · <feeling word>" (words, no emoji).
export function entryLabel(entry, { meta = entry.meta, time = '' } = {}) {
  const drink = entry.drink && !entry.drink.isTitle && entry.drink.text ? `drink ${entry.drink.text}` : '';
  const parts = joinMeta(entry.kind, meta, time, ...(entry.chips ?? []), entry.feeling?.word, drink);
  const photos = [entry.thumbBlob && !entry.photoIsDrink && 'photo', entry.drink?.thumbBlob && 'drink photo'].filter(Boolean);
  return `Edit ${entry.title}${parts ? `, ${parts}` : ''}${photos.length ? `, with ${photos.join(' and ')}` : ''}`;
}

// "Lunch · 12:40" from parts, skipping empty ones.
export function joinMeta(...parts) {
  return parts.filter(Boolean).join(' · ');
}
