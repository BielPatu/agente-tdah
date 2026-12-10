import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { DateField, TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import { useCalendarSync } from '@/lib/calendar-sync';
import { addDays, formatDueInput, fromISODate, parseDueInput, toISODate } from '@/lib/dates';
import {
  subjectKey,
  todayWeekday,
  useSchedule,
  SHORT_WEEKDAY_LABELS,
  WEEKDAY_LABELS,
  WEEKDAYS,
  type ClassEvent,
  type Weekday,
} from '@/lib/schedule';
import { compareTimes, oneHourAfter, rangeProblem } from '@/lib/time';

const DANGER = '#C2453A';

function mondayOf(date: Date) {
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -((date.getDay() + 6) % 7));
}

function eventsOn(events: ClassEvent[], iso: string) {
  const weekday = todayWeekday(fromISODate(iso));
  return events
    .filter((event) => (event.date ? event.date === iso : event.weekday === weekday))
    .sort((a, b) => compareTimes(a.start, b.start));
}

function weekRangeLabel(start: Date) {
  const end = addDays(start, 6);
  const month = (date: Date) => date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return start.getMonth() === end.getMonth()
    ? `${start.getDate()} – ${end.getDate()} ${month(end)}`
    : `${start.getDate()} ${month(start)} – ${end.getDate()} ${month(end)}`;
}

type EditorState = { event: ClassEvent | null; defaultDate: string };

