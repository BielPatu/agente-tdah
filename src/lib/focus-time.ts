// Free ("focus") time until each deadline, for the daily focus summaries.
// Free = time that isn't sleep, naps, classes/agenda events, other routine parts or meals. The routine's focus
// periods count as free: they are exactly when the student plans to work.

import type { Activity } from './activities';
import { addDays, toISODate } from './dates';
import type { Routine } from './routine';
import { todayWeekday, type ClassEvent } from './schedule-model';
import { toMinutes } from './time';
import { buildTodayItems } from './today';

const DAY = 24 * 60;
/** Summaries per day: after breakfast, after lunch and after dinner (see `summaryTimes`). */
const FALLBACK_SUMMARY_TIMES = ['08:00', '13:00', '19:00'];
const MEAL_MINUTES = 30;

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

/** Busy intervals of one calendar day, merged and sorted (minutes since that midnight). */
export function busyIntervals(day: Date, events: ClassEvent[], routine: Routine): Interval[] {
  const items = buildTodayItems(events, routine, todayWeekday(day), toISODate(day));
  const busy: Interval[] = [
    ...sleepIntervals(routine),
    // Classes, agenda events, other routine parts (work…) and meals. Naps come from
    // sleepIntervals; focus periods are free.
    ...items
      .filter(
        (item) =>
          item.kind === 'class' || item.kind === 'event' || item.kind === 'block' || item.kind === 'meal',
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
  const weekday = deadline.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  const date = `${String(deadline.getDate()).padStart(2, '0')}/${String(deadline.getMonth() + 1).padStart(2, '0')}`;
  return `${weekday} (${date}) às ${time}`;
}

/**
 * The 3 moments of the day for the summary: right after breakfast, lunch and dinner (fallback
 * 08:00 / 13:00 / 19:00). A moment that falls in a class moves to when that class ends;
 * one that falls asleep is dropped.
 */
export function summaryTimes(day: Date, events: ClassEvent[], routine: Routine): number[] {
  const meals = ['breakfast', 'lunch', 'dinner'] as const;
  const busy = busyIntervals(day, events, routine);
  const sleep = sleepIntervals(routine);
  const times: number[] = [];

  meals.forEach((kind, index) => {
    const meal = routine.meals.find((m) => m.kind === kind);
    let at = (meal ? toMinutes(meal.time) : null) ?? toMinutes(FALLBACK_SUMMARY_TIMES[index])!;
    if (meal) at += MEAL_MINUTES;
    const blocking = busy.find(([a, b]) => at >= a && at < b);
    if (blocking) at = blocking[1];
    if (at >= DAY || sleep.some(([a, b]) => at >= a && at < b)) return;
    if (!times.includes(at)) times.push(at);
  });
  return times.sort((a, b) => a - b);
}

export type FocusLine = { activity: Activity; deadline: Date; focusMinutes: number };

/** Open activities still ahead of `at`, nearest deadline first, with their free time. */
export function focusLines(
  at: Date,
  activities: Activity[],
  events: ClassEvent[],
  routine: Routine,
): FocusLine[] {
  return activities
    .filter((activity) => !activity.completed)
    .map((activity) => ({ activity, deadline: deadlineOf(activity) }))
    .filter(({ deadline }) => deadline > at)
    .sort((a, b) => a.deadline.getTime() - b.deadline.getTime())
    .map(({ activity, deadline }) => ({
      activity,
      deadline,
      focusMinutes: focusMinutesBetween(at, deadline, events, routine),
    }));
}

/**
 * Notification text. One activity: the full sentence. Several: the nearest in full, the next
 * ones as short lines (Android shows them when the notification is expanded).
 */
export function focusSummaryText(lines: FocusLine[], at: Date, maxLines = 3) {
  const [first, ...rest] = lines;
  const sentence = (line: FocusLine) =>
    line.focusMinutes >= 5
      ? `Sua deadline para ${line.activity.name} é ${formatDeadlineMoment(line.deadline, at)}. ` +
        `Você tem, até lá, ${formatFocus(line.focusMinutes)} de foco para desenvolver sua atividade.`
      : `Sua deadline para ${line.activity.name} é ${formatDeadlineMoment(line.deadline, at)}, ` +
        'e sua rotina não tem tempo livre até lá. Que tal reorganizar algo hoje?';
  const others = rest
    .slice(0, maxLines - 1)
    .map(
      (line) =>
        `• ${line.activity.name}: ${formatDeadlineMoment(line.deadline, at)} · ${formatFocus(line.focusMinutes)} de foco`,
    );
  const hidden = rest.length - others.length;
  return {
    title:
      lines.length === 1
        ? first.focusMinutes >= 5
          ? `⏳ ${formatFocus(first.focusMinutes)} de foco até ${first.activity.name}`
          : `⚠️ Sem tempo livre até ${first.activity.name}`
        : `⏳ Seu tempo de foco para ${lines.length} entregas`,
    body: [sentence(first), ...others, hidden > 0 ? `+ ${hidden} outras no app.` : null]
      .filter(Boolean)
      .join('\n'),
  };
}
