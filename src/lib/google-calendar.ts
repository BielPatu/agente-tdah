import { getGoogleAccessToken } from './google';

const API = 'https://www.googleapis.com/calendar/v3';

export type CalendarDateTime = { dateTime: string; timeZone: string } | { date: string };

/** The fields of a Google Calendar event that Atente writes. */
export type CalendarEventBody = {
  summary: string;
  description?: string;
  location?: string;
  start: CalendarDateTime;
  end: CalendarDateTime;
  recurrence?: string[];
  reminders: { useDefault: boolean; overrides?: { method: 'popup' | 'email'; minutes: number }[] };
};

export class CalendarApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`Google Calendar API ${status}: ${detail}`);
  }
}

/** 404 and 410 both mean "it isn't there (any more)". */
export function isGone(error: unknown) {
  return error instanceof CalendarApiError && (error.status === 404 || error.status === 410);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = await getGoogleAccessToken();
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : null),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Expired token: get a fresh one once and retry.
    if (response.status === 401 && attempt === 0) {
      token = await getGoogleAccessToken(token);
      continue;
    }
    if (!response.ok) {
      throw new CalendarApiError(response.status, (await response.text()).slice(0, 300));
    }
    return (response.status === 204 ? null : await response.json()) as T;
  }
}

export async function createCalendar(summary: string, timeZone: string) {
  const calendar = await request<{ id: string }>('POST', '/calendars', { summary, timeZone });
  return calendar.id;
}

/** Throws a 404 CalendarApiError (see isGone) when the student deleted the calendar. */
export async function getCalendar(calendarId: string) {
  return request<{ id: string }>('GET', `/calendars/${encodeURIComponent(calendarId)}`);
}

export async function insertEvent(calendarId: string, event: CalendarEventBody) {
  const created = await request<{ id: string }>(
    'POST',
    `/calendars/${encodeURIComponent(calendarId)}/events`,
    event,
  );
  return created.id;
}

export async function updateEvent(calendarId: string, eventId: string, event: CalendarEventBody) {
  await request(
    'PUT',
    `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    // An event deleted in Google stays around as "cancelled"; this brings it back.
    { ...event, status: 'confirmed' },
  );
}

export async function deleteEvent(calendarId: string, eventId: string) {
  try {
    await request(
      'DELETE',
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    );
  } catch (error) {
    if (!isGone(error)) throw error;
  }
}
