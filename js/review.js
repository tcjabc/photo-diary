// Weekly review (#review, #review/YYYY-MM-DD): a Monday-to-Sunday summary
// and the weekly rule. No tab of its own: js/app.js keeps Home highlighted
// and the FAB is hidden here.
//
// - Figures come from js/review-metrics.js (pure); this module loads the
//   records (loadWeek, also used by the Home widget) and renders them.
//   Nothing but the rule is stored.
// - Week navigation: Previous / Next replace the hash (no history entry
//   per week). Next stops at the current week ("This week so far"),
//   Previous at the week of the oldest entry or rule. A bad or future week
//   in the hash shows the current week.
// - Back: history.back() when the review was opened from another view,
//   otherwise Home (a bookmarked or reloaded #review).
// - Rule section: the viewed week's rule with "Did you follow it?" (Yes /
//   Partly / No chips; tapping the selected one clears it), then the rule
//   for the following week: a 140-character field, example chips that
//   fill it, Save and Delete (with a confirm). See js/rules.js.
// - Re-renders while showing on any entry, rule, window flag or water
//   setting change, at midnight and on resume.
// - Showing last week (the week before the current one) records it in the
//   `reviewNudgeSeenWeek` setting, which ends the Home "Review last week"
//   nudge (js/dashboard.js). Set when the view is entered or navigated to
//   that week, not on every render; a new week needs no cleanup.
import {
  weekKey, weekWindow, weekSummary,
} from './review-metrics.js';
import {
  getRule, listRules, saveRuleText, deleteRule, setFollowed, normalizeRuleText,
  RULE_MAX, FOLLOWED, RULE_EXAMPLES, RULES_CHANGED, isMondayKey,
} from './rules.js';
import { STORES, getAll, getPageByIndex } from './db.js';
import { listMealsInRange, MEALS_CHANGED } from './meals.js';
import { listWorkoutsInRange, formatMinutes, WORKOUTS_CHANGED } from './workouts.js';
import { listAllFasts, FASTS_CHANGED } from './fasts.js';
import {
  listWaterInRange, getDailyBottle, getWaterGoal, formatMl, WATER_CHANGED,
} from './water.js';
import { listWeighInsInRange, formatKg, formatKgChange, WEIGHT_CHANGED } from './weight.js';
import { windowFlagsShown, WINDOW_FLAGS_CHANGED } from './window-flags.js';
import { SETTINGS_CHANGED, getSetting, setSetting } from './settings.js';
import { DAY_CHANGED } from './day-watch.js';
import { showToast } from './toast.js';
import { addDays, dayRange, formatDuration } from './time.js';

// --- Data -----------------------------------------------------------------------------

// The setting that remembers which "last week" the review has shown.
export const NUDGE_SEEN_SETTING = 'reviewNudgeSeenWeek';

// True when the review has shown week `lastWeek` (the Monday key of the
// week before the current one). A marker from an older week is not a match.
export function isNudgeSeen(lastWeek) {
  return getSetting(NUDGE_SEEN_SETTING) === lastWeek;
}

// Records that the review is showing week `key`, if that is last week.
function markNudgeSeen(key) {
  const lastWeek = addDays(weekKey(Date.now()), -7);
  if (key !== lastWeek || isNudgeSeen(lastWeek)) return;
  setSetting(NUDGE_SEEN_SETTING, lastWeek);
}

