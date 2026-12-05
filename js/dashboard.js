// Home dashboard: the Water, Meals, Workouts and Weight widgets (the Fast
// widget above them is js/fast-card.js). Fixed order, no customisation.
// The widget skeletons are in index.html; this module fills them.
//
//   Water     today's total vs the goal ("1,250 / 2,000 ml", a bar unless
//             the goal is 0) and quick-add buttons, one per bottle size
//             plus "Other" (the water sheet). A quick-add saves at once and
//             shows a toast with Undo (deletes that record). The title
//             links to Diet.
//   Meals     today's count, "Last: Snack · 2h ago", today's feeling
//             emojis in time order, Log meal. The body links to Diet.
//   Workouts  "This week: 3 workouts · 2h 10m" (Mon-Sun, local calendar
//             week), the last workout, Mon-Sun day dots, Log workout.
//             The body links to Workouts.
//   Weight    the 7-day average ("72.1 kg", never a single reading), the
//             change vs the week before, a sparkline of the average over
//             the last 28 days, the last reading as secondary text, Log
//             weight. Trend rules are in js/weight.js. The body links to
//             Diet.
//
// Buttons sit outside the links, so a button never navigates and a link
// never logs anything.
//
// Re-renders while Home is showing: on entering Home, on any meal,
// workout, fast, water or weight change, on water settings changes, on resume
// (visibilitychange, pageshow), when the date rolls over (DAY_CHANGED from
// js/day-watch.js, so "today" and "this week" move on) and once a minute
// (the "2h ago" texts).
import { MEALS_CHANGED, listMealsInRange, listMealsNewestFirst, describeMeal } from './meals.js';
import { WORKOUTS_CHANGED, listWorkoutsInRange, latestWorkout } from './workouts.js';
import { FASTS_CHANGED } from './fasts.js';
import {
  WATER_CHANGED, getBottles, getWaterGoal, waterTotal, saveWater, deleteWater, formatMl, formatMlNumber,
} from './water.js';
import { feelingStep } from './feelings.js';
import { openNewMeal } from './meal-sheet.js';
import { openNewWorkout } from './workout-sheet.js';
import { openNewWater } from './water-sheet.js';
import {
  WEIGHT_CHANGED, weightTrend, trendRange, listWeighInsInRange, latestWeighIn, formatKg, formatKgChange,
} from './weight.js';
import { openNewWeight } from './weight-sheet.js';
import { showToast, showUndoToast } from './toast.js';
import { SETTINGS_CHANGED } from './settings.js';
import { DAY_CHANGED } from './day-watch.js';
import { newId } from './db.js';
import {
  dateKey, dayRange, weekRange, weekDays, formatAgo, formatDuration,
} from './time.js';

const MINUTE = 60000;

let els = null;
let active = false;
let renderToken = 0;
let minuteTimer = null;
let quickSignature = '';

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// --- Water --------------------------------------------------------------------------

async function renderWater(token) {
  const [start, end] = dayRange(dateKey(Date.now()));
  const total = await waterTotal(start, end);
  if (token !== renderToken) return;
  const goal = getWaterGoal();

  els.waterTotal.textContent = goal
    ? `${formatMlNumber(total)} / ${formatMl(goal)}`
    : formatMl(total);
  els.waterMeter.hidden = !goal;
  if (goal) {
    const fraction = Math.min(1, total / goal);
    els.waterFill.style.transform = `scaleX(${fraction})`;
    els.waterMeter.classList.toggle('is-complete', total >= goal);
    els.waterMeter.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    els.waterMeter.setAttribute('aria-valuetext', `${formatMl(total)} of ${formatMl(goal)}`);
  }

  // Rebuilt only when the sizes change, so a quick second tap never lands
  // on a button that was just replaced.
  const bottles = getBottles();
  const signature = JSON.stringify(bottles);
  if (signature === quickSignature) return;
  quickSignature = signature;
  const buttons = bottles.map((b) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-add-button';
    btn.dataset.ml = String(b.ml);
    const amount = document.createElement('span');
    amount.className = 'quick-add-amount';
    amount.textContent = `+${formatMl(b.ml)}`;
    btn.append(amount);
    if (b.name) {
      const name = document.createElement('span');
      name.className = 'quick-add-name';
      name.textContent = b.name;
      btn.append(name);
    }
    btn.setAttribute('aria-label', `Add ${formatMl(b.ml)}${b.name ? `, ${b.name}` : ''}`);
    return btn;
  });
  const other = document.createElement('button');
  other.type = 'button';
  other.className = 'quick-add-button';
  other.dataset.other = '';
  other.textContent = 'Other';
  other.setAttribute('aria-label', 'Add another amount');
  els.waterQuick.replaceChildren(...buttons, other);
}

