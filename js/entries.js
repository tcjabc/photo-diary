// Timeline entry sources, shared by Home (Today/Yesterday) and Diary.
//
// Each source turns one kind of record into common entries:
//   { type, id, at (epoch ms), title, kind, meta, metaWithTime, chips,
//     details, thumbBlob|null }
// (title = main text, meta = secondary text without the entry's time,
// for the Home timeline whose rail shows the time; metaWithTime = the same
// for lists without a rail (Diary); kind = a small type label ('' for
// meals, the default type); chips = small labels such as a feeling or a
// duration; details = one truncated line; rendered by js/entry-text.js).
//
// A source has: type, changeEvent (window event meaning "changed"),
// list(startMs, endMs) (entries with startMs <= at < endMs),
// latestBefore(ms) (the latest `at` < ms, or null; Diary paging) and
// open(id) (the edit sheet). A new entry type is one more object in
// SOURCES; Home and Diary need no change.
//
// Ended fasts sit at their endedAt; the running fast is only on the Home
// fast card.
import { describeMeal, listMealsInRange, latestMealBefore, MEALS_CHANGED } from './meals.js';
import { describeFast, listEndedFastsInRange, latestEndedFastBefore, FASTS_CHANGED } from './fasts.js';
import { openMealForEdit } from './meal-sheet.js';
import { openFastForEdit } from './fast-sheet.js';
import {
  describeWorkout, listWorkoutsInRange, latestWorkoutBefore, WORKOUTS_CHANGED,
} from './workouts.js';
import { openWorkoutForEdit } from './workout-sheet.js';
import { joinMeta } from './entry-text.js';
import { formatTime } from './time.js';

const SOURCES = [
  {
    type: 'meal',
    changeEvent: MEALS_CHANGED,
    async list(startMs, endMs) {
      const meals = await listMealsInRange(startMs, endMs);
      return meals.map((m) => {
        const { title, slot, details, feeling } = describeMeal(m);
        return {
          type: 'meal',
          id: m.id,
          at: m.takenAt,
          title,
          kind: '',
          meta: slot ?? '',
          metaWithTime: joinMeta(slot, formatTime(m.takenAt)),
          chips: feeling ? [feeling] : [],
          details,
          thumbBlob: m.thumbBlob ?? m.photoBlob ?? null,
        };
      });
    },
    latestBefore: latestMealBefore,
    open(id) {
      openMealForEdit(id);
    },
  },
  {
    type: 'fast',
    changeEvent: FASTS_CHANGED,
    async list(startMs, endMs) {
      const fasts = await listEndedFastsInRange(startMs, endMs);
      return fasts.map((f) => {
        const { title, protocol, outcome, times } = describeFast(f);
        return {
          type: 'fast',
          id: f.id,
          at: f.endedAt,
          title,
          kind: '',
          meta: protocol,
          metaWithTime: protocol, // the start/end times are the details line
          chips: [outcome],
          details: times,
          thumbBlob: null,
        };
      });
    },
    latestBefore: latestEndedFastBefore,
    open(id) {
      openFastForEdit(id);
    },
  },
  {
    type: 'workout',
    changeEvent: WORKOUTS_CHANGED,
    async list(startMs, endMs) {
      const workouts = await listWorkoutsInRange(startMs, endMs);
      return workouts.map((w) => {
        const { title, chips, details } = describeWorkout(w);
        return {
          type: 'workout',
          id: w.id,
          at: w.takenAt,
          title,
          kind: 'Workout',
          meta: '',
          metaWithTime: formatTime(w.takenAt),
          chips,
          details,
          thumbBlob: null,
        };
      });
    },
    latestBefore: latestWorkoutBefore,
    open(id) {
      openWorkoutForEdit(id);
    },
  },
];

// Window events that mean "entry data changed".
export const ENTRY_CHANGE_EVENTS = [...new Set(SOURCES.map((s) => s.changeEvent))];

// All entries with startMs <= at < endMs from every source, oldest first.
export async function listEntries(startMs, endMs) {
  const lists = await Promise.all(SOURCES.map((s) => s.list(startMs, endMs)));
  return lists.flat().sort((a, b) => a.at - b.at);
}

// The latest `at` < ms across all sources, or null when nothing is older.
export async function latestEntryBefore(ms) {
  const times = await Promise.all(SOURCES.map((s) => s.latestBefore(ms)));
  const found = times.filter((t) => t !== null);
  return found.length ? Math.max(...found) : null;
}

export function openEntry(entry) {
  SOURCES.find((s) => s.type === entry.type)?.open(entry.id);
}
