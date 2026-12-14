import type { Priority } from './activities';
import type { Routine } from './routine';
import { emojiOr, mealEmojiKind } from './emoji';
import { toMinutes } from './time';
import { occursOn, type ClassEvent, type Weekday } from './schedule-model';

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
  /** An activity's own block (focus suggestion): shown in its priority's colors. */
  priority?: Priority;
  /** Shown before the title: the one chosen for it, or its kind's default. */
  emoji?: string;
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
    const happensToday = date
      ? occursOn(event, date, weekday)
      : !event.date && event.weekday === weekday;
    // Called off on this day (Agenda → cancelar aula).
    if (!happensToday || (date && event.cancelledDates?.includes(date))) continue;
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
      emoji: emojiOr(event.emoji, 'subject'),
    });
  }

  for (const period of routine.focus) {
    // No weekdays saved (older versions) = every day.
    if (period.weekdays && !period.weekdays.includes(weekday)) continue;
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
      emoji: emojiOr(period.emoji, 'focus'),
    });
  }

  const ownItems = (routine.custom ?? []).map((item) => ({ ...item, idPrefix: 'custom' }));
  for (const block of [...routine.blocks.map((item) => ({ ...item, idPrefix: 'block' })), ...ownItems]) {
    if (!block.weekdays.includes(weekday)) continue;
    const start = toMinutes(block.start);
    // No end: a reminder at that time (medicine at 06:00), taking no time.
    const end = block.end.trim() ? toMinutes(block.end) : start;
    if (start === null || end === null || end < start) continue;
    items.push({
      id: `${block.idPrefix}-${block.id}`,
      kind: 'block',
      title: block.name,
      start,
      end,
      emoji: emojiOr(block.emoji, 'block'),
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
      emoji: emojiOr(meal.emoji, mealEmojiKind(meal.kind)),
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
      emoji: emojiOr(period.emoji, 'sleep'),
    });
  }

  for (const period of routine.sleep) {
    if (period.kind !== 'nap') continue;
    const start = toMinutes(period.start);
    const end = toMinutes(period.end);
    if (start === null || end === null || end <= start) continue;
    items.push({
      id: `nap-${period.id}`,
      kind: 'nap',
      title: 'Cochilo',
      start,
      end,
      emoji: emojiOr(period.emoji, 'sleep'),
    });
  }

  // Planned ahead for this date only (Hoje → outros dias): added, taken off, moved.
  const plan = date ? routine.dayPlans?.[date] : undefined;
  if (plan) {
    for (const added of plan.added ?? []) {
      const start = toMinutes(added.start);
      const end = added.end.trim() ? toMinutes(added.end) : start;
      if (start === null || end === null || end < start) continue;
      items.push({
        id: `plan-${added.id}`,
        kind: 'block',
        title: added.name,
        start,
        end,
        emoji: emojiOr(added.emoji, 'block'),
      });
    }
    const removed = new Set(plan.removed ?? []);
    const planned = items
      .filter((item) => !removed.has(item.id))
      .map((item) => {
        const times = plan.times?.[item.id];
        if (!times) return item;
        const start = toMinutes(times.start);
        const end = times.end.trim() ? toMinutes(times.end) : start;
        return start === null || end === null || end < start ? item : { ...item, start, end };
      });
    return planned.sort((a, b) => a.start - b.start || a.end - b.end);
  }

  return items.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Free gaps shorter than this aren't worth showing (walking between rooms, a quick break). */
export const MIN_FREE_MINUTES = 15;

export type FreeGap = { start: number; end: number };

/**
 * Empty stretches of the day between the items (sorted by start), from waking up to bedtime.
 * Overlapping items count as one busy block. `bedtime` (minutes since midnight) closes the
 * day; without it, nothing is shown after the last item.
 */
export function findFreeGaps(items: TodayItem[], bedtime?: number | null): FreeGap[] {
  const gaps: FreeGap[] = [];
  let busyUntil: number | null = null;
  for (const item of items) {
    if (busyUntil !== null && item.start - busyUntil >= MIN_FREE_MINUTES) {
      gaps.push({ start: busyUntil, end: item.start });
    }
    busyUntil = busyUntil === null ? item.end : Math.max(busyUntil, item.end);
  }
  if (busyUntil !== null && bedtime != null && bedtime - busyUntil >= MIN_FREE_MINUTES) {
    gaps.push({ start: busyUntil, end: bedtime });
  }
  return gaps;
}

/** Tonight's bedtime from the routine's main sleep, when it starts in the evening. */
export function bedtimeOf(routine: Routine): number | null {
  const night = routine.sleep.find((period) => period.kind === 'night');
  if (!night) return null;
  const start = toMinutes(night.start);
  const end = toMinutes(night.end);
  // 22:30 → 07:00 crosses midnight: bedtime is 22:30. A 01:00 → 08:00 night starts tomorrow.
  return start !== null && end !== null && start > end ? start : null;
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
