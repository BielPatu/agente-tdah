'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { CalendarDialog, TimeField } from '@/components/date-time-field';
import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import { useActivities, type Activity } from '@/lib/activities';
import { useBusyEvents } from '@/lib/agenda-events';
import {
  firstRecordedDay,
  isClosedDatabaseError,
  loadDayItems,
  setDayItemStatus,
  type DayItemRecord,
  type DayItemStatus,
} from '@/lib/behavior';
import { addDays, formatDeadline, fromISODate, toISODate } from '@/lib/dates';
import { emojiOr } from '@/lib/emoji';
import { newId, updateDayPlan, useRoutine, type DayPlan } from '@/lib/routine';
import { todayWeekday, type ClassEvent } from '@/lib/schedule-model';
import { compareTimes } from '@/lib/time';
import { buildTodayItems, formatMinutes, type TodayItem } from '@/lib/today';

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
        accessibilityLabel="Calendário: escolher outro dia"
        onPress={openCalendar}
        style={({ pressed }) => [styles.navCenter, pressed ? styles.navPressed : null]}>
        <CalendarIcon />
        <Text style={styles.navLabel}>Calendário</Text>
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

/** A small calendar drawn in the brand blue (emojis keep their own colors). */
function CalendarIcon() {
  return (
    <View style={styles.calIcon} accessible={false}>
      <View style={styles.calIconTop} />
      <View style={styles.calIconGrid}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.calIconDot} />
        ))}
      </View>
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
  done: { icon: '✓', label: 'feito' },
  skipped: { icon: '✕', label: 'não feito' },
  pending: { icon: '', label: 'não marcado' },
} as const;

type Row = { key: string; start: number; end: number; title: string; record?: DayItemRecord };

/**
 * Hoje for a day other than today. Past days: what the day had and how it was marked; tapping
 * an item shows "Feito" / "Não feito", to fix what wasn't marked in time. Future days: what is
 * planned (classes, events, routine), which can be changed for that day only: add, take off,
 * move. Both list the activities due that day, which can be checked off the same way.
 */
