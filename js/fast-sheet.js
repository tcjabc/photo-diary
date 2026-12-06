// Fast sheet (<dialog id="fast-sheet">), one dialog with four modes:
//   start        protocol (default from Settings, may be overridden for
//                this fast) + start time (now, or earlier; never future)
//   end          end time (now, or earlier; after the start) with the
//                resulting duration and whether the goal was met. Two
//                chips set the time: "Now" (the default, an untouched
//                field) and "End at goal time (HH:MM)", shown once the
//                goal is GOAL_CHIP_AFTER_MS or more in the past (a fast
//                forgotten after its goal). "End fast, then start a new
//                one" ends it the same way, then opens the start sheet.
//   edit-active  start time + protocol of the running fast; Discard
//   edit-ended   start, end and protocol of an ended fast; Delete
// Writes go through js/fasts.js, which dispatches FASTS_CHANGED; this
// module never refreshes views itself.
//
// Shared sheet plumbing (open/close, backdrop, Escape, draft mirroring,
// keep-exact-time) comes from js/sheet.js. A time field left as it opened
// keeps the exact stored time; in start/end mode an untouched "now" field
// means the moment Start/End is tapped.
//
// Overlaps: the sheet loads every fast when it opens (and again on
// fasts-changed) and refuses times that overlap another fast
// (findOverlap), naming it. js/fasts.js re-checks in the write
// transaction; if that still refuses (another window), the same message
// shows and the sheet stays open.
import {
  getFast, getActiveFast, startFast, endFast, editFast, deleteFast, listAllFasts,
  defaultProtocol, protocolFromMinutes, protocolLabel, fastProgress, isCompleted, FastError,
  findOverlap, overlapMessage, FAST_OVERLAP, FASTS_CHANGED,
} from './fasts.js';
import { requestPersistOnce } from './meals.js';
import { mountProtocolPicker } from './protocol-picker.js';
import { createSheet, createDraftStore, timeFromInput } from './sheet.js';
import {
  toDateTimeLocal, formatDuration, formatWhen, formatDateTime, formatTime, formatShortDayTime, dateKey,
} from './time.js';
import { newId } from './db.js';

const drafts = createDraftStore('photo-diary.fastDraft');

const MODES = {
  start: { title: 'Start fast', submit: 'Start', protocol: true, start: true, end: false, remove: null },
  end: { title: 'End fast', submit: 'End fast', protocol: false, start: false, end: true, remove: null },
  'edit-active': { title: 'Edit fast', submit: 'Save', protocol: true, start: true, end: false, remove: 'Discard' },
  'edit-ended': { title: 'Edit fast', submit: 'Save', protocol: true, start: true, end: true, remove: 'Delete' },
};

// The "End at goal time" chip shows once the goal is this far in the past.
const GOAL_CHIP_AFTER_MS = 30 * 60000;

let els = null;
let dialog = null;
let picker = null;
let sheet = null; // per-open state, see openSheet()

// --- Field values -------------------------------------------------------------------

function startValue() {
  if (sheet.mode === 'start' && els.start.value === sheet.initialStart) return Date.now();
  return timeFromInput(els.start.value, sheet.originalStart);
}

function endValue() {
  if (sheet.mode === 'end') {
    // The goal chip's exact time (seconds included), so ending there
    // reaches the goal exactly, while the field still shows its minute.
    const goal = goalTime();
    if (sheet.endChoice === 'goal' && goal !== null && els.end.value === toDateTimeLocal(goal)) return goal;
    if (els.end.value === sheet.initialEnd) return Date.now();
  }
  return timeFromInput(els.end.value, sheet.originalEnd);
}

// --- End time chips (end mode) ------------------------------------------------------

// The running fast's goal time, or null outside end mode.
function goalTime() {
  if (sheet?.mode !== 'end' || !sheet.record) return null;
  return sheet.record.startedAt + sheet.record.protocolMinutes * 60000;
}

// "10:02" today, else "Sat 10:02" / "Sat 21 Nov 10:02".
function goalClock(ms, now) {
  return dateKey(ms) === dateKey(now) ? formatTime(ms) : formatShortDayTime(ms, now);
}

