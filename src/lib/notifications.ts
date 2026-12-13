import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { addDays, toISODate } from './dates';
import {
  deadlineOf,
  digestTimes,
  formatDeadlineMoment,
  pendingDigestText,
  sleepIntervals,
} from './focus-time';
import { emojiOr } from './emoji';
import { planFocus, suggestionsIn } from './focus-plan';
import { isNotificationsModuleAvailable, Notifications } from './notifications-module';
import type { Activity, Priority } from './activities';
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
/** Routine items (sleep, meals, focus…) ring once, right when they start. */
const ROUTINE_OFFSETS = [0];
const ROUTINE_KINDS: ReadonlySet<TodayItem['kind']> = new Set(['sleep', 'nap', 'meal', 'focus', 'block']);

function offsetsFor(item: TodayItem) {
  return ROUTINE_KINDS.has(item.kind) ? ROUTINE_OFFSETS : REMINDER_OFFSETS;
}

export type ClassEndData = {
  type: 'class_end';
  subject: string;
  /** "YYYY-MM-DD" of the subject's next class, used as the default due date. */
  nextClassDate: string;
};

type ReminderData = { type: 'reminder' | 'deadline'; itemId: string };
/** Morning and night list of pending activities; a tap opens the activities. */
export type ActivitiesDigestData = { type: 'activities_digest' };
/** One activity, 48/36/24 h before its deadline; a tap opens the activities. */
export type ActivityCountdownData = { type: 'activity_countdown'; itemId: string };

/** Hours before a deadline when that activity gets its own notification. */
const COUNTDOWN_HOURS = [48, 36, 24];
/** From this many hours before the deadline, the activity's notification can't be swiped away. */
export const STICKY_HOURS = 24;

/**
 * One fixed id per activity for its "less than 24 h" notification. Android shows a notification
 * with the same id in place of the previous one: that's how the deadline notification replaces
 * the fixed one (making it dismissible) even with the app closed.
 */
export function stickyId(activityId: string) {
  return `deadline-sticky|${activityId}`;
}

