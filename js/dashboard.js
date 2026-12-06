// Home dashboard: the Water, Meals, Workouts and Weight widgets (the Fast
// widget above them is js/fast-card.js). Fixed order, no customisation.
// The widget skeletons are in index.html; this module fills them.
//
//   Water     the daily bottle's fill and "600 ml left in Daily bottle",
//             today's derived intake vs the goal ("1,250 / 2,000 ml", a bar
//             unless the goal is 0; js/water-levels.js), Log level (the
//             level sheet), Refill (logs a refill now, with an Undo toast)
//             and Add ml (the sheet's amount form). The title links to Diet.
//   Meals     today's count, "Last: Snack · 2h ago", "2 of 3 in window"
//             (today's meals with fast context, while the window flags are
//             on; js/window-flags.js), today's feeling emojis in time
//             order, Log meal. The body links to Diet.
//   Workouts  "This week: 3 workouts · 2h 10m" (Mon-Sun, local calendar
//             week), the last workout, Mon-Sun day dots, Log workout.
//             The body links to Workouts.
//   Weight    the 7-day average ("72.1 kg", never a single reading), the
//             change vs the week before, a sparkline of the average over
//             the last 28 days, the last reading as secondary text, Log
//             weight. Trend rules are in js/weight.js. The body links to
//             Diet.
//   Review    this week's rule ("Rule: …", or "Set a rule for this week")
//             and a one-line headline ("This week: 3 of 4 fasts
//             completed"); the whole widget links to #review. On any day
//             of the week, while this week has no rule, last week had data
//             and the review hasn't shown last week yet (the
//             reviewNudgeSeenWeek setting, js/review.js), it reads "Review
//             last week" and links to #review/<last Monday>. Last week is
//             only loaded when that nudge could show. No badge, no
//             notification, no dismiss.
//
// Buttons sit outside the links, so a button never navigates and a link
// never logs anything.
//
// Re-renders while Home is showing: on entering Home, on any meal,
// workout, fast, water, weight or rule change, on daily bottle, goal or
// review-seen (reviewNudgeSeenWeek) changes, on resume
// (visibilitychange, pageshow), when the date rolls over (DAY_CHANGED from
// js/day-watch.js, so "today" and "this week" move on) and once a minute
// (the "2h ago" texts).
import { MEALS_CHANGED, listMealsInRange, listMealsNewestFirst, describeMeal } from './meals.js';
import { WORKOUTS_CHANGED, listWorkoutsInRange, latestWorkout } from './workouts.js';
import { FASTS_CHANGED, listAllFasts, getMealWindowFlag, WINDOW_FLAG } from './fasts.js';
import { windowFlagsShown, WINDOW_FLAGS_CHANGED } from './window-flags.js';
import {
  WATER_CHANGED, getWaterGoal, getDailyBottle, waterDay, saveWater, deleteWater, formatMl, formatMlNumber,
} from './water.js';
import { setBottleFill } from './level-control.js';
import { feelingStep } from './feelings.js';
import { openNewMeal } from './meal-sheet.js';
import { openNewWorkout } from './workout-sheet.js';
import { openNewWater, openNewWaterAmount } from './water-sheet.js';
import {
  WEIGHT_CHANGED, weightTrend, trendRange, listWeighInsInRange, latestWeighIn, formatKg, formatKgChange,
} from './weight.js';
import { openNewWeight } from './weight-sheet.js';
import { showToast, showUndoToast } from './toast.js';
import { SETTINGS_CHANGED } from './settings.js';
import { DAY_CHANGED } from './day-watch.js';
import { loadWeek, isNudgeSeen, NUDGE_SEEN_SETTING } from './review.js';
import { weekKey } from './review-metrics.js';
import { RULES_CHANGED, getRule } from './rules.js';
import { newId } from './db.js';
import {
  dateKey, dayRange, weekRange, weekDays, formatAgo, formatDuration, addDays,
} from './time.js';

const MINUTE = 60000;

let els = null;
let active = false;
let renderToken = 0;
let minuteTimer = null;

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// --- Water --------------------------------------------------------------------------

async function renderWater(token) {
  const day = await waterDay(Date.now());
  if (token !== renderToken) return;
  const goal = getWaterGoal();
  const bottle = getDailyBottle();

  els.waterTotal.textContent = goal
    ? `${formatMlNumber(day.total)} / ${formatMl(goal)}`
    : formatMl(day.total);
  els.waterLevel.textContent = `${formatMl(day.level)} left in ${bottle.name}`;
  setBottleFill(els.waterBottle, day.level / day.capacityMl);
  els.waterMeter.hidden = !goal;
  if (goal) {
    const fraction = Math.min(1, day.total / goal);
    els.waterFill.style.transform = `scaleX(${fraction})`;
    els.waterMeter.classList.toggle('is-complete', day.total >= goal);
    els.waterMeter.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    els.waterMeter.setAttribute('aria-valuetext', `${formatMl(day.total)} of ${formatMl(goal)}`);
  }
}