// Everything the review of week `key` needs: { summary, rule, nextRule }.
// Weigh-ins are read from 14 days before the week (the 7-day averages at
// its end and a week earlier); water from the day before the week (Monday's
// carry-in); fasts are all read (window flags). With `rules: false` the
// week's rule and the next week's rule aren't read (both null): the Home
// widget reads this week's rule itself.
export async function loadWeek(key, now = Date.now(), { rules = true } = {}) {
  const week = weekWindow(key, now);
  const [weightStart] = dayRange(addDays(key, -14));
  const [waterStart] = dayRange(addDays(key, -1));
  const [fasts, meals, workouts, water, weighIns, rule, nextRule] = await Promise.all([
    listAllFasts(),
    listMealsInRange(week.start, week.end),
    listWorkoutsInRange(week.start, week.end),
    listWaterInRange(waterStart, week.end),
    listWeighInsInRange(weightStart, week.end),
    rules ? getRule(key) : null,
    rules ? getRule(addDays(key, 7)) : null,
  ]);
  const summary = weekSummary(key, { fasts, meals, workouts, water, weighIns }, {
    now,
    capacityMl: getDailyBottle().capacityMl,
    goalMl: getWaterGoal(),
    showWindowFlags: windowFlagsShown(),
  });
  return { summary, rule: rule ?? null, nextRule: nextRule ?? null };
}

// The Monday of the oldest entry or rule, or null when there is none.
async function earliestWeekKey() {
  const first = (store) => getPageByIndex(store, 'takenAt', { limit: 1 }).then(([r]) => r?.takenAt ?? null);
  const [meal, water, weighIn, fasts, workouts, rules] = await Promise.all([
    first(STORES.meals), first(STORES.water), first(STORES.weighIns),
    getAll(STORES.fasts), getAll(STORES.workouts), listRules(),
  ]);
  const times = [meal, water, weighIn, ...fasts.map((f) => f.startedAt), ...workouts.map((w) => w.takenAt)]
    .filter(Number.isFinite);
  const keys = [...(times.length ? [weekKey(Math.min(...times))] : []), ...rules.map((r) => r.weekStart).filter(isMondayKey)];
  return keys.length ? keys.sort()[0] : null;
}

// --- Wording --------------------------------------------------------------------------

const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const weekdayDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

function keyDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// "23 – 29 Nov", "30 Nov – 6 Dec", "28 Dec 2026 – 3 Jan 2027".
export function formatWeekDates(key, now = Date.now()) {
  const start = keyDate(key);
  const end = keyDate(addDays(key, 6));
  const thisYear = new Date(now).getFullYear();
  if (start.getFullYear() !== end.getFullYear() || start.getFullYear() !== thisYear) {
    return `${dayMonthYear.format(start)} – ${dayMonthYear.format(end)}`;
  }
  if (start.getMonth() === end.getMonth()) return `${start.getDate()} – ${dayMonth.format(end)}`;
  return `${dayMonth.format(start)} – ${dayMonth.format(end)}`;
}

