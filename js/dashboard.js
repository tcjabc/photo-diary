// Home dashboard: the Water, Meals and Workouts widgets (the Fast widget
// above them is js/fast-card.js). Fixed order, no customisation (v1).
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
//
// Buttons sit outside the links, so a button never navigates and a link
// never logs anything.
//
// Re-renders while Home is showing: on entering Home, on any meal,
// workout, fast or water change, on water settings changes, on resume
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
import { showToast } from './toast.js';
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
  showToast(`Added ${formatMl(ml)}`, {
    action: {
      label: 'Undo',
      run: () => deleteWater(id)
        .then(() => showToast(`Removed ${formatMl(ml)}`, { duration: 3000 }))
        .catch((err) => console.warn('Undo failed:', err)),
    },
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

// --- Lifecycle ----------------------------------------------------------------------

async function render() {
  if (!active) return;
  const token = ++renderToken;
  try {
    await Promise.all([renderWater(token), renderMeals(token), renderWorkouts(token)]);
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

  for (const name of [MEALS_CHANGED, WORKOUTS_CHANGED, FASTS_CHANGED, WATER_CHANGED, DAY_CHANGED]) {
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
