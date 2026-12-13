'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { router } from 'expo-router';

import { ActivityForm, type ActivityDefaults } from '@/components/activity-form';
import { useKeepFocusedInputVisible } from '@/components/keyboard';
import { DayNavigator, OtherDay, useFirstDay } from '@/components/day-browser';

import { AppLogo, colors, Screen, ThemeToggle, themedStyles } from '@/components/mvp-ui';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { LinkButtons, LinkedText } from '@/components/linked-text';
import { reservedItemId, useActivities, type Activity } from '@/lib/activities';
import { useBusyEvents } from '@/lib/agenda-events';
import { emojiOr } from '@/lib/emoji';
import { formatDeadline, toISODate } from '@/lib/dates';
import { planFocus, type FocusSuggestion } from '@/lib/focus-plan';
import { deadlineOf } from '@/lib/focus-time';
import { compareTimes, toMinutes } from '@/lib/time';
import { useDayProgress, type RemovedItem } from '@/lib/day-progress';
import { useProfile } from '@/lib/profile';
import { useRoutine } from '@/lib/routine';
import { todayWeekday } from '@/lib/schedule';
import { useThemeMode } from '@/lib/theme';
import {
  bedtimeOf,
  buildTodayItems,
  findFreeGaps,
  formatDuration,
  type FreeGap,
  findHighlightedItem,
  formatMinutes,
  nowInMinutes,
  type TodayItem,
  type TodayItemKind,
} from '@/lib/today';

/**
 * Each kind in the brand palette (#1F96D8, #0CE1E3, #72E6F6, #8CE999, #C1CCD2): `dot` is the
 * brand color itself, `color` a deeper step of it for the small label (readable on white),
 * `soft` an almost-white tint for the card. Calm on purpose: color marks the kind, it doesn't fill.
 */
function kindStyle(): Record<TodayItemKind, { label: string; color: string; dot: string; soft: string }> {
  return {
  class: { label: 'Aula', color: colors.primary, dot: colors.primary, soft: colors.tintBlue },
  event: { label: 'Evento', color: colors.navySoft, dot: colors.navySoft, soft: colors.tintSteel },
  focus: { label: 'Foco', color: colors.cyanText, dot: colors.cyan, soft: colors.tintCyan },
  meal: { label: 'Pausa', color: colors.success, dot: colors.mint, soft: colors.tintMint },
  nap: { label: 'Cochilo', color: colors.muted, dot: colors.silver, soft: colors.tintSilver },
  sleep: { label: 'Sono', color: colors.muted, dot: colors.silver, soft: colors.tintSilver },
  block: { label: 'Rotina', color: colors.skyText, dot: colors.sky, soft: colors.tintSky },
  };
}

