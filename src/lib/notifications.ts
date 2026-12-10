import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { addDays, toISODate } from './dates';
import { deadlineOf, focusLines, focusSummaryText, summaryTimes } from './focus-time';
import { isNotificationsModuleAvailable, Notifications } from './notifications-module';
import type { Activity } from './activities';
import type { Routine } from './routine';
import { todayWeekday, type ClassEvent } from './schedule-model';
import { buildTodayItems, formatMinutes, type TodayItem } from './today';

export const isNotificationsSupported =
  (Platform.OS === 'ios' || Platform.OS === 'android') && isNotificationsModuleAvailable;

const CHANNEL_ID = 'lembretes';
/**
 * Set once our Android channel exists. Creating it fails inside Expo Go on some devices;
 * notifications then go to Android's default channel instead of failing altogether.
 */
let activeChannelId: string | undefined;
/** Expo Go rejects custom channels on Android, so there we use the default channel directly. */
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
let configured: Promise<void> | null = null;
/** Don't use ":" or "-" in category identifiers (expo-notifications rule). */
export const CLASS_END_CATEGORY = 'fim_de_aula';
export const ACTION_ADD_ACTIVITY = 'adicionar_atividade';
export const ACTION_NO_ACTIVITY = 'sem_atividade';

/** iOS keeps at most 64 pending local notifications per app; stay under it. */
const MAX_SCHEDULED = 60;
const DAYS_AHEAD = 7;
const REMINDER_OFFSETS = [30, 15];

export type ClassEndData = {
  type: 'class_end';
  subject: string;
  /** "YYYY-MM-DD" of the subject's next class, used as the default due date. */
  nextClassDate: string;
};

type ReminderData = { type: 'reminder' | 'deadline'; itemId: string };
/** Daily summary of free time until each deadline; a tap opens the activities. */
export type FocusSummaryData = { type: 'focus_summary' };

type PlannedNotification = {
  key: string;
  date: Date;
  title: string;
  body: string;
  categoryIdentifier?: string;
  data: ClassEndData | ReminderData | FocusSummaryData;
};

/**
 * Called once at startup: how notifications look while the app is open, plus channel and actions.
 * Each step is independent, so one failing (e.g. in Expo Go) doesn't disable the rest.
 */
export function configureNotifications() {
  if (!isNotificationsSupported) return Promise.resolve();
  // Once per app session, however many times the manager mounts.
  configured ??= configureOnce();
  return configured;
}

async function configureOnce() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      // On Android, `false` here also hides the heads-up banner.
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android' && !isExpoGo) {
    try {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Lembretes do dia',
        description: 'Avisos antes das atividades e no fim das aulas.',
        importance: Notifications.AndroidImportance.HIGH,
      });
      activeChannelId = CHANNEL_ID;
    } catch (error) {
      activeChannelId = undefined;
      console.warn('[notifications] canal próprio indisponível; usando o canal padrão.', error);
    }
  }

  try {
    await setClassEndCategory();
  } catch (error) {
    console.warn('[notifications] botões da notificação de fim de aula indisponíveis.', error);
  }
}

function setClassEndCategory() {
  return Notifications.setNotificationCategoryAsync(CLASS_END_CATEGORY, [
    {
      identifier: ACTION_ADD_ACTIVITY,
      buttonTitle: 'Sim',
      // Opens the app straight into the new-activity form, already filled in.
      options: { opensAppToForeground: true },
    },
    {
      identifier: ACTION_NO_ACTIVITY,
      buttonTitle: 'Não',
      options: { opensAppToForeground: false },
    },
  ]);
}

export type ExactAlarmStatus = { granted: boolean; canAskAgain: boolean };

/**
 * Android 12+ only delivers at the exact minute with the "alarms & reminders" permission;
 * Android 14+ denies it by default. Without it reminders arrive at an approximate time.
 * Returns null where it doesn't apply (iOS, web).
 */