// Shows the chips and their pressed state. The pair only shows when the
// goal passed GOAL_CHIP_AFTER_MS or more ago; "Now" is pressed while the
// field is untouched, the goal chip while it shows the goal time.
function paintEndChoice() {
  const goal = goalTime();
  const now = Date.now();
  const showGoal = goal !== null && now - goal >= GOAL_CHIP_AFTER_MS;
  // Without the goal chip the pair has no choice to offer: the row hides
  // and the End sheet looks as it always did.
  els.endChoice.hidden = !showGoal;
  els.endGoal.hidden = !showGoal;
  if (showGoal) els.endGoal.textContent = `End at goal time (${goalClock(goal, now)})`;
  if (!showGoal && sheet.endChoice === 'goal') sheet.endChoice = 'custom';
  els.endNow.setAttribute('aria-pressed', String(sheet.endChoice === 'now'));
  els.endGoal.setAttribute('aria-pressed', String(sheet.endChoice === 'goal'));
}

// After the field changed by hand: "Now" again if it shows the opening
// minute, the goal chip while it still shows the goal, otherwise neither.
function syncEndChoice() {
  if (sheet?.mode !== 'end') return;
  const goal = goalTime();
  if (els.end.value === sheet.initialEnd) sheet.endChoice = 'now';
  else if (!(sheet.endChoice === 'goal' && goal !== null && els.end.value === toDateTimeLocal(goal))) {
    sheet.endChoice = 'custom';
  }
}

function chooseEnd(choice) {
  if (sheet?.mode !== 'end' || sheet.saving) return;
  const goal = goalTime();
  if (choice === 'goal' && goal !== null) {
    els.end.value = toDateTimeLocal(goal);
    sheet.endChoice = 'goal';
  } else {
    els.end.value = sheet.initialEnd; // untouched again: the moment of the tap
    sheet.endChoice = 'now';
  }
  update();
  writeDraft();
}

function minutesValue() {
  if (!MODES[sheet.mode].protocol) return sheet.record.protocolMinutes;
  // Untouched picker keeps the stored target exactly (odd minute values
  // from elsewhere aren't rounded to whole hours).
  if (!sheet.protocolTouched && sheet.record) return sheet.record.protocolMinutes;
  return picker.minutes;
}

// What the sheet would save, plus the first problem (or '').
function current() {
  const mode = MODES[sheet.mode];
  const now = Date.now();
  const startedAt = mode.start ? startValue() : sheet.record.startedAt;
  const endedAt = mode.end ? endValue() : null;
  const minutes = minutesValue();
  let error = '';
  if (minutes === null) error = 'Enter whole hours from 1 to 48.';
  else if (startedAt > now) error = "The start can't be in the future.";
  else if (endedAt !== null && endedAt <= startedAt) error = 'The end must be after the start.';
  else if (endedAt !== null && endedAt > now) error = "The end can't be in the future.";
  else if (sheet.fasts) {
    const other = findOverlap({ startedAt, endedAt }, sheet.fasts, sheet.record?.id ?? null, now);
    if (other) error = overlapMessage(other, now);
  }
  return { startedAt, endedAt, minutes, error };
}

function summaryText({ startedAt, endedAt, minutes, error }) {
  if (error) return '';
  const fast = { startedAt, endedAt, protocolMinutes: minutes };
  const label = protocolLabel(minutes);
  if (endedAt === null) {
    const { windowOpensAt } = fastProgress(fast);
    const verb = windowOpensAt <= Date.now() ? 'opened' : 'opens';
    return `${label} fast. Eating window ${verb} ${formatWhen(windowOpensAt)}.`;
  }
  const duration = formatDuration(endedAt - startedAt);
  const outcome = isCompleted(fast) ? 'goal reached' : `ended early, ${formatDuration(minutes * 60000 - (endedAt - startedAt))} short of the goal`;
  return `${duration} fast (${label}): ${outcome}.`;
}

function setError(message) {
  els.error.textContent = message;
  els.error.hidden = !message;
}

function update({ showError = true } = {}) {
  if (!sheet) return;
  const values = current();
  els.summary.textContent = summaryText(values);
  els.summary.hidden = !els.summary.textContent;
  if (showError || !values.error) setError(values.error);
  els.submit.disabled = sheet.saving || Boolean(values.error);
  els.endThenStart.disabled = els.submit.disabled;
  els.remove.disabled = sheet.saving;
  paintEndChoice();
}

// Every fast, for the overlap check (null until loaded; the write
// transaction checks regardless). The sheet's own record is refreshed from
// the same read, so a change made in another window (say, its start) is
// what the live check uses, and a refusal from the transaction shows here
// as the same message.
function loadFasts() {
  const open = sheet;
  if (!open) return;
  listAllFasts().then((fasts) => {
    if (sheet !== open) return;
    open.fasts = fasts;
    const fresh = open.record && fasts.find((f) => f.id === open.record.id);
    if (fresh) open.record = fresh;
    update();
  }).catch((err) => console.warn('Could not load fasts for the sheet:', err));
}