function greeting(hour: number) {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** "09:00 – 10:00", or just "06:00" for a reminder without an end. */
function rangeLabel(item: TodayItem, separator = ' – ') {
  return item.end > item.start
    ? `${formatMinutes(item.start)}${separator}${formatMinutes(item.end)}`
    : formatMinutes(item.start);
}

function relativeLabel(item: TodayItem, now: number) {
  if (item.start <= now) {
    return item.end > item.start ? `Agora · até ${formatMinutes(item.end)}` : `Agora · ${formatMinutes(item.start)}`;
  }
  const diff = item.start - now;
  if (diff < 60) return `Próximo · em ${diff} min`;
  const hours = Math.floor(diff / 60);
  const minutes = diff % 60;
  return `Próximo · em ${hours}h${minutes ? String(minutes).padStart(2, '0') : ''}`;
}

/** Re-renders every 30 s so the highlight moves on as the day goes. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export default function WelcomeScreen() {
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { firstName } = useProfile();
  // Classes plus the calendar's timed events: both take up the day.
  const events = useBusyEvents();
  const { routine } = useRoutine();
  const { activities, updateActivity } = useActivities();
  const progress = useDayProgress();
  const now = useNow();

  const nowMinutes = nowInMinutes(now);
  const todayISO = toISODate(now);
  // The focus plan (by priority), planned when something changes, not on every clock tick,
  // so blocks don't slide while the student looks at them. Only the time still ahead is
  // shared. Alta activities take the free stretches (no longer "vago"); inside the routine's
  // focus periods, the period itself lists what to focus on.
  const { isDismissed } = progress;
  const focusPlan = useMemo(
    () => planFocus({ activities, events, routine, isDismissedToday: isDismissed }),
    [activities, events, routine, isDismissed],
  );
  const allItems = [
    ...buildTodayItems(events, routine, todayWeekday(now), todayISO).flatMap((item) =>
      item.kind === 'focus' ? splitFocusPeriod(item, focusPlan, activities, todayISO) : [item],
    ),
    ...freeTimePlanItems(focusPlan, activities, todayISO),
    ...reservedItems(activities, todayISO),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  // A "vago" whose pencil was tapped: the new-activity window, with that time reserved.
  const [fillingGap, setFillingGap] = useState<FreeGap | null>(null);
  // "<  <<  outros dias  >>  >": another day shown in place of today (null = today).
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const shownDay = pickedDay ?? todayISO;
  const isOtherDay = shownDay !== todayISO;
  const firstDay = useFirstDay(todayISO);
  const items = allItems.filter((item) => !progress.isDismissed(item.id));
  // What was removed, listed on request; each one comes back only when restored, and is
  // erased for good 24 h after its deadline.
  const [showRemoved, setShowRemoved] = useState(false);
  const removeItem = (item: TodayItem) =>
    progress.dismiss(item.id, {
      label: kindStyle()[item.kind].label,
      title: item.title,
      when: rangeLabel(item),
      deadline: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, item.end),
    });
  const removeDelivery = (activity: Activity) =>
    progress.dismiss(activityItemId(activity), {
      label: 'Entrega',
      title: activity.name,
      when: activity.dueTime ? `até ${activity.dueTime}` : 'até o fim do dia',
      deadline: deadlineOf(activity),
    });
  const highlighted = findHighlightedItem(
    items.filter((item) => !progress.isCompleted(item.id)),
    nowMinutes,
  );
  // Not done and past the deadline (today's included once its time passes): their own list.
  const overdue = activities
    .filter((activity) => !activity.completed && deadlineOf(activity) < now)
    .sort((a, b) => deadlineOf(a).getTime() - deadlineOf(b).getTime());
  const overdueIds = new Set(overdue.map((activity) => activity.id));
  const dueToday = activities
    .filter(
      (activity) =>
        activity.dueDate === todayISO &&
        !overdueIds.has(activity.id) &&
        !progress.isDismissed(activityItemId(activity)),
    )
    .sort(
      (a, b) =>
        Number(a.completed) - Number(b.completed) ||
        compareTimes(a.dueTime, b.dueTime),
    );
  const dateLabel = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const hasAnything = items.length > 0 || dueToday.length > 0 || overdue.length > 0;
  // The day's items with the free stretches between them, in time order.
  const rows: ({ type: 'item'; item: TodayItem } | { type: 'free'; gap: FreeGap })[] = [
    ...items.map((item) => ({ type: 'item' as const, item })),
    ...findFreeGaps(items, bedtimeOf(routine)).map((gap) => ({ type: 'free' as const, gap })),
  ].sort((a, b) => {
    const startA = a.type === 'item' ? a.item.start : a.gap.start;
    const startB = b.type === 'item' ? b.item.start : b.gap.start;
    // An item and the gap that begins when it ends: the item comes first.
    return startA - startB || (a.type === 'item' ? -1 : 1);
  });

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.date}>{dateLabel}</Text>
          <ThemeToggle />
        </View>
        <View style={styles.titleRow}>
          <AppLogo size={44} />
          <Text accessibilityRole="header" style={styles.title}>
            {greeting(now.getHours())}
            {firstName ? `, ${firstName}` : ''} 👋
          </Text>
        </View>
        <Text style={styles.subtitle}>
          {highlighted || overdue.length > 0 || dueToday.some((activity) => !activity.completed)
            ? 'Aqui está o seu dia, um passo de cada vez.'
            : hasAnything
              ? 'Tudo certo por hoje. Hora de descansar.'
              : 'Nada marcado para hoje. Um dia com espaço livre.'}
        </Text>
      </View>

      {isOtherDay ? (
        <OtherDay day={shownDay} today={todayISO} onBackToToday={() => setPickedDay(null)} />
      ) : (
      <>
      {overdue.length > 0 ? (
        <View style={[styles.section, styles.overdueSection]}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, styles.overdueTitle]}>
            ⏰ {overdue.length === 1 ? 'Atividade atrasada' : `${overdue.length} atividades atrasadas`}
          </Text>
          <Text style={styles.overdueHint}>
            Sem culpa: conclua, ou ajuste o prazo se ainda dá para fazer.
          </Text>
          {overdue.map((activity) => (
            <DueActivityCard
              key={activity.id}
              activity={activity}
              overdueLabel={`venceu ${formatDeadline(activity.dueDate, activity.dueTime, now).toLowerCase()}`}
              onToggleCompleted={() => updateActivity(activity.id, { completed: true })}
            />
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/explore')}
            style={({ pressed }) => [styles.overdueLink, pressed ? styles.pressed : null]}>
            <Text style={styles.overdueLinkText}>Ajustar prazos em Atividades →</Text>
          </Pressable>
        </View>
      ) : null}

      {dueToday.length > 0 ? (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Para entregar hoje
          </Text>
          {dueToday.map((activity) => (
            <DueActivityCard
              key={activity.id}
              activity={activity}
              onToggleCompleted={() =>
                updateActivity(activity.id, { completed: !activity.completed })
              }
              onDismiss={() => removeDelivery(activity)}
            />
          ))}
        </View>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.section}>
          {dueToday.length > 0 || overdue.length > 0 ? (
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Sua agenda
            </Text>
          ) : null}
          <View>
            {rows.map((row, index) =>
              row.type === 'free' ? (
                <FreeRow
                  key={`free-${row.gap.start}`}
                  gap={row.gap}
                  now={nowMinutes}
                  isLast={index === rows.length - 1}
                  onEdit={() => setFillingGap(row.gap)}
                />
              ) : (
                <TimelineRow
                  key={row.item.id}
                  item={row.item}
                  isHighlighted={row.item.id === highlighted?.id}
                  isNow={row.item.id === highlighted?.id && row.item.start <= nowMinutes}
                  isPast={row.item.end <= nowMinutes}
                  isCompleted={progress.isCompleted(row.item.id)}
                  isLast={index === rows.length - 1}
                  label={
                    row.item.id === highlighted?.id ? relativeLabel(row.item, nowMinutes) : undefined
                  }
                  onToggleCompleted={() => progress.toggleCompleted(row.item.id)}
                  onDismiss={() => removeItem(row.item)}
                />
              ),
            )}
          </View>
        </View>
      ) : null}

      {progress.removed.length > 0 ? (
        <View style={styles.removedSection}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showRemoved }}
            onPress={() => setShowRemoved((value) => !value)}
            style={({ pressed }) => [styles.restore, pressed ? styles.pressed : null]}>
            <Text style={styles.restoreText}>
              {showRemoved ? 'Ocultar' : 'Mostrar'} {progress.removed.length}{' '}
              {progress.removed.length === 1 ? 'item removido' : 'itens removidos'}
            </Text>
          </Pressable>
          {showRemoved
            ? progress.removed.map((entry) => (
                <RemovedRow
                  key={`${entry.day}|${entry.id}`}
                  entry={entry}
                  isToday={entry.day === todayISO}
                  onRestore={() => progress.restore(entry)}
                />
              ))
            : null}
        </View>
      ) : null}

      </>
      )}

      {/* Below the day's information: "«  ‹  outros dias  ›  »". */}
      <DayNavigator
        day={shownDay}
        firstDay={firstDay}
        onChange={(day) => setPickedDay(day === todayISO ? null : day)}
      />

      <Text style={styles.footerNote}>Um dia de cada vez. Seu ritmo é o certo.</Text>
      {fillingGap ? (
        <ActivitySheet
          defaults={{
            due: todayISO,
            reserved: {
              date: todayISO,
              // A "vago" happening now starts now (next 5 minutes), not in the past.
              start: formatMinutes(
                Math.max(fillingGap.start, Math.min(fillingGap.end - 5, Math.ceil(nowMinutes / 5) * 5)),
              ),
              end: formatMinutes(fillingGap.end),
            },
          }}
          activities={activities}
          onPick={(activity) => {
            const start = Math.max(
              fillingGap.start,
              Math.min(fillingGap.end - 5, Math.ceil(nowMinutes / 5) * 5),
            );
            updateActivity(activity.id, {
              reserved: { date: todayISO, start: formatMinutes(start), end: formatMinutes(fillingGap.end) },
            });
            setFillingGap(null);
          }}
          onClose={() => setFillingGap(null)}
        />
      ) : null}
    </Screen>
  );
}

