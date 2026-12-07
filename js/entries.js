// Entry sources, shared by Home (Today/Yesterday timeline) and the Diet
// and Workouts day lists (js/day-list.js).
//
// Rollup sources (water, weight) have `rollup: { label, value(entries) }`:
// lists show them as one collapsible row per day ("Water · 1,250 ml",
// "Weight · 72.4 kg", the day's last reading) instead of one card each,
// and the Home timeline leaves them out (TIMELINE_TYPES). Rollup rows sit
// in SOURCES order (Water before Weight).
//
// Each source turns one kind of record into common entries:
//   { type, id, at (epoch ms), title, kind, meta, metaWithTime, chips,
//     feeling, details, thumbBlob|null, label, facts, note }
// Card fields (rendered by js/entry-text.js):
//   title        - main text
//   kind         - a small type label ('' for meals and fasts)
//   meta         - secondary text without the entry's time
//   metaWithTime - the same, with the time (lists without a time rail)
//   chips        - small labels such as "45 min" or "Goal reached"
//   feeling      - { emoji, word } from js/feelings.js, or null; cards
//                  show it as an "emoji word" chip, Home as the emoji
//   details      - one truncated line
//   thumbBlob    - the card image: a meal's photo thumb, or its drink
//                  photo when there is no meal photo (photoIsDrink)
//   drink        - meals: { text, thumbBlob, isTitle } or null; cards show
//                  a "🥤 text" line (plus a small drink thumb when the card
//                  image is the meal photo), Home a "Drink" fact
//   water        - meals: the bottle level logged with the meal as text,
//                  "600 ml left (−200 ml)", or ''; cards show a "Water: …"
//                  line, Home a "Water" fact
//   windowFlag   - meals: 'during-fast', 'after-window' or null (inside the
//                  window, no fast context, drink-only or flags off),
//                  derived from all fasts on every list (js/window-flags.js)
//   slot         - meals: the stored slot id as is ('lunch'; may be missing
//                  or unknown after a restore), for Diet's slot filter
// Home's expanded row:
//   label        - slot or type label ("Lunch", "Workout", "Fast")
//   facts        - [{ term, value }] lines (duration, fast times…)
//   note         - the full details text ('' if none)
//
// A source has: type, changeEvent (window event meaning "changed"),
// optionally alsoOn (more events that change its entries; meals: fasts and
// the window flag setting),
// list(startMs, endMs) (entries with startMs <= at < endMs),
// latestBefore(ms, options) (the latest `at` < ms, or null; list paging;
// options.slot limits meals to one slot, the other sources ignore it) and
// open(id) (the edit sheet). A new entry type is one more object in
// SOURCES. Every function below takes an optional `types` array
// (e.g. ['meal', 'fast']) to use only those sources; null = all.
//
// Ended fasts sit at their endedAt; the running fast is only on the Home
// fast card.
import {
  describeMeal, listMealsInRange, latestMealBefore, slotLabel, MEALS_CHANGED,
} from './meals.js';
import {
  describeFast, listEndedFastsInRange, latestEndedFastBefore, listAllFasts, FASTS_CHANGED,
} from './fasts.js';
import { shownFlag, WINDOW_FLAGS_CHANGED } from './window-flags.js';
import { openMealForEdit } from './meal-sheet.js';
import { openFastForEdit } from './fast-sheet.js';
import {
  describeWorkout, listWorkoutsInRange, latestWorkoutBefore, formatMinutes, WORKOUTS_CHANGED,
} from './workouts.js';
import { openWorkoutForEdit } from './workout-sheet.js';
import {
  deriveWaterRange, latestWaterBefore, formatMl, WATER_CHANGED,
} from './water.js';
import { waterRecordTitle, levelChangeShort } from './water-levels.js';
import { openWaterForEdit } from './water-sheet.js';
import {
  listWeighInsInRange, latestWeighInBefore, formatKg, WEIGHT_CHANGED,
} from './weight.js';
import { openWeightForEdit } from './weight-sheet.js';
import { feelingStep } from './feelings.js';
import { joinMeta } from './entry-text.js';
import { formatTime, formatDayTime } from './time.js';

// mealId -> "600 ml left (−200 ml)" for level records logged with a meal.
// `water`: deriveWaterRange's result (each day derived with its carry-in).
function mealWaterTexts({ records, byId }) {
  const linked = records.filter((r) => r.mealId);
  if (!linked.length) return new Map();
  return new Map(linked.map((r) => {
    const info = byId.get(r.id);
    return [r.mealId, `${formatMl(info?.level ?? r.levelMl ?? 0)} left ${levelChangeShort(info)}`.trim()];
  }));
}

