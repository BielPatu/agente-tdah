import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppLogo, colors, Screen } from '@/components/mvp-ui';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { useActivities, type Activity } from '@/lib/activities';
import { formatDeadline, toISODate } from '@/lib/dates';
import { planFocus, suggestionsIn, type FocusSuggestion } from '@/lib/focus-plan';
import { deadlineOf, formatFocus } from '@/lib/focus-time';
import { compareTimes } from '@/lib/time';
import { useDayProgress, type RemovedItem } from '@/lib/day-progress';
import { useProfile } from '@/lib/profile';
import { useRoutine } from '@/lib/routine';
import { todayWeekday, useSchedule } from '@/lib/schedule';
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

const KIND_STYLE: Record<TodayItemKind, { label: string; color: string; soft: string }> = {
  class: { label: 'Aula', color: colors.primary, soft: colors.primarySoft },
  event: { label: 'Evento', color: '#0B7FA8', soft: '#E0F4F8' },
  focus: { label: 'Foco', color: '#0AA9B0', soft: colors.lavender },
  meal: { label: 'Pausa', color: '#2E9E48', soft: colors.yellow },
  nap: { label: 'Cochilo', color: '#5B6FB8', soft: '#ECEFFA' },
  sleep: { label: 'Sono', color: '#3F4E9A', soft: '#E7EAF7' },
  block: { label: 'Rotina', color: '#B0632A', soft: '#FBEFE3' },
};