// "This week so far", "Last week" or "Week of 16 Nov".
export function weekTitle(key, now = Date.now()) {
  const current = weekKey(now);
  if (key === current) return 'This week so far';
  if (key === addDays(current, -7)) return 'Last week';
  return `Week of ${dayMonth.format(keyDate(key))}`;
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function stepText(avg) {
  return `${avg.step.emoji} ${avg.step.word}`;
}

// Card content for each section: { title, stat, detail, facts, empty }.
function cards(summary) {
  const { fasting, eating, workouts, water, weight, week } = summary;
  const out = [];

  const fastFacts = [];
  if (fasting.averageMs !== null) fastFacts.push({ term: 'Average', value: formatDuration(fasting.averageMs) });
  if (fasting.longestMs !== null) fastFacts.push({ term: 'Longest', value: formatDuration(fasting.longestMs) });
  if (fasting.inProgress) fastFacts.push({ term: 'In progress', value: plural(fasting.inProgress, 'fast', 'fasts') });
  out.push({
    title: 'Fasting',
    stat: fasting.total ? `${fasting.completed} of ${plural(fasting.total, 'fast', 'fasts')} completed` : '',
    detail: fasting.total ? `Goal reached in ${Math.round(fasting.goalRate * 100)}%` : '',
    facts: fastFacts,
    empty: fasting.total || fasting.inProgress ? '' : 'No fasts ended this week.',
  });

  const eatFacts = [];
  if (eating.withContext) eatFacts.push({ term: 'In window', value: `${eating.inWindow} of ${plural(eating.withContext, 'meal', 'meals')}` });
  if (eating.feeling) eatFacts.push({ term: 'Feeling', value: `${stepText(eating.feeling)} (average of ${eating.feeling.count})`, words: `${eating.feeling.step.word}, average of ${eating.feeling.count}` });
  out.push({
    title: 'Eating',
    stat: eating.count ? plural(eating.count, 'meal', 'meals') : '',
    detail: '',
    facts: eatFacts,
    empty: eating.count ? '' : 'No meals logged this week.',
  });

  const workFacts = [];
  if (workouts.minutes) workFacts.push({ term: 'Total time', value: formatMinutes(workouts.minutes) });
  if (workouts.effort) workFacts.push({ term: 'Effort', value: `${stepText(workouts.effort)} (average of ${workouts.effort.count})`, words: `${workouts.effort.step.word}, average of ${workouts.effort.count}` });
  out.push({
    title: 'Workouts',
    stat: workouts.count ? plural(workouts.count, 'workout', 'workouts') : '',
    detail: '',
    facts: workFacts,
    empty: workouts.count ? '' : 'No workouts logged this week.',
  });

  const waterFacts = [];
  if (water.goalDays !== null && water.daysLogged) {
    waterFacts.push({ term: 'Goal met', value: `${water.goalDays} of ${plural(water.daysLogged, 'day', 'days')}` });
  }
  out.push({
    title: 'Water',
    stat: water.daysLogged ? `${formatMl(water.averageMl)} a day` : '',
    detail: water.daysLogged ? `Average over ${plural(water.daysLogged, 'logged day', 'logged days')}` : '',
    facts: waterFacts,
    empty: water.daysLogged ? '' : 'No water logged this week.',
  });

  let weightStat = '';
  let weightDetail = '';
  const weightFacts = [];
  if (weight.average !== null) {
    weightStat = formatKg(weight.average);
    weightDetail = week.isCurrent ? '7-day average today' : `7-day average on ${weekdayDay.format(keyDate(week.lastDay))}`;
    if (weight.change !== null) {
      const change = formatKgChange(weight.change);
      weightFacts.push({ term: 'Change', value: change ? `${change} vs the week before` : 'No change vs the week before' });
    }
  }
  out.push({
    title: 'Weight',
    stat: weightStat,
    detail: weightDetail,
    facts: weightFacts,
    empty: weight.average !== null ? ''
      : weight.readings ? `Not enough data for an average yet (${plural(weight.readings, 'weigh-in', 'weigh-ins')} this week).`
        : 'Not enough data: no weigh-ins this week.',
  });
  return out;
}

// --- View -----------------------------------------------------------------------------

let els = null;
let active = false;
let currentKey = null;   // the week being shown
let previous = null;     // the view shown before the review (viewchange)
let renderToken = 0;
let shown = null;        // { key, rule, nextRule } as last rendered

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderCards(summary) {
  const frag = document.createDocumentFragment();
  for (const c of cards(summary)) {
    const section = el('section', 'card review-card');
    const id = `review-card-${c.title.toLowerCase()}`;
    section.setAttribute('aria-labelledby', id);
    const h2 = el('h2', '', c.title);
    h2.id = id;
    section.append(h2);
    if (c.stat) section.append(el('p', 'review-stat', c.stat));
    if (c.detail) section.append(el('p', 'review-detail', c.detail));
    if (c.facts.length) {
      const dl = el('dl', 'entry-facts review-facts');
      for (const fact of c.facts) {
        const row = el('div');
        const dd = el('dd', '', fact.value);
        if (fact.words) dd.setAttribute('aria-label', fact.words);
        row.append(el('dt', '', fact.term), dd);
        dl.append(row);
      }
      section.append(dl);
    }
    if (c.empty) section.append(el('p', 'review-empty', c.empty));
    frag.append(section);
  }
  els.cards.replaceChildren(frag);
}

function ruleHeadings(key, now) {
  const current = weekKey(now);
  const next = addDays(key, 7);
  return {
    rule: key === current ? "This week's rule" : key === addDays(current, -7) ? "Last week's rule" : "That week's rule",
    next: next === current ? 'Rule for this week' : next > current ? 'Rule for next week' : 'Rule for the following week',
    nextKey: next,
  };
}

function renderRule(rule) {
  els.ruleText.hidden = !rule;
  els.ruleText.textContent = rule?.text ?? '';
  els.ruleEmpty.hidden = Boolean(rule);
  els.followedField.hidden = !rule;
  for (const chip of els.followed.children) {
    chip.setAttribute('aria-pressed', String(rule?.followed === chip.dataset.value));
  }
}

function updateCount() {
  els.count.textContent = `${els.input.value.length} / ${RULE_MAX}`;
}

function setRuleError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
  if (message) els.input.setAttribute('aria-invalid', 'true');
  else els.input.removeAttribute('aria-invalid');
}

