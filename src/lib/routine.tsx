import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { WEEKDAYS, type Weekday } from './schedule-model';
import { compareTimes } from './time';

/**
 * The Clock app alarm the app created for an item ("Adicionar despertador"), so it can be
 * replaced when the item's time or days change, and forgotten when removed.
 */
export type SavedAlarm = { time: string; days: Weekday[] };

export type TimeRange = {
  id: string;
  start: string;
  end: string;
  /** Chosen emoji; none = the section's (💤 sleep, ⏳ focus, 📌 other parts). */
  emoji?: string;
  alarm?: SavedAlarm;
};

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
  /** Chosen emoji; none = ☀️ 🥗 🍳 or 🍎. */
  emoji?: string;
  alarm?: SavedAlarm;
};

/**
 * A focus period, on chosen weekdays: several a day can alternate with the rest of the day
 * (07:00–08:00, 15:00–16:00, 17:00–19:00). Saved before weekdays existed = every day.
 */
export type FocusPeriod = TimeRange & { weekdays?: Weekday[] };

/** Whether a focus period happens on that weekday. */
export function focusOnDay(period: FocusPeriod, weekday: Weekday) {
  return !period.weekdays || period.weekdays.includes(weekday);
}

/** A routine part the student names themselves (work, internship, gym…), on chosen weekdays. */
export type RoutineBlock = TimeRange & {
  name: string;
  weekdays: Weekday[];
};

/**
 * The sections of the routine; each comes by default and can be removed as a whole, except
 * "Outros compromissos" (blocks), which always stays.
 */
export type RoutinePart = 'sleep' | 'meals' | 'focus' | 'blocks';

export type Routine = {
  sleep: SleepPeriod[];
  meals: Meal[];
  focus: FocusPeriod[];
  /** Other parts of the routine, e.g. "Trabalho" Mon–Fri 09:00–18:00. */
  blocks: RoutineBlock[];
  /**
   * Items added with "Adicionar à rotina" (Academia, Terapia…): each one is a card of its own in
   * Rotina, apart from the sections above. Shown on Hoje like the commitments.
   */
  custom: RoutineBlock[];
  /** Sections the student removed: hidden in Rotina, Hoje, reminders and the board. */
  removed: RoutinePart[];
  muted: boolean;
  /** Changes for one date only ("YYYY-MM-DD"), planned ahead from Hoje → outros dias. */
  dayPlans?: Record<string, DayPlan>;
};

/** Something added to a single day (not to the weekly routine). */
export type PlannedItem = { id: string; name: string; start: string; end: string; emoji?: string };

/** One day's changes to what the routine and the agenda put on it. */
export type DayPlan = {
  /** Hoje item ids taken off that day. */
  removed?: string[];
  /** Hoje item id → new "HH:MM" times for that day ("" end = a reminder at that time). */
  times?: Record<string, { start: string; end: string }>;
  added?: PlannedItem[];
};

/** Plans this many days old are dropped (the board history keeps what happened). */
const KEEP_PLANS_DAYS = 30;

/** Changes one day's plan; an empty plan is dropped. */
export function updateDayPlan(routine: Routine, day: string, change: (plan: DayPlan) => DayPlan): Routine {
  const next = change(routine.dayPlans?.[day] ?? {});
  const isEmpty = !next.removed?.length && !Object.keys(next.times ?? {}).length && !next.added?.length;
  const dayPlans = { ...routine.dayPlans };
  if (isEmpty) delete dayPlans[day];
  else dayPlans[day] = next;
  return { ...routine, dayPlans };
}

function recentPlans(plans: Record<string, DayPlan> | undefined) {
  if (!plans) return undefined;
  const limit = new Date();
  limit.setDate(limit.getDate() - KEEP_PLANS_DAYS);
  const oldest = `${limit.getFullYear()}-${String(limit.getMonth() + 1).padStart(2, '0')}-${String(limit.getDate()).padStart(2, '0')}`;
  return Object.fromEntries(Object.entries(plans).filter(([day]) => day >= oldest));
}

/** Which "Hoje" item kinds belong to each section (for the board history). */
export const PART_ITEM_KINDS: Record<RoutinePart, string[]> = {
  sleep: ['sleep', 'nap'],
  meals: ['meal'],
  focus: ['focus'],
  blocks: ['block'],
};

/** Sections that can leave the routine; "Outros compromissos" can't. */
export const REMOVABLE_PARTS: RoutinePart[] = ['sleep', 'meals', 'focus'];

export function hasPart(routine: Routine, part: RoutinePart) {
  return !routine.removed.includes(part);
}

