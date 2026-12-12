// Suggested focus periods for each open activity.
//
// Two kinds of time, day by day until the deadlines:
// - the routine's focus periods: shared among every activity still due, in proportion to
//   its priority (Alta 3 · Média 2 · Baixa 1). E.g. 3 h of focus, one of each → 1h30 + 1h
//   + 30 min;
// - the free time outside them (not sleep, meals, classes, agenda events or other routine
//   parts): only for Alta priority, shared among the Alta activities.
// Each kind is split stretch by stretch between deadlines, so an activity only gets time
// before its own. Adding or changing an activity re-runs the split, so the others adjust.

import type { Activity, Priority } from './activities';
import { addDays, toISODate } from './dates';
import { busyIntervals, deadlineOf } from './focus-time';
import type { Routine } from './routine';
import { todayWeekday, type ClassEvent } from './schedule-model';
import { toMinutes } from './time';
import { buildTodayItems } from './today';

export const PRIORITY_WEIGHT: Record<Priority, number> = { Alta: 3, Média: 2, Baixa: 1 };

/** Days ahead the plan looks at (deadlines further out only get these days). */
const HORIZON_DAYS = 14;
/** Shortest period worth suggesting. */
const MIN_CHUNK = 15;
const DAY = 24 * 60;

export type FocusSlot = {
  /** "YYYY-MM-DD" */
  date: string;
  /** Minutes since that day's midnight. */
  start: number;
  end: number;
  /** Inside one of the routine's focus periods (otherwise free time, Alta only). */
  inFocus: boolean;
};

export type FocusSuggestion = { slots: FocusSlot[]; minutes: number };

type Interval = { start: number; end: number };
type Due = { activity: Activity; deadline: Date };

/** `from` minus every interval of `cut`. Both sorted. */
function subtract(from: Interval[], cut: Interval[]): Interval[] {
  let result = from;
  for (const c of cut) {
    result = result.flatMap((piece) =>
      c.end <= piece.start || c.start >= piece.end
        ? [piece]
        : [
            { start: piece.start, end: c.start },
            { start: c.end, end: piece.end },
          ].filter((rest) => rest.end > rest.start),
    );
  }
  return result;
}

/**
 * What the day leaves for studying, split into the routine's focus periods and the free
 * time around them.
 */
function availableTime(
  day: Date,
  events: ClassEvent[],
  routine: Routine,
  from: number,
  isFreed?: (itemId: string) => boolean,
): { focus: Interval[]; free: Interval[] } {
  const open: Interval[] = [];
  let cursor = from;
  for (const [a, b] of busyIntervals(day, events, routine, isFreed)) {
    if (a > cursor) open.push({ start: cursor, end: a });
    cursor = Math.max(cursor, b);
  }
  if (cursor < DAY) open.push({ start: cursor, end: DAY });

  // A focus period released from "Hoje" is plain free time.
  const periods = buildTodayItems(events, routine, todayWeekday(day), toISODate(day))
    .filter((item) => item.kind === 'focus' && !isFreed?.(item.id))
    .map((item) => ({ start: item.start, end: Math.min(DAY, item.end) }))
    .sort((x, y) => x.start - y.start);
  const notFocus = subtract(open, periods);
  const focus = subtract(open, notFocus);
  const big = (list: Interval[]) => list.filter((i) => i.end - i.start >= MIN_CHUNK);
  return { focus: big(focus), free: big(notFocus) };
}

/** The stretches activities have reserved on that day (sorted), unless released from Hoje. */
function reservedOn(
  activities: Activity[],
  date: string,
  isFreed?: (itemId: string) => boolean,
): Interval[] {
  return activities
    .filter((a) => !a.completed && a.reserved?.date === date && !isFreed?.(`reserved-${a.id}`))
    .map((a) => ({ start: toMinutes(a.reserved!.start), end: toMinutes(a.reserved!.end) }))
    .filter((i): i is Interval => i.start !== null && i.end !== null && i.end > i.start)
    .sort((x, y) => x.start - y.start);
}

/** Down to a multiple of 5 minutes: suggestions read better as 1h15 than 1h13. */
const floor5 = (minutes: number) => Math.floor(minutes / 5) * 5;

/**
 * Shares `pool` among `due` by weight, stretch by stretch between deadlines: each stretch
 * goes to the activities still due at its end, higher priority first in time.
 */
