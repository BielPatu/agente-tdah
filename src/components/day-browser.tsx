import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CalendarDialog } from '@/components/date-time-field';
import { colors } from '@/components/mvp-ui';
import { useActivities, type Activity } from '@/lib/activities';
import { useBusyEvents } from '@/lib/agenda-events';
import { firstRecordedDay, isClosedDatabaseError, loadDayItems, type DayItemRecord } from '@/lib/behavior';
import { addDays, formatDeadline, fromISODate, toISODate } from '@/lib/dates';
import { emojiOr } from '@/lib/emoji';
import { useRoutine } from '@/lib/routine';
import { todayWeekday } from '@/lib/schedule-model';
import { compareTimes } from '@/lib/time';
import { buildTodayItems, formatMinutes } from '@/lib/today';

/**
 * The first day there is anything to show: the first one the app recorded, or the first
 * activity added (its id starts with the time it was created). Today when there's nothing.
 */
export function useFirstDay(today: string) {
  const db = useSQLiteContext();
  const { activities } = useActivities();
  const [recorded, setRecorded] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    firstRecordedDay(db)
      .then((day) => {
        if (!cancelled) setRecorded(day);
      })
      .catch((error) => {
        if (!isClosedDatabaseError(error)) console.error('[day-browser] failed to load', error);
      });
    return () => {
      cancelled = true;
    };
  }, [db, today]);
  const created = activities
    .map((activity) => Number(/^(\d{13})-/.exec(activity.id)?.[1]))
    .filter((time) => time > 0)
    .map((time) => toISODate(new Date(time)));
  return [today, ...(recorded ? [recorded] : []), ...created].sort()[0];
}

/**
 * "«  ‹  outros dias  ›  »": "‹" and "›" move one day; "«" and "»" open the calendar to pick
 * any day. Never before the first day with information.
 */
export function DayNavigator({
  day,
  firstDay,
  onChange,
}: {
  day: string;
  firstDay: string;
  onChange: (day: string) => void;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const canGoBack = day > firstDay;
  const step = (days: number) => onChange(toISODate(addDays(fromISODate(day), days)));
  const openCalendar = () => setCalendarOpen(true);
  return (
    <View style={styles.nav}>
      <NavButton glyph="«" hint="Escolher o dia no calendário" onPress={openCalendar} />
      <NavButton glyph="‹" hint="Dia anterior" disabled={!canGoBack} onPress={() => step(-1)} strong />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Outros dias: escolher no calendário"
        onPress={openCalendar}
        style={({ pressed }) => [styles.navCenter, pressed ? styles.pressed : null]}>
        <Text style={styles.navLabel}>outros dias</Text>
      </Pressable>
      <NavButton glyph="›" hint="Próximo dia" onPress={() => step(1)} strong />
      <NavButton glyph="»" hint="Escolher o dia no calendário" onPress={openCalendar} />
      {calendarOpen ? (
        <CalendarDialog
          title="Escolha o dia"
          value={fromISODate(day)}
          minimumDate={fromISODate(firstDay)}
          onPick={(date) => onChange(toISODate(date))}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}
    </View>
  );
}

/** A round button of the day bar: "‹ ›" filled (one day), "« »" light (calendar). */
function NavButton({
  glyph,
  hint,
  disabled = false,
  strong = false,
  onPress,
}: {
  glyph: string;
  hint: string;
  disabled?: boolean;
  strong?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navButton,
        strong ? styles.navButtonStrong : null,
        disabled ? styles.disabled : null,
        pressed ? styles.navPressed : null,
      ]}>
      <Text style={[styles.navGlyph, strong ? styles.navGlyphStrong : null]}>{glyph}</Text>
    </Pressable>
  );
}

const STATUS = {
  done: { icon: '✓', label: 'feito', color: '#2E7D4F' },
  skipped: { icon: '✕', label: 'removido', color: '#C2453A' },
  pending: { icon: '·', label: 'não marcado', color: colors.muted },
} as const;

type Row = { key: string; start: number; end: number; title: string; status?: DayItemRecord['status'] };

/**
 * Hoje for a day other than today. Past days: what the day had and what was checked off (✓
 * done, ✕ removed). Future days: what is planned (classes, events, routine). Both list the
 * activities due that day.
 */