// The next-week editor; `resetField` refills the input from the stored rule
// (on a new week, after Save or Delete), otherwise typing is kept.
function renderNextRule(nextRule, resetField) {
  if (resetField) {
    els.input.value = nextRule?.text ?? '';
    setRuleError('');
  }
  els.remove.hidden = !nextRule;
  els.save.textContent = nextRule ? 'Save changes' : 'Save rule';
  updateCount();
}

async function render({ resetField = false } = {}) {
  if (!active) return;
  const token = ++renderToken;
  const now = Date.now();
  const thisWeek = weekKey(now);
  let data;
  let earliest;
  try {
    [data, earliest] = await Promise.all([loadWeek(currentKey, now), earliestWeekKey()]);
  } catch (err) {
    console.warn('Could not load the weekly review:', err);
    if (token !== renderToken || !active) return;
    els.cards.replaceChildren(el('p', 'card placeholder', "Couldn't load this week. Try reopening the app."));
    return;
  }
  if (token !== renderToken || !active) return;

  const weekChanged = shown?.key !== currentKey;
  els.weekTitle.textContent = weekTitle(currentKey, now);
  els.weekDates.textContent = formatWeekDates(currentKey, now);
  els.prev.disabled = currentKey <= (earliest ?? thisWeek);
  els.next.disabled = currentKey >= thisWeek;
  renderCards(data.summary);
  const headings = ruleHeadings(currentKey, now);
  els.ruleTitle.textContent = headings.rule;
  els.nextTitle.textContent = headings.next;
  renderRule(data.rule);
  renderNextRule(data.nextRule, resetField || weekChanged);
  shown = { key: currentKey, nextKey: headings.nextKey, rule: data.rule, nextRule: data.nextRule };
}

// Week from the hash parameter: a Monday up to the current week, otherwise
// the current week (and the hash is corrected).
function keyFromParam(param) {
  const thisWeek = weekKey(Date.now());
  if (isMondayKey(param) && param <= thisWeek) return param;
  history.replaceState(history.state, '', '#review');
  return thisWeek;
}

function goToWeek(key) {
  currentKey = key;
  markNudgeSeen(key);
  const thisWeek = weekKey(Date.now());
  history.replaceState(history.state, '', key === thisWeek ? '#review' : `#review/${key}`);
  render();
}

function goBack() {
  if (previous) history.back();
  else location.replace('#home');
}

async function onSave(event) {
  event.preventDefault();
  if (!shown) return;
  const text = normalizeRuleText(els.input.value);
  if (!text) {
    setRuleError(shown.nextRule ? 'Write a rule, or delete it.' : 'Write a short rule first.');
    els.input.focus();
    return;
  }
  if (text.length > RULE_MAX) {
    setRuleError(`Keep it to ${RULE_MAX} characters.`);
    return;
  }
  setRuleError('');
  els.save.disabled = true;
  try {
    await saveRuleText(shown.nextKey, text);
    showToast('Rule saved');
    await render({ resetField: true });
  } catch (err) {
    console.warn('Could not save the rule:', err);
    setRuleError("Couldn't save the rule. Try again.");
  } finally {
    els.save.disabled = false;
  }
}