function greeting(hour: number) {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function relativeLabel(item: TodayItem, now: number) {
  if (item.start <= now) {
    return `Agora · até ${formatMinutes(item.end)}`;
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
  const { firstName } = useProfile();
  const { events } = useSchedule();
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
    ...buildTodayItems(events, routine, todayWeekday(now), todayISO).map((item) =>
      item.kind === 'focus' ? withSuggestions(item, focusPlan, activities, todayISO) : item,
    ),
    ...freeTimePlanItems(focusPlan, activities, todayISO),
  ].sort((a, b) => a.start - b.start || a.end - b.end);
  const items = allItems.filter((item) => !progress.isDismissed(item.id));
  // What was removed, listed on request; each one comes back only when restored, and is
  // erased for good 24 h after its deadline.
  const [showRemoved, setShowRemoved] = useState(false);
  const removeItem = (item: TodayItem) =>
    progress.dismiss(item.id, {
      label: KIND_STYLE[item.kind].label,
      title: item.title,
      when: `${formatMinutes(item.start)} – ${formatMinutes(item.end)}`,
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
  const dueToday = activities
    .filter(
      (activity) =>
        activity.dueDate === todayISO && !progress.isDismissed(activityItemId(activity)),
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
  const hasAnything = items.length > 0 || dueToday.length > 0;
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
        <Text style={styles.date}>{dateLabel}</Text>
        <View style={styles.titleRow}>
          <AppLogo size={44} />
          <Text accessibilityRole="header" style={styles.title}>
            {greeting(now.getHours())}
            {firstName ? `, ${firstName}` : ''} 👋
          </Text>
        </View>
        <Text style={styles.subtitle}>
          {highlighted || dueToday.some((activity) => !activity.completed)
            ? 'Aqui está o seu dia, um passo de cada vez.'
            : hasAnything
              ? 'Tudo certo por hoje. Hora de descansar.'
              : 'Nada marcado para hoje. Um dia com espaço livre.'}
        </Text>
      </View>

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
          {dueToday.length > 0 ? (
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
                />
              ) : (
                <TimelineRow
                  key={row.item.id}
                  item={row.item}
                  isHighlighted={row.item.id === highlighted?.id}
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

      <Text style={styles.footerNote}>Um dia de cada vez. Seu ritmo é o certo.</Text>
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
  onStrong = false,
  onToggleCompleted,
  onDismiss,
}: {
  title: string;
  isCompleted: boolean;
  onStrong?: boolean;
  onToggleCompleted: () => void;
  onDismiss: () => void;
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
          onStrong ? styles.roundButtonOnStrong : null,
          isCompleted ? styles.checkDone : null,
          pressed ? styles.pressed : null,
        ]}>
        <Text style={[styles.checkIcon, isCompleted ? styles.checkIconDone : null]}>✓</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remover ${title} de hoje`}
        hitSlop={4}
        onPress={onDismiss}
        style={({ pressed }) => [
          styles.roundButton,
          onStrong ? styles.roundButtonOnStrong : null,
          pressed ? styles.pressed : null,
        ]}>
        <Text style={styles.closeIcon}>✕</Text>
      </Pressable>
    </View>
  );
}

/** Baixa: the brand's light blue · Média: yellow · Alta: coral red. Muted, so they don't shout. */
const PRIORITY_STYLE: Record<
  Activity['priority'],
  { strong: string; soft: string; border: string; text: string }
> = {
  // `text`: a deeper step of the same hue, readable as a label or as a highlighted card.
  Baixa: { strong: '#A9E4EE', soft: '#F2FAFC', border: '#D6EEF3', text: '#2A8496' },
  Média: { strong: '#EDD597', soft: '#FCF9EE', border: '#F1E6C4', text: '#94761C' },
  Alta: { strong: '#F0A3A6', soft: '#FDF3F4', border: '#F5D9DB', text: '#C2454F' },
};

/** Closed: just the name (and time). Opened: priority, details and the ✓ / ✕ buttons. */
function DueActivityCard({
  activity,
  onToggleCompleted,
  onDismiss,
}: {
  activity: Activity;
  onToggleCompleted: () => void;
  onDismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tone = PRIORITY_STYLE[activity.priority];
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
        accessibilityLabel={`${activity.name}, prioridade ${activity.priority.toLowerCase()}${activity.dueTime ? `, até ${activity.dueTime}` : ''}${activity.completed ? ', concluída' : ''}`}
        accessibilityHint={open ? 'Toque para recolher' : 'Toque para ver detalhes'}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.dueHeader, pressed ? styles.pressed : null]}>
        <Text
          style={[styles.dueName, activity.completed ? styles.strike : null]}
          numberOfLines={open ? undefined : 1}>
          {activity.name}
        </Text>
        {activity.dueTime ? <Text style={styles.dueTime}>até {activity.dueTime}</Text> : null}
        <Text style={styles.dueChevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.dueBody}>
          <View style={styles.cardContent}>
            <View style={[styles.priorityPill, { backgroundColor: tone.strong }]}>
              <Text style={styles.priorityPillText}>Prioridade {activity.priority.toLowerCase()}</Text>
            </View>
            {activity.subject ? <Text style={styles.detail}>📘 {activity.subject}</Text> : null}
            {activity.details ? <Text style={styles.detail}>{activity.details}</Text> : null}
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

/** A routine focus period, described with the activities the plan suggests for it. */
function withSuggestions(
  item: TodayItem,
  plan: Map<string, FocusSuggestion>,
  activities: Activity[],
  todayISO: string,
): TodayItem {
  const suggested = suggestionsIn(plan, activities, todayISO, item.start, item.end);
  if (!suggested.length) return item;
  return {
    ...item,
    detail: `Sugestão: ${suggested
      .map(({ activity, minutes }) => `${activity.name} (${formatFocus(minutes)})`)
      .join(' · ')}`,
  };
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
        title: `🎯 ${activity.name}`,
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
function FreeRow({ gap, now, isLast }: { gap: FreeGap; now: number; isLast: boolean }) {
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
        <Text style={styles.freeTitle}>Período vago · {duration}</Text>
      </View>
    </View>
  );
}

function TimelineRow({
  item,
  isHighlighted,
  isPast,
  isCompleted,
  isLast,
  label,
  onToggleCompleted,
  onDismiss,
}: {
  item: TodayItem;
  isHighlighted: boolean;
  isPast: boolean;
  isCompleted: boolean;
  isLast: boolean;
  label?: string;
  onToggleCompleted: () => void;
  onDismiss: () => void;
}) {
  const base = KIND_STYLE[item.kind];
  // An activity's own block takes its priority's colors.
  const tone = item.priority ? PRIORITY_STYLE[item.priority] : null;
  const kind = tone ? { label: base.label, color: tone.text, soft: tone.soft } : base;

  return (
    <View style={[styles.row, isPast || isCompleted ? styles.done : null]}>
      <View style={styles.rail}>
        <Text style={[styles.time, isHighlighted ? styles.timeHighlighted : null]}>
          {formatMinutes(item.start)}
        </Text>
        <View
          style={[
            styles.dot,
            { backgroundColor: kind.color },
            isHighlighted ? styles.dotHighlighted : null,
          ]}
        />
        {!isLast ? <View style={styles.line} /> : null}
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: kind.soft },
          isHighlighted ? [styles.cardHighlighted, { backgroundColor: kind.color }] : null,
        ]}>
        {label ? <Text style={styles.badge}>{label}</Text> : null}
        <View style={styles.cardBody}>
          <View
            style={styles.cardContent}
            accessible
            accessibilityLabel={[
              label,
              kind.label,
              item.title,
              `${formatMinutes(item.start)} até ${formatMinutes(item.end)}`,
              item.detail,
              isCompleted ? 'concluído' : undefined,
            ]
              .filter(Boolean)
              .join(', ')}>
            <View style={styles.cardTop}>
              <Text
                style={[
                  styles.kindLabel,
                  { color: isHighlighted ? colors.surface : kind.color },
                ]}>
                {kind.label.toUpperCase()}
              </Text>
              <Text style={[styles.range, isHighlighted ? styles.onStrong : null]}>
                {formatMinutes(item.start)} – {formatMinutes(item.end)}
              </Text>
            </View>
            <Text
              style={[
                styles.itemTitle,
                isHighlighted ? [styles.onStrong, styles.itemTitleHighlighted] : null,
                isCompleted ? styles.strike : null,
              ]}>
              {item.title}
            </Text>
            {item.detail ? (
              <Text style={[styles.detail, isHighlighted ? styles.onStrongMuted : null]}>
                {item.detail}
              </Text>
            ) : null}
          </View>
          <ItemActions
            title={item.title}
            isCompleted={isCompleted}
            onStrong={isHighlighted}
            onToggleCompleted={onToggleCompleted}
            onDismiss={onDismiss}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
  freeTitle: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  header: {
    gap: 6,
    paddingTop: 8,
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
  dueCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderLeftWidth: 5,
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
    paddingVertical: 3,
    borderRadius: 10,
  },
  priorityPillText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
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
  roundButtonOnStrong: {
    borderColor: 'transparent',
  },
  checkDone: {
    backgroundColor: colors.mint,
    borderColor: colors.mint,
  },
  checkIcon: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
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
    fontWeight: '800',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 6,
  },
  dotHighlighted: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 3,
    borderColor: colors.surface,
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
  },
  cardHighlighted: {
    padding: 18,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    color: colors.ink,
    backgroundColor: colors.surface,
    borderRadius: 20,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kindLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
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
    fontWeight: '700',
  },
  itemTitleHighlighted: {
    fontSize: 19,
    lineHeight: 25,
  },
  detail: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  onStrong: {
    color: colors.surface,
  },
  onStrongMuted: {
    color: 'rgba(255,255,255,0.85)',
  },
  footerNote: {
    textAlign: 'center',
    color: colors.muted,
    fontSize: 13,
    paddingVertical: 4,
  },
});
