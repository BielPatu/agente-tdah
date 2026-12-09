import type { Routine } from './routine';
import { toMinutes } from './time';
import type { ClassEvent, Weekday } from './schedule-model';

export type TodayItemKind = 'class' | 'event' | 'focus' | 'meal' | 'nap';

export type TodayItem = {
  id: string;
  kind: TodayItemKind;
  title: string;
  detail?: string;
  /** minutes since midnight */
  start: number;
  /** minutes since midnight */
  end: number;
};

const MEAL_MINUTES = 30;

export { toMinutes } from './time';

export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function nowInMinutes(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

/** Merges today's classes with the routine's focus periods, meals and naps, sorted by time. */
export function buildTodayItems(
  events: ClassEvent[],
  routine: Routine,
  weekday: Weekday,
  /** "YYYY-MM-DD" of the day being built, to include one-off events. */
  date?: string,
): TodayItem[] {
  const items: TodayItem[] = [];

  for (const event of events) {
    const happensToday = event.date ? event.date === date : event.weekday === weekday;
    if (!happensToday) continue;
    const start = toMinutes(event.start);
    const end = toMinutes(event.end);
    if (start === null || end === null) continue;
    items.push({
      id: `class-${event.id}`,
      kind: event.source === 'manual' ? 'event' : 'class',
      title: event.title,
      detail: [event.location, event.professor].filter(Boolean).join(' · ') || undefined,
      start,
      end: Math.max(end, start),
    });
  }

  for (const period of routine.focus) {
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || end <= start) continue;
    items.push({
      id: `focus-${period.id}`,
      kind: 'focus',
      title: 'Período de foco',
      detail: 'Blocos de 25 min com pausas',
      start,
      end,
    });
  }

  for (const meal of routine.meals) {
    const start = toMinutes(meal.time);
    if (start === null) continue;
    items.push({
      id: `meal-${meal.id}`,
      kind: 'meal',
      title: meal.name,
      // No description → no detail line at all.
      detail: meal.description.trim() || undefined,
      start,
      end: start + MEAL_MINUTES,
    });
  }

  for (const period of routine.sleep) {
    if (period.kind !== 'nap') continue;
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || end <= start) continue;
    items.push({ id: `nap-${period.id}`, kind: 'nap', title: 'Cochilo', start, end });
  }

  return items.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * The item to highlight: the one happening now, otherwise the next one today.
 * Returns null when everything for today has ended.
 */
export function findHighlightedItem(items: TodayItem[], now: number) {
  return (
    items.find((item) => item.start <= now && now < item.end) ??
    items.find((item) => item.start > now) ??
    null
  );
}