function allocate(
  pool: Interval[],
  due: Due[],
  date: string,
  dayEnd: Date,
  inFocus: boolean,
  plan: Map<string, FocusSuggestion>,
) {
  if (!pool.length || !due.length) return;
  const limitOf = (deadline: Date) =>
    deadline < dayEnd ? deadline.getHours() * 60 + deadline.getMinutes() : DAY;
  const cuts = [...new Set([...due.map(({ deadline }) => limitOf(deadline)), DAY])].sort(
    (x, y) => x - y,
  );
  let segmentStart = 0;
  for (const segmentEnd of cuts) {
    const remaining = pool
      .map((interval) => ({
        start: Math.max(interval.start, segmentStart),
        end: Math.min(interval.end, segmentEnd),
      }))
      .filter((interval) => interval.end - interval.start >= MIN_CHUNK);
    const participants = due
      .filter(({ deadline }) => limitOf(deadline) >= segmentEnd)
      .sort(
        (x, y) =>
          PRIORITY_WEIGHT[y.activity.priority] - PRIORITY_WEIGHT[x.activity.priority] ||
          x.deadline.getTime() - y.deadline.getTime(),
      );
    segmentStart = segmentEnd;
    const total = remaining.reduce((sum, interval) => sum + interval.end - interval.start, 0);
    if (!total || !participants.length) continue;
    const totalWeight = participants.reduce(
      (sum, { activity }) => sum + PRIORITY_WEIGHT[activity.priority],
      0,
    );

    for (const { activity } of participants) {
      let need = floor5((total * PRIORITY_WEIGHT[activity.priority]) / totalWeight);
      const suggestion = plan.get(activity.id)!;
      for (const interval of remaining) {
        if (need < MIN_CHUNK) break;
        const take = Math.min(need, interval.end - interval.start);
        if (take < MIN_CHUNK) continue;
        const last = suggestion.slots[suggestion.slots.length - 1];
        // Continues the previous stretch's slot: one block, not two.
        if (last && last.date === date && last.inFocus === inFocus && last.end === interval.start) {
          last.end += take;
        } else {
          suggestion.slots.push({ date, start: interval.start, end: interval.start + take, inFocus });
        }
        suggestion.minutes += take;
        interval.start += take;
        need -= take;
      }
    }
  }
}

/**
 * Focus suggestions for every open activity, by id. Activities with no available time
 * before their deadline get an empty suggestion.
 */
export function planFocus({
  activities,
  events,
  routine,
  now = new Date(),
  isDismissedToday,
}: {
  activities: Activity[];
  events: ClassEvent[];
  routine: Routine;
  now?: Date;
  /** Items released from the "Hoje" screen today: their time counts as available. */
  isDismissedToday?: (itemId: string) => boolean;
}): Map<string, FocusSuggestion> {
  const open = activities
    .filter((activity) => !activity.completed)
    .map((activity) => ({ activity, deadline: deadlineOf(activity) }))
    .filter(({ deadline }) => deadline > now);
  const plan = new Map<string, FocusSuggestion>(
    open.map(({ activity }) => [activity.id, { slots: [], minutes: 0 }]),
  );
  if (!open.length) return plan;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // From the next 5-minute mark: nothing is suggested in the past.
  const nowMinutes = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 5) * 5;

  for (let offset = 0; offset < HORIZON_DAYS; offset++) {
    const day = addDays(today, offset);
    // Still due on this day: the deadline is after the day starts (and after now, see above).
    const due = open.filter(({ deadline }) => deadline > day);
    if (!due.length) break;

    const available = availableTime(
      day,
      events,
      routine,
      offset === 0 ? nowMinutes : 0,
      offset === 0 ? isDismissedToday : undefined,
    );
    const date = toISODate(day);
    // Time an activity already has set aside (from a "vago" in Hoje) is taken.
    const reserved = reservedOn(activities, date, offset === 0 ? isDismissedToday : undefined);
    const focus = subtract(available.focus, reserved).filter((i) => i.end - i.start >= MIN_CHUNK);
    const free = subtract(available.free, reserved).filter((i) => i.end - i.start >= MIN_CHUNK);
    const dayEnd = addDays(day, 1);
    allocate(focus, due, date, dayEnd, true, plan);
    allocate(
      free,
      due.filter(({ activity }) => activity.priority === 'Alta'),
      date,
      dayEnd,
      false,
      plan,
    );
  }
  for (const suggestion of plan.values()) {
    suggestion.slots.sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start);
  }
  return plan;
}

/**
 * The activities suggested inside one focus period (date, minutes since midnight), with
 * how long each one gets there, highest priority first.
 */
export function suggestionsIn(
  plan: Map<string, FocusSuggestion>,
  activities: Activity[],
  date: string,
  start: number,
  end: number,
) {
  const result: { activity: Activity; minutes: number }[] = [];
  for (const activity of activities) {
    const minutes = (plan.get(activity.id)?.slots ?? [])
      .filter((slot) => slot.inFocus && slot.date === date)
      .reduce((sum, slot) => sum + Math.max(0, Math.min(slot.end, end) - Math.max(slot.start, start)), 0);
    if (minutes > 0) result.push({ activity, minutes });
  }
  return result.sort(
    (x, y) =>
      PRIORITY_WEIGHT[y.activity.priority] - PRIORITY_WEIGHT[x.activity.priority] ||
      y.minutes - x.minutes,
  );
}

/** Total suggested minutes per activity whose share changes from `before` to `after`. */
export function focusChanges(
  before: Map<string, FocusSuggestion>,
  after: Map<string, FocusSuggestion>,
  ignoreId?: string,
) {
  const changes: { id: string; from: number; to: number }[] = [];
  for (const [id, next] of after) {
    if (id === ignoreId) continue;
    const previous = before.get(id);
    if (previous && previous.minutes !== next.minutes) {
      changes.push({ id, from: previous.minutes, to: next.minutes });
    }
  }
  return changes;
}