async function quickAdd(ml) {
  const id = newId();
  try {
    await saveWater({ id, takenAt: Date.now(), ml }); // dispatches WATER_CHANGED
  } catch (err) {
    console.warn('Water quick-add failed:', err);
    showToast(err?.name === 'QuotaExceededError' ? 'Storage is full, so the water was not saved.' : "Couldn't add the water. Try again.");
    return;
  }
  showUndoToast(`Added ${formatMl(ml)}`, {
    undo: () => deleteWater(id),
    undoneMessage: `Removed ${formatMl(ml)}`,
  });
}

// --- Meals --------------------------------------------------------------------------

async function renderMeals(token) {
  const now = Date.now();
  const [start, end] = dayRange(dateKey(now));
  const [today, [last]] = await Promise.all([
    listMealsInRange(start, end),
    listMealsNewestFirst({ limit: 1 }),
  ]);
  if (token !== renderToken) return;

  els.mealsCount.textContent = today.length ? `${plural(today.length, 'meal', 'meals')} today` : 'No meals yet today';
  els.mealsLast.hidden = !last;
  if (last) els.mealsLast.textContent = `Last: ${describeMeal(last).title} · ${formatAgo(last.takenAt, now)}`;

  const steps = today.map((m) => feelingStep('meal', m.feeling)).filter(Boolean);
  els.mealsFeelings.hidden = steps.length === 0;
  els.mealsFeelings.replaceChildren(...steps.map((s) => {
    const span = document.createElement('span');
    span.textContent = s.emoji;
    return span;
  }));
  els.mealsFeelings.setAttribute('aria-label', `Feelings today: ${steps.map((s) => s.word).join(', ')}`);
}

// --- Workouts -----------------------------------------------------------------------

async function renderWorkouts(token) {
  const now = Date.now();
  const [start, end] = weekRange(now);
  const [week, last] = await Promise.all([listWorkoutsInRange(start, end), latestWorkout()]);
  if (token !== renderToken) return;

  const minutes = week.reduce((sum, w) => sum + (w.durationMin ?? 0), 0);
  els.workoutsWeek.textContent = week.length
    ? `This week: ${plural(week.length, 'workout', 'workouts')}${minutes ? ` · ${formatDuration(minutes * MINUTE).replace(/ 0m$/, '')}` : ''}`
    : 'No workouts this week';
  els.workoutsLast.hidden = !last;
  if (last) els.workoutsLast.textContent = `Last: ${last.title} · ${formatAgo(last.takenAt, now)}`;

  const done = new Set(week.map((w) => dateKey(w.takenAt)));
  const todayKey = dateKey(now);
  const days = weekDays(now);
  els.workoutsDots.replaceChildren(...days.map((day) => {
    const dot = document.createElement('span');
    dot.className = 'week-day';
    dot.classList.toggle('is-done', done.has(day.key));
    dot.classList.toggle('is-today', day.key === todayKey);
    const mark = document.createElement('span');
    mark.className = 'week-dot';
    const label = document.createElement('span');
    label.className = 'week-label';
    label.textContent = day.label.slice(0, 1);
    dot.append(mark, label);
    return dot;
  }));
  const doneDays = days.filter((d) => done.has(d.key)).map((d) => d.label);
  els.workoutsDots.setAttribute('aria-label', doneDays.length
    ? `Workout days this week: ${doneDays.join(', ')}`
    : 'No workout days this week yet');
}

// --- Weight -------------------------------------------------------------------------

const SPARK = { width: 120, height: 40, pad: 4, minSpanKg: 1 };

// Draws the rolling-average points into the sparkline (viewBox 120 x 40).
// x follows the day, so gaps keep their width; the y scale spans at least
// SPARK.minSpanKg, so a 0.1 kg wobble isn't drawn as a cliff.
function drawSparkline(points) {
  // An <svg> has no `hidden` property: toggle the attribute.
  els.weightSpark.toggleAttribute('hidden', points.length < 2);
  if (points.length < 2) return;
  const { width, height, pad, minSpanKg } = SPARK;
  const first = points[0].index;
  const last = points[points.length - 1].index;
  const xSpan = Math.max(1, last - first);
  let lo = Math.min(...points.map((p) => p.kg));
  let hi = Math.max(...points.map((p) => p.kg));
  if (hi - lo < minSpanKg) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpanKg / 2;
    hi = mid + minSpanKg / 2;
  }
  const xy = points.map((p) => [
    pad + ((p.index - first) / xSpan) * (width - 2 * pad),
    pad + ((hi - p.kg) / (hi - lo)) * (height - 2 * pad),
  ]);
  els.weightLine.setAttribute('points', xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
  const [lx, ly] = xy[xy.length - 1];
  els.weightDot.setAttribute('cx', lx.toFixed(1));
  els.weightDot.setAttribute('cy', ly.toFixed(1));
}