type PlannedNotification = {
  key: string;
  date: Date;
  title: string;
  body: string;
  categoryIdentifier?: string;
  /** Fixed notification id (otherwise one is generated). */
  identifier?: string;
  /** Android: can't be swiped away or cleared by a tap. */
  sticky?: boolean;
  data: ClassEndData | ReminderData | ActivitiesDigestData | ActivityCountdownData;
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

/** Whether notifications are allowed; null where they don't exist (web, old builds). */
export async function getNotificationStatus(): Promise<{ granted: boolean; canAskAgain: boolean } | null> {
  if (!isNotificationsSupported) return null;
  try {
    const status = await Notifications.getPermissionsAsync();
    return { granted: status.granted, canAskAgain: status.canAskAgain };
  } catch (error) {
    console.warn('[notifications] could not read the permission', error);
    return null;
  }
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

/**
 * A moment that falls while the student sleeps moves to when they wake up (a deadline at 23:59
 * would otherwise ring at midnight). Without a main sleep nothing moves.
 */
function outOfSleep(date: Date, routine: Routine) {
  const sleep = sleepIntervals(routine);
  let moved = date;
  // At most twice: the evening part of the night (22:30–24:00) continues the next morning.
  for (let i = 0; i < 2; i++) {
    const minutes = moved.getHours() * 60 + moved.getMinutes();
    const interval = sleep.find(([a, b]) => minutes >= a && minutes < b);
    if (!interval) break;
    const day = new Date(moved.getFullYear(), moved.getMonth(), moved.getDate());
    moved = atMinutes(day, interval[1]);
  }
  return moved;
}

/** Whole hours left until the deadline, rounded down (at least 1). */
/** "sexta (12/12) às 23:59": doesn't go stale while a fixed notification stays up for hours. */
function absoluteDeadline(deadline: Date) {
  const weekday = deadline.toLocaleDateString('pt-BR', { weekday: 'long' }).replace('-feira', '');
  const date = `${String(deadline.getDate()).padStart(2, '0')}/${String(deadline.getMonth() + 1).padStart(2, '0')}`;
  return `${weekday} (${date}) às ${formatMinutes(deadline.getHours() * 60 + deadline.getMinutes())}`;
}

/** Shown in place of the fixed one when the deadline arrives (and can be dismissed). */
export function deadlineReachedText(activityName: string) {
  return {
    title: `⏰ Prazo de ${activityName}`,
    body: 'O prazo chegou. Se já entregou, marque como concluída no app.',
  };
}

/**
 * The reminders channel. Also right in a background task, where `configureNotifications`
 * hasn't run: the channel was created when the app was last opened and stays.
 */
export function reminderChannelId() {
  return activeChannelId ?? (Platform.OS === 'android' && !isExpoGo ? CHANNEL_ID : undefined);
}

/** The priority's color, as in the app (Alta coral red · Média yellow · Baixa light blue). */
const PRIORITY_DOT: Record<Priority, string> = { Alta: '🔴', Média: '🟡', Baixa: '🔵' };

/** "24h", "13h", "1h20", "45 min": how long until the deadline. */
function timeLeftLabel(ms: number) {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  // From 2 h on, whole hours read better (and don't pretend to be exact).
  return h >= 2 || !m ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/** What an activity's own notification needs (also saved for the background task). */
export type ActivityNoticeInfo = {
  name: string;
  priority?: Priority;
  subject?: string;
  details?: string;
  /** The activity's emoji (chosen or the default 📋). */
  emoji?: string;
  /** ms epoch */
  deadline: number;
};

export function noticeInfo(activity: Activity): ActivityNoticeInfo {
  return {
    name: activity.name,
    priority: activity.priority,
    subject: activity.subject,
    details: activity.details,
    emoji: emojiOr(activity.emoji, 'activity'),
    deadline: deadlineOf(activity).getTime(),
  };
}

/**
 * An activity's own notification. Title: its name and the time left. Body: priority, when
 * it's due and its details, when there are any. `absolute` dates ("sexta (12/12) às 23:59")
 * for notifications that stay up for hours, so "amanhã" can't go stale.
 */
export function activityNotice(
  info: ActivityNoticeInfo,
  at: Date,
  { icon, absolute = false }: { icon?: string; absolute?: boolean } = {},
) {
  const deadline = new Date(info.deadline);
  const due = absolute ? absoluteDeadline(deadline) : formatDeadlineMoment(deadline, at);
  const summary = info.priority
    ? `Prioridade ${info.priority.toLowerCase()} ${PRIORITY_DOT[info.priority]} · entrega ${due}`
    : `Entrega ${due}`;
  return {
    title: `${icon ?? info.emoji ?? '📌'} ${info.name} · faltam ${timeLeftLabel(info.deadline - at.getTime())}`,
    body: [
      summary,
      info.subject ? `📘 ${info.subject}` : null,
      info.details?.trim() || null,
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/** The fixed notification of the last 24 h before a deadline. */
export function stickyText(info: ActivityNoticeInfo, at: Date) {
  return activityNotice(info, at, { absolute: true });
}

function reminderBody(item: TodayItem, minutesLeft: number) {
  // A reminder without an end (medicine at 06:00) has just its time.
  const time =
    item.end > item.start
      ? `${formatMinutes(item.start)}–${formatMinutes(item.end)}`
      : `às ${formatMinutes(item.start)}`;
  const where = item.detail ? ` · ${item.detail}` : '';
  if (minutesLeft > 0) return `Começa em ${minutesLeft} minutos (${time})${where}`;
  // Right on time (routine items).
  if (item.kind === 'sleep') return `Acordar às ${formatMinutes(item.end)}. Boa noite!`;
  // A meal's own message is the whole body ("Não se esqueça de se alimentar!").
  if (item.kind === 'meal') return item.detail || `Agora, às ${formatMinutes(item.start)}.`;
  return `Agora · ${time}${where}`;
}

/** "Chegou seu tempo de focar", with the activities the plan suggests for the period. */
function focusText(suggested: { activity: Activity }[], item: TodayItem) {
  const time = `${formatMinutes(item.start)}–${formatMinutes(item.end)}`;
  return {
    title: `${item.emoji ?? '🎯'} Chegou seu tempo de focar`,
    body: suggested.length
      ? `Atividades sugeridas: ${suggested.map(({ activity }) => activity.name).join(', ')}.`
      : `${time} · Sem atividades pendentes: bom momento para revisar ou adiantar algo.`,
  };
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
        ...activityNotice(noticeInfo(activity), date, { icon: '⏰' }),
        data: { type: 'deadline', itemId: activity.id },
      });
    }
  }

  // 48, 36 and 24 hours before each deadline: that activity alone, with its date and details.
  // The 24 h one stays up (can't be swiped away) until the deadline.
  for (const activity of activities) {
    if (activity.completed) continue;
    const deadline = deadlineOf(activity);
    if (deadline <= now) continue;
    const stickyFrom = new Date(deadline.getTime() - STICKY_HOURS * 3_600_000);

    for (const hours of COUNTDOWN_HOURS) {
      const isSticky = hours === STICKY_HOURS;
      // Exactly on time: the fixed one must not slide past a sleep and lose hours of warning.
      const raw = new Date(deadline.getTime() - hours * 3_600_000);
      const date = isSticky ? raw : outOfSleep(raw, routine);
      if (date <= now || date >= deadline) continue;
      if (!isSticky && toISODate(date) === toISODate(now) && isHandledToday(`activity-${activity.id}`)) {
        continue;
      }
      const { title, body } = isSticky
        ? stickyText(noticeInfo(activity), date)
        : activityNotice(noticeInfo(activity), date);
      plan.push({
        key: `countdown|${activity.id}|${activity.dueDate}|${activity.dueTime ?? ''}|${hours}`,
        date,
        title,
        body,
        data: { type: 'activity_countdown', itemId: activity.id },
        ...(isSticky ? { identifier: stickyId(activity.id), sticky: true } : null),
      });
    }

    // Already inside the last 24 h (the fixed one is up, see syncDeadlineStickies): at the
    // deadline, a normal notification takes its place, so it can finally be dismissed.
    // (Scheduled only now: two pending notifications can't share an id.)
    if (stickyFrom <= now) {
      plan.push({
        key: `deadline-reached|${activity.id}|${activity.dueDate}|${activity.dueTime ?? ''}`,
        date: deadline,
        ...deadlineReachedText(activity.name),
        identifier: stickyId(activity.id),
        data: { type: 'activity_countdown', itemId: activity.id },
      });
    }
  }

  // Every morning and night: the list of pending activities with each deadline.
  // Activities checked off or hidden today are left out of today's lists.
  const openActivities = activities.filter((a) => !a.completed);
  const times = digestTimes(routine);
  for (let offset = 0; offset < DAYS_AHEAD && openActivities.length; offset++) {
    const day = addDays(now, offset);
    const pending = openActivities.filter(
      (a) => !(offset === 0 && isHandledToday(`activity-${a.id}`)),
    );
    for (const moment of ['morning', 'night'] as const) {
      const date = atMinutes(day, times[moment]);
      if (date <= now) continue;
      const text = pendingDigestText(pending, date, moment);
      if (!text) continue;
      plan.push({
        key: `digest|${toISODate(day)}|${moment}`,
        date,
        title: text.title,
        body: text.body,
        data: { type: 'activities_digest' },
      });
    }
  }

  // What each focus period's notification suggests working on (same plan as the screens).
  const focusPlan = planFocus({ activities, events, routine, now, isDismissedToday });

  for (let offset = 0; offset < DAYS_AHEAD; offset++) {
    const day = addDays(now, offset);
    const iso = toISODate(day);
    const items = buildTodayItems(events, routine, todayWeekday(day), iso);

    for (const item of items) {
      const start = atMinutes(day, item.start);

      if (!(offset === 0 && isHandledToday(item.id))) {
        for (const minutesLeft of offsetsFor(item)) {
          const date = new Date(start.getTime() - minutesLeft * 60_000);
          if (date <= now) continue;
          const text =
            item.kind === 'focus'
              ? focusText(suggestionsIn(focusPlan, activities, iso, item.start, item.end), item)
              : {
                  title:
                    item.kind === 'sleep'
                      ? `${item.emoji ?? '🌙'} Hora de dormir`
                      : `${item.emoji ? `${item.emoji} ` : ''}${item.title}`,
                  body: reminderBody(item, minutesLeft),
                };
          plan.push({
            key: `${iso}|${item.id}|${minutesLeft}`,
            date,
            ...text,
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
      ...(item.identifier ? { identifier: item.identifier } : null),
      content: {
        title: item.title,
        body: item.body,
        data: item.data,
        sound: true,
        ...(item.categoryIdentifier ? { categoryIdentifier: item.categoryIdentifier } : null),
        ...(item.sticky ? { sticky: true, autoDismiss: false } : null),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: item.date,
        ...(activeChannelId ? { channelId: activeChannelId } : null),
      },
    });
  }
}

/**
 * Leaving the account (sign-out, erase data): nothing of this person may keep ringing, and the
 * fixed deadline notifications, which can't be swiped away, must go too.
 */
export async function clearAllNotifications() {
  if (!isNotificationsSupported) return;
  queuedPlan = null;
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.dismissAllNotificationsAsync();
}