// --- Draft --------------------------------------------------------------------------

function writeDraft() {
  if (!sheet) return;
  drafts.write({
    mode: sheet.mode,
    id: sheet.record?.id ?? null,
    protocol: picker.value,
    protocolTouched: sheet.protocolTouched,
    start: els.start.value,
    end: els.end.value,
    endChoice: sheet.endChoice,
  });
}

async function restoreDraft() {
  const draft = drafts.read();
  if (!draft || !MODES[draft.mode]) return;
  let record = null;
  try {
    if (draft.mode === 'start') {
      if (await getActiveFast()) record = undefined; // can't start: one is running
    } else {
      record = draft.id ? await getFast(draft.id) : null;
      const ended = record?.endedAt != null;
      if (!record || ended !== (draft.mode === 'edit-ended')) record = undefined;
    }
  } catch {
    record = undefined;
  }
  if (record === undefined) {
    drafts.clear();
    return;
  }
  openSheet(draft.mode, record, draft);
}

// --- Open / close -------------------------------------------------------------------

function openSheet(mode, record = null, draft = null) {
  const config = MODES[mode];
  const now = Date.now();
  sheet = {
    mode,
    record,
    originalStart: record?.startedAt ?? now,
    originalEnd: record?.endedAt ?? now,
    initialStart: '',
    initialEnd: '',
    protocolTouched: Boolean(draft?.protocolTouched),
    saving: false,
    fasts: null, // every fast, see loadFasts()
    endChoice: 'now', // end mode: 'now' | 'goal' | 'custom' (see the chips)
  };

  els.heading.textContent = config.title;
  els.submit.textContent = config.submit;
  els.protocolField.hidden = !config.protocol;
  els.startField.hidden = !config.start;
  els.endField.hidden = !config.end;
  els.remove.hidden = !config.remove;
  els.remove.textContent = config.remove ?? '';
  els.endThenStart.hidden = mode !== 'end';
  els.intro.hidden = mode !== 'end';
  if (mode === 'end') {
    els.intro.textContent = `Started ${formatDateTime(record.startedAt)}, ${protocolLabel(record.protocolMinutes)}.`;
  }

  const defaults = defaultProtocol();
  if (draft?.protocol) picker.value = draft.protocol;
  else if (record) {
    const fromRecord = protocolFromMinutes(record.protocolMinutes);
    picker.value = { protocol: fromRecord.protocol, hours: fromRecord.hours ?? defaults.hours };
  } else picker.value = { protocol: defaults.protocol, hours: defaults.hours };

  sheet.initialStart = toDateTimeLocal(sheet.originalStart);
  sheet.initialEnd = toDateTimeLocal(sheet.originalEnd);
  els.start.value = draft?.start ?? sheet.initialStart;
  els.end.value = draft?.end ?? sheet.initialEnd;
  const max = toDateTimeLocal(now);
  els.start.max = max;
  els.end.max = max;
  // A restored draft keeps the goal chip only while it still shows the
  // goal time; otherwise the field decides (opening minute = "Now").
  if (draft?.endChoice === 'goal') sheet.endChoice = 'goal';
  syncEndChoice();

  setError('');
  update({ showError: false });
  dialog.open();
  writeDraft();
  loadFasts();
}

function onSheetClosed() {
  sheet = null;
  setError('');
  drafts.clear();
}

// --- Actions ------------------------------------------------------------------------

function onSubmit(event) {
  event.preventDefault();
  save();
}