export async function getExactAlarmStatus(): Promise<ExactAlarmStatus | null> {
  if (!isNotificationsSupported || Platform.OS !== 'android') return null;
  try {
    const status = await Notifications.getExactAlarmPermissionsAsync();
    return { granted: status.granted, canAskAgain: status.canAskAgain };
  } catch (error) {
    console.warn('[notifications] could not read exact alarm permission', error);
    return null;
  }
}

/** Opens Android's "alarms & reminders" screen; resolves when the user comes back. */
export async function requestExactAlarm(): Promise<ExactAlarmStatus | null> {
  if (!isNotificationsSupported || Platform.OS !== 'android') return null;
  const status = await Notifications.requestExactAlarmPermissionsAsync();
  return { granted: status.granted, canAskAgain: status.canAskAgain };
}

export async function ensureNotificationPermission() {
  if (!isNotificationsSupported) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: false, allowSound: true },
  });
  return requested.granted;
}

function atMinutes(day: Date, minutes: number) {
  const date = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  date.setMinutes(minutes);
  return date;
}

/** Next day (after `from`) with a class of this subject; one week later if there's none. */
export function nextClassDate(events: ClassEvent[], subject: string, from = new Date()) {
  const name = subject.trim().toLowerCase();
  const matches = events.filter((event) => event.title.trim().toLowerCase() === name);
  for (let i = 1; i <= 14; i++) {
    const day = addDays(from, i);
    const iso = toISODate(day);
    const weekday = todayWeekday(day);
    if (matches.some((event) => (event.date ? event.date === iso : event.weekday === weekday))) {
      return iso;
    }
  }
  return toISODate(addDays(from, 7));
}

function reminderBody(item: TodayItem, minutesLeft: number) {
  if (item.kind === 'sleep') {
    return `Em ${minutesLeft} minutos é hora de dormir (${formatMinutes(item.start)}). Acordar às ${formatMinutes(item.end)}.`;
  }
  const time = `${formatMinutes(item.start)}–${formatMinutes(item.end)}`;
  const where = item.detail ? ` · ${item.detail}` : '';
  return `Começa em ${minutesLeft} minutos (${time})${where}`;
}

/**
 * Everything to schedule for the next days, earliest first.
 * Items the student already checked off or hid today get no reminders.
 */
