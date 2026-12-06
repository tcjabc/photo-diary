// Weekly review figures. Pure functions, no DOM and no storage: js/review.js
// loads the records and passes them in. Weeks run Monday to Sunday on the
// local calendar (calendar maths via js/time.js, so DST weeks are exact).
// In the current week only the days up to today count ("This week so far").
//
// Every figure is derived from existing data with the same helpers the rest
// of the app uses:
//   fasting   fasts that ENDED in the week (where the timeline shows them).
//             completed = the goal was reached (isCompleted, the app's
//             `completed`), so "3 of 4 completed" and the goal-hit rate
//             (75%) are the same share. Average and longest length; a
//             running fast that started in the week is "in progress".
//   eating    meals in the week; "in window" share from getMealWindowFlag
//             (only meals with fast context, only while flags are on); the
//             average feeling rounded to the nearest step.
//   workouts  count, total minutes, average effort (rounded step).
//   water     day totals derived by js/water-levels.js for the days with any
//             water record, each with its carry-in from the day before:
//             average per logged day and days the goal was met.
//   weight    the 7-day average at the week's last day (Sunday, or today)
//             and its change against the average 7 days earlier
//             (rollingAverage, js/weight.js); null = not enough data.
import { dateKey, addDays, dayRange } from './time.js';
import { isCompleted, getMealWindowFlag, WINDOW_FLAG } from './fasts.js';
import { deriveWater } from './water-levels.js';
import { rollingAverage } from './weight.js';
import { feelingStep } from './feelings.js';

// --- Weeks ----------------------------------------------------------------------------

// The Monday ('YYYY-MM-DD') of the local week containing `ms`.
export function weekKey(ms) {
  const d = new Date(ms);
  const sinceMonday = (d.getDay() + 6) % 7;
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday).getTime());
}

// The week starting on `key` as seen at `now`:
//   { key, start, end, days, lastDay, isCurrent, isFuture }
// start/end: [Monday 00:00, next Monday 00:00), with end cut to the end of
// today in the current week; days: the 'YYYY-MM-DD' keys that count (up to
// today); lastDay: the last of them (Sunday, or today).
export function weekWindow(key, now = Date.now()) {
  const today = dateKey(now);
  const allDays = Array.from({ length: 7 }, (_, i) => addDays(key, i));
  const days = allDays.filter((d) => d <= today);
  const [start] = dayRange(key);
  const [weekEnd] = dayRange(addDays(key, 7));
  const isCurrent = key === weekKey(now);
  const end = isCurrent ? dayRange(today)[1] : weekEnd;
  return {
    key,
    start,
    end,
    days,
    lastDay: days.length ? days[days.length - 1] : null,
    isCurrent,
    isFuture: key > weekKey(now),
  };
}

const inRange = (t, start, end) => Number.isFinite(t) && t >= start && t < end;

function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

// Mean of 1-5 ratings -> { mean, step: { emoji, word }, count } or null.
function averageStep(kind, values) {
  const valid = values.filter((v) => Number.isInteger(v) && v >= 1 && v <= 5);
  if (!valid.length) return null;
  const m = mean(valid);
  return { mean: m, step: feelingStep(kind, Math.round(m)), count: valid.length };
}

// --- Cards ----------------------------------------------------------------------------

export function fastingSummary(fasts, week) {
  const list = Array.isArray(fasts) ? fasts : [];
  const ended = list.filter((f) => f && f.endedAt != null && inRange(f.endedAt, week.start, week.end));
  const lengths = ended.map((f) => f.endedAt - f.startedAt);
  const completed = ended.filter((f) => isCompleted(f)).length;
  const inProgress = list.filter((f) => f && f.endedAt == null && inRange(f.startedAt, week.start, week.end)).length;
  return {
    total: ended.length,
    completed,
    goalRate: ended.length ? completed / ended.length : null,
    averageMs: mean(lengths),
    longestMs: lengths.length ? Math.max(...lengths) : null,
    inProgress,
  };
}