/** Takes a whole section out: its items go away and it stays out until restored. */
export function removePart(routine: Routine, part: RoutinePart): Routine {
  if (!REMOVABLE_PARTS.includes(part)) return routine;
  return {
    ...routine,
    [part]: [],
    removed: routine.removed.includes(part) ? routine.removed : [...routine.removed, part],
  };
}

/** Brings a section back with its default items. */
export function restorePart(routine: Routine, part: RoutinePart): Routine {
  return {
    ...routine,
    [part]: DEFAULT_ROUTINE[part],
    removed: routine.removed.filter((p) => p !== part),
  };
}

export const DEFAULT_ROUTINE: Routine = {
  sleep: [{ id: 'night', kind: 'night', start: '22:30', end: '07:00' }],
  meals: [
    {
      id: 'breakfast',
      kind: 'breakfast',
      name: 'Café da manhã',
      time: '07:00',
      description: 'Levanta, toma um banhozinho, se alimente!',
    },
    {
      id: 'lunch',
      kind: 'lunch',
      name: 'Almoço',
      time: '12:00',
      description: 'Não se esqueça de se alimentar!',
    },
    {
      id: 'dinner',
      kind: 'dinner',
      name: 'Jantar',
      time: '18:00',
      description: 'Não se esqueça de se alimentar!',
    },
  ],
  focus: [{ id: 'focus-1', start: '14:00', end: '16:00' }],
  blocks: [],
  custom: [],
  removed: [],
  muted: false,
};

/** Defaults of earlier versions: a meal still exactly like this was never touched by the student. */
const OLD_DEFAULT_MEALS: Record<string, { name: string; time: string }> = {
  breakfast: { name: 'Café da manhã', time: '07:30' },
  lunch: { name: 'Almoço', time: '12:00' },
  dinner: { name: 'Jantar', time: '19:00' },
};

/** Titles of the previous defaults (the emoji now has its own place): kept only if renamed. */
const PREVIOUS_DEFAULT_NAMES: Record<string, string> = {
  breakfast: 'Acorda, vida ☀️',
  lunch: 'Almoço 😛',
  dinner: 'Hora de Jantar 😍',
};

/** Untouched old default meals get the current default title, time and description. */
function upgradeDefaultMeal(meal: Meal): Meal {
  const old = OLD_DEFAULT_MEALS[meal.kind];
  const current = DEFAULT_ROUTINE.meals.find((m) => m.kind === meal.kind);
  if (!old || !current) return meal;
  const untouched = meal.name === old.name && meal.time === old.time && !meal.description;
  if (untouched) return { ...current, id: meal.id };
  // Default title of the last version: the current one, the rest as the student left it.
  return meal.name === PREVIOUS_DEFAULT_NAMES[meal.kind] ? { ...meal, name: current.name } : meal;
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function sortMeals(meals: Meal[]) {
  return [...meals].sort((a, b) => compareTimes(a.time, b.time));
}

export function sortRanges<T extends TimeRange>(ranges: T[]) {
  return [...ranges].sort((a, b) => compareTimes(a.start, b.start));
}

/** Keeps weekdays in calendar order (Mon → Sun). */
export function sortWeekdays(days: Weekday[]) {
  return WEEKDAYS.filter((day) => days.includes(day));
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
  // The main sleep may have been removed on purpose: only the old single-period shape always had one.

  const meals = Array.isArray(saved.meals)
    ? saved.meals.map((meal) => upgradeDefaultMeal({ ...meal, description: meal.description ?? '' }))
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

  const blocks = 'blocks' in saved && Array.isArray(saved.blocks) ? saved.blocks : [];
  const custom = 'custom' in saved && Array.isArray(saved.custom) ? saved.custom : [];

  const removed = 'removed' in saved && Array.isArray(saved.removed) ? saved.removed : [];
  // A removed section has no items, whatever was saved. "Outros compromissos" removed by an
  // older version comes back (removePart ignores it).
  const dayPlans = recentPlans('dayPlans' in saved ? saved.dayPlans : undefined);
  const routine: Routine = {
    sleep,
    meals,
    focus,
    blocks,
    custom,
    removed: [],
    muted: saved.muted ?? DEFAULT_ROUTINE.muted,
    ...(dayPlans ? { dayPlans } : {}),
  };
  return removed.reduce(removePart, routine);
}

const SETTINGS_KEY = 'routine';

type RoutineContextValue = {
  routine: Routine;
  isLoaded: boolean;
  updateRoutine: (update: (current: Routine) => Routine) => void;
};

const RoutineContext = createContext<RoutineContextValue | null>(null);

/** Daily routine (sleep, meals, focus, other parts), saved as JSON in the app_settings table. */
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
