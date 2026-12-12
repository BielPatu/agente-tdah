import type { NotificationResponse } from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useActivities } from '@/lib/activities';
import { useDayProgress } from '@/lib/day-progress';
import { Notifications } from '@/lib/notifications-module';
import {
  ACTION_NO_ACTIVITY,
  clearAllNotifications,
  configureNotifications,
  ensureNotificationPermission,
  getExactAlarmStatus,
  isNotificationsSupported,
  planKey,
  planNotifications,
  schedulePlan,
  type ClassEndData,
} from '@/lib/notifications';
import { clearDeadlineStickies, syncDeadlineStickies } from '@/lib/deadline-stickies';
import { useRoutine } from '@/lib/routine';
import { useBusyEvents } from '@/lib/agenda-events';

/**
 * Keeps the scheduled reminders in sync with the agenda/routine and handles taps on
 * notification actions. Renders nothing; mount it once while the user is logged in.
 */
export function NotificationManager() {
  // Classes plus the calendar's timed events, each with its reminder.
  const events = useBusyEvents();
  const { routine } = useRoutine();
  const progress = useDayProgress();
  const { activities } = useActivities();
  const [isAllowed, setIsAllowed] = useState(false);
  // Bumped whenever the app comes back to the foreground, so the plan rolls forward.
  const [foregroundCount, setForegroundCount] = useState(0);
  // Alarms set without the exact-alarm permission stay approximate, so a change must reschedule.
  const [exactAlarms, setExactAlarms] = useState<boolean | null>(null);
  const lastPlanKey = useRef('');
  const handledResponses = useRef(new Set<string>());

  useEffect(() => {
    if (!isNotificationsSupported) return;
    let cancelled = false;
    (async () => {
      try {
        await configureNotifications();
        const granted = await ensureNotificationPermission();
        if (!cancelled) setIsAllowed(granted);
      } catch (error) {
        console.error('[notifications] setup failed', error);
      }
    })();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setForegroundCount((count) => count + 1);
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!isAllowed) return;
    let cancelled = false;
    getExactAlarmStatus().then((status) => {
      if (!cancelled) setExactAlarms(status?.granted ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [isAllowed, foregroundCount]);

  useEffect(() => {
    if (!isAllowed) return;
    // Wait until typing stops (times are edited key by key) before rescheduling.
    const timer = setTimeout(() => {
      const plan = planNotifications({
        events,
        routine,
        activities,
        isHandledToday: (id) => progress.isCompleted(id) || progress.isDismissed(id),
        isDismissedToday: (id) => progress.isDismissed(id),
      });
      const key = `${exactAlarms}|${planKey(plan)}`;
      if (key === lastPlanKey.current) return;
      lastPlanKey.current = key;
      schedulePlan(plan).catch((error) => {
        lastPlanKey.current = '';
        console.error('[notifications] scheduling failed', error);
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [isAllowed, exactAlarms, events, routine, activities, progress, foregroundCount]);

  // Unmounts when the student signs out or erases the data: take everything down with them.
  useEffect(
    () => () => {
      lastPlanKey.current = '';
      Promise.all([clearAllNotifications(), clearDeadlineStickies()]).catch((error) =>
        console.error('[notifications] failed to clear on sign-out', error),
      );
    },
    [],
  );

  // Activities in their last 24 h keep a notification that can't be swiped away (Android).
  useEffect(() => {
    if (!isAllowed) return;
    syncDeadlineStickies(activities, routine.muted).catch((error) =>
      console.error('[notifications] failed to update fixed deadline notifications', error),
    );
  }, [isAllowed, activities, routine.muted, foregroundCount]);

  const handleResponse = useEffectEvent(async (response: NotificationResponse) => {
    const responseId = `${response.notification.request.identifier}|${response.actionIdentifier}`;
    if (handledResponses.current.has(responseId)) return;
    handledResponses.current.add(responseId);
    Notifications.clearLastNotificationResponseAsync().catch(() => {});

    const data = response.notification.request.content.data as Partial<ClassEndData> | undefined;
    if (data?.type !== 'class_end') {
      // Activity lists and countdowns are about deadlines: open the activities.
      const type = (data as { type?: string } | undefined)?.type;
      router.navigate(type === 'activities_digest' || type === 'activity_countdown' ? '/explore' : '/');
      return;
    }
    const classEnd = data as ClassEndData;
    if (response.actionIdentifier === ACTION_NO_ACTIVITY) return;

    // "Sim" (ACTION_ADD_ACTIVITY) or a plain tap: open the new-activity form, already filled in.
    router.navigate({
      pathname: '/explore',
      params: { draft: String(Date.now()), subject: classEnd.subject, due: classEnd.nextClassDate },
    });
  });

  useEffect(() => {
    if (!isNotificationsSupported) return;
    // The response that launched the app (e.g. tapped while it was closed)…
    Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) handleResponse(response);
      })
      .catch(() => {});
    // …and any response while it is running.
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => subscription.remove();
  }, []);

  return null;
}