// Saves the sheet. With thenStart (end mode, "End fast, then start a new
// one"), the start sheet opens once the end is saved; if the end is
// refused, the sheet stays open with the error and nothing else opens.
async function save({ thenStart = false } = {}) {
  if (!sheet || sheet.saving) return;
  const values = current();
  if (values.error) {
    update();
    return;
  }

  sheet.saving = true;
  update();
  try {
    if (sheet.mode === 'start') {
      await startFast({ id: newId(), startedAt: values.startedAt, protocolMinutes: values.minutes });
      requestPersistOnce();
    } else if (sheet.mode === 'end') {
      await endFast(sheet.record.id, values.endedAt);
    } else {
      await editFast(sheet.record.id, {
        startedAt: values.startedAt,
        endedAt: values.endedAt,
        protocolMinutes: values.minutes,
      });
    }
  } catch (err) {
    if (!(err instanceof FastError)) console.warn('Fast save failed:', err);
    if (sheet) {
      sheet.saving = false;
      update();
      setError(err instanceof FastError ? err.message : "Couldn't save the fast. Please try again.");
      // Refused as an overlap in the transaction: the sheet's list was out
      // of date (another window). Reload it so the live check agrees.
      if (err?.code === FAST_OVERLAP) loadFasts();
    }
    return;
  }
  const startNext = thenStart && sheet.mode === 'end';
  dialog.close(); // clears this sheet's draft right away (js/sheet.js)
  // The same dialog reopens as the start sheet, with "now" untouched and
  // the default protocol, like Start fast. Cancelling it keeps the end.
  if (startNext) await openFastAction();
}

async function onRemove() {
  if (!sheet?.record) return;
  const discard = sheet.mode === 'edit-active';
  const question = discard
    ? 'Discard this fast? It won’t be saved anywhere.'
    : 'Delete this fast? This can’t be undone.';
  if (!window.confirm(question)) return;
  sheet.saving = true;
  update();
  try {
    await deleteFast(sheet.record.id, discard ? 'discard' : 'delete');
  } catch (err) {
    console.warn('Fast delete failed:', err);
    if (sheet) {
      sheet.saving = false;
      update();
      setError("Couldn't delete the fast. Please try again.");
    }
    return;
  }
  dialog.close();
}

// --- Public API ---------------------------------------------------------------------

// Home card Start/End and the FAB item: the end sheet while a fast is
// running, otherwise the start sheet (never offers a second fast).
export async function openFastAction() {
  if (!els) return;
  try {
    const active = await getActiveFast();
    if (active) openSheet('end', active);
    else openSheet('start');
  } catch (err) {
    console.warn('Could not open the fast sheet:', err);
  }
}

export async function openEditActiveFast() {
  if (!els) return;
  try {
    const active = await getActiveFast();
    if (active) openSheet('edit-active', active);
  } catch (err) {
    console.warn('Could not open the fast sheet:', err);
  }
}

// Home Edit button / Diet tap on an ended fast.
export async function openFastForEdit(id) {
  if (!els) return;
  try {
    const record = await getFast(id);
    if (record) openSheet(record.endedAt == null ? 'edit-active' : 'edit-ended', record);
  } catch (err) {
    console.warn('Could not open fast:', err);
  }
}

export function initFastSheet() {
  const dialogEl = document.getElementById('fast-sheet');
  if (!dialogEl) return;
  dialog = createSheet(dialogEl, { onClosed: onSheetClosed });
  els = {
    form: document.getElementById('fast-form'),
    heading: document.getElementById('fast-sheet-title'),
    intro: document.getElementById('fast-intro'),
    protocolField: document.getElementById('fast-protocol-field'),
    startField: document.getElementById('fast-start-field'),
    start: document.getElementById('fast-start'),
    endField: document.getElementById('fast-end-field'),
    end: document.getElementById('fast-end'),
    endChoice: document.getElementById('fast-end-choice'),
    endNow: document.getElementById('fast-end-now'),
    endGoal: document.getElementById('fast-end-goal'),
    endThenStart: document.getElementById('fast-end-then-start'),
    summary: document.getElementById('fast-summary'),
    error: document.getElementById('fast-error'),
    remove: document.getElementById('fast-remove'),
    submit: document.getElementById('fast-submit'),
  };

  picker = mountProtocolPicker(document.getElementById('fast-protocol'), {
    idPrefix: 'fast',
    onChange: () => {
      if (!sheet) return;
      sheet.protocolTouched = true;
      update();
      writeDraft();
    },
  });

  els.form.addEventListener('submit', onSubmit);
  els.endThenStart.addEventListener('click', () => save({ thenStart: true }));
  els.endNow.addEventListener('click', () => chooseEnd('now'));
  els.endGoal.addEventListener('click', () => chooseEnd('goal'));
  els.remove.addEventListener('click', onRemove);
  for (const input of [els.start, els.end]) {
    input.addEventListener('input', () => {
      if (input === els.end) syncEndChoice();
      update();
      writeDraft();
    });
    input.addEventListener('change', () => {
      if (input === els.end) syncEndChoice();
      update();
      writeDraft();
    });
  }

  window.addEventListener(FASTS_CHANGED, () => {
    if (sheet) loadFasts();
  });

  restoreDraft();
}
