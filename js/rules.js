// Weekly rules: one short adjustment rule per week, plus whether it was
// followed. No DOM; js/review.js (the review screen) and the Home review
// widget (js/dashboard.js) own the UI.
//
// Record (store `rules`, which has existed since DB version 1 with a
// `weekStart` index and was never written before; no version bump):
//   { id: 'rule-YYYY-MM-DD', weekStart: 'YYYY-MM-DD' (a local Monday),
//     text (trimmed, 1-RULE_MAX characters),
//     followed: 'yes' | 'partly' | 'no' | null }
// The id is derived from weekStart, so there is exactly one rule per week,
// and a restore (merge by id) can never add a second rule for a week.
//
// Every write dispatches RULES_CHANGED on window
// (detail { action: 'save'|'followed'|'delete'|'import', weekStart }).
import { STORES, get, getAll, put, remove } from './db.js';

export const RULES_CHANGED = 'rules-changed';

export function notifyRulesChanged(detail) {
  window.dispatchEvent(new CustomEvent(RULES_CHANGED, { detail }));
}

export const RULE_MAX = 140;
export const FOLLOWED = Object.freeze([
  { value: 'yes', label: 'Yes' },
  { value: 'partly', label: 'Partly' },
  { value: 'no', label: 'No' },
]);

// Tappable examples on the review screen (they only fill the field).
export const RULE_EXAMPLES = Object.freeze([
  'Finish eating by 19:00',
  'Log water before lunch',
  'One workout midweek',
]);

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

// A real calendar date that falls on a Monday.
export function isMondayKey(key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d && date.getDay() === 1;
}

export function ruleId(weekStart) {
  return `rule-${weekStart}`;
}

// Trimmed text, or '' (whitespace only counts as empty).
export function normalizeRuleText(text) {
  return typeof text === 'string' ? text.trim() : '';
}

export function isValidFollowed(value) {
  return value === null || value === undefined || FOLLOWED.some((f) => f.value === value);
}

// Restore check: the full shape, with the id matching its week.
export function isValidRuleRecord(r) {
  if (!r || !isMondayKey(r.weekStart) || r.id !== ruleId(r.weekStart)) return false;
  const text = normalizeRuleText(r.text);
  return text.length > 0 && text.length <= RULE_MAX && text === r.text && isValidFollowed(r.followed);
}

export function getRule(weekStart) {
  return get(STORES.rules, ruleId(weekStart));
}

export function listRules() {
  return getAll(STORES.rules);
}

// Creates or updates the week's rule text, keeping `followed`.
export async function saveRuleText(weekStart, text) {
  const clean = normalizeRuleText(text);
  if (!isMondayKey(weekStart) || !clean || clean.length > RULE_MAX) throw new Error('Invalid rule');
  const existing = await getRule(weekStart);
  const record = { id: ruleId(weekStart), weekStart, text: clean, followed: existing?.followed ?? null };
  await put(STORES.rules, record);
  notifyRulesChanged({ action: 'save', weekStart });
  return record;
}

// Sets (or clears, with null) whether the week's rule was followed.
export async function setFollowed(weekStart, followed) {
  if (!isValidFollowed(followed)) throw new Error('Invalid value');
  const existing = await getRule(weekStart);
  if (!existing) return null;
  const record = { ...existing, followed: followed ?? null };
  await put(STORES.rules, record);
  notifyRulesChanged({ action: 'followed', weekStart });
  return record;
}

export async function deleteRule(weekStart) {
  await remove(STORES.rules, ruleId(weekStart));
  notifyRulesChanged({ action: 'delete', weekStart });
}
