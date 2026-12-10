import type { Routine } from './routine';
import { toMinutes } from './time';
import type { ClassEvent, Weekday } from './schedule-model';

export type TodayItemKind = 'class' | 'event' | 'focus' | 'meal' | 'nap' | 'sleep' | 'block';

export type TodayItem = {
  id: string;
  kind: TodayItemKind;
  title: string;
  detail?: string;
  /**
   * minutes since midnight. Negative for the night's sleep that began the evening before
   * (e.g. -90 = 22:30 yesterday), so it sorts first and is "now" until wake-up.
   */
  start: number;
  /** minutes since midnight */
  end: number;
};

const MEAL_MINUTES = 30;

export { toMinutes } from './time';

export function formatMinutes(minutes: number) {
  // Wraps past midnight both ways: -90 → 22:30, 1500 → 01:00.
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 510 → "8h30", 480 → "8h". */
export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

export function nowInMinutes(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

/** Merges today's classes with the routine's focus periods, other parts, meals and naps, by time. */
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

  for (const block of routine.blocks) {
    if (!block.weekdays.includes(weekday)) continue;
    const start = toMinutes(block.start);
    const end = toMinutes(block.end);
    if (start === null || end === null || end <= start) continue;
    items.push({ id: `block-${block.id}`, kind: 'block', title: block.name, start, end });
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

  // Main sleep: the night that ended this morning, so the student can say whether they slept.
  for (const period of routine.sleep) {
    if (period.kind !== 'night') continue;
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || start === end) continue;
    const overnight = start > end;
    const duration = overnight ? 1440 - start + end : end - start;
    items.push({
      id: `sleep-${period.id}`,
      kind: 'sleep',
      title: 'Sono',
      detail: `${overnight ? 'Noite de ontem · ' : ''}${formatDuration(duration)} planejadas. Conseguiu dormir?`,
      start: overnight ? start - 1440 : start,
      end,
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
