import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useMemo, useState, type PropsWithChildren } from 'react';

import { addDays, toISODate } from './dates';
import { mergeConsecutiveClasses, sortEvents, subjectKey, type ClassEvent, type Weekday } from './schedule-model';
import { tidyTime } from './time';

export * from './schedule-model';

type ClassEventRow = {
  id: string;
  title: string;
  weekday: Weekday;
  start_time: string;
  end_time: string;
  location: string | null;
  professor: string | null;
  notes: string | null;
  source: string;
  event_date: string | null;
};

function fromRow(row: ClassEventRow): ClassEvent {
  return {
    id: row.id,
    title: row.title,
    weekday: row.weekday,
    start: row.start_time,
    end: row.end_time,
    location: row.location ?? undefined,
    professor: row.professor ?? undefined,
    notes: row.notes ?? undefined,
    source: row.source === 'manual' ? 'manual' : 'print',
    date: row.event_date ?? undefined,
  };
}

const INSERT_SQL = `INSERT OR REPLACE INTO class_events
  (id, title, weekday, start_time, end_time, location, professor, notes, source, event_date)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/** Same time format everywhere, so sorting, "Hoje" and reminders agree. */
function tidyEvent(e: ClassEvent): ClassEvent {
  return { ...e, start: tidyTime(e.start), end: tidyTime(e.end) };
}

function toParams(e: ClassEvent) {
  return [
    e.id,
    e.title,
    e.weekday,
    e.start,
    e.end,
    e.location ?? null,
    e.professor ?? null,
    e.notes ?? null,
    e.source ?? 'print',
    e.date ?? null,
  ];
}

type ScheduleContextValue = {
  events: ClassEvent[];
  isSetupComplete: boolean;
  /** False until the saved schedule has been read from the database. */
  isLoaded: boolean;
  /** True while the student is sending a new screenshot from inside the app. */
  isUpdatingSchedule: boolean;
  completeSetup: (events: ClassEvent[]) => Promise<void>;
  /** Skip the wizard for this session only: it comes back on the next login. */
  skipSetup: () => void;
  /** Re-open the wizard without deleting the current classes. */
  startScheduleUpdate: () => void;
  cancelScheduleUpdate: () => void;
  resetSetup: () => Promise<void>;
  /** Adds or replaces one event (used by the Agenda tab). */
  saveEvent: (event: ClassEvent) => Promise<void>;
  removeEvent: (id: string) => Promise<void>;
  /** Removes several events at once (e.g. every class of a subject). */
  removeEvents: (ids: string[]) => Promise<void>;
  /** Calls classes off on given days, without touching the weekly event. */
  cancelOccurrences: (occurrences: { eventId: string; date: string }[]) => Promise<void>;
  /** Undoes a cancellation. */
  restoreOccurrence: (eventId: string, date: string) => Promise<void>;
  /** The subject's emoji (shared by all its classes); undefined = the default 📓. */
  setSubjectEmoji: (title: string, emoji: string | undefined) => Promise<void>;
};

const CANCELLED_KEY = 'cancelled-classes';
/** Event id → a day an every-other-week class takes place (see ClassEvent.everyOtherWeekFrom). */
const BIWEEKLY_KEY = 'biweekly-classes';
/** subjectKey(title) → emoji chosen for the subject. */
const EMOJI_KEY = 'subject-emojis';

const ScheduleContext = createContext<ScheduleContextValue | null>(null);

/** Weekly classes persisted on-device with expo-sqlite (see src/lib/db.ts). */
export function ScheduleProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [storedEvents, setEvents] = useState<ClassEvent[]>([]);
  // Event id → days it was called off. In app_settings, so the events table stays as is.
  const [cancellations, setCancellations] = useState<Record<string, string[]>>({});
  const [biweekly, setBiweekly] = useState<Record<string, string>>({});
  const [emojis, setEmojis] = useState<Record<string, string>>({});
  const events = useMemo(
    () =>
      storedEvents.map((event) => {
        const cancelledDates = cancellations[event.id];
        const everyOtherWeekFrom = event.date ? undefined : biweekly[event.id];
        const emoji = emojis[subjectKey(event.title)];
        return cancelledDates?.length || everyOtherWeekFrom || emoji
          ? {
              ...event,
              ...(cancelledDates?.length ? { cancelledDates } : null),
              ...(everyOtherWeekFrom ? { everyOtherWeekFrom } : null),
              ...(emoji ? { emoji } : null),
            }
          : event;
      }),
    [storedEvents, cancellations, biweekly, emojis],
  );
  const [isSetupComplete, setIsSetupComplete] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isUpdatingSchedule, setIsUpdatingSchedule] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await db.getAllAsync<ClassEventRow>(
          'SELECT id, title, weekday, start_time, end_time, location, professor, notes, source, event_date FROM class_events',
        );
        const setting = await db.getFirstAsync<{ value: string }>(
          "SELECT value FROM app_settings WHERE key = 'setup_complete'",
        );
        const cancelledRow = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [CANCELLED_KEY],
        );
        if (cancelled) return;
        if (cancelledRow) setCancellations(JSON.parse(cancelledRow.value) as Record<string, string[]>);
        const biweeklyRow = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [BIWEEKLY_KEY],
        );
        if (cancelled) return;
        if (biweeklyRow) setBiweekly(JSON.parse(biweeklyRow.value) as Record<string, string>);
        const emojiRow = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [EMOJI_KEY],
        );
        if (cancelled) return;
        if (emojiRow) setEmojis(JSON.parse(emojiRow.value) as Record<string, string>);
        let loaded = rows.map(fromRow);

        // Schedules saved before consecutive periods were joined: merge them once, in place.
        const fromPrint = loaded.filter((e) => e.source === 'print');
        const mergedPrint = mergeConsecutiveClasses(fromPrint);
        if (mergedPrint.length < fromPrint.length) {
          await db.withTransactionAsync(async () => {
            await db.runAsync("DELETE FROM class_events WHERE source = 'print'");
            for (const e of mergedPrint) await db.runAsync(INSERT_SQL, toParams(e));
          });
          if (cancelled) return;
          loaded = [...loaded.filter((e) => e.source !== 'print'), ...mergedPrint];
        }
        setEvents(sortEvents(loaded));
        // Only a saved schedule counts as done; otherwise show the wizard again.
        setIsSetupComplete(setting?.value === '1' && rows.length > 0);
      } catch (error) {
        console.error('[schedule] failed to load from database', error);
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  /** Replaces the events read from a screenshot; events the student added by hand are kept. */
  async function completeSetup(next: ClassEvent[]) {
    // Safety net for every reader (device, AI, edits in review): one event per block of classes.
    const fromPrint = mergeConsecutiveClasses(next).map((e) => tidyEvent({ ...e, source: 'print' as const }));
    await db.withTransactionAsync(async () => {
      await db.runAsync("DELETE FROM class_events WHERE source = 'print'");
      for (const e of fromPrint) {
        await db.runAsync(INSERT_SQL, toParams(e));
      }
      await db.runAsync(
        "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('setup_complete', '1')",
      );
    });
    setEvents((current) =>
      sortEvents([...current.filter((e) => e.source === 'manual'), ...fromPrint]),
    );
    setIsSetupComplete(true);
    setIsUpdatingSchedule(false);
  }

  function skipSetup() {
    setIsSetupComplete(true);
    setIsUpdatingSchedule(false);
  }

  function startScheduleUpdate() {
    setIsUpdatingSchedule(true);
  }

  function cancelScheduleUpdate() {
    setIsUpdatingSchedule(false);
  }

  async function resetSetup() {
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM class_events');
      await db.runAsync("DELETE FROM app_settings WHERE key = 'setup_complete'");
    });
    setEvents([]);
    setIsSetupComplete(false);
    setIsUpdatingSchedule(false);
  }

  async function saveBiweekly(next: Record<string, string>) {
    setBiweekly(next);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      BIWEEKLY_KEY,
      JSON.stringify(next),
    ]);
  }

  async function saveEvent(input: ClassEvent) {
    // Derived fields live in app_settings, not in the row.
    const { cancelledDates: _cancelled, everyOtherWeekFrom, emoji: _emoji, ...rest } = input;
    const event = tidyEvent(rest);
    await db.runAsync(INSERT_SQL, toParams(event));
    const anchor = event.date ? undefined : everyOtherWeekFrom;
    if ((biweekly[event.id] ?? undefined) !== anchor) {
      const next = { ...biweekly };
      if (anchor) next[event.id] = anchor;
      else delete next[event.id];
      await saveBiweekly(next);
    }
    setEvents((current) => sortEvents([...current.filter((e) => e.id !== event.id), event]));
  }

  async function removeEvent(id: string) {
    await removeEvents([id]);
  }

  async function saveCancellations(next: Record<string, string[]>) {
    // Days long gone don't matter anymore: keep the list small.
    const cutoff = toISODate(addDays(new Date(), -7));
    const pruned = Object.fromEntries(
      Object.entries(next)
        .map(([id, dates]) => [id, dates.filter((date) => date >= cutoff).sort()] as const)
        .filter(([, dates]) => dates.length),
    );
    setCancellations(pruned);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      CANCELLED_KEY,
      JSON.stringify(pruned),
    ]);
  }

  async function removeEvents(ids: string[]) {
    await db.withTransactionAsync(async () => {
      for (const id of ids) await db.runAsync('DELETE FROM class_events WHERE id = ?', [id]);
    });
    setEvents((current) => current.filter((e) => !ids.includes(e.id)));
    if (ids.some((id) => biweekly[id])) {
      const next = { ...biweekly };
      for (const id of ids) delete next[id];
      await saveBiweekly(next);
    }
    if (ids.some((id) => cancellations[id])) {
      const next = { ...cancellations };
      for (const id of ids) delete next[id];
      await saveCancellations(next);
    }
  }

  async function cancelOccurrences(occurrences: { eventId: string; date: string }[]) {
    const next = { ...cancellations };
    for (const { eventId, date } of occurrences) {
      next[eventId] = [...new Set([...(next[eventId] ?? []), date])];
    }
    await saveCancellations(next);
  }

  async function restoreOccurrence(eventId: string, date: string) {
    await saveCancellations({
      ...cancellations,
      [eventId]: (cancellations[eventId] ?? []).filter((d) => d !== date),
    });
  }

  async function setSubjectEmoji(title: string, emoji: string | undefined) {
    const key = subjectKey(title);
    if (!key || (emojis[key] ?? undefined) === (emoji || undefined)) return;
    const next = { ...emojis };
    if (emoji) next[key] = emoji;
    else delete next[key];
    setEmojis(next);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      EMOJI_KEY,
      JSON.stringify(next),
    ]);
  }

  return (
    <ScheduleContext
      value={{
        events,
        isSetupComplete,
        isLoaded,
        isUpdatingSchedule,
        completeSetup,
        skipSetup,
        startScheduleUpdate,
        cancelScheduleUpdate,
        resetSetup,
        saveEvent,
        removeEvent,
        removeEvents,
        cancelOccurrences,
        restoreOccurrence,
        setSubjectEmoji,
      }}>
      {children}
    </ScheduleContext>
  );
}

export function useSchedule() {
  const context = use(ScheduleContext);
  if (!context) {
    throw new Error('useSchedule must be used inside <ScheduleProvider>.');
  }
  return context;
}
