// Timeline entry sources for the Home view.
//
// Each source turns one kind of record into common timeline entries:
//   { type, id, at (epoch ms), label, note, thumbBlob|null }
// and knows how to open one for editing and which window event signals a
// change. Today only meals exist. To add workouts or completed fasts later,
// add one object to SOURCES (list/open/changeEvent); Home needs no change.
import { slotLabel, listMealsInRange, MEALS_CHANGED } from './meals.js';
import { openMealForEdit } from './meal-sheet.js';

const SOURCES = [
  {
    type: 'meal',
    changeEvent: MEALS_CHANGED,
    async list(startMs, endMs) {
      const meals = await listMealsInRange(startMs, endMs);
      return meals.map((m) => ({
        type: 'meal',
        id: m.id,
        at: m.takenAt,
        label: slotLabel(m.slot),
        note: m.note ?? '',
        thumbBlob: m.thumbBlob ?? m.photoBlob ?? null,
      }));
    },
    open(id) {
      openMealForEdit(id);
    },
  },
  // { type: 'workout', changeEvent: 'workouts-changed', list(), open() },
  // { type: 'fast',    changeEvent: 'fasts-changed',    list(), open() },
];

// Window events that mean "timeline data changed".
export const ENTRY_CHANGE_EVENTS = [...new Set(SOURCES.map((s) => s.changeEvent))];

// All entries with startMs <= at < endMs from every source, oldest first.
export async function listEntries(startMs, endMs) {
  const lists = await Promise.all(SOURCES.map((s) => s.list(startMs, endMs)));
  return lists.flat().sort((a, b) => a.at - b.at);
}

export function openEntry(entry) {
  SOURCES.find((s) => s.type === entry.type)?.open(entry.id);
}