export function planNotifications({
  events,
  routine,
  activities = [],
  now = new Date(),
  isHandledToday,
  isDismissedToday = isHandledToday,
}: {
  events: ClassEvent[];
  routine: Routine;
  activities?: Activity[];
  now?: Date;
  /** Checked off or hidden today: no "starts soon" reminders. */
  isHandledToday: (itemId: string) => boolean;
  /**
   * Hidden today: not even the end-of-event question. Checking a class off doesn't skip it,
   * since attending is exactly when new homework shows up.
   */
  isDismissedToday?: (itemId: string) => boolean;
}): PlannedNotification[] {
  if (routine.muted) return [];
  const plan: PlannedNotification[] = [];

  // Deadlines with a time: also remind 30 and 15 minutes before.
  for (const activity of activities) {
    if (activity.completed || !activity.dueTime) continue;
    if (activity.dueDate === toISODate(now) && isHandledToday(`activity-${activity.id}`)) continue;
    const deadline = deadlineOf(activity);
    for (const minutesLeft of REMINDER_OFFSETS) {
      const date = new Date(deadline.getTime() - minutesLeft * 60_000);
      if (date <= now) continue;
      plan.push({
        key: `deadline|${activity.id}|${activity.dueDate}|${minutesLeft}`,
        date,
        title: `⏰ ${activity.name}`,
        body: `A deadline é em ${minutesLeft} minutos (até ${activity.dueTime}).`,
        data: { type: 'deadline', itemId: activity.id },
      });
    }
  }

  // Deadlines: 3 times a day, how much free (focus) time is left until each one.
  // Activities checked off or hidden today are left out of today's summaries.
  const openActivities = activities.filter((a) => !a.completed);
  for (let offset = 0; offset < DAYS_AHEAD && openActivities.length; offset++) {
    const day = addDays(now, offset);
    const pending = openActivities.filter(
      (a) => !(offset === 0 && isHandledToday(`activity-${a.id}`)),
    );
    for (const minutes of summaryTimes(day, events, routine)) {
      const date = atMinutes(day, minutes);
      if (date <= now) continue;
      const lines = focusLines(date, pending, events, routine);
      if (!lines.length) continue;
      const { title, body } = focusSummaryText(lines, date);
      plan.push({
        key: `focus|${toISODate(day)}|${minutes}`,
        date,
        title,
        body,
        data: { type: 'focus_summary' },
      });
    }
  }

  for (let offset = 0; offset < DAYS_AHEAD; offset++) {
    const day = addDays(now, offset);
    const iso = toISODate(day);
    const items = buildTodayItems(events, routine, todayWeekday(day), iso);

    for (const item of items) {
      const start = atMinutes(day, item.start);

      if (!(offset === 0 && isHandledToday(item.id))) {
        for (const minutesLeft of REMINDER_OFFSETS) {
          const date = new Date(start.getTime() - minutesLeft * 60_000);
          if (date <= now) continue;
          plan.push({
            key: `${iso}|${item.id}|${minutesLeft}`,
            date,
            title: item.kind === 'sleep' ? '🌙 Hora de dormir' : item.title,
            body: reminderBody(item, minutesLeft),
            data: { type: 'reminder', itemId: item.id },
          });
        }
      }

      // When a class or agenda event ends, ask whether it left a new activity.
      if (item.kind === 'class' || item.kind === 'event') {
        if (offset === 0 && isDismissedToday(item.id)) continue;
        const date = atMinutes(day, item.end);
        if (date <= now) continue;
        plan.push({
          key: `${iso}|${item.id}|end`,
          date,
          title: `Fim de ${item.title} ✔`,
          body:
            item.kind === 'class'
              ? 'Ficou alguma atividade nova dessa matéria?'
              : 'Ficou alguma atividade nova desse compromisso?',
          categoryIdentifier: CLASS_END_CATEGORY,
          data: {
            type: 'class_end',
            subject: item.title,
            nextClassDate: nextClassDate(events, item.title, day),
          },
        });
      }
    }
  }

  return plan.sort((a, b) => a.date.getTime() - b.date.getTime()).slice(0, MAX_SCHEDULED);
}

/** A stable fingerprint, so the same plan isn't rescheduled on every render. */
export function planKey(plan: PlannedNotification[]) {
  // The body carries the start/end times, so editing only an end time still reschedules.
  return plan
    .map((item) => `${item.key}@${item.date.getTime()}:${item.title}:${item.body}`)
    .join(',');
}

let queuedPlan: PlannedNotification[] | null = null;
let running: Promise<void> | null = null;

/**
 * Replaces every scheduled notification with `plan`. Calls never overlap: if a newer
 * plan arrives mid-way, the current pass stops and the newest one is applied, so no
 * reminder with an old time survives an edit.
 */
export function schedulePlan(plan: PlannedNotification[]): Promise<void> {
  if (!isNotificationsSupported) return Promise.resolve();
  queuedPlan = plan;
  if (!running) {
    running = (async () => {
      try {
        while (queuedPlan) {
          const next = queuedPlan;
          queuedPlan = null;
          await replaceScheduled(next);
        }
      } finally {
        running = null;
      }
    })();
  }
  return running;
}

async function replaceScheduled(plan: PlannedNotification[]) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const item of plan) {
    // A newer plan is waiting: stop here, the loop will cancel and start over.
    if (queuedPlan) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.body,
        data: item.data,
        sound: true,
        ...(item.categoryIdentifier ? { categoryIdentifier: item.categoryIdentifier } : null),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: item.date,
        ...(activeChannelId ? { channelId: activeChannelId } : null),
      },
    });
  }
}
