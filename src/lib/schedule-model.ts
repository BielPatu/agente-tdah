import { fromISODate, toISODate } from './dates';
import { compareTimes, toMinutes } from './time';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: 'Segunda',
  tue: 'Terça',
  wed: 'Quarta',
  thu: 'Quinta',
  fri: 'Sexta',
  sat: 'Sábado',
  sun: 'Domingo',
};

export const SHORT_WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: 'Seg',
  tue: 'Ter',
  wed: 'Qua',
  thu: 'Qui',
  fri: 'Sex',
  sat: 'Sáb',
  sun: 'Dom',
};

/** A recurring weekly class transcribed from the student's academic agenda. */
export type ClassEvent = {
  id: string;
  title: string;
  weekday: Weekday;
  /** "HH:MM", 24h */
  start: string;
  /** "HH:MM", 24h */
  end: string;
  location?: string;
  professor?: string;
  notes?: string;
  /** "print" = read from the agenda screenshot; "manual" = added by the student. */
  source?: 'print' | 'manual';
  /** "YYYY-MM-DD" for a one-off event; undefined for a class that repeats every week. */
  date?: string;
  /**
   * Days this event was called off ("YYYY-MM-DD"). Kept apart from the event row (see
   * schedule.tsx) and merged in when loaded; a cancelled day has no class.
   */
  cancelledDates?: string[];
  /**
   * Every other week instead of every week: "YYYY-MM-DD" of one day it takes place; it then
   * happens 14, 28… days before and after. Kept apart from the event row, like cancellations.
   */
  everyOtherWeekFrom?: string;
  /**
   * Emoji of the subject (every class with this name shares it; none = 📓). Kept apart from
   * the event row, like cancellations. Calendar events turned into one-offs carry their own.
   */
  emoji?: string;
};

const WEEK_MS = 7 * 86_400_000;

/**
 * Whether the event is scheduled on that day: its date (one-off), its weekday (weekly) or
 * every other week from its reference day. Cancelled days are checked separately.
 */
export function occursOn(event: ClassEvent, iso: string, weekday: Weekday = todayWeekday(fromISODate(iso))) {
  if (event.date) return event.date === iso;
  if (event.weekday !== weekday) return false;
  if (!event.everyOtherWeekFrom) return true;
  const weeks = Math.round(
    (fromISODate(iso).getTime() - fromISODate(event.everyOtherWeekFrom).getTime()) / WEEK_MS,
  );
  return Math.abs(weeks) % 2 === 0;
}

/** Response contract of POST /api/agenda/analyze. */
export type AnalyzeAgendaResponse =
  | { events: Omit<ClassEvent, 'id'>[]; warnings: string[] }
  | { error: string };

export function todayWeekday(date = new Date()): Weekday {
  // Date#getDay: 0 = Sunday … 6 = Saturday
  return WEEKDAYS[(date.getDay() + 6) % 7];
}

export function sortEvents<T extends ClassEvent>(events: T[]): T[] {
  return [...events].sort(
    (a, b) =>
      WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) || compareTimes(a.start, b.start),
  );
}

/** True when the two events can fall on the same calendar day. */
function shareADay(a: ClassEvent, b: ClassEvent, today: string) {
  if (a.date && b.date) return a.date === b.date;
  if (a.date) return a.weekday === b.weekday;
  // `a` repeats weekly: a one-off `b` only matters if it hasn't happened yet.
  if (b.date) return b.date >= today && a.weekday === b.weekday;
  return a.weekday === b.weekday;
}

/**
 * Events whose time overlaps `candidate` on a day they share (same date, or same weekday for
 * events that repeat). Touching edges (10:00–11:00 and 11:00–12:00) are not a conflict.
 */
export function findConflicts(
  candidate: ClassEvent,
  events: ClassEvent[],
  today: string = toISODate(),
): ClassEvent[] {
  const start = toMinutes(candidate.start);
  const end = toMinutes(candidate.end);
  if (start === null || end === null) return [];
  const day = candidate.date ? { ...candidate, weekday: todayWeekday(fromISODate(candidate.date)) } : candidate;
  return sortEvents(
    events.filter((other) => {
      if (other.id === candidate.id || !shareADay(day, other, today)) return false;
      const otherStart = toMinutes(other.start);
      const otherEnd = toMinutes(other.end);
      if (otherStart === null || otherEnd === null) return false;
      return start < otherEnd && otherStart < end;
    }),
  );
}

/**
 * Longest break between two classes of the same subject that still counts as one block
 * (e.g. 19:14 → 19:15, or a short interval between periods).
 */
export const MAX_CLASS_BREAK_MINUTES = 30;

type ClassSlot = Omit<ClassEvent, 'id'>;

/** Same subject regardless of case, accents or spacing ("Segurança" = "SEGURANCA"). */
export function subjectKey(title: string) {
  return title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when `next` continues `current`: same subject, same day, starting right after it ends. */
export function isContinuation(current: ClassSlot, next: ClassSlot) {
  if (current.weekday !== next.weekday || (current.date ?? '') !== (next.date ?? '')) return false;
  if (subjectKey(current.title) !== subjectKey(next.title)) return false;
  const end = toMinutes(current.end);
  const start = toMinutes(next.start);
  if (end === null || start === null) return false;
  const gap = start - end;
  return gap >= 0 && gap <= MAX_CLASS_BREAK_MINUTES;
}

function joinDistinct(a: string | undefined, b: string | undefined, separator: string) {
  if (!a) return b;
  if (!b || subjectKey(a) === subjectKey(b)) return a;
  return `${a}${separator}${b}`;
}

/**
 * Back-to-back classes of the same subject on the same day become one event, from the start of
 * the first to the end of the last. So 3 consecutive periods = 1 event = 1 notification.
 * Keeps the first event's id (when there is one) and order-independent input.
 */
export function mergeConsecutiveClasses<T extends ClassSlot>(events: T[]): T[] {
  const sorted = [...events].sort(
    (a, b) =>
      WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) ||
      (a.date ?? '').localeCompare(b.date ?? '') ||
      compareTimes(a.start, b.start),
  );
  const merged: T[] = [];
  for (const event of sorted) {
    const last = merged[merged.length - 1];
    if (last && isContinuation(last, event)) {
      merged[merged.length - 1] = {
        ...last,
        end: compareTimes(event.end, last.end) > 0 ? event.end : last.end,
        location: joinDistinct(last.location, event.location, ' / '),
        professor: joinDistinct(last.professor, event.professor, ', '),
        notes: joinDistinct(last.notes, event.notes, ' · '),
      };
    } else {
      merged.push({ ...event });
    }
  }
  return merged;
}