export function OtherDay({ day, today, onBackToToday }: { day: string; today: string; onBackToToday: () => void }) {
  const db = useSQLiteContext();
  const events = useBusyEvents();
  const { routine } = useRoutine();
  const { activities, updateActivity } = useActivities();
  const isPast = day < today;
  // Loaded with the day they belong to: another day's list means this one is still loading.
  const [loaded, setLoaded] = useState<{ day: string; items: DayItemRecord[] } | null>(null);
  const records = loaded?.day === day ? loaded.items : null;
  // The item whose options are showing (one at a time), with the day it belongs to.
  const [selected, setSelected] = useState<{ day: string; key: string } | null>(null);
  const openKey = selected?.day === day ? selected.key : null;
  const toggleOpen = (key: string) => setSelected(openKey === key ? null : { day, key });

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

  const planned = buildTodayItems(events, routine, todayWeekday(fromISODate(day)), day);
  // A past day the app didn't record (it wasn't opened): what the routine and the agenda had
  // for it, not marked yet, so it can still be checked off.
  const mealKind = new Map(routine.meals.map((meal) => [`meal-${meal.id}`, meal.kind]));
  const pastRecords: DayItemRecord[] | null = !records
    ? null
    : records.length
      ? records
      : planned.map((item) => ({
          day,
          itemId: item.id,
          kind: item.kind,
          sub: mealKind.get(item.id),
          title: item.title,
          start: item.start,
          end: item.end,
          status: 'pending',
        }));

  function mark(record: DayItemRecord, status: DayItemStatus) {
    if (!pastRecords) return;
    // Tapping the same mark again takes it off.
    const next: DayItemRecord = { ...record, status: record.status === status ? 'pending' : status };
    setLoaded({ day, items: pastRecords.map((item) => (item.itemId === next.itemId ? next : item)) });
    setDayItemStatus(db, next).catch((error) => {
      if (!isClosedDatabaseError(error)) console.error('[day-browser] failed to mark item', error);
      // Back to what is saved.
      loadDayItems(db, day)
        .then((items) => setLoaded({ day, items }))
        .catch(() => null);
    });
  }

  const rows: Row[] = isPast
    ? (pastRecords ?? []).map((item) => ({
        key: item.itemId,
        start: item.start,
        end: item.end,
        title: item.title,
        record: item,
      }))
    : [];
  const due = activities
    .filter((activity) => activity.dueDate === day)
    .sort((a, b) => compareTimes(a.dueTime, b.dueTime));
  const done = rows.filter((row) => row.record?.status === 'done').length;
  const canEdit = isPast || due.length > 0;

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
            : planned.length
              ? 'Toque num item para mudar só neste dia.'
              : 'Nada planejado ainda.'}
        </Text>
      </View>

      {due.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Entregas do dia</Text>
          {due.map((activity) => (
            <DueRow
              key={activity.id}
              activity={activity}
              today={today}
              isOpen={openKey === `due-${activity.id}`}
              onPress={() => toggleOpen(`due-${activity.id}`)}
              onToggle={() => updateActivity(activity.id, { completed: !activity.completed })}
            />
          ))}
        </View>
      ) : null}

      {!isPast ? <PlanBlock key={day} day={day} items={planned} events={events} /> : null}

      {rows.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>Como foi o dia</Text>
          {rows.map((row) => {
            const record = row.record;
            const time = `${formatMinutes(row.start)}${row.end > row.start ? `–${formatMinutes(row.end)}` : ''}`;
            if (!record) {
              return (
                <View key={row.key} style={styles.row}>
                  <Text style={styles.time}>{time}</Text>
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {row.title}
                  </Text>
                </View>
              );
            }
            const isOpen = openKey === row.key;
            return (
              <View key={row.key}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${time}, ${row.title}, ${STATUS[record.status].label}. Toque para ${isOpen ? 'fechar' : 'corrigir'}`}
                  onPress={() => toggleOpen(row.key)}
                  style={({ pressed }) => [styles.row, isOpen ? styles.rowOpen : null, pressed ? styles.pressed : null]}>
                  <Text style={styles.time}>{time}</Text>
                  <Text
                    style={[
                      styles.rowTitle,
                      record.status === 'done' ? styles.rowDone : null,
                      record.status === 'skipped' ? styles.rowSkipped : null,
                    ]}
                    numberOfLines={2}>
                    {row.title}
                  </Text>
                  <Text style={styles.status}>{STATUS[record.status].icon}</Text>
                </Pressable>
                {isOpen ? (
                  <View style={styles.options}>
                    <OptionButton
                      label="Feito"
                      selected={record.status === 'done'}
                      onPress={() => mark(record, 'done')}
                    />
                    <OptionButton
                      label="Não feito"
                      selected={record.status === 'skipped'}
                      onPress={() => mark(record, 'skipped')}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {canEdit && (rows.some((row) => row.record) || due.length > 0) ? (
        <Text style={styles.hint}>Toque num item para corrigir.</Text>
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

type PlanForm = { key: string | null; name: string; start: string; end: string };

/**
 * A future day's plan: tapping an item shows "Mudar horário" / "Tirar deste dia"; "＋ Adicionar
 * neste dia" puts something on that date only. The weekly routine stays as it is.
 */
function PlanBlock({ day, items, events }: { day: string; items: TodayItem[]; events: ClassEvent[] }) {
  const { routine, updateRoutine } = useRoutine();
  const [openKey, setOpenKey] = useState<string | null>(null);
  // key null = a new item; otherwise the item whose time is being changed.
  const [form, setForm] = useState<PlanForm | null>(null);
  const [error, setError] = useState('');
  const plan = routine.dayPlans?.[day] ?? {};
  const change = (update: (current: DayPlan) => DayPlan) => updateRoutine((r) => updateDayPlan(r, day, update));

  // What was taken off, with its normal title, so it can come back.
  const removedIds = plan.removed ?? [];
  const removedItems = removedIds.length
    ? buildTodayItems(
        events,
        { ...routine, dayPlans: { ...routine.dayPlans, [day]: { ...plan, removed: [] } } },
        todayWeekday(fromISODate(day)),
        day,
      ).filter((item) => removedIds.includes(item.id))
    : [];

  function remove(id: string) {
    setOpenKey(null);
    change((current) => {
      if (id.startsWith('plan-')) {
        return { ...current, added: current.added?.filter((item) => `plan-${item.id}` !== id) };
      }
      const times = { ...current.times };
      delete times[id];
      return { ...current, times, removed: [...(current.removed ?? []), id] };
    });
  }

  function resetTime(id: string) {
    setOpenKey(null);
    change((current) => {
      const times = { ...current.times };
      delete times[id];
      return { ...current, times };
    });
  }

  function save() {
    if (!form) return;
    const name = form.name.trim();
    if (form.key === null && !name) return setError('Escreva o que vai fazer.');
    if (!form.start) return setError('Escolha o horário de início.');
    if (form.end && compareTimes(form.end, form.start) <= 0) return setError('O fim precisa ser depois do início.');
    const key = form.key;
    const times = { start: form.start, end: form.end };
    change((current) => {
      if (key === null) {
        return { ...current, added: [...(current.added ?? []), { id: newId('dia'), name, ...times }] };
      }
      if (key.startsWith('plan-')) {
        return {
          ...current,
          added: current.added?.map((item) => (`plan-${item.id}` === key ? { ...item, ...times } : item)),
        };
      }
      return { ...current, times: { ...current.times, [key]: times } };
    });
    setForm(null);
    setOpenKey(null);
    setError('');
  }

  function openForm(next: PlanForm) {
    setError('');
    setForm(next);
  }

  const formView = form ? (
    <View style={styles.form}>
      {form.key === null ? (
        <TextField
          label="O quê?"
          placeholder="Ex.: Estudar para a prova"
          value={form.name}
          onChangeText={(name) => setForm({ ...form, name })}
        />
      ) : null}
      <View style={styles.formRow}>
        <View style={styles.flex}>
          <TimeField label="Início" value={form.start} onChange={(start) => setForm({ ...form, start })} />
        </View>
        <View style={styles.flex}>
          <TimeField
            label="Fim (opcional)"
            value={form.end}
            clearable
            defaultTime={form.start || undefined}
            onChange={(end) => setForm({ ...form, end })}
          />
        </View>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.formRow}>
        <View style={styles.flex}>
          <ActionButton label="Cancelar" variant="secondary" onPress={() => setForm(null)} />
        </View>
        <View style={styles.flex}>
          <ActionButton label="Salvar" onPress={save} />
        </View>
      </View>
    </View>
  ) : null;

  return (
    <View style={styles.block}>
      <Text style={styles.blockTitle}>Agenda</Text>
      {items.map((item) => {
        const time = `${formatMinutes(item.start)}${item.end > item.start ? `–${formatMinutes(item.end)}` : ''}`;
        const title = `${item.emoji ? `${item.emoji} ` : ''}${item.title}`;
        const isOpen = openKey === item.id;
        const isMoved = !!plan.times?.[item.id];
        const isAdded = item.id.startsWith('plan-');
        return (
          <View key={item.id}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${time}, ${item.title}${isAdded ? ', só neste dia' : isMoved ? ', horário mudado neste dia' : ''}. Toque para ${isOpen ? 'fechar' : 'mudar'}`}
              onPress={() => {
                setOpenKey(isOpen ? null : item.id);
                if (form?.key !== null) setForm(null);
              }}
              style={({ pressed }) => [styles.row, isOpen ? styles.rowOpen : null, pressed ? styles.pressed : null]}>
              <Text style={styles.time}>{time}</Text>
              <Text style={styles.rowTitle} numberOfLines={2}>
                {title}
                {isAdded || isMoved ? <Text style={styles.late}>{isAdded ? ' · só neste dia' : ' · mudado'}</Text> : null}
              </Text>
            </Pressable>
            {isOpen && form?.key === item.id ? formView : null}
            {isOpen && form?.key !== item.id ? (
              <View style={styles.options}>
                {item.kind !== 'sleep' ? (
                  <OptionLink
                    label="Mudar horário"
                    onPress={() =>
                      openForm({
                        key: item.id,
                        name: item.title,
                        start: formatMinutes(item.start),
                        end: item.end > item.start ? formatMinutes(item.end) : '',
                      })
                    }
                  />
                ) : null}
                {isMoved ? <OptionLink label="Horário normal" onPress={() => resetTime(item.id)} /> : null}
                <OptionLink label="Tirar deste dia" onPress={() => remove(item.id)} />
              </View>
            ) : null}
          </View>
        );
      })}

      {removedItems.length ? (
        <View style={styles.removedList}>
          <Text style={styles.muted}>Tirados deste dia:</Text>
          {removedItems.map((item) => (
            <OptionLink
              key={item.id}
              label={`↺ ${item.title}`}
              onPress={() => change((current) => ({ ...current, removed: current.removed?.filter((id) => id !== item.id) }))}
            />
          ))}
        </View>
      ) : null}

      {form?.key === null ? (
        formView
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setOpenKey(null);
            openForm({ key: null, name: '', start: '', end: '' });
          }}
          style={({ pressed }) => [styles.addLink, pressed ? styles.pressed : null]}>
          <Text style={styles.addLinkText}>＋ Adicionar neste dia</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A small action under an open item of a future day. */
function OptionLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed ? styles.pressed : null]}>
      <Text style={styles.optionText}>{label}</Text>
    </Pressable>
  );
}

/** A quiet choice under an open item; tapping the chosen one again takes the mark off. */
function OptionButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={selected ? `${label}, marcado. Toque para desmarcar` : `Marcar como ${label.toLowerCase()}`}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected ? styles.optionSelected : null, pressed ? styles.pressed : null]}>
      <Text style={[styles.optionText, selected ? styles.optionTextSelected : null]}>
        {selected ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

function DueRow({
  activity,
  today,
  isOpen,
  onPress,
  onToggle,
}: {
  activity: Activity;
  today: string;
  isOpen: boolean;
  onPress: () => void;
  onToggle: () => void;
}) {
  const late = !activity.completed && activity.dueDate < today;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        accessibilityLabel={`${activity.name}, ${activity.completed ? 'concluída' : late ? 'atrasada' : 'pendente'}. Toque para ${isOpen ? 'fechar' : 'corrigir'}`}
        onPress={onPress}
        style={({ pressed }) => [styles.row, isOpen ? styles.rowOpen : null, pressed ? styles.pressed : null]}>
        <Text style={styles.time}>{activity.dueTime ?? 'dia'}</Text>
        <Text style={[styles.rowTitle, activity.completed ? styles.rowDone : null]} numberOfLines={2}>
          {emojiOr(activity.emoji, 'activity')} {activity.name}
          {late ? <Text style={styles.late}> · atrasada</Text> : null}
        </Text>
        <Text style={styles.status}>{activity.completed ? '✓' : ''}</Text>
      </Pressable>
      {isOpen ? (
        <View style={styles.options}>
          <OptionButton label="Concluída" selected={activity.completed} onPress={onToggle} />
        </View>
      ) : null}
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

const styles = themedStyles(() => ({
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  calIcon: {
    width: 16,
    height: 15,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 3,
    overflow: 'hidden',
  },
  calIconTop: {
    height: 3.5,
    backgroundColor: colors.primary,
  },
  calIconGrid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  calIconDot: {
    width: 3,
    height: 2.5,
    borderRadius: 1,
    backgroundColor: colors.primary,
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
    fontWeight: '700',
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
    minHeight: 40,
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
  rowSkipped: {
    color: colors.muted,
    textDecorationLine: 'line-through',
  },
  late: {
    color: colors.muted,
  },
  rowOpen: {
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 102,
    paddingTop: 4,
    paddingBottom: 8,
  },
  option: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionSelected: {
    borderColor: colors.silver,
    backgroundColor: colors.background,
  },
  optionText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: colors.ink,
  },
  status: {
    width: 18,
    textAlign: 'center',
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  form: {
    gap: 10,
    paddingVertical: 8,
  },
  formRow: {
    flexDirection: 'row',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
  },
  removedList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
  addLink: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
  },
  addLinkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  hint: {
    color: colors.muted,
    fontSize: 13,
    textAlign: 'center',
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
}));