async function renderWeight(token) {
  const now = Date.now();
  const [start, end] = trendRange(now);
  const [records, last] = await Promise.all([listWeighInsInRange(start, end), latestWeighIn()]);
  if (token !== renderToken) return;

  const trend = weightTrend(records, now);
  els.weightLast.hidden = !last;
  if (last) els.weightLast.textContent = `Last: ${formatKg(last.kg)} · ${formatAgo(last.takenAt, now)}`;

  if (!last) {
    els.weightStat.textContent = 'No weigh-ins yet';
    els.weightLabel.hidden = true;
    els.weightChange.hidden = true;
  } else if (trend.average === null) {
    // Never a single reading as the headline: the reading is the "Last" line.
    els.weightStat.textContent = 'No trend yet';
    els.weightLabel.hidden = false;
    els.weightLabel.textContent = 'Log a few more days for a trend';
    els.weightChange.hidden = true;
  } else {
    els.weightStat.textContent = formatKg(trend.average);
    els.weightLabel.hidden = false;
    els.weightLabel.textContent = '7-day average';
    els.weightChange.hidden = trend.change === null;
    if (trend.change !== null) {
      const change = formatKgChange(trend.change);
      els.weightChange.textContent = change ? `${change} vs last week` : 'No change vs last week';
    }
  }
  drawSparkline(trend.points);
}

// --- Lifecycle ----------------------------------------------------------------------

async function render() {
  if (!active) return;
  const token = ++renderToken;
  try {
    await Promise.all([renderWater(token), renderMeals(token), renderWorkouts(token), renderWeight(token)]);
  } catch (err) {
    console.warn('Could not update the dashboard:', err);
  }
}

function startMinuteTimer() {
  clearInterval(minuteTimer);
  minuteTimer = null;
  if (active && document.visibilityState === 'visible') minuteTimer = setInterval(render, MINUTE);
}

export function initDashboard() {
  els = {
    waterTotal: document.getElementById('widget-water-total'),
    waterMeter: document.getElementById('widget-water-meter'),
    waterFill: document.querySelector('#widget-water-meter .meter-fill'),
    waterQuick: document.getElementById('widget-water-quick'),
    mealsCount: document.getElementById('widget-meals-count'),
    mealsLast: document.getElementById('widget-meals-last'),
    mealsFeelings: document.getElementById('widget-meals-feelings'),
    workoutsWeek: document.getElementById('widget-workouts-week'),
    workoutsLast: document.getElementById('widget-workouts-last'),
    workoutsDots: document.getElementById('widget-workouts-days'),
    weightStat: document.getElementById('widget-weight-stat'),
    weightLabel: document.getElementById('widget-weight-label'),
    weightChange: document.getElementById('widget-weight-change'),
    weightLast: document.getElementById('widget-weight-last'),
    weightSpark: document.getElementById('widget-weight-spark'),
    weightLine: document.querySelector('#widget-weight-spark .sparkline-line'),
    weightDot: document.querySelector('#widget-weight-spark .sparkline-dot'),
  };
  if (!els.waterTotal) return;

  els.waterQuick.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if ('other' in btn.dataset) openNewWater();
    else quickAdd(Number(btn.dataset.ml));
  });
  document.getElementById('widget-meals-log').addEventListener('click', openNewMeal);
  document.getElementById('widget-workouts-log').addEventListener('click', openNewWorkout);
  document.getElementById('widget-weight-log').addEventListener('click', openNewWeight);

  for (const name of [MEALS_CHANGED, WORKOUTS_CHANGED, FASTS_CHANGED, WATER_CHANGED, WEIGHT_CHANGED, DAY_CHANGED]) {
    window.addEventListener(name, render);
  }
  window.addEventListener(SETTINGS_CHANGED, (event) => {
    const key = event.detail?.key;
    if (key === 'waterBottles' || key === 'waterGoalMl') render();
  });
  const onResume = () => {
    startMinuteTimer();
    if (document.visibilityState === 'visible') render();
  };
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('pageshow', onResume);

  window.addEventListener('viewchange', (event) => {
    active = event.detail?.view === 'home';
    if (active) render();
    else renderToken += 1;
    startMinuteTimer();
  });
}
