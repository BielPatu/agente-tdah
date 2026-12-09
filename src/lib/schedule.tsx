import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { mergeConsecutiveClasses, sortEvents, type ClassEvent, type Weekday } from './schedule-model';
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
};

const ScheduleContext = createContext<ScheduleContextValue | null>(null);

/** Weekly classes persisted on-device with expo-sqlite (see src/lib/db.ts). */
export function ScheduleProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [events, setEvents] = useState<ClassEvent[]>([]);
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
        if (cancelled) return;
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

  async function saveEvent(input: ClassEvent) {
    const event = tidyEvent(input);
    await db.runAsync(INSERT_SQL, toParams(event));
    setEvents((current) => sortEvents([...current.filter((e) => e.id !== event.id), event]));
  }

  async function removeEvent(id: string) {
    await db.runAsync('DELETE FROM class_events WHERE id = ?', [id]);
    setEvents((current) => current.filter((e) => e.id !== id));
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
