// "How did you feel?" scales: the only place their wording and emoji live.
// No imports and no DOM, so any module can use it.
//
// Each scale is 5 steps in order; a record stores the step number (index +
// 1) as an integer: meals in `feeling`, workouts in `effort`. Changing a
// word or emoji here changes it everywhere; never reorder the steps
// (stored values would change meaning).
//
// kind: 'meal' (FEELING_LABELS) | 'workout' (EFFORT_LABELS), the same
// names as the entry types in js/entries.js.

const step = (emoji, word) => Object.freeze({ emoji, word });

export const FEELING_LABELS = Object.freeze([
  step('🤤', 'Hungry'),
  step('🙂', 'Slightly hungry'),
  step('😊', 'Satisfied'),
  step('😮‍💨', 'Full'),
  step('😖', 'Bloated'),
]);

export const EFFORT_LABELS = Object.freeze([
  step('😌', 'Very easy'),
  step('🙂', 'Easy'),
  step('😅', 'Moderate'),
  step('😤', 'Hard'),
  step('🥵', 'Very hard'),
]);

const SCALES = { meal: FEELING_LABELS, workout: EFFORT_LABELS };

// { emoji, word } for a stored value, or null (no rating / out of range).
export function feelingStep(kind, value) {
  return SCALES[kind]?.[value - 1] ?? null;
}

// The emoji alone, or '' (Home timeline's feeling column).
export function feelingEmoji(kind, value) {
  return feelingStep(kind, value)?.emoji ?? '';
}

// "😤 Hard", or '' (chips and the rating's selected value).
export function stepText(s) {
  return s ? `${s.emoji} ${s.word}` : '';
}

export function feelingText(kind, value) {
  return stepText(feelingStep(kind, value));
}