async function onDelete() {
  if (!shown?.nextRule) return;
  if (!window.confirm(`Delete the rule “${shown.nextRule.text}”?`)) return;
  try {
    await deleteRule(shown.nextKey);
    showToast('Rule deleted');
    await render({ resetField: true });
  } catch (err) {
    console.warn('Could not delete the rule:', err);
    setRuleError("Couldn't delete the rule. Try again.");
  }
}

async function onFollowed(event) {
  const chip = event.target.closest('[data-value]');
  if (!chip || !shown?.rule) return;
  const value = shown.rule.followed === chip.dataset.value ? null : chip.dataset.value;
  try {
    await setFollowed(shown.key, value);
  } catch (err) {
    console.warn('Could not save the answer:', err);
  }
}

export function initReview() {
  els = {
    back: document.getElementById('review-back'),
    prev: document.getElementById('review-prev'),
    next: document.getElementById('review-next'),
    weekTitle: document.getElementById('review-week-title'),
    weekDates: document.getElementById('review-week-dates'),
    cards: document.getElementById('review-cards'),
    ruleTitle: document.getElementById('review-rule-title'),
    ruleText: document.getElementById('review-rule-text'),
    ruleEmpty: document.getElementById('review-rule-empty'),
    followedField: document.getElementById('review-followed-field'),
    followed: document.getElementById('review-followed'),
    nextTitle: document.getElementById('review-next-title'),
    form: document.getElementById('review-rule-form'),
    input: document.getElementById('review-rule-input'),
    count: document.getElementById('review-rule-count'),
    examples: document.getElementById('review-examples'),
    error: document.getElementById('review-rule-error'),
    remove: document.getElementById('review-rule-delete'),
    save: document.getElementById('review-rule-save'),
  };
  if (!els.cards) return;

  for (const { value, label } of FOLLOWED) {
    const chip = el('button', 'chip-button', label);
    chip.type = 'button';
    chip.dataset.value = value;
    chip.setAttribute('aria-pressed', 'false');
    els.followed.append(chip);
  }
  for (const text of RULE_EXAMPLES) {
    const chip = el('button', 'chip-button', text);
    chip.type = 'button';
    chip.dataset.example = text;
    els.examples.append(chip);
  }
  els.input.maxLength = RULE_MAX;

  els.back.addEventListener('click', goBack);
  els.prev.addEventListener('click', () => goToWeek(addDays(currentKey, -7)));
  els.next.addEventListener('click', () => goToWeek(addDays(currentKey, 7)));
  els.followed.addEventListener('click', onFollowed);
  els.examples.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-example]');
    if (!chip) return;
    els.input.value = chip.dataset.example;
    updateCount();
    setRuleError('');
    els.input.focus();
  });
  els.input.addEventListener('input', () => {
    updateCount();
    if (!els.error.hidden) setRuleError('');
  });
  els.form.addEventListener('submit', onSave);
  els.remove.addEventListener('click', onDelete);

  const refresh = () => render();
  for (const name of [
    MEALS_CHANGED, FASTS_CHANGED, WORKOUTS_CHANGED, WATER_CHANGED, WEIGHT_CHANGED, RULES_CHANGED,
    WINDOW_FLAGS_CHANGED, DAY_CHANGED,
  ]) {
    window.addEventListener(name, refresh);
  }
  window.addEventListener(SETTINGS_CHANGED, (event) => {
    const key = event.detail?.key;
    if (key === 'waterGoalMl' || key === 'dailyBottle') refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });

  window.addEventListener('viewchange', (event) => {
    const isReview = event.detail?.view === 'review';
    if (isReview) {
      if (!active) previous = event.detail?.previous ?? null;
      active = true;
      const key = keyFromParam(event.detail?.param ?? '');
      if (key !== currentKey) shown = null;
      currentKey = key;
      markNudgeSeen(key);
      render({ resetField: true });
    } else if (active) {
      active = false;
      renderToken += 1;
      shown = null;
    }
  });
}
