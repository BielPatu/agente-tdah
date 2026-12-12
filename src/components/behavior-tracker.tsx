import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';

import { useActivities, type Activity } from '@/lib/activities';
import {
  isClosedDatabaseError,
  logBehavior,
  pruneHistory,
  saveDayItems,
  type BehaviorEvent,
  type DayItemRecord,
} from '@/lib/behavior';
import { toISODate } from '@/lib/dates';
import { useDayProgress } from '@/lib/day-progress';
import { deadlineOf } from '@/lib/focus-time';
import { useRoutine, type Routine } from '@/lib/routine';
import { todayWeekday, useSchedule } from '@/lib/schedule';
import { toMinutes } from '@/lib/time';
import { buildTodayItems } from '@/lib/today';

function reportError(message: string, error: unknown) {
  if (isClosedDatabaseError(error)) return;
  console.error(message, error);
}

/** Edits to the focus plan are typed field by field; count one change per pause. */
const FOCUS_EDIT_SETTLE_MS = 5000;

function focusSignature(routine: Routine) {
  return routine.focus.map((f) => `${f.start}-${f.end}@${f.weekdays?.join('') ?? 'all'}`).join(',');
}

/** Planned focus per day, on average over the week (periods may be on some days only). */
function focusMinutes(routine: Routine) {
  return Math.round(
    routine.focus.reduce((total, f) => {
      const start = toMinutes(f.start);
      const end = toMinutes(f.end);
      const days = f.weekdays?.length ?? 7;
      return start !== null && end !== null && end > start ? total + ((end - start) * days) / 7 : total;
    }, 0),
  );
}

/** What changed between two versions of the activity list, as history events. */
function diffActivities(before: Activity[], after: Activity[]) {
  const events: Omit<BehaviorEvent, 'at'>[] = [];
  const old = new Map(before.map((a) => [a.id, a]));
  const now = new Date().toISOString();
  for (const activity of after) {
    const previous = old.get(activity.id);
    const deadline = deadlineOf(activity).toISOString();
    if (!previous) {
      events.push({ type: 'activity_created', ref: activity.id, data: { deadline } });
      continue;
    }
    if (previous.dueDate !== activity.dueDate || previous.dueTime !== activity.dueTime) {
      events.push({
        type: 'deadline_changed',
        ref: activity.id,
        data: { from: deadlineOf(previous).toISOString(), to: deadline },
      });
    }
    if (!previous.completed && activity.completed) {
      events.push({ type: 'activity_completed', ref: activity.id, data: { deadline, completedAt: now } });
    } else if (previous.completed && !activity.completed) {
      events.push({ type: 'activity_reopened', ref: activity.id, data: {} });
    }
  }
  const current = new Set(after.map((a) => a.id));
  for (const activity of before) {
    if (!current.has(activity.id)) {
      events.push({ type: 'activity_deleted', ref: activity.id, data: { completed: activity.completed } });
    }
  }
  return events;
}

/**
 * Invisible: records what happens in the app for "Meu board" — today's plan and what was
 * done or skipped, deliveries, deadline changes and focus plan edits. Local only.
 */
export function BehaviorTracker() {
  const db = useSQLiteContext();
  const { events } = useSchedule();
  const { routine, isLoaded: isRoutineLoaded } = useRoutine();
  const { activities, isLoaded: isActivitiesLoaded } = useActivities();
  const progress = useDayProgress();

  const lastDaySignature = useRef('');
  const previousActivities = useRef<Activity[] | null>(null);
  const previousFocus = useRef<{ signature: string; minutes: number } | null>(null);

  // Retention: once per app start, forget history older than 90 days.
  useEffect(() => {
    pruneHistory(db).catch((error) => reportError('[behavior] failed to prune history', error));
  }, [db]);

  // Today's plan + statuses.
  useEffect(() => {
    if (!isRoutineLoaded || !progress.isLoaded) return;
    const now = new Date();
    const day = toISODate(now);
    const mealKind = new Map(routine.meals.map((meal) => [`meal-${meal.id}`, meal.kind]));
    const records: DayItemRecord[] = buildTodayItems(events, routine, todayWeekday(now), day).map(
      (item) => ({
        day,
        itemId: item.id,
        kind: item.kind,
        sub: mealKind.get(item.id),
        title: item.title,
        start: item.start,
        end: item.end,
        // Checked off wins over hidden: it happened.
        status: progress.isCompleted(item.id) ? 'done' : progress.isDismissed(item.id) ? 'skipped' : 'pending',
      }),
    );
    const signature = `${day}|${JSON.stringify(records)}`;
    if (signature === lastDaySignature.current) return;
    lastDaySignature.current = signature;
    saveDayItems(db, day, records).catch((error) => {
      // Try again on the next change.
      lastDaySignature.current = '';
      reportError('[behavior] failed to save day items', error);
    });
  }, [db, events, routine, isRoutineLoaded, progress]);

  // Deliveries and deadline changes.
  useEffect(() => {
    if (!isActivitiesLoaded) return;
    const before = previousActivities.current;
    previousActivities.current = activities;
    // The first list is what was saved before: not news.
    if (!before || before === activities) return;
    for (const event of diffActivities(before, activities)) {
      logBehavior(db, event).catch((error) => reportError('[behavior] failed to log', error));
    }
  }, [db, activities, isActivitiesLoaded]);

  // Focus plan re-adjusted (after the student stops typing).
  useEffect(() => {
    if (!isRoutineLoaded) return;
    const current = { signature: focusSignature(routine), minutes: focusMinutes(routine) };
    if (!previousFocus.current) {
      previousFocus.current = current;
      return;
    }
    if (current.signature === previousFocus.current.signature) return;
    const before = previousFocus.current;
    const timer = setTimeout(() => {
      previousFocus.current = current;
      logBehavior(db, {
        type: 'focus_plan_changed',
        data: { beforeMinutes: before.minutes, afterMinutes: current.minutes },
      }).catch((error) => reportError('[behavior] failed to log', error));
    }, FOCUS_EDIT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [db, routine, isRoutineLoaded]);

  return null;
}
