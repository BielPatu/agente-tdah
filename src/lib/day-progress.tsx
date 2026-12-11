import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useCallback, useEffect, useState, type PropsWithChildren } from 'react';

import { useActivities } from './activities';
import { toISODate } from './dates';

/** What the student checked off or hid on the "Hoje" screen, for one calendar day. */
type DayProgress = { date: string; completed: string[]; dismissed: string[] };

const SETTINGS_KEY = 'day-progress';
const REMOVED_KEY = 'removed-items';
/** A removed item is erased for good this long after its deadline (or its end). */
const KEEP_AFTER_DEADLINE_MS = 24 * 3_600_000;
const ACTIVITY_PREFIX = 'activity-';

/** What the "itens removidos" list shows for a removed item. */
export type RemovedInfo = {
  label: string;
  title: string;
  when: string;
  /** When the item ends (or is due): it's erased 24 h later. */
  deadline: Date;
};

export type RemovedItem = Omit<RemovedInfo, 'deadline'> & {
  id: string;
  /** "YYYY-MM-DD" it was removed from. */
  day: string;
  /** ms epoch: erased for good from then on. */
  expiresAt: number;
};

type DayProgressContextValue = {
  isLoaded: boolean;
  isCompleted: (itemId: string) => boolean;
  isDismissed: (itemId: string) => boolean;
  toggleCompleted: (itemId: string) => void;
  /** Hides an item from "Hoje"; it stays in the removed list until 24 h after its deadline. */
  dismiss: (itemId: string, info: RemovedInfo) => void;
  /** Removed items not yet erased, latest first. */
  removed: RemovedItem[];
  /** Puts a removed item back (on today's timeline, if it's from today). */
  restore: (item: RemovedItem) => void;
};

const DayProgressContext = createContext<DayProgressContextValue | null>(null);

const NONE: string[] = [];

function emptyDay(date = toISODate()): DayProgress {
  return { date, completed: [], dismissed: [] };
}

/** Day-scoped check/hide state for the "Hoje" timeline. Starts fresh every day. */
export function DayProgressProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [progress, setProgress] = useState<DayProgress>(emptyDay);
  const [isLoaded, setIsLoaded] = useState(false);
  const [removedLog, setRemovedLog] = useState<RemovedItem[]>([]);
  const { removeActivity } = useActivities();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [SETTINGS_KEY],
        );
        if (!cancelled && row) setProgress(JSON.parse(row.value) as DayProgress);
        const removedRow = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [REMOVED_KEY],
        );
        if (!cancelled && removedRow) setRemovedLog(JSON.parse(removedRow.value) as RemovedItem[]);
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

  function updateRemoved(change: (log: RemovedItem[]) => RemovedItem[]) {
    setRemovedLog((saved) => {
      const next = change(saved);
      db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        REMOVED_KEY,
        JSON.stringify(next),
      ]).catch((error) => console.error('[day-progress] failed to save removed items', error));
      return next;
    });
  }

  // 24 h after its deadline a removed item is erased for good: from the list and, for an
  // activity, from the app. Runs when the next one expires (right away if one already has).
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!isLoaded || !removedLog.length) return;
    const next = Math.min(...removedLog.map((item) => item.expiresAt));
    // setTimeout can't wait longer than ~24.8 days; checks again by then at the latest.
    const delay = Math.min(Math.max(0, next - Date.now()), 2 ** 31 - 1);
    const timer = setTimeout(() => {
      const at = Date.now();
      for (const item of removedLog) {
        if (item.expiresAt <= at && item.id.startsWith(ACTIVITY_PREFIX)) {
          removeActivity(item.id.slice(ACTIVITY_PREFIX.length));
        }
      }
      updateRemoved((log) => log.filter((item) => item.expiresAt > at));
      setClock(at);
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs again when the list changes
  }, [isLoaded, removedLog]);
  const removed = removedLog.filter((item) => item.expiresAt > clock);

  // Stable while the hidden list doesn't change, so screens can memoize on it.
  const dismissedList = progress.date === today ? progress.dismissed : NONE;
  const isDismissed = useCallback((id: string) => dismissedList.includes(id), [dismissedList]);

  const value: DayProgressContextValue = {
    isLoaded,
    isCompleted: (id) => current.completed.includes(id),
    isDismissed,
    toggleCompleted: (id) =>
      update((day) => ({
        ...day,
        completed: day.completed.includes(id)
          ? day.completed.filter((item) => item !== id)
          : [...day.completed, id],
      })),
    dismiss: (id, { deadline, ...info }) => {
      update((day) =>
        day.dismissed.includes(id) ? day : { ...day, dismissed: [...day.dismissed, id] },
      );
      updateRemoved((log) => [
        { ...info, id, day: toISODate(), expiresAt: deadline.getTime() + KEEP_AFTER_DEADLINE_MS },
        ...log.filter((item) => !(item.id === id && item.day === toISODate())),
      ]);
    },
    removed,
    restore: (entry) => {
      if (entry.day === toISODate()) {
        update((day) => ({ ...day, dismissed: day.dismissed.filter((item) => item !== entry.id) }));
      }
      updateRemoved((log) => log.filter((item) => !(item.id === entry.id && item.day === entry.day)));
    },
  };

  return <DayProgressContext value={value}>{children}</DayProgressContext>;
}

export function useDayProgress() {
  const context = use(DayProgressContext);
  if (!context) throw new Error('useDayProgress must be used inside <DayProgressProvider>');
  return context;
}
