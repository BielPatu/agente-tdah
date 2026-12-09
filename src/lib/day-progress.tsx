import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { toISODate } from './dates';

/** What the student checked off or hid on the "Hoje" screen, for one calendar day. */
type DayProgress = { date: string; completed: string[]; dismissed: string[] };

const SETTINGS_KEY = 'day-progress';

type DayProgressContextValue = {
  isLoaded: boolean;
  isCompleted: (itemId: string) => boolean;
  isDismissed: (itemId: string) => boolean;
  dismissedCount: number;
  toggleCompleted: (itemId: string) => void;
  dismiss: (itemId: string) => void;
  restoreDismissed: () => void;
};

const DayProgressContext = createContext<DayProgressContextValue | null>(null);

function emptyDay(date = toISODate()): DayProgress {
  return { date, completed: [], dismissed: [] };
}

/** Day-scoped check/hide state for the "Hoje" timeline. Starts fresh every day. */
export function DayProgressProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [progress, setProgress] = useState<DayProgress>(emptyDay);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [SETTINGS_KEY],
        );
        if (!cancelled && row) setProgress(JSON.parse(row.value) as DayProgress);
      } catch (error) {
        console.error('[day-progress] failed to load', error);
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  const today = toISODate();
  // State saved on an earlier day no longer applies.
  const current = progress.date === today ? progress : emptyDay(today);

  function update(change: (day: DayProgress) => DayProgress) {
    setProgress((saved) => {
      const next = change(saved.date === toISODate() ? saved : emptyDay());
      db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]).catch((error) => console.error('[day-progress] failed to save', error));
      return next;
    });
  }

  const value: DayProgressContextValue = {
    isLoaded,
    isCompleted: (id) => current.completed.includes(id),
    isDismissed: (id) => current.dismissed.includes(id),
    dismissedCount: current.dismissed.length,
    toggleCompleted: (id) =>
      update((day) => ({
        ...day,
        completed: day.completed.includes(id)
          ? day.completed.filter((item) => item !== id)
          : [...day.completed, id],
      })),
    dismiss: (id) =>
      update((day) =>
        day.dismissed.includes(id) ? day : { ...day, dismissed: [...day.dismissed, id] },
      ),
    restoreDismissed: () => update((day) => ({ ...day, dismissed: [] })),
  };

  return <DayProgressContext value={value}>{children}</DayProgressContext>;
}

export function useDayProgress() {
  const context = use(DayProgressContext);
  if (!context) throw new Error('useDayProgress must be used inside <DayProgressProvider>');
  return context;
}