export function eatingSummary(meals, fasts, week, settings = {}) {
  const list = (Array.isArray(meals) ? meals : []).filter((m) => m && inRange(m.takenAt, week.start, week.end));
  const flags = list.map((m) => getMealWindowFlag(m, fasts, settings)).filter(Boolean);
  return {
    count: list.length,
    withContext: flags.length,
    inWindow: flags.filter((f) => f.flag === WINDOW_FLAG.INSIDE).length,
    feeling: averageStep('meal', list.map((m) => m.feeling)),
  };
}

export function workoutSummary(workouts, week) {
  const list = (Array.isArray(workouts) ? workouts : []).filter((w) => w && inRange(w.takenAt, week.start, week.end));
  const minutes = list.reduce((sum, w) => sum + (Number.isInteger(w.durationMin) && w.durationMin > 0 ? w.durationMin : 0), 0);
  return {
    count: list.length,
    minutes,
    effort: averageStep('workout', list.map((w) => w.effort)),
  };
}

// `records`: water records of (at least) the week's days and the day before
// the week (Monday's carry-in: Sunday's last level or refill). Only the
// week's days with records of their own are logged days.
export function waterSummary(records, week, { capacityMl, goalMl = 0 } = {}) {
  const [carryStart] = dayRange(addDays(week.key, -1));
  const list = (Array.isArray(records) ? records : []).filter((r) => r && inRange(r.takenAt, carryStart, week.end));
  const { days } = deriveWater(list, capacityMl, { fromKey: week.key });
  const totals = week.days.filter((d) => days.has(d)).map((d) => days.get(d).total);
  return {
    daysLogged: totals.length,
    averageMl: totals.length ? Math.round(mean(totals)) : null,
    goalMl: goalMl > 0 ? goalMl : 0,
    goalDays: goalMl > 0 ? totals.filter((t) => t >= goalMl).length : null,
  };
}

// `weighIns`: readings of (at least) the 14 days before the week's last day.
export function weightSummary(weighIns, week) {
  const list = Array.isArray(weighIns) ? weighIns : [];
  const readings = list.filter((w) => w && inRange(w.takenAt, week.start, week.end)).length;
  if (!week.lastDay) return { readings, average: null, previous: null, change: null };
  const daily = new Map();
  for (const w of list) {
    if (!w || !Number.isFinite(w.takenAt) || !Number.isFinite(w.kg)) continue;
    const key = dateKey(w.takenAt);
    const current = daily.get(key);
    if (!current || w.takenAt >= current.at) daily.set(key, { kg: w.kg, at: w.takenAt });
  }
  const average = rollingAverage(daily, week.lastDay);
  const previous = rollingAverage(daily, addDays(week.lastDay, -7));
  return {
    readings,
    average,
    previous,
    change: average !== null && previous !== null ? average - previous : null,
  };
}

// --- Whole week ---------------------------------------------------------------------

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// One line for the Home widget: the first of fasting, meals, workouts,
// water and weight that has data, or null when nothing was logged.
export function headline(summary) {
  const { fasting, eating, workouts, water, weight } = summary;
  if (fasting.total) return `${fasting.completed} of ${plural(fasting.total, 'fast', 'fasts')} completed`;
  if (fasting.inProgress) return 'A fast is in progress';
  if (eating.count) return `${plural(eating.count, 'meal', 'meals')} logged`;
  if (workouts.count) return plural(workouts.count, 'workout', 'workouts');
  if (water.daysLogged) return `Water logged on ${plural(water.daysLogged, 'day', 'days')}`;
  if (weight.readings) return plural(weight.readings, 'weigh-in', 'weigh-ins');
  return null;
}

// data: { fasts, meals, workouts, water, weighIns } (any superset of the
// week); options: { now, capacityMl, goalMl, showWindowFlags }.
export function weekSummary(key, data, { now = Date.now(), capacityMl, goalMl = 0, showWindowFlags = true } = {}) {
  const week = weekWindow(key, now);
  const summary = {
    week,
    fasting: fastingSummary(data.fasts, week),
    eating: eatingSummary(data.meals, data.fasts, week, { showWindowFlags }),
    workouts: workoutSummary(data.workouts, week),
    water: waterSummary(data.water, week, { capacityMl, goalMl }),
    weight: weightSummary(data.weighIns, week),
  };
  summary.headline = headline(summary);
  summary.hasData = summary.headline !== null;
  return summary;
}
