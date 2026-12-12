import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

export type Priority = 'Alta' | 'Média' | 'Baixa';

export type Activity = {
  id: string;
  name: string;
  /** "YYYY-MM-DD" */
  dueDate: string;
  /** Optional deadline time, "HH:MM". Without it the activity is due any time that day. */
  dueTime?: string;
  priority: Priority;
  details: string;
  completed: boolean;
  /** ISO time it was marked done (for the history); cleared when reopened. */
  completedAt?: string;
  /** Class or agenda event it belongs to (a title from the agenda), if any. */
  subject?: string;
  /** Links added to it (statement, material, delivery page…). */
  links?: string[];
  /** Chosen emoji; none = 📋. */
  emoji?: string;
  /**
   * A stretch of free time the student set aside for it (created from a "vago" in Hoje):
   * shown in Hoje as the activity's own block, and no longer free for anything else.
   */
  reserved?: ReservedSlot;
};

/** "YYYY-MM-DD" and "HH:MM" times. */
export type ReservedSlot = { date: string; start: string; end: string };

/** Hoje's item id for an activity's reserved time. */
export function reservedItemId(activityId: string) {
  return `reserved-${activityId}`;
}

export type ActivityInput = Omit<Activity, 'id' | 'completed'>;

const SETTINGS_KEY = 'activities';

type ActivitiesContextValue = {
  activities: Activity[];
  isLoaded: boolean;
  addActivity: (input: ActivityInput) => void;
  updateActivity: (id: string, patch: Partial<Omit<Activity, 'id'>>) => void;
  removeActivity: (id: string) => void;
  /**
   * Adds or refreshes activities with known ids (e.g. imported from Google Classroom).
   * `merge` decides what an existing one keeps (the student's priority, notes…).
   */
  upsertActivities: (incoming: Activity[], merge: (existing: Activity, incoming: Activity) => Activity) => void;
};

const ActivitiesContext = createContext<ActivitiesContextValue | null>(null);

/** The student's tasks/assignments, saved as JSON in the app_settings table. */
export function ActivitiesProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [SETTINGS_KEY],
        );
        if (!cancelled && row) setActivities(JSON.parse(row.value) as Activity[]);
      } catch (error) {
        console.error('[activities] failed to load', error);
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  function update(change: (current: Activity[]) => Activity[]) {
    setActivities((current) => {
      const next = change(current);
      db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]).catch((error) => console.error('[activities] failed to save', error));
      return next;
    });
  }

  const value: ActivitiesContextValue = {
    activities,
    isLoaded,
    addActivity: (input) =>
      update((current) => [
        { ...input, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, completed: false },
        ...current,
      ]),
    updateActivity: (id, patch) =>
      update((current) =>
        current.map((item) => {
          if (item.id !== id) return item;
          const next = { ...item, ...patch };
          // Marked done now: remember when; reopened: forget it.
          if (patch.completed === true && !item.completed) next.completedAt = new Date().toISOString();
          if (patch.completed === false) delete next.completedAt;
          return next;
        }),
      ),
    removeActivity: (id) => update((current) => current.filter((item) => item.id !== id)),
    upsertActivities: (incoming, merge) =>
      update((current) => {
        const byId = new Map(incoming.map((item) => [item.id, item]));
        const kept = current.map((item) => {
          const fresh = byId.get(item.id);
          if (!fresh) return item;
          byId.delete(item.id);
          return merge(item, fresh);
        });
        return [...byId.values(), ...kept];
      }),
  };

  return <ActivitiesContext value={value}>{children}</ActivitiesContext>;
}

export function useActivities() {
  const context = use(ActivitiesContext);
  if (!context) throw new Error('useActivities must be used inside <ActivitiesProvider>');
  return context;
}
