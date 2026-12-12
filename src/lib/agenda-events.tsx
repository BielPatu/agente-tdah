import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';

import { agendaEventsAsClassEvents, type AgendaEvent } from './agenda-events-model';
import { toISODate } from './dates';
import { useSchedule } from './schedule';

export * from './agenda-events-model';

/** The calendar's general events, as JSON in app_settings (wiped with the rest of the data). */
const SETTINGS_KEY = 'agenda-events';

type AgendaEventsContextValue = {
  agendaEvents: AgendaEvent[];
  saveAgendaEvent: (event: AgendaEvent) => Promise<void>;
  removeAgendaEvent: (id: string) => Promise<void>;
};

const AgendaEventsContext = createContext<AgendaEventsContextValue | null>(null);

export function AgendaEventsProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [agendaEvents, setAgendaEvents] = useState<AgendaEvent[]>([]);
  // Latest list, also current right after a save in the same tick.
  const latest = useRef(agendaEvents);

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) {
          latest.current = JSON.parse(row.value) as AgendaEvent[];
          setAgendaEvents(latest.current);
        }
      })
      .catch((error) => console.error('[agenda-events] failed to load', error));
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function persist(next: AgendaEvent[]) {
    latest.current = next;
    setAgendaEvents(next);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]);
  }

  return (
    <AgendaEventsContext
      value={{
        agendaEvents,
        saveAgendaEvent: (event) =>
          persist([...latest.current.filter((e) => e.id !== event.id), event]),
        removeAgendaEvent: (id) => persist(latest.current.filter((e) => e.id !== id)),
      }}>
      {children}
    </AgendaEventsContext>
  );
}

export function useAgendaEvents() {
  const context = use(AgendaEventsContext);
  if (!context) throw new Error('useAgendaEvents must be used inside <AgendaEventsProvider>');
  return context;
}

/**
 * The classes plus the calendar's timed events of the next weeks (as one-off events), for
 * whatever treats them as busy time: "Hoje", the focus plan and the reminders.
 */
export function useBusyEvents() {
  const { events } = useSchedule();
  const { agendaEvents } = useAgendaEvents();
  const today = toISODate();
  return useMemo(
    () => [...events, ...agendaEventsAsClassEvents(agendaEvents, today)],
    [events, agendaEvents, today],
  );
}