export function OtherDay({ day, today, onBackToToday }: { day: string; today: string; onBackToToday: () => void }) {
  const db = useSQLiteContext();
  const events = useBusyEvents();
  const { routine } = useRoutine();
  const { activities } = useActivities();
  const isPast = day < today;
  // Loaded with the day they belong to: another day's list means this one is still loading.
  const [loaded, setLoaded] = useState<{ day: string; items: DayItemRecord[] } | null>(null);
  const records = loaded?.day === day ? loaded.items : null;

  useEffect(() => {
    if (!isPast) return;
    let cancelled = false;
    loadDayItems(db, day)
      .then((items) => {
        if (!cancelled) setLoaded({ day, items });
      })
      .catch((error) => {
        if (!isClosedDatabaseError(error)) console.error('[day-browser] failed to load day', error);
      });
    return () => {
      cancelled = true;
    };
  }, [db, day, isPast]);

  const rows: Row[] = isPast
    ? (records ?? []).map((item) => ({
        key: item.itemId,
        start: item.start,
        end: item.end,
        title: item.title,
        status: item.status,
      }))
    : buildTodayItems(events, routine, todayWeekday(fromISODate(day)), day).map((item) => ({
        key: item.id,
        start: item.start,
        end: item.end,
        title: `${item.emoji ? `${item.emoji} ` : ''}${item.title}`,
      }));
  const due = activities
    .filter((activity) => activity.dueDate === day)
    .sort((a, b) => compareTimes(a.dueTime, b.dueTime));
  const done = rows.filter((row) => row.status === 'done').length;

  return (
    <View style={styles.dayView}>
      <View style={styles.dayHeading}>
        <Text accessibilityRole="header" style={styles.dayTitle}>
          {dayTitle(day)}
        </Text>
        <Text style={styles.muted}>
          {isPast
            ? rows.length
              ? `${done} de ${rows.length} feitos`
              : records
                ? 'Nada registrado neste dia.'
                : 'Carregando…'
            : rows.length
              ? 'O que está planejado'
              : 'Nada planejado ainda.'}
        </Text>
      </View>

      {due.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Entregas do dia</Text>
          {due.map((activity) => (
            <DueRow key={activity.id} activity={activity} today={today} />
          ))}
        </View>
      ) : null}

      {rows.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>{isPast ? 'Como foi o dia' : 'Agenda'}</Text>
          {rows.map((row) => {
            const status = row.status ? STATUS[row.status] : null;
            return (
              <View
                key={row.key}
                accessible
                accessibilityLabel={`${formatMinutes(row.start)}, ${row.title}${status ? `, ${status.label}` : ''}`}
                style={styles.row}>
                <Text style={styles.time}>
                  {formatMinutes(row.start)}
                  {row.end > row.start ? `–${formatMinutes(row.end)}` : ''}
                </Text>
                <Text style={[styles.rowTitle, row.status === 'done' ? styles.rowDone : null]} numberOfLines={2}>
                  {row.title}
                </Text>
                {status ? <Text style={[styles.status, { color: status.color }]}>{status.icon}</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <Pressable
        accessibilityRole="button"
        onPress={onBackToToday}
        style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
        <Text style={styles.backText}>Voltar para hoje</Text>
      </Pressable>
    </View>
  );
}

function DueRow({ activity, today }: { activity: Activity; today: string }) {
  const late = !activity.completed && activity.dueDate < today;
  return (
    <View style={styles.row}>
      <Text style={styles.time}>{activity.dueTime ?? 'dia'}</Text>
      <Text style={[styles.rowTitle, activity.completed ? styles.rowDone : null]} numberOfLines={2}>
        {emojiOr(activity.emoji, 'activity')} {activity.name}
      </Text>
      <Text
        style={[styles.status, { color: activity.completed ? STATUS.done.color : late ? STATUS.skipped.color : colors.muted }]}
        accessibilityLabel={activity.completed ? 'concluída' : late ? 'atrasada' : 'pendente'}>
        {activity.completed ? '✓' : late ? '!' : '·'}
      </Text>
    </View>
  );
}

/** "Ontem · sexta, 11 dez", "Amanhã · domingo, 13 dez", "terça, 1 dez 2026". */
function dayTitle(iso: string) {
  const date = fromISODate(iso);
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'long' }).split('-')[0];
  const label = formatDeadline(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const dayMonth = date
    .toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
    .replace('.', '')
    .replace(/ de /g, ' ');
  return label === 'Ontem' || label === 'Amanhã' ? `${label} · ${weekday}, ${dayMonth}` : `${weekday}, ${dayMonth}`;
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 6,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    shadowColor: colors.navy,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  navButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: colors.primarySoft,
  },
  navButtonStrong: {
    backgroundColor: colors.primary,
  },
  navGlyph: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 26,
  },
  navGlyphStrong: {
    color: colors.surface,
    fontSize: 26,
    lineHeight: 30,
  },
  navPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.94 }],
  },
  navCenter: {
    flex: 1,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  dayView: {
    gap: 14,
  },
  dayHeading: {
    gap: 2,
  },
  dayTitle: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '800',
    textTransform: 'capitalize',
  },
  muted: {
    color: colors.muted,
    fontSize: 14,
  },
  block: {
    gap: 6,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  blockTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 32,
  },
  time: {
    width: 92,
    color: colors.muted,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  rowTitle: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
  },
  rowDone: {
    color: colors.muted,
  },
  status: {
    width: 18,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '800',
  },
  backButton: {
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  backText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.7,
  },
});
