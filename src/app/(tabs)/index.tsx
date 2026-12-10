import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppLogo, colors, Screen } from '@/components/mvp-ui';
import { useActivities, type Activity } from '@/lib/activities';
import { toISODate } from '@/lib/dates';
import { compareTimes } from '@/lib/time';
import { useDayProgress } from '@/lib/day-progress';
import { useProfile } from '@/lib/profile';
import { useRoutine } from '@/lib/routine';
import { todayWeekday, useSchedule } from '@/lib/schedule';
import {
  buildTodayItems,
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
  const items = buildTodayItems(events, routine, todayWeekday(now), todayISO).filter(
    (item) => !progress.isDismissed(item.id),
  );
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
              onDismiss={() => progress.dismiss(activityItemId(activity))}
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
            {items.map((item, index) => (
              <TimelineRow
                key={item.id}
                item={item}
                isHighlighted={item.id === highlighted?.id}
                isPast={item.end <= nowMinutes}
                isCompleted={progress.isCompleted(item.id)}
                isLast={index === items.length - 1}
                label={item.id === highlighted?.id ? relativeLabel(item, nowMinutes) : undefined}
                onToggleCompleted={() => progress.toggleCompleted(item.id)}
                onDismiss={() => progress.dismiss(item.id)}
              />
            ))}
          </View>
        </View>
      ) : null}

      {progress.dismissedCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={progress.restoreDismissed}
          style={({ pressed }) => [styles.restore, pressed ? styles.pressed : null]}>
          <Text style={styles.restoreText}>
            Mostrar {progress.dismissedCount}{' '}
            {progress.dismissedCount === 1 ? 'item removido' : 'itens removidos'}
          </Text>
        </Pressable>
      ) : null}

      <Text style={styles.footerNote}>Um dia de cada vez. Seu ritmo é o certo.</Text>
    </Screen>
  );
}

function activityItemId(activity: Activity) {
  return `activity-${activity.id}`;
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

function DueActivityCard({
  activity,
  onToggleCompleted,
  onDismiss,
}: {
  activity: Activity;
  onToggleCompleted: () => void;
  onDismiss: () => void;
}) {
  return (
    <View style={[styles.dueCard, activity.completed ? styles.done : null]}>
      <View style={styles.cardBody}>
        <View style={styles.cardContent}>
          <Text style={[styles.kindLabel, { color: colors.accent }]}>
            ATIVIDADE · PRIORIDADE {activity.priority.toUpperCase()}
          </Text>
          <Text style={[styles.itemTitle, activity.completed ? styles.strike : null]}>
            {activity.name}
          </Text>
          {activity.dueTime ? (
            <Text style={styles.deadline}>Entregar até {activity.dueTime}</Text>
          ) : null}
          {activity.details ? <Text style={styles.detail}>{activity.details}</Text> : null}
        </View>
        <ItemActions
          title={activity.name}
          isCompleted={activity.completed}
          onToggleCompleted={onToggleCompleted}
          onDismiss={onDismiss}
        />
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
  const kind = KIND_STYLE[item.kind];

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
    borderRadius: 16,
    padding: 14,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: '#F6D9C8',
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
  deadline: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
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