// The widget's Refill: logs a refill now, with Undo.
async function refillNow() {
  const record = { id: newId(), takenAt: Date.now(), createdAt: Date.now(), kind: 'refill', capacityMl: getDailyBottle().capacityMl };
  try {
    await saveWater(record); // dispatches WATER_CHANGED
  } catch (err) {
    console.warn('Refill failed:', err);
    showToast(err?.name === 'QuotaExceededError' ? 'Storage is full, so the refill was not saved.' : "Couldn't log the refill. Try again.");
    return;
  }
  showUndoToast(`Refilled ${getDailyBottle().name}`, {
    undo: () => deleteWater(record.id),
    undoneMessage: 'Removed the refill',
  });
}

// --- Meals --------------------------------------------------------------------------

async function renderMeals(token) {
  const now = Date.now();
  const [start, end] = dayRange(dateKey(now));
  const [today, [last], fasts] = await Promise.all([
    listMealsInRange(start, end),
    listMealsNewestFirst({ limit: 1 }),
    listAllFasts(),
  ]);
  if (token !== renderToken) return;

  // "2 of 3 in window": today's meals that have fast context.
  const settings = { showWindowFlags: windowFlagsShown() };
  const flags = today.map((m) => getMealWindowFlag(m, fasts, settings)).filter(Boolean);
  const inside = flags.filter((f) => f.flag === WINDOW_FLAG.INSIDE).length;
  els.mealsWindow.hidden = flags.length === 0;
  els.mealsWindow.textContent = flags.length ? `${inside} of ${flags.length} in window` : '';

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

// --- Weekly review -----------------------------------------------------------------

async function renderReview(token) {
  const now = Date.now();
  const thisWeek = weekKey(now);
  const lastWeek = addDays(thisWeek, -7);
  // Cheap checks first: this week's rule (one read) and the seen marker.
  // Last week is only loaded when the nudge could show; the next week's
  // rule is never needed here.
  const [rule, current] = await Promise.all([
    getRule(thisWeek),
    loadWeek(thisWeek, now, { rules: false }),
  ]);
  if (token !== renderToken) return;
  const couldNudge = !rule && !isNudgeSeen(lastWeek);
  const previous = couldNudge ? await loadWeek(lastWeek, now, { rules: false }) : null;
  if (token !== renderToken) return;

  const nudge = couldNudge && previous?.summary.hasData;
  if (nudge) {
    els.reviewLink.setAttribute('href', `#review/${lastWeek}`);
    els.reviewRule.textContent = 'Review last week';
    els.reviewHeadline.textContent = `Last week: ${previous.summary.headline}. Then set a rule for this week.`;
    return;
  }
  els.reviewLink.setAttribute('href', '#review');
  els.reviewRule.textContent = rule ? `Rule: ${rule.text}` : 'Set a rule for this week';
  els.reviewHeadline.textContent = current.summary.headline
    ? `This week: ${current.summary.headline}` : 'Nothing logged yet this week';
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
    await Promise.all([renderWater(token), renderMeals(token), renderWorkouts(token), renderWeight(token), renderReview(token)]);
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
    waterLevel: document.getElementById('widget-water-level'),
    waterBottle: document.getElementById('widget-water-bottle'),
    mealsCount: document.getElementById('widget-meals-count'),
    mealsLast: document.getElementById('widget-meals-last'),
    mealsWindow: document.getElementById('widget-meals-window'),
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
    reviewLink: document.getElementById('widget-review-link'),
    reviewRule: document.getElementById('widget-review-rule'),
    reviewHeadline: document.getElementById('widget-review-headline'),
  };
  if (!els.waterTotal) return;

  document.getElementById('widget-water-log').addEventListener('click', openNewWater);
  document.getElementById('widget-water-refill').addEventListener('click', refillNow);
  document.getElementById('widget-water-add').addEventListener('click', openNewWaterAmount);
  document.getElementById('widget-meals-log').addEventListener('click', openNewMeal);
  document.getElementById('widget-workouts-log').addEventListener('click', openNewWorkout);
  document.getElementById('widget-weight-log').addEventListener('click', openNewWeight);

  for (const name of [
    MEALS_CHANGED, WORKOUTS_CHANGED, FASTS_CHANGED, WATER_CHANGED, WEIGHT_CHANGED, DAY_CHANGED, WINDOW_FLAGS_CHANGED,
    RULES_CHANGED,
  ]) {
    window.addEventListener(name, render);
  }
  window.addEventListener(SETTINGS_CHANGED, (event) => {
    const key = event.detail?.key;
    if (key === 'dailyBottle' || key === 'waterGoalMl' || key === NUDGE_SEEN_SETTING) render();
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
