// Text block for an entry card (Diary tiles/rows and Home timeline cards):
//   title    - main text, clamped to --title-lines
//   meta     - secondary text, e.g. "Lunch · 12:40" (optional)
//   chip     - small label such as a feeling (optional)
//   details  - one truncated muted line (optional)
// Plain DOM, no data access; callers decide what goes in each part.
export function entryText({ title, meta = '', chip = null, details = '' }) {
  const root = document.createElement('span');
  root.className = 'entry-text';

  const titleEl = document.createElement('span');
  titleEl.className = 'entry-title';
  titleEl.textContent = title;
  root.append(titleEl);

  if (meta || chip) {
    const metaRow = document.createElement('span');
    metaRow.className = 'entry-meta';
    if (meta) {
      const metaEl = document.createElement('span');
      metaEl.textContent = meta;
      metaRow.append(metaEl);
    }
    if (chip) {
      const chipEl = document.createElement('span');
      chipEl.className = 'chip';
      chipEl.textContent = chip;
      metaRow.append(chipEl);
    }
    root.append(metaRow);
  }

  if (details) {
    const detailsEl = document.createElement('span');
    detailsEl.className = 'entry-details';
    detailsEl.textContent = details;
    root.append(detailsEl);
  }
  return root;
}

// "Lunch · 12:40" from parts, skipping empty ones.
export function joinMeta(...parts) {
  return parts.filter(Boolean).join(' · ');
}