const SOURCES = [
  {
    type: 'meal',
    changeEvent: MEALS_CHANGED,
    alsoOn: [FASTS_CHANGED, WINDOW_FLAGS_CHANGED],
    async list(startMs, endMs) {
      const [meals, water, fasts] = await Promise.all([
        listMealsInRange(startMs, endMs), deriveWaterRange(startMs, endMs), listAllFasts(),
      ]);
      const linked = mealWaterTexts(water);
      return meals.map((m) => {
        const { title, slot, details, drink, drinkIsTitle } = describeMeal(m);
        const mealThumb = m.thumbBlob ?? m.photoBlob ?? null;
        const drinkThumb = m.drinkThumbBlob ?? m.drinkPhotoBlob ?? null;
        return {
          type: 'meal',
          id: m.id,
          at: m.takenAt,
          title,
          kind: '',
          meta: slot ?? '',
          metaWithTime: joinMeta(slot, formatTime(m.takenAt)),
          chips: [],
          feeling: feelingStep('meal', m.feeling),
          details,
          thumbBlob: mealThumb ?? drinkThumb,
          photoIsDrink: !mealThumb && Boolean(drinkThumb),
          drink: drink || drinkThumb ? { text: drink, thumbBlob: drinkThumb, isTitle: drinkIsTitle } : null,
          water: linked.get(m.id) ?? '',
          windowFlag: shownFlag(m, fasts),
          slot: m.slot,
          label: slotLabel(m.slot),
          facts: [],
          note: details,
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
          feeling: null,
          details: times,
          thumbBlob: null,
          label: 'Fast',
          facts: [
            { term: 'Protocol', value: protocol },
            { term: 'Started', value: formatDayTime(f.startedAt) },
            { term: 'Ended', value: formatDayTime(f.endedAt) },
            { term: 'Result', value: outcome },
          ],
          note: '',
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
          feeling: feelingStep('workout', w.effort),
          details,
          thumbBlob: null,
          label: 'Workout',
          facts: w.durationMin ? [{ term: 'Duration', value: formatMinutes(w.durationMin) }] : [],
          note: details,
        };
      });
    },
    latestBefore: latestWorkoutBefore,
    open(id) {
      openWorkoutForEdit(id);
    },
  },
  {
    type: 'water',
    changeEvent: WATER_CHANGED,
    rollup: {
      label: 'Water',
      // The day's derived intake (js/water-levels.js).
      value: (entries) => formatMl(entries.reduce((sum, e) => sum + e.consumed, 0)),
    },
    // Ranges are whole days. Each day is derived with its carry-in (the
    // previous day's last level or refill), read along with the range.
    async list(startMs, endMs) {
      const { records, byId } = await deriveWaterRange(startMs, endMs);
      return records.map((r) => ({
        type: 'water',
        id: r.id,
        at: r.takenAt,
        consumed: byId.get(r.id)?.consumed ?? 0,
        title: waterRecordTitle(r, byId.get(r.id)) + (r.mealId ? ' · with meal' : ''),
        kind: 'Water',
        meta: '',
        metaWithTime: formatTime(r.takenAt),
        chips: [],
        feeling: null,
        details: '',
        thumbBlob: null,
        label: 'Water',
        facts: [],
        note: '',
      }));
    },
    latestBefore: latestWaterBefore,
    open(id) {
      openWaterForEdit(id);
    },
  },
  {
    type: 'weight',
    changeEvent: WEIGHT_CHANGED,
    rollup: {
      label: 'Weight',
      // The day's last reading (the value the trend uses for that day).
      value: (entries) => formatKg(entries.reduce((last, e) => (e.at >= last.at ? e : last)).kg),
    },
    async list(startMs, endMs) {
      const records = await listWeighInsInRange(startMs, endMs);
      return records.map((r) => ({
        type: 'weight',
        id: r.id,
        at: r.takenAt,
        kg: r.kg,
        title: formatKg(r.kg),
        kind: 'Weight',
        meta: '',
        metaWithTime: formatTime(r.takenAt),
        chips: [],
        feeling: null,
        details: '',
        thumbBlob: null,
        label: 'Weight',
        facts: [],
        note: '',
      }));
    },
    latestBefore: latestWeighInBefore,
    open(id) {
      openWeightForEdit(id);
    },
  },
];

// Source order of the rollup types (rollup rows are shown in this order).
export const ROLLUP_ORDER = SOURCES.filter((s) => s.rollup).map((s) => s.type);

function sourcesFor(types) {
  return types ? SOURCES.filter((s) => types.includes(s.type)) : SOURCES;
}

// Window events that mean "entry data changed" for these types.
export function changeEventsFor(types = null) {
  return [...new Set(sourcesFor(types).flatMap((s) => [s.changeEvent, ...(s.alsoOn ?? [])]))];
}

// Every entry change event (Home).
export const ENTRY_CHANGE_EVENTS = changeEventsFor();

// Types shown one by one in the Home timeline (everything but rollups).
export const TIMELINE_TYPES = SOURCES.filter((s) => !s.rollup).map((s) => s.type);

// { label, value(entries) } for a rollup type, or null.
export function rollupFor(type) {
  return SOURCES.find((s) => s.type === type)?.rollup ?? null;
}

// Entries with startMs <= at < endMs, oldest first.
export async function listEntries(startMs, endMs, types = null) {
  const lists = await Promise.all(sourcesFor(types).map((s) => s.list(startMs, endMs)));
  return lists.flat().sort((a, b) => a.at - b.at);
}

// The latest `at` < ms, or null when nothing is older. `options.slot`
// counts only meals of that slot (the other sources ignore it).
export async function latestEntryBefore(ms, types = null, options = {}) {
  const times = await Promise.all(sourcesFor(types).map((s) => s.latestBefore(ms, options)));
  const found = times.filter((t) => t !== null);
  return found.length ? Math.max(...found) : null;
}

export function openEntry(entry) {
  SOURCES.find((s) => s.type === entry.type)?.open(entry.id);
}
