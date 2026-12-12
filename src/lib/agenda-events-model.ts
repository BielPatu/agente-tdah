import { addDays, fromISODate, toISODate } from './dates';
import { todayWeekday, type ClassEvent } from './schedule-model';
import { emojiOr } from './emoji';
import { compareTimes } from './time';

// General events of the calendar (dentist, exam, birthday…), apart from the classes: they
// repeat in more ways (monthly, yearly, custom) and may last the whole day.

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

export type RepeatKind =
  | 'once'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'quarterly'
  | 'yearly'
  | 'custom';

export type Repeat =
  | { kind: Exclude<RepeatKind, 'custom'> }
  | { kind: 'custom'; every: number; unit: RepeatUnit };

export type AgendaEvent = {
  id: string;
  title: string;
  /** "YYYY-MM-DD": the day it happens, or the first day of the series. */
  date: string;
  repeat: Repeat;
  /** "HH:MM"; both empty = the whole day. */
  start?: string;
  end?: string;
  location?: string;
  notes?: string;
  links?: string[];
  /** Chosen emoji; none = 📅. */
  emoji?: string;
};

export const REPEAT_LABELS: Record<RepeatKind, string> = {
  once: 'Só uma vez',
  weekly: 'Toda semana',
  biweekly: 'A cada 15 dias',
  monthly: 'Todo mês',
  quarterly: 'A cada 3 meses',
  yearly: 'Todo ano',
  custom: 'Personalizada',
};

export const UNIT_LABELS: Record<RepeatUnit, [singular: string, plural: string]> = {
  day: ['dia', 'dias'],
  week: ['semana', 'semanas'],
  month: ['mês', 'meses'],
  year: ['ano', 'anos'],
};

/** Every how many units the event comes back; null when it doesn't repeat. */
function stepOf(repeat: Repeat): { every: number; unit: RepeatUnit } | null {
  switch (repeat.kind) {
    case 'once':
      return null;
    case 'weekly':
      return { every: 1, unit: 'week' };
    case 'biweekly':
      return { every: 2, unit: 'week' };
    case 'monthly':
      return { every: 1, unit: 'month' };
    case 'quarterly':
      return { every: 3, unit: 'month' };
    case 'yearly':
      return { every: 1, unit: 'year' };
    case 'custom':
      return { every: Math.max(1, Math.floor(repeat.every)), unit: repeat.unit };
  }
}

function daysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

/** Whether the event happens on that day ("YYYY-MM-DD"). */
export function agendaEventOccursOn(event: AgendaEvent, iso: string) {
  if (iso < event.date) return false;
  if (iso === event.date) return true;
  const step = stepOf(event.repeat);
  if (!step) return false;
  const first = fromISODate(event.date);
  const day = fromISODate(iso);
  if (step.unit === 'day' || step.unit === 'week') {
    const days = Math.round((day.getTime() - first.getTime()) / 86_400_000);
    return days % (step.every * (step.unit === 'week' ? 7 : 1)) === 0;
  }
  const months =
    (day.getFullYear() - first.getFullYear()) * 12 + (day.getMonth() - first.getMonth());
  if (months % (step.every * (step.unit === 'year' ? 12 : 1)) !== 0) return false;
  // On the 31st (or Feb 29), shorter months get it on their last day.
  return day.getDate() === Math.min(first.getDate(), daysInMonth(day.getFullYear(), day.getMonth()));
}

export function agendaEventsOn(events: AgendaEvent[], iso: string) {
  return events
    .filter((event) => agendaEventOccursOn(event, iso))
    .sort((a, b) => compareTimes(a.start, b.start) || a.title.localeCompare(b.title));
}

export function isAllDay(event: AgendaEvent) {
  return !event.start || !event.end;
}

/** "Toda semana", "A cada 2 meses"… */
export function describeRepeat(repeat: Repeat) {
  if (repeat.kind !== 'custom') return REPEAT_LABELS[repeat.kind];
  const every = Math.max(1, Math.floor(repeat.every));
  const [singular, plural] = UNIT_LABELS[repeat.unit];
  if (every === 1) return repeat.unit === 'week' ? 'Toda semana' : `Todo ${singular}`;
  return `A cada ${every} ${plural}`;
}

/**
 * The timed occurrences from `from` on, for `days` days, as one-off class events: so "Hoje",
 * the focus plan and the reminders treat them like any other appointment. Whole-day events
 * don't take up time and are left out.
 */
export function agendaEventsAsClassEvents(
  events: AgendaEvent[],
  from: string = toISODate(),
  days = 60,
): ClassEvent[] {
  const timed = events.filter((event) => !isAllDay(event));
  if (timed.length === 0) return [];
  const result: ClassEvent[] = [];
  const first = fromISODate(from);
  for (let i = 0; i < days; i++) {
    const date = addDays(first, i);
    const iso = toISODate(date);
    for (const event of timed) {
      if (!agendaEventOccursOn(event, iso)) continue;
      result.push({
        id: `agenda-${event.id}-${iso}`,
        title: event.title,
        weekday: todayWeekday(date),
        start: event.start!,
        end: event.end!,
        location: event.location,
        notes: event.notes,
        emoji: emojiOr(event.emoji, 'event'),
        source: 'manual',
        date: iso,
      });
    }
  }
  return result;
}

/** The links pasted in the field (one per line, or the whole "Compartilhar" text). */
export function parseLinks(text: string): string[] {
  const found = text.match(/(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s<>"']*)?/gi) ?? [];
  const links = found.map((link) =>
    (/^https?:\/\//i.test(link) ? link : `https://${link}`)
      .replace(/^http:/i, 'https:')
      .replace(/[).,;!?]+$/, ''),
  );
  return [...new Set(links)];
}
