import type { Activity } from './activities';
import { toISODate } from './dates';
import type { CalendarEventBody } from './google-calendar';
import { subjectKey, WEEKDAYS, type ClassEvent } from './schedule-model';
import { toMinutes } from './time';

/** One app item as it should look in Google Calendar. `key` is stable across syncs. */
export type DesiredEvent = {
  key: string;
  /** Weekly classes need a first date; see `anchorFor`. */
  weekly: boolean;
  build: (anchor: string) => CalendarEventBody;
};

/** What was last sent to Google for one app item. */
export type SyncedEntry = {
  eventId: string;
  /** Fingerprint of the body sent, to skip unchanged items. */
  hash: string;
  /** "YYYY-MM-DD" Monday the weekly series starts from; kept so edits don't move it. */
  anchor: string;
};

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
}

function addDaysISO(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + days));
}

/** Monday of the current week, "YYYY-MM-DD": where new weekly series start. */
export function currentWeekAnchor(now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return toISODate(monday);
}

function hhmm(time: string) {
  const minutes = toMinutes(time)!;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Keys are prefixed so classes and activities never collide. */
export const classKey = (id: string) => `class:${id}`;
export const activityKey = (id: string) => `activity:${id}`;

const NO_REMINDERS = { useDefault: false, overrides: [] };

function classToDesired(event: ClassEvent, timeZone: string): DesiredEvent | null {
  const start = toMinutes(event.start);
  const end = toMinutes(event.end);
  // Half-typed or impossible times stay only in the app.
  if (start === null || end === null || end <= start) return null;

  const description = [
    event.professor ? `Professor(a): ${event.professor}` : null,
    event.notes ?? null,
    'Criado pelo Atente.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    key: classKey(event.id),
    weekly: !event.date,
    build: (anchor) => {
      // Every other week: start on a day it really happens, so Google keeps the same weeks.
      const day = event.date ?? event.everyOtherWeekFrom ?? addDaysISO(anchor, WEEKDAYS.indexOf(event.weekday));
      return {
        summary: event.title,
        description,
        location: event.location,
        start: { dateTime: `${day}T${hhmm(event.start)}:00`, timeZone },
        end: { dateTime: `${day}T${hhmm(event.end)}:00`, timeZone },
        recurrence: event.date
          ? undefined
          : [event.everyOtherWeekFrom ? 'RRULE:FREQ=WEEKLY;INTERVAL=2' : 'RRULE:FREQ=WEEKLY'],
        // Atente already sends its own reminders; Google's would be duplicates.
        reminders: NO_REMINDERS,
      };
    },
  };
}

function activityToDesired(activity: Activity): DesiredEvent | null {
  // Done tasks leave the calendar.
  if (activity.completed) return null;
  const description = [
    `Prioridade: ${activity.priority}`,
    activity.dueTime ? `Prazo: ${activity.dueTime}` : null,
    activity.details || null,
    'Criado pelo Atente.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    key: activityKey(activity.id),
    weekly: false,
    build: () => ({
      summary: activity.dueTime
        ? `Prazo: ${activity.name} (até ${activity.dueTime})`
        : `Prazo: ${activity.name}`,
      description,
      // All-day on the due date: a deadline, not a block of time.
      start: { date: activity.dueDate },
      end: { date: addDaysISO(activity.dueDate, 1) },
      reminders: NO_REMINDERS,
    }),
  };
}

/**
 * Everything that should be in Google right now. Classes of subjects the student took out of
 * Google (`excludedSubjects`, as `subjectKey`s) are left out, so the sync deletes them there.
 */
export function desiredEvents(
  classes: ClassEvent[],
  activities: Activity[],
  timeZone: string,
  excludedSubjects: ReadonlySet<string> = new Set(),
) {
  return [
    ...classes
      .filter((event) => !excludedSubjects.has(subjectKey(event.title)))
      .map((event) => classToDesired(event, timeZone)),
    ...activities.map(activityToDesired),
  ].filter((item): item is DesiredEvent => item !== null);
}

/** Small, stable fingerprint (djb2) of an event body. */
export function hashBody(body: CalendarEventBody) {
  const text = JSON.stringify(body);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}