export default function AgendaScreen() {
  const { events, startScheduleUpdate, saveEvent, removeEvent } = useSchedule();
  const todayISO = toISODate();
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [selected, setSelected] = useState(todayISO);
  const [editor, setEditor] = useState<EditorState | null>(null);

  const days = WEEKDAYS.map((weekday, index) => {
    const date = addDays(weekStart, index);
    const iso = toISODate(date);
    return { weekday, date, iso, count: eventsOn(events, iso).length };
  });
  const dayEvents = eventsOn(events, selected);
  const selectedDate = fromISODate(selected);
  const isCurrentWeek = toISODate(weekStart) === toISODate(mondayOf(new Date()));

  function moveWeek(delta: number) {
    const next = addDays(weekStart, delta * 7);
    setWeekStart(next);
    // Keep the same weekday selected in the new week.
    setSelected(toISODate(addDays(next, (selectedDate.getDay() + 6) % 7)));
  }

  function goToToday() {
    setWeekStart(mondayOf(new Date()));
    setSelected(todayISO);
  }


  return (
    <Screen>
      <PageHeader
        eyebrow="SUA SEMANA"
        title="Agenda"
        subtitle="As aulas do seu print e tudo o que você quiser adicionar." />

      <Card style={styles.calendarCard}>
        <View style={styles.weekNav}>
          <NavButton label="‹" accessibilityLabel="Semana anterior" onPress={() => moveWeek(-1)} />
          <View style={styles.weekNavCenter}>
            <Text style={styles.weekLabel}>{weekRangeLabel(weekStart)}</Text>
            {!isCurrentWeek ? (
              <Pressable accessibilityRole="button" onPress={goToToday} hitSlop={6}>
                <Text style={styles.todayLink}>Voltar para hoje</Text>
              </Pressable>
            ) : null}
          </View>
          <NavButton label="›" accessibilityLabel="Próxima semana" onPress={() => moveWeek(1)} />
        </View>

        <View style={styles.daysRow}>
          {days.map((day) => {
            const isSelected = day.iso === selected;
            const isToday = day.iso === todayISO;
            return (
              <Pressable
                key={day.iso}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${WEEKDAY_LABELS[day.weekday]}, ${day.date.getDate()}, ${day.count} ${day.count === 1 ? 'evento' : 'eventos'}`}
                onPress={() => setSelected(day.iso)}
                style={[styles.day, isSelected ? styles.daySelected : null]}>
                <Text style={[styles.dayName, isSelected ? styles.onPrimary : null]}>
                  {SHORT_WEEKDAY_LABELS[day.weekday]}
                </Text>
                <Text
                  style={[
                    styles.dayNumber,
                    isToday && !isSelected ? styles.dayNumberToday : null,
                    isSelected ? styles.onPrimary : null,
                  ]}>
                  {day.date.getDate()}
                </Text>
                <View style={styles.dots}>
                  {Array.from({ length: Math.min(day.count, 3) }).map((_, i) => (
                    <View
                      key={i}
                      style={[styles.dot, isSelected ? styles.dotOnPrimary : null]}
                    />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Card>

      <View style={styles.dayHeader}>
        <View style={styles.dayHeaderCopy}>
          <Text accessibilityRole="header" style={styles.dayTitle}>
            {selected === todayISO ? 'Hoje' : WEEKDAY_LABELS[todayWeekday(selectedDate)]}
          </Text>
          <Text style={styles.secondaryText}>
            {selectedDate.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })} ·{' '}
            {dayEvents.length} {dayEvents.length === 1 ? 'evento' : 'eventos'}
          </Text>
        </View>
      </View>

      {dayEvents.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.secondaryText}>
            Nada marcado neste dia. Use o botão + abaixo para adicionar um evento.
          </Text>
        </Card>
      ) : null}

      {dayEvents.map((event) => (
        <EventCard
          key={event.id}
          event={event}
          onPress={() => setEditor({ event, defaultDate: selected })}
        />
      ))}

      <Card>
        <Text style={styles.sectionTitle}>Grade de aulas</Text>
        <Text style={styles.secondaryText}>
          Enviar um novo print substitui só as aulas lidas do print. Os eventos que você adicionou
          continuam aqui.
        </Text>
        <View style={styles.gradeActions}>
          <View style={styles.gradeActionMain}>
            <ActionButton label="Enviar novo print da grade" onPress={startScheduleUpdate} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Adicionar evento"
            onPress={() => setEditor({ event: null, defaultDate: selected })}
            style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}>
            <Text style={styles.addButtonText}>+</Text>
          </Pressable>
        </View>
      </Card>

      {editor ? (
        <EventEditor
          event={editor.event}
          defaultDate={editor.defaultDate}
          onCancel={() => setEditor(null)}
          onSave={async (event) => {
            await saveEvent(event);
            setEditor(null);
          }}
          onDelete={async (id) => {
            await removeEvent(id);
            setEditor(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

function NavButton({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.navButton, pressed ? styles.pressed : null]}>
      <Text style={styles.navButtonText}>{label}</Text>
    </Pressable>
  );
}

function EventCard({ event, onPress }: { event: ClassEvent; onPress: () => void }) {
  const isManual = event.source === 'manual';
  const accent = isManual ? colors.cyan : colors.primary;
  const detail = [event.location, event.professor].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Toque para editar"
      onPress={onPress}
      style={({ pressed }) => [styles.eventCard, pressed ? styles.pressed : null]}>
      <View style={[styles.eventStripe, { backgroundColor: accent }]} />
      <View style={styles.eventTime}>
        <Text style={styles.eventStart}>{event.start}</Text>
        <Text style={styles.eventEnd}>{event.end}</Text>
      </View>
      <View style={styles.eventBody}>
        <Text style={styles.eventTitle}>{event.title}</Text>
        {detail ? <Text style={styles.secondaryText}>{detail}</Text> : null}
        {event.notes ? <Text style={styles.eventNotes}>{event.notes}</Text> : null}
        <View style={styles.tags}>
          <Text style={[styles.tag, isManual ? styles.tagManual : styles.tagPrint]}>
            {isManual ? 'Adicionado por você' : 'Do print'}
          </Text>
          <Text style={[styles.tag, styles.tagNeutral]}>
            {event.date ? 'Só neste dia' : 'Toda semana'}
          </Text>
        </View>
      </View>
      <Text style={styles.editHint}>Editar</Text>
    </Pressable>
  );
}

/** Window for creating or editing an event. */
function EventEditor({
  event,
  defaultDate,
  onCancel,
  onSave,
  onDelete,
}: {
  event: ClassEvent | null;
  defaultDate: string;
  onCancel: () => void;
  onSave: (event: ClassEvent) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const isNew = event === null;
  const [title, setTitle] = useState(event?.title ?? '');
  const [repeats, setRepeats] = useState(event ? !event.date : false);
  const [weekday, setWeekday] = useState<Weekday>(
    event?.weekday ?? todayWeekday(fromISODate(defaultDate)),
  );
  const [date, setDate] = useState(formatDueInput(event?.date ?? defaultDate));
  const [start, setStart] = useState(event?.start ?? '');
  const [end, setEnd] = useState(event?.end ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [professor, setProfessor] = useState(event?.professor ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  async function submit() {
    if (!title.trim()) return setError('Dê um nome ao evento.');
    const problem = rangeProblem(start, end);
    if (problem) return setError(problem);

    let isoDate: string | undefined;
    let eventWeekday = weekday;
    if (!repeats) {
      const parsed = parseDueInput(date);
      if (!parsed) return setError('Use uma data no formato dd/mm/aaaa.');
      isoDate = parsed;
      eventWeekday = todayWeekday(fromISODate(parsed));
    }

    setIsSaving(true);
    try {
      await onSave({
        id: event?.id ?? `manual-${Date.now().toString(36)}`,
        title: title.trim(),
        weekday: eventWeekday,
        start: start.trim(),
        end: end.trim(),
        location: location.trim() || undefined,
        professor: professor.trim() || undefined,
        notes: notes.trim() || undefined,
        source: event?.source ?? 'manual',
        date: isoDate,
      });
    } catch (e) {
      console.error('[agenda] failed to save event', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsSaving(false);
    }
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetContent}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              {isNew ? 'Novo evento' : 'Editar evento'}
            </Text>
            {event?.source === 'print' ? (
              <Text style={styles.secondaryText}>
                Lido do seu print. Corrija o que a IA tiver entendido errado.
              </Text>
            ) : null}

            <TextField
              label="Nome"
              placeholder="Ex.: Grupo de estudos"
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.fieldLabel}>Repetição</Text>
            <View style={styles.segment}>
              {[
                { value: false, label: 'Só uma vez' },
                { value: true, label: 'Toda semana' },
              ].map((option) => (
                <Chip
                  key={option.label}
                  label={option.label}
                  selected={repeats === option.value}
                  onPress={() => setRepeats(option.value)}
                />
              ))}
            </View>

            {repeats ? (
              <View style={styles.weekdayChips}>
                {WEEKDAYS.map((day) => (
                  <Chip
                    key={day}
                    label={SHORT_WEEKDAY_LABELS[day]}
                    selected={weekday === day}
                    onPress={() => setWeekday(day)}
                    compact
                  />
                ))}
              </View>
            ) : (
              <DateField label="Data" value={date} onChange={setDate} />
            )}

            <View style={styles.timeFields}>
              <View style={styles.timeField}>
                <TimeField label="Começa" placeholder="Início" value={start} onChange={setStart} />
              </View>
              <View style={styles.timeField}>
                <TimeField
                  label="Termina"
                  placeholder="Fim"
                  value={end}
                  onChange={setEnd}
                  defaultTime={oneHourAfter(start)}
                />
              </View>
            </View>

            <TextField
              label="Local (opcional)"
              placeholder="Ex.: Sala 204"
              value={location}
              onChangeText={setLocation}
            />
            <TextField
              label="Professor(a) ou com quem (opcional)"
              value={professor}
              onChangeText={setProfessor}
            />
            <TextField
              label="Observações (opcional)"
              value={notes}
              onChangeText={setNotes}
              multiline
            />

            {error ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            ) : null}

            <ActionButton
              label={isSaving ? 'Salvando…' : isNew ? 'Adicionar à agenda' : 'Salvar alterações'}
              onPress={submit}
              disabled={isSaving}
            />

            {!isNew ? <GoogleCalendarOption event={event} /> : null}

            {!isNew ? (
              confirmDelete ? (
                <View style={styles.confirmBox}>
                  <Text style={styles.confirmText}>
                    Excluir “{event.title}”
                    {event.date ? '' : ' de todas as semanas'}?
                  </Text>
                  <View style={styles.segment}>
                    <Chip label="Cancelar" selected={false} onPress={() => setConfirmDelete(false)} />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onDelete(event.id)}
                      style={[styles.chip, styles.deleteChip]}>
                      <Text style={styles.deleteChipText}>Excluir</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setConfirmDelete(true)}
                  style={styles.deleteLink}>
                  <Text style={styles.deleteLinkText}>Excluir evento</Text>
                </Pressable>
              )
            ) : null}

            <ActionButton label="Cancelar" variant="quiet" onPress={onCancel} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Takes the whole subject (every class with this name) out of Google Calendar, or sends it
 * again. The classes stay in Atente, with their notifications.
 */
function GoogleCalendarOption({ event }: { event: ClassEvent }) {
  const { isEnabled, isSyncing, error, isSubjectSynced, setSubjectSynced } = useCalendarSync();
  const { events } = useSchedule();
  const [confirming, setConfirming] = useState(false);
  const [isWorking, setIsWorking] = useState(false);

  if (!isEnabled) return null;

  const synced = isSubjectSynced(event.title);
  const count = events.filter((e) => subjectKey(e.title) === subjectKey(event.title)).length;
  const busy = isWorking || isSyncing;

  async function change(next: boolean) {
    setIsWorking(true);
    try {
      await setSubjectSynced(event.title, next);
      setConfirming(false);
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <View style={styles.googleBox}>
      <Text style={styles.fieldLabel}>Google Agenda</Text>
      {synced ? (
        confirming ? (
          <View style={styles.confirmBox}>
            <Text style={styles.confirmText}>
              Retirar “{event.title}” do Google Agenda?
            </Text>
            <Text style={styles.secondaryText}>
              {count > 1 ? `As ${count} aulas dessa matéria serão apagadas` : 'Essa aula será apagada'} do
              Google Agenda. No Atente nada muda, e os lembretes continuam.
            </Text>
            <View style={styles.segment}>
              <Chip label="Cancelar" selected={false} onPress={() => setConfirming(false)} />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => change(false)}
                style={[styles.chip, styles.deleteChip]}>
                <Text style={styles.deleteChipText}>{busy ? 'Retirando…' : 'Retirar'}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Text style={styles.secondaryText}>Esta matéria é enviada para o seu Google Agenda.</Text>
            <ActionButton
              label="Retirar matéria do Google Agenda"
              variant="secondary"
              disabled={busy}
              onPress={() => setConfirming(true)}
            />
          </>
        )
      ) : (
        <>
          <Text style={styles.secondaryText}>
            Esta matéria não é enviada para o Google Agenda. Ela continua aqui no Atente.
          </Text>
          <ActionButton
            label={busy ? 'Enviando…' : 'Voltar a enviar para o Google Agenda'}
            variant="secondary"
            disabled={busy}
            onPress={() => change(true)}
          />
        </>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
  compact = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[
        styles.chip,
        compact ? styles.chipCompact : null,
        selected ? styles.chipSelected : null,
      ]}>
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  calendarCard: {
    padding: 14,
    gap: 14,
  },
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekNavCenter: {
    alignItems: 'center',
    gap: 2,
  },
  weekLabel: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  todayLink: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  navButtonText: {
    color: colors.primary,
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '700',
  },
  daysRow: {
    flexDirection: 'row',
    gap: 4,
  },
  day: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 14,
    gap: 2,
    minHeight: 68,
  },
  daySelected: {
    backgroundColor: colors.primary,
  },
  dayName: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  dayNumber: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  dayNumberToday: {
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  onPrimary: {
    color: colors.surface,
  },
  dots: {
    flexDirection: 'row',
    gap: 3,
    height: 6,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.cyan,
  },
  dotOnPrimary: {
    backgroundColor: colors.mint,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: -6,
  },
  dayHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  dayTitle: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '700',
  },
  gradeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  gradeActionMain: {
    flex: 1,
  },
  addButton: {
    width: 50,
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  addButtonText: {
    color: colors.surface,
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
  emptyCard: {
    alignItems: 'center',
  },
  eventCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    paddingLeft: 0,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  eventStripe: {
    width: 5,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
  eventTime: {
    width: 48,
    gap: 2,
  },
  eventStart: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
  },
  eventEnd: {
    color: colors.muted,
    fontSize: 13,
  },
  eventBody: {
    flex: 1,
    gap: 4,
  },
  eventTitle: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  eventNotes: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  tag: {
    overflow: 'hidden',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
    fontSize: 11,
    fontWeight: '700',
  },
  tagPrint: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  tagManual: {
    color: '#0A7F8C',
    backgroundColor: '#DDF9FA',
  },
  tagNeutral: {
    color: colors.muted,
    backgroundColor: '#EEF3F6',
  },
  editHint: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
    alignSelf: 'center',
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  errorText: {
    color: DANGER,
    fontSize: 14,
  },
  backdrop: {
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
    padding: 20,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  segment: {
    flexDirection: 'row',
    gap: 8,
  },
  weekdayChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipCompact: {
    flex: 0,
    minWidth: 52,
  },
  chipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  chipTextSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  timeFields: {
    flexDirection: 'row',
    gap: 12,
  },
  timeField: {
    flex: 1,
  },
  googleBox: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  confirmBox: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FBEAE8',
  },
  confirmText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  deleteChip: {
    backgroundColor: DANGER,
    borderColor: DANGER,
  },
  deleteChipText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  deleteLink: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  deleteLinkText: {
    color: DANGER,
    fontSize: 15,
    fontWeight: '700',
  },
});
