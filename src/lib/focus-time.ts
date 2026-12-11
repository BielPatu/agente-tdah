// Free ("focus") time until each deadline, and the daily list of pending activities.
// Free = time that isn't sleep, naps, classes/agenda events, other routine parts or meals. The routine's focus
// periods count as free: they are exactly when the student plans to work.

import type { Activity } from './activities';
import { addDays, toISODate } from './dates';
import type { Routine } from './routine';
import { todayWeekday, type ClassEvent } from './schedule-model';
import { toMinutes } from './time';
import { buildTodayItems } from './today';

const DAY = 24 * 60;

type Interval = [start: number, end: number];

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function minutesSinceMidnight(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

/** Sleep periods as same-day intervals; the night (e.g. 22:30–07:00) wraps past midnight. */
export function sleepIntervals(routine: Routine): Interval[] {
  const result: Interval[] = [];
  for (const period of routine.sleep) {
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || start === end) continue;
    if (start < end) result.push([start, end]);
    else result.push([0, end], [start, DAY]);
  }
  return result;
}

/**
 * Busy intervals of one calendar day, merged and sorted (minutes since that midnight).
 *
 * `isFreed` tells which of the day's items the student released from the "Hoje" screen:
 * their time counts as free unless something else occupies it. Tonight's sleep stays busy
 * (releasing the "Sono" item only frees what's left of last night's).
 */
export function busyIntervals(
  day: Date,
  events: ClassEvent[],
  routine: Routine,
  isFreed?: (itemId: string) => boolean,
): Interval[] {
  const items = buildTodayItems(events, routine, todayWeekday(day), toISODate(day));
  const freed = (id: string) => isFreed?.(id) ?? false;

  const sleep: Interval[] = [];
  for (const period of routine.sleep) {
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || start === end) continue;
    if (period.kind === 'nap') {
      if (freed(`nap-${period.id}`)) continue;
      if (start < end) sleep.push([start, end]);
      else sleep.push([0, end], [start, DAY]);
      continue;
    }
    if (start < end) {
      if (!freed(`sleep-${period.id}`)) sleep.push([start, end]);
    } else {
      if (!freed(`sleep-${period.id}`)) sleep.push([0, end]);
      sleep.push([start, DAY]);
    }
  }

  const busy: Interval[] = [
    ...sleep,
    // Classes, agenda events, other routine parts (work…) and meals. Naps come from the
    // routine's sleep; focus periods are free.
    ...items
      .filter(
        (item) =>
          (item.kind === 'class' || item.kind === 'event' || item.kind === 'block' || item.kind === 'meal') &&
          !freed(item.id),
      )
      .map((item): Interval => [item.start, Math.min(DAY, item.end)]),
  ].filter(([a, b]) => b > a);

  busy.sort((a, b) => a[0] - b[0]);
  const merged: Interval[] = [];
  for (const [a, b] of busy) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged;
}

/** Free minutes between two moments, walking day by day. */
export function focusMinutesBetween(from: Date, to: Date, events: ClassEvent[], routine: Routine) {
  if (to <= from) return 0;
  let total = 0;
  for (let day = startOfDay(from); day < to; day = addDays(day, 1)) {
    const isFirst = day.getTime() === startOfDay(from).getTime();
    const isLast = day.getTime() === startOfDay(to).getTime();
    const windowStart = isFirst ? minutesSinceMidnight(from) : 0;
    const windowEnd = isLast ? minutesSinceMidnight(to) : DAY;
    if (windowEnd <= windowStart) continue;

    let free = windowEnd - windowStart;
    for (const [a, b] of busyIntervals(day, events, routine)) {
      free -= Math.max(0, Math.min(b, windowEnd) - Math.max(a, windowStart));
    }
    total += free;
  }
  return total;
}

/** When the activity is due. Without a time, the end of the due day. */
export function deadlineOf(activity: Activity) {
  const [y, m, d] = activity.dueDate.split('-').map(Number);
  const minutes = toMinutes(activity.dueTime) ?? 23 * 60 + 59;
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
}

/** "14h", "2h30", "45 min". Rounded down to 5 minutes: never promise time that isn't there. */
export function formatFocus(minutes: number) {
  const rounded = Math.max(0, Math.floor(minutes / 5) * 5);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** "hoje às 23:59", "amanhã às 08:00", "sexta (12/12) às 23:59". */
export function formatDeadlineMoment(deadline: Date, now: Date) {
  const time = `${String(deadline.getHours()).padStart(2, '0')}:${String(deadline.getMinutes()).padStart(2, '0')}`;
  const days = Math.round((startOfDay(deadline).getTime() - startOfDay(now).getTime()) / 86_400_000);
  if (days === 0) return `hoje às ${time}`;
  if (days === 1) return `amanhã às ${time}`;
  if (days === -1) return `ontem às ${time}`;
  const weekday = deadline.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  const date = `${String(deadline.getDate()).padStart(2, '0')}/${String(deadline.getMonth() + 1).padStart(2, '0')}`;
  return `${weekday} (${date}) às ${time}`;
}

/** Morning digest: 30 min after waking up (fallback 08:00). */
const MORNING_FALLBACK = 8 * 60;
/** Night digest: 21:00, or 1 h before bedtime for someone who goes to bed before 22:00. */
const NIGHT_DEFAULT = 21 * 60;

/**
 * When the two daily "pending activities" notifications go out: in the morning, shortly after
 * the student wakes up, and at night at 21:00 (earlier for early sleepers). Odd sleep schedules
 * use the defaults.
 */
export function digestTimes(routine: Routine): { morning: number; night: number } {
  const night = routine.sleep.find((period) => period.kind === 'night');
  const wake = night ? toMinutes(night.end) : null;
  const bed = night ? toMinutes(night.start) : null;
  const morning = wake !== null ? wake + 30 : null;
  const evening = bed !== null && bed - 60 < NIGHT_DEFAULT ? bed - 60 : NIGHT_DEFAULT;
  return {
    morning: morning !== null && morning >= 5 * 60 && morning <= 11 * 60 ? morning : MORNING_FALLBACK,
    night: evening >= 18 * 60 ? evening : NIGHT_DEFAULT,
  };
}

/**
 * The notification listing every pending activity with its deadline, nearest first.
 * Overdue ones stay in the list, marked. Returns null when nothing is pending.
 */
export function pendingDigestText(
  activities: Activity[],
  at: Date,
  moment: 'morning' | 'night',
  maxLines = 6,
): { title: string; body: string } | null {
  const pending = activities
    .filter((activity) => !activity.completed)
    .map((activity) => ({ activity, deadline: deadlineOf(activity) }))
    .sort((a, b) => a.deadline.getTime() - b.deadline.getTime());
  if (!pending.length) return null;

  const lines = pending.slice(0, maxLines).map(({ activity, deadline }) =>
    deadline <= at
      ? `• ${activity.name}: ⚠️ atrasada (era ${formatDeadlineMoment(deadline, at)})`
      : `• ${activity.name}: ${formatDeadlineMoment(deadline, at)}`,
  );
  const hidden = pending.length - lines.length;
  const count = pending.length === 1 ? '1 atividade pendente' : `${pending.length} atividades pendentes`;
  return {
    title: moment === 'morning' ? `☀️ Bom dia! ${count}` : `🌚 Lembrando: ${count}`,
    body: [...lines, hidden > 0 ? `+ ${hidden} outras no app.` : null].filter(Boolean).join('\n'),
  };
}
