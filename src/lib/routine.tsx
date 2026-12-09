import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { compareTimes } from './time';

export type TimeRange = { id: string; start: string; end: string };

export type SleepPeriod = TimeRange & {
  /** "night" is the main sleep (always present); "nap" periods can be added/removed. */
  kind: 'night' | 'nap';
};

export type MealKind = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type Meal = {
  id: string;
  kind: MealKind;
  name: string;
  /** "HH:MM" */
  time: string;
  /** Optional; hidden everywhere when empty. */
  description: string;
};

export type Routine = {
  sleep: SleepPeriod[];
  meals: Meal[];
  focus: TimeRange[];
  muted: boolean;
};

export const DEFAULT_ROUTINE: Routine = {
  sleep: [{ id: 'night', kind: 'night', start: '22:30', end: '07:00' }],
  meals: [
    { id: 'breakfast', kind: 'breakfast', name: 'Café da manhã', time: '07:30', description: '' },
    { id: 'lunch', kind: 'lunch', name: 'Almoço', time: '12:00', description: '' },
    { id: 'dinner', kind: 'dinner', name: 'Jantar', time: '19:00', description: '' },
  ],
  focus: [{ id: 'focus-1', start: '14:00', end: '16:00' }],
  muted: false,
};

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function sortMeals(meals: Meal[]) {
  return [...meals].sort((a, b) => compareTimes(a.time, b.time));
}

export function sortRanges<T extends TimeRange>(ranges: T[]) {
  return [...ranges].sort((a, b) => compareTimes(a.start, b.start));
}

type LegacyRoutine = {
  sleep?: { start?: string; end?: string };
  meals?: { breakfast?: string; lunch?: string; dinner?: string };
  focus?: { start?: string; end?: string };
  muted?: boolean;
};

/** Accepts both the current shape and the old single-period shape saved by earlier versions. */
function normalizeRoutine(saved: Partial<Routine> | LegacyRoutine): Routine {
  const sleep = Array.isArray(saved.sleep)
    ? saved.sleep
    : [{ ...DEFAULT_ROUTINE.sleep[0], ...(saved.sleep as LegacyRoutine['sleep']) }];
  if (!sleep.some((period) => period.kind === 'night')) sleep.unshift(DEFAULT_ROUTINE.sleep[0]);

  const meals = Array.isArray(saved.meals)
    ? saved.meals.map((meal) => ({ ...meal, description: meal.description ?? '' }))
    : DEFAULT_ROUTINE.meals.map((meal) => ({
        ...meal,
        time:
          (saved.meals as LegacyRoutine['meals'])?.[meal.kind as 'breakfast' | 'lunch' | 'dinner'] ??
          meal.time,
      }));

  const focus = Array.isArray(saved.focus)
    ? saved.focus
    : saved.focus
      ? [{ id: 'focus-1', start: saved.focus.start ?? '14:00', end: saved.focus.end ?? '16:00' }]
      : DEFAULT_ROUTINE.focus;

  return { sleep, meals, focus, muted: saved.muted ?? DEFAULT_ROUTINE.muted };
}

const SETTINGS_KEY = 'routine';

type RoutineContextValue = {
  routine: Routine;
  isLoaded: boolean;
  updateRoutine: (update: (current: Routine) => Routine) => void;
};

const RoutineContext = createContext<RoutineContextValue | null>(null);

/** Daily routine (sleep, meals, focus), saved as JSON in the app_settings table. */
export function RoutineProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [routine, setRoutine] = useState<Routine>(DEFAULT_ROUTINE);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [SETTINGS_KEY],
        );
        if (!cancelled && row) {
          setRoutine(normalizeRoutine(JSON.parse(row.value)));
        }
      } catch (error) {
        console.error('[routine] failed to load', error);
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  function updateRoutine(update: (current: Routine) => Routine) {
    setRoutine((current) => {
      const next = update(current);
      db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]).catch((error) => console.error('[routine] failed to save', error));
      return next;
    });
  }

  return (
    <RoutineContext value={{ routine, isLoaded, updateRoutine }}>{children}</RoutineContext>
  );
}

export function useRoutine() {
  const context = use(RoutineContext);
  if (!context) {
    throw new Error('useRoutine must be used inside <RoutineProvider>.');
  }
  return context;
}