function activityItemId(activity: Activity) {
  return `activity-${activity.id}`;
}

/** A removed item, shown apart from the timeline, with a button to bring it back. */
function RemovedRow({
  entry,
  isToday,
  onRestore,
}: {
  entry: RemovedItem;
  isToday: boolean;
  onRestore: () => void;
}) {
  const when = isToday ? entry.when : `ontem · ${entry.when}`;
  return (
    <View style={styles.removedRow}>
      <View
        style={styles.removedCopy}
        accessible
        accessibilityLabel={`Removido: ${entry.label}, ${entry.title}, ${when}`}>
        <Text style={styles.removedMeta}>
          {entry.label.toUpperCase()} · {when}
        </Text>
        <Text style={styles.removedTitle} numberOfLines={2}>
          {entry.title}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Restaurar ${entry.title}`}
        hitSlop={6}
        onPress={onRestore}
        style={({ pressed }) => [styles.restoreButton, pressed ? styles.pressed : null]}>
        <Text style={styles.restoreButtonText}>↩ Restaurar</Text>
      </Pressable>
    </View>
  );
}

function ItemActions({
  title,
  isCompleted,
  onToggleCompleted,
  onDismiss,
}: {
  title: string;
  isCompleted: boolean;
  onToggleCompleted: () => void;
  /** The ✕ ("remove from today"); none = no ✕. */
  onDismiss?: () => void;
}) {
  return (
    <View style={styles.actions}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isCompleted }}
        accessibilityLabel={`Concluir ${title}`}
        hitSlop={4}
        onPress={onToggleCompleted}
        style={({ pressed }) => [
          styles.roundButton,
          isCompleted ? styles.checkDone : null,
          pressed ? styles.pressed : null,
        ]}>
        <Text style={[styles.checkIcon, isCompleted ? styles.checkIconDone : null]}>✓</Text>
      </Pressable>
      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remover ${title} de hoje`}
          hitSlop={4}
          onPress={onDismiss}
          style={({ pressed }) => [
            styles.roundButton,
              pressed ? styles.pressed : null,
          ]}>
          <Text style={styles.closeIcon}>✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Baixa: the brand's light blue · Média: yellow · Alta: coral red. Muted, so they don't shout. */
function priorityStyle(): Record<
  Activity['priority'],
  { strong: string; soft: string; border: string; text: string }
> {
  return {
  // `text`: a deeper step of the same hue, readable as a label or as a highlighted card.
  Baixa: { strong: colors.sky, soft: colors.tintSky, border: colors.skyBorder, text: colors.skyText },
  Média: { strong: colors.sand, soft: colors.warningSoft, border: colors.warningBorder, text: colors.warning },
  Alta: { strong: colors.coral, soft: colors.dangerSoft, border: colors.dangerBorder, text: colors.danger },
  };
}

/** Closed: just the name (and time). Opened: priority, details and the ✓ / ✕ buttons. */
function DueActivityCard({
  activity,
  overdueLabel,
  onToggleCompleted,
  onDismiss,
}: {
  activity: Activity;
  /** Late: "venceu ontem às 18:00", shown in place of "até HH:MM". */
  overdueLabel?: string;
  onToggleCompleted: () => void;
  onDismiss?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tone = priorityStyle()[activity.priority];
  return (
    <View
      style={[
        styles.dueCard,
        { backgroundColor: tone.soft, borderColor: tone.border, borderLeftColor: tone.strong },
        activity.completed ? styles.done : null,
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${activity.name}, prioridade ${activity.priority.toLowerCase()}${overdueLabel ? `, atrasada, ${overdueLabel}` : activity.dueTime ? `, até ${activity.dueTime}` : ''}${activity.completed ? ', concluída' : ''}`}
        accessibilityHint={open ? 'Toque para recolher' : 'Toque para ver detalhes'}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.dueHeader, pressed ? styles.pressed : null]}>
        <Text
          style={[styles.dueName, activity.completed ? styles.strike : null]}
          numberOfLines={open ? undefined : 1}>
          {emojiOr(activity.emoji, 'activity')} {activity.name}
        </Text>
        {overdueLabel ? (
          <Text style={[styles.dueTime, styles.overdueTime]} numberOfLines={1}>
            {overdueLabel}
          </Text>
        ) : activity.dueTime ? (
          <Text style={styles.dueTime}>até {activity.dueTime}</Text>
        ) : null}
        <Text style={styles.dueChevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.dueBody}>
          <View style={styles.cardContent}>
            <View style={[styles.priorityPill, { backgroundColor: tone.strong }]}>
              <Text style={styles.priorityPillText}>Prioridade {activity.priority.toLowerCase()}</Text>
            </View>
            {activity.subject ? <Text style={styles.detail}>📘 {activity.subject}</Text> : null}
            {activity.details ? <LinkedText style={styles.detail}>{activity.details}</LinkedText> : null}
            <LinkButtons links={activity.links} />
            <SubjectLinkButtons subject={activity.subject} />
          </View>
          <ItemActions
            title={activity.name}
            isCompleted={activity.completed}
            onToggleCompleted={onToggleCompleted}
            onDismiss={onDismiss}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * A routine focus period on the timeline. With activities planned in it, each one gets its own
 * card (its name, "Tempo de foco") for its part of the period; what's left keeps the period's
 * card. Without activities, the period stays as it is ("Período de foco").
 */
function splitFocusPeriod(
  item: TodayItem,
  plan: Map<string, FocusSuggestion>,
  activities: Activity[],
  todayISO: string,
): TodayItem[] {
  const parts: TodayItem[] = [];
  for (const activity of activities) {
    for (const slot of plan.get(activity.id)?.slots ?? []) {
      if (!slot.inFocus || slot.date !== todayISO) continue;
      const start = Math.max(slot.start, item.start);
      const end = Math.min(slot.end, item.end);
      if (end <= start) continue;
      parts.push({
        id: `${item.id}-${activity.id}-${start}`,
        kind: 'focus',
        title: activity.name,
        emoji: emojiOr(activity.emoji, 'activity'),
        detail: 'Tempo de foco',
        start,
        end,
        priority: activity.priority,
      });
    }
  }
  if (!parts.length) return [item];
  parts.sort((a, b) => a.start - b.start);

  // The stretches of the period no activity took (e.g. the part already gone).
  const rest: TodayItem[] = [];
  let cursor = item.start;
  for (const part of parts) {
    if (part.start - cursor >= 5) rest.push({ ...item, id: `${item.id}-rest-${cursor}`, start: cursor, end: part.start });
    cursor = Math.max(cursor, part.end);
  }
  if (item.end - cursor >= 5) rest.push({ ...item, id: `${item.id}-rest-${cursor}`, start: cursor, end: item.end });
  return [...rest, ...parts];
}

/** The plan's free-time slots for today (Alta priority), as timeline items. */
function freeTimePlanItems(
  plan: Map<string, FocusSuggestion>,
  activities: Activity[],
  todayISO: string,
): TodayItem[] {
  const result: TodayItem[] = [];
  for (const activity of activities) {
    for (const slot of plan.get(activity.id)?.slots ?? []) {
      if (slot.date !== todayISO || slot.inFocus) continue;
      result.push({
        id: `plan-${activity.id}-${slot.start}`,
        kind: 'focus',
        title: activity.name,
        emoji: emojiOr(activity.emoji, 'activity'),
        detail: `Foco sugerido · prioridade ${activity.priority.toLowerCase()} · entrega ${formatDeadline(activity.dueDate, activity.dueTime).replace(/^\p{Lu}/u, (c) => c.toLowerCase())}`,
        start: slot.start,
        end: slot.end,
        priority: activity.priority,
      });
    }
  }
  return result;
}

/** A stretch with nothing planned: shown quietly, so the student sees where there's room. */
/** Activities with time reserved today (from a "vago"): their own blocks on the timeline. */
function reservedItems(activities: Activity[], todayISO: string): TodayItem[] {
  return activities.flatMap((activity) => {
    const slot = activity.reserved;
    if (activity.completed || !slot || slot.date !== todayISO) return [];
    const start = toMinutes(slot.start);
    const end = toMinutes(slot.end);
    if (start === null || end === null || end <= start) return [];
    return [
      {
        id: reservedItemId(activity.id),
        kind: 'focus' as const,
        title: activity.name,
        detail: 'Tempo reservado para esta atividade',
        start,
        end,
        priority: activity.priority,
        emoji: emojiOr(activity.emoji, 'activity'),
      },
    ];
  });
}

/**
 * The window for a "vago": first the activities not done yet, to use this time for one of them,
 * then "Nova atividade", which shows the new-activity form. Either way the time is reserved for
 * the activity; new ones show up in Atividades too.
 */
function ActivitySheet({
  defaults,
  activities,
  onPick,
  onClose,
}: {
  defaults: ActivityDefaults;
  activities: Activity[];
  /** An existing activity was chosen for this time. */
  onPick: (activity: Activity) => void;
  onClose: () => void;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);
  const pending = activities
    .filter((activity) => !activity.completed)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || compareTimes(a.dueTime ?? '', b.dueTime ?? ''));
  // Nothing to choose from: straight to the form.
  const [creating, setCreating] = useState(pending.length === 0);
  const slot = defaults.reserved;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetContent}>
            {creating ? (
              <ActivityForm defaults={defaults} autoFocusName showCancel onClose={onClose} />
            ) : (
              <>
                <Text accessibilityRole="header" style={styles.pickTitle}>
                  Usar este horário{slot ? ` (${slot.start}–${slot.end})` : ''} para…
                </Text>
                {pending.map((activity) => (
                  <Pressable
                    key={activity.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Reservar este horário para ${activity.name}`}
                    onPress={() => onPick(activity)}
                    style={({ pressed }) => [styles.pickRow, pressed ? styles.pickPressed : null]}>
                    <Text style={styles.pickEmoji}>{emojiOr(activity.emoji, 'activity')}</Text>
                    <View style={styles.pickCopy}>
                      <Text style={styles.pickName} numberOfLines={2}>
                        {activity.name}
                      </Text>
                      <Text style={styles.pickMeta} numberOfLines={1}>
                        {[activity.subject, `📅 ${formatDeadline(activity.dueDate, activity.dueTime)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                      {activity.reserved ? (
                        <Text style={styles.pickMeta} numberOfLines={1}>
                          Troca o horário reservado ({activity.reserved.start}–{activity.reserved.end})
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setCreating(true)}
                  style={({ pressed }) => [styles.pickRow, styles.pickNew, pressed ? styles.pickPressed : null]}>
                  <Text style={styles.pickEmoji}>＋</Text>
                  <Text style={[styles.pickName, styles.pickNewText]}>Nova atividade</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={onClose} style={styles.pickCancel}>
                  <Text style={styles.pickMeta}>Cancelar</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function FreeRow({
  gap,
  now,
  isLast,
  onEdit,
}: {
  gap: FreeGap;
  now: number;
  isLast: boolean;
  /** The pencil: create an activity for this time. */
  onEdit: () => void;
}) {
  const isNow = gap.start <= now && now < gap.end;
  const duration = formatDuration(gap.end - gap.start);
  return (
    <View style={[styles.row, gap.end <= now ? styles.done : null]}>
      <View style={styles.rail}>
        <Text style={[styles.time, styles.freeTime]}>{formatMinutes(gap.start)}</Text>
        <View style={[styles.dot, styles.freeDot]} />
        {!isLast ? <View style={styles.line} /> : null}
      </View>
      <View
        style={[styles.card, styles.freeCard, isNow ? styles.freeCardNow : null]}
        accessible
        accessibilityLabel={`${isNow ? 'Agora, ' : ''}período vago, ${formatMinutes(gap.start)} até ${formatMinutes(gap.end)}, ${duration}`}>
        <View style={styles.cardTop}>
          <Text style={[styles.kindLabel, styles.freeLabel]}>{isNow ? 'AGORA · VAGO' : 'VAGO'}</Text>
          <Text style={styles.range}>
            {formatMinutes(gap.start)} – {formatMinutes(gap.end)}
          </Text>
        </View>
        <View style={styles.freeBody}>
          <Text style={[styles.freeTitle, styles.flexOne]}>Período vago · {duration}</Text>
          {gap.end > now ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Criar uma atividade para o período vago de ${formatMinutes(gap.start)} a ${formatMinutes(gap.end)}`}
              hitSlop={8}
              onPress={onEdit}
              style={({ pressed }) => [styles.freeEdit, pressed ? styles.pressed : null]}>
              <Text style={styles.freeEditText}>✎</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/**
 * One item of today's timeline. Closed: kind, time and name (and the description, if it's
 * happening now). Tapping it shows the description and the ✓ / ✕ buttons.
 */
function TimelineRow({
  item,
  isHighlighted,
  isNow,
  isPast,
  isCompleted,
  isLast,
  label,
  onToggleCompleted,
  onDismiss,
}: {
  item: TodayItem;
  isHighlighted: boolean;
  /** Happening now: its description shows without opening it. */
  isNow: boolean;
  isPast: boolean;
  isCompleted: boolean;
  isLast: boolean;
  label?: string;
  onToggleCompleted: () => void;
  onDismiss: () => void;
}) {
  const base = kindStyle()[item.kind];
  // An activity's own block takes its priority's colors.
  const tone = item.priority ? priorityStyle()[item.priority] : null;
  const kind = tone ? { label: base.label, color: tone.text, dot: tone.strong, soft: tone.soft } : base;
  const [open, setOpen] = useState(false);
  const showDetail = Boolean(item.detail) && (open || isNow);

  return (
    <View style={[styles.row, isPast || isCompleted ? styles.done : null]}>
      <View style={styles.rail}>
        <Text style={[styles.time, isHighlighted ? styles.timeHighlighted : null]}>
          {formatMinutes(item.start)}
        </Text>
        <View
          style={[
            styles.dot,
            { backgroundColor: kind.dot },
            isHighlighted ? [styles.dotHighlighted, { borderColor: kind.dot }] : null,
          ]}
        />
        {!isLast ? <View style={styles.line} /> : null}
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: kind.soft },
          // Now / next: white card with a thin line in the kind's color, no fill.
          isHighlighted ? [styles.cardHighlighted, { borderColor: kind.dot }] : null,
        ]}>
        {label ? <Text style={styles.badge}>{label}</Text> : null}
        <View style={styles.cardBody}>
          <Pressable
            style={({ pressed }) => [styles.cardContent, pressed ? styles.pressed : null]}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityHint={open ? 'Toque para recolher' : 'Toque para ver detalhes e marcar'}
            onPress={() => setOpen((value) => !value)}
            accessibilityLabel={[
              label,
              kind.label,
              item.title,
              rangeLabel(item, ' até '),
              showDetail ? item.detail : undefined,
              isCompleted ? 'concluído' : undefined,
            ]
              .filter(Boolean)
              .join(', ')}>
            <View style={styles.cardTop}>
              <Text
                style={[
                  styles.kindLabel,
                  { color: kind.color },
                ]}>
                {kind.label.toUpperCase()}
              </Text>
              <View style={styles.rangeRow}>
                <Text style={styles.range}>
                  {rangeLabel(item)}
                </Text>
                <Text style={styles.rowChevron}>
                  {open ? '▴' : '▾'}
                </Text>
              </View>
            </View>
            <Text
              style={[
                styles.itemTitle,
                isHighlighted ? styles.itemTitleHighlighted : null,
                isCompleted ? styles.strike : null,
              ]}>
              {item.emoji ? `${item.emoji} ` : ''}
              {item.title}
            </Text>
            {showDetail && item.detail ? (
              <LinkedText style={styles.detail}>{item.detail}</LinkedText>
            ) : null}
          </Pressable>
          {open ? (
            <ItemActions
              title={item.title}
              isCompleted={isCompleted}
              onToggleCompleted={onToggleCompleted}
              onDismiss={onDismiss}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = themedStyles(() => ({
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowChevron: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  freeTime: {
    color: colors.muted,
  },
  freeDot: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.silver,
  },
  freeCard: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.silver,
  },
  freeCardNow: {
    borderColor: colors.primary,
  },
  freeLabel: {
    color: colors.muted,
  },
  freeBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flexOne: {
    flex: 1,
  },
  freeEdit: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  freeEditText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
    backgroundColor: 'rgba(15, 46, 64, 0.45)',
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '92%',
    alignSelf: 'center',
    borderRadius: 20,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sheetContent: {
    gap: 12,
    paddingHorizontal: 20,
    // Extra room above and below, so the list doesn't feel cramped against the edges.
    paddingVertical: 40,
  },
  pickTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pickPressed: {
    opacity: 0.7,
  },
  pickEmoji: {
    fontSize: 22,
  },
  pickCopy: {
    flex: 1,
    gap: 2,
  },
  pickName: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  pickMeta: {
    color: colors.muted,
    fontSize: 13,
  },
  pickNew: {
    borderStyle: 'dashed',
    borderColor: colors.primary,
  },
  pickNewText: {
    color: colors.primary,
  },
  pickCancel: {
    alignSelf: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  freeTitle: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  header: {
    gap: 6,
    paddingTop: 8,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  date: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    flex: 1,
    color: colors.ink,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 23,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  overdueSection: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSoft,
  },
  overdueTitle: {
    color: colors.danger,
  },
  overdueHint: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  overdueTime: {
    color: colors.danger,
  },
  overdueLink: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  overdueLinkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  dueCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 3,
    overflow: 'hidden',
  },
  dueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dueName: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  dueTime: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  dueChevron: {
    color: colors.muted,
    fontSize: 16,
  },
  dueBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  priorityPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 10,
  },
  priorityPillText: {
    color: colors.navySoft,
    fontSize: 12,
    fontWeight: '600',
  },
  cardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardContent: {
    flex: 1,
    gap: 4,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  roundButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.silver,
  },
  checkDone: {
    backgroundColor: colors.mint,
    borderColor: colors.mint,
  },
  checkIcon: {
    color: colors.primary,
    fontSize: 17,
    fontWeight: '700',
  },
  checkIconDone: {
    color: colors.navy,
  },
  closeIcon: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: '700',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  pressed: {
    opacity: 0.7,
  },
  removedSection: {
    gap: 8,
  },
  removedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.silver,
  },
  removedCopy: {
    flex: 1,
    gap: 2,
  },
  removedMeta: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  removedTitle: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  restoreButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  restoreButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  restore: {
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  restoreText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  done: {
    opacity: 0.5,
  },
  rail: {
    width: 52,
    alignItems: 'center',
  },
  time: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
    paddingTop: 14,
  },
  timeHighlighted: {
    color: colors.ink,
    fontWeight: '700',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 7,
  },
  dotHighlighted: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 5,
    borderWidth: 3,
    backgroundColor: colors.surface,
  },
  line: {
    flex: 1,
    width: 2,
    marginTop: 4,
    backgroundColor: colors.border,
  },
  card: {
    flex: 1,
    borderRadius: 16,
    padding: 14,
    gap: 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cardHighlighted: {
    gap: 6,
    borderWidth: 1.5,
    backgroundColor: colors.surface,
  },
  badge: {
    alignSelf: 'flex-start',
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    borderRadius: 20,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 3,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kindLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  range: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  itemTitle: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  itemTitleHighlighted: {
    fontSize: 17,
    lineHeight: 23,
  },
  detail: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  footerNote: {
    textAlign: 'center',
    color: colors.muted,
    fontSize: 13,
    paddingVertical: 4,
  },
}));
