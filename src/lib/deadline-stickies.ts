// The fixed ("less than 24 h") deadline notifications, kept up even with the app closed.
//
// Since Android 14 the user can swipe away even a notification marked as ongoing. There is no
// way to know it was dismissed, so a background task checks every ~2 h: if the fixed
// notification of an activity still inside its last 24 h isn't on screen, it shows it again.
// One fixed id per activity means it never piles up: shown again only when it's missing.
//
// The task runs without the app (and without the encrypted database), so the app leaves here,
// in the device's secure storage, just what the task needs: id, texts and deadline.

import type * as BackgroundTaskModule from 'expo-background-task';
import * as SecureStore from 'expo-secure-store';
import type * as TaskManagerModule from 'expo-task-manager';
import { Platform } from 'react-native';

import type { Activity } from './activities';
import { deadlineOf } from './focus-time';
import {
  deadlineReachedText,
  isNotificationsSupported,
  reminderChannelId,
  STICKY_HOURS,
  stickyId,
  noticeInfo,
  stickyText,
  type ActivityNoticeInfo,
} from './notifications';
import { Notifications } from './notifications-module';

const TASK_NAME = 'atente-deadline-stickies';
const REGISTRY_KEY = 'atente.deadlineStickies';
/** How often the task runs, in minutes (the system treats it as a minimum, not exact). */
const INTERVAL_MINUTES = 120;
/** At most this many activities are kept for the task (the nearest deadlines). */
const REGISTRY_LIMIT = 50;

/** The text is built when shown, so the time left is current on every re-show. */
type StickyEntry = ActivityNoticeInfo & { activityId: string };

// Loaded defensively, like expo-notifications: a native build made before these packages were
// installed has no native modules, and a plain import would crash the app at startup.
let BackgroundTask: typeof BackgroundTaskModule | null = null;
let TaskManager: typeof TaskManagerModule | null = null;
try {
  /* eslint-disable @typescript-eslint/no-require-imports */
  BackgroundTask = require('expo-background-task') as typeof BackgroundTaskModule;
  TaskManager = require('expo-task-manager') as typeof TaskManagerModule;
  /* eslint-enable @typescript-eslint/no-require-imports */
} catch (error) {
  console.warn('[deadline-stickies] tarefas em segundo plano indisponíveis neste build.', error);
}

const isSupported =
  isNotificationsSupported && Platform.OS === 'android' && BackgroundTask !== null && TaskManager !== null;

async function readRegistry(): Promise<StickyEntry[]> {
  try {
    const saved = await SecureStore.getItemAsync(REGISTRY_KEY);
    return saved ? (JSON.parse(saved) as StickyEntry[]) : [];
  } catch {
    return [];
  }
}

async function writeRegistry(entries: StickyEntry[]) {
  if (entries.length) await SecureStore.setItemAsync(REGISTRY_KEY, JSON.stringify(entries));
  else await SecureStore.deleteItemAsync(REGISTRY_KEY);
}

/**
 * Puts the screen in line with the registry: shows the fixed notification of each activity
 * in its last 24 h if it's missing (dismissed, or never shown), makes sure its "prazo chegou"
 * replacement is scheduled, and takes down fixed ones whose deadline already passed.
 */
async function reconcile(entries: StickyEntry[], now = Date.now()) {
  const presented = await Notifications.getPresentedNotificationsAsync();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const shown = new Map(presented.map((n) => [n.request.identifier, n]));
  const pending = new Set(scheduled.map((n) => n.identifier));
  const channelId = reminderChannelId();
  const wanted = new Set(entries.map((entry) => stickyId(entry.activityId)));

  // Fixed notifications nobody wants anymore: done, removed, or past the deadline.
  for (const [id, notification] of shown) {
    if (!id.startsWith('deadline-sticky|')) continue;
    const isFixed = (notification.request.content as { sticky?: boolean }).sticky;
    const entry = entries.find((e) => stickyId(e.activityId) === id);
    if (isFixed && (!wanted.has(id) || (entry && entry.deadline <= now))) {
      await Notifications.dismissNotificationAsync(id);
    }
  }

  for (const entry of entries) {
    const id = stickyId(entry.activityId);
    const left = entry.deadline - now;
    if (left <= 0 || left > STICKY_HOURS * 3_600_000) continue;

    if (!shown.has(id)) {
      // Shown right away; this doesn't touch the pending "prazo chegou" with the same id.
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        // Time left as of now: each re-show brings it up to date.
        content: {
          ...stickyText(entry, new Date(now)),
          data: { type: 'activity_countdown', itemId: entry.activityId },
          sound: true,
          sticky: true,
          autoDismiss: false,
        },
        trigger: channelId ? { channelId } : null,
      });
    }
    if (!pending.has(id)) {
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: {
          ...deadlineReachedText(entry.name),
          data: { type: 'activity_countdown', itemId: entry.activityId },
          sound: true,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(entry.deadline),
          ...(channelId ? { channelId } : null),
        },
      });
    }
  }
}

// Must be defined when the JS bundle loads (also when Android starts it without the UI).
if (isSupported && TaskManager && BackgroundTask) {
  const { BackgroundTaskResult } = BackgroundTask;
  TaskManager.defineTask(TASK_NAME, async () => {
    try {
      const now = Date.now();
      const entries = (await readRegistry()).filter((entry) => entry.deadline > now - 3_600_000);
      await reconcile(entries, now);
      await writeRegistry(entries);
      return BackgroundTaskResult.Success;
    } catch (error) {
      console.error('[deadline-stickies] background check failed', error);
      return BackgroundTaskResult.Failed;
    }
  });
}

/**
 * Called by the app whenever the activities change or it comes back to the foreground:
 * saves what the background task needs and fixes the screen right away.
 */
export async function syncDeadlineStickies(activities: Activity[], muted: boolean, now = new Date()) {
  if (!isSupported || !TaskManager || !BackgroundTask) return;
  const entries: StickyEntry[] = muted
    ? []
    : activities
        .filter((activity) => !activity.completed)
        .map((activity) => ({ activity, deadline: deadlineOf(activity).getTime() }))
        .filter(({ deadline }) => deadline > now.getTime())
        .sort((a, b) => a.deadline - b.deadline)
        .slice(0, REGISTRY_LIMIT)
        .map(({ activity }) => ({ activityId: activity.id, ...noticeInfo(activity) }));

  await writeRegistry(entries);
  await reconcile(entries, now.getTime());

  const isRegistered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
  if (entries.length && !isRegistered) {
    await BackgroundTask.registerTaskAsync(TASK_NAME, { minimumInterval: INTERVAL_MINUTES });
  } else if (!entries.length && isRegistered) {
    // No deadline ahead: no reason to wake the phone up.
    await BackgroundTask.unregisterTaskAsync(TASK_NAME);
  }
}

/** Sign-out / erase: nothing of this person stays for the background task. */
export async function clearDeadlineStickies() {
  if (!isSupported || !TaskManager || !BackgroundTask) return;
  await writeRegistry([]);
  if (await TaskManager.isTaskRegisteredAsync(TASK_NAME)) {
    await BackgroundTask.unregisterTaskAsync(TASK_NAME);
  }
}
