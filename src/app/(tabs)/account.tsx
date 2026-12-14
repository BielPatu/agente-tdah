'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { DateField, TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField, themedStyles } from '@/components/mvp-ui';
import { AgendaEventCard, AgendaEventEditor } from '@/components/agenda-event-editor';
import { CancelClassSheet } from '@/components/cancel-class-sheet';
import { useKeepFocusedInputVisible } from '@/components/keyboard';
import { ClassroomSuggestion, CoursePicker } from '@/components/classroom-ui';
import { DisciplineList } from '@/components/discipline-list';
import { EmojiField } from '@/components/emoji-field';
import { emojiOr } from '@/lib/emoji';
import { LinkedText } from '@/components/linked-text';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { agendaEventsOn, isAllDay, useAgendaEvents, type AgendaEvent } from '@/lib/agenda-events';
import { useCalendarSync } from '@/lib/calendar-sync';
import { suggestCourse, useClassroom } from '@/lib/classroom';
import { addDays, formatDueInput, fromISODate, parseDueInput, toISODate } from '@/lib/dates';
import { countryName, HOLIDAY_COUNTRIES, useHolidays } from '@/lib/holidays';
import {
  findConflicts,
  occursOn,
  subjectKey,
  todayWeekday,
  useSchedule,
  SHORT_WEEKDAY_LABELS,
  WEEKDAY_LABELS,
  WEEKDAYS,
  type ClassEvent,
  type Weekday,
} from '@/lib/schedule';
import { LINK_KINDS, normalizeAnyLink, normalizeLink, otherLinks, useSubjectLinks } from '@/lib/subject-links';
import { compareTimes, oneHourAfter, rangeProblem, toMinutes } from '@/lib/time';
import { useThemeMode } from '@/lib/theme';


function mondayOf(date: Date) {
  return addDays(new Date(date.getFullYear(), date.getMonth(), date.getDate()), -((date.getDay() + 6) % 7));
}

function eventsOn(events: ClassEvent[], iso: string) {
  const weekday = todayWeekday(fromISODate(iso));
  return events
    .filter((event) => occursOn(event, iso, weekday))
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
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { events, startScheduleUpdate, saveEvent, removeEvent } = useSchedule();
  const todayISO = toISODate();
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [selected, setSelected] = useState(todayISO);
  const [editor, setEditor] = useState<EditorState | null>(null);
  // Tapping a class in the day's list: call it off (editing lives in "Disciplinas").
  const [cancelling, setCancelling] = useState<{ event: ClassEvent; date: string } | null>(null);
  // The calendar's own events (not classes): created from the calendar card.
  const { agendaEvents, saveAgendaEvent, removeAgendaEvent } = useAgendaEvents();
  const [eventEditor, setEventEditor] = useState<{ event: AgendaEvent | null } | null>(null);
  const { holidaysOn, loadYear } = useHolidays();
  const weekEndYear = addDays(weekStart, 6).getFullYear();
  useEffect(() => {
    loadYear(weekStart.getFullYear());
    loadYear(weekEndYear);
  });

  const days = WEEKDAYS.map((weekday, index) => {
    const date = addDays(weekStart, index);
    const iso = toISODate(date);
    // Called-off classes still show in the day's list, but not in the dots.
    const count =
      eventsOn(events, iso).filter((e) => !e.cancelledDates?.includes(iso)).length +
      agendaEventsOn(agendaEvents, iso).length;
    return { weekday, date, iso, count, holiday: holidaysOn(iso)[0]?.name };
  });
  const dayHolidays = holidaysOn(selected);
  const dayEvents = eventsOn(events, selected);
  const dayAgendaEvents = agendaEventsOn(agendaEvents, selected);
  // Whole-day events first, then everything by start time.
  const dayList = [
    ...dayAgendaEvents.filter(isAllDay).map((event) => ({ type: 'agenda' as const, event, start: -1 })),
    ...dayAgendaEvents
      .filter((event) => !isAllDay(event))
      .map((event) => ({ type: 'agenda' as const, event, start: toMinutes(event.start) ?? 0 })),
    ...dayEvents.map((event) => ({ type: 'class' as const, event, start: toMinutes(event.start) ?? 0 })),
  ].sort((a, b) => a.start - b.start);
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
        title="Agenda Acadêmica"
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
                accessibilityLabel={`${WEEKDAY_LABELS[day.weekday]}, ${day.date.getDate()}${day.holiday ? `, feriado: ${day.holiday}` : ''}, ${day.count} ${day.count === 1 ? 'evento' : 'eventos'}`}
                onPress={() => setSelected(day.iso)}
                style={[
                  styles.day,
                  day.holiday && !isSelected ? styles.dayHoliday : null,
                  isSelected ? styles.daySelected : null,
                ]}>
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
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Abre a janela para adicionar um evento ao calendário"
          onPress={() => setEventEditor({ event: null })}
          style={({ pressed }) => [styles.newEventButton, pressed ? styles.pressed : null]}>
          <Text style={styles.newEventText}>＋ Novo evento</Text>
        </Pressable>
      </Card>

      <View style={styles.dayHeader}>
        <View style={styles.dayHeaderCopy}>
          <Text accessibilityRole="header" style={styles.dayTitle}>
            {selected === todayISO ? 'Hoje' : WEEKDAY_LABELS[todayWeekday(selectedDate)]}
          </Text>
          <Text style={styles.secondaryText}>
            {selectedDate.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })} ·{' '}
            {dayList.length} {dayList.length === 1 ? 'evento' : 'eventos'}
          </Text>
          {dayHolidays.map((holiday) => (
            <Text key={holiday.name} style={styles.holidayText}>
              Feriado · {holiday.name}
            </Text>
          ))}
        </View>
      </View>

      {dayList.length === 0 && dayHolidays.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.secondaryText}>
            Nada marcado neste dia. Use “Novo evento”, no calendário, para adicionar um.
          </Text>
        </Card>
      ) : null}

      {dayList.map((entry) =>
        entry.type === 'agenda' ? (
          <AgendaEventCard
            key={`agenda-${entry.event.id}`}
            event={entry.event}
            onPress={() => setEventEditor({ event: entry.event })}
          />
        ) : (
          <EventCard
            key={entry.event.id}
            event={entry.event}
            isCancelled={!!entry.event.cancelledDates?.includes(selected)}
            onPress={() => setCancelling({ event: entry.event, date: selected })}
          />
        ),
      )}

      <DisciplineList
        events={events}
        onEditSlot={(event) => setEditor({ event, defaultDate: selected })}
      />

      <Card>
        <Text style={styles.sectionTitle}>Novo horário</Text>
        <Text style={styles.secondaryText}>
          Enviar um novo print substitui só as aulas lidas do print. Os eventos que você adicionou
          continuam aqui.
        </Text>
        <View style={styles.gradeActions}>
          <View style={styles.gradeActionMain}>
            <ActionButton label="Nova grade" onPress={startScheduleUpdate} />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setEditor({ event: null, defaultDate: selected })}
            style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}>
            <Text style={styles.addButtonText}>Nova disciplina</Text>
          </Pressable>
        </View>
      </Card>

      <HolidaysCard />

      {cancelling ? (
        <CancelClassSheet
          event={events.find((e) => e.id === cancelling.event.id) ?? cancelling.event}
          date={cancelling.date}
          onClose={() => setCancelling(null)}
        />
      ) : null}

      {eventEditor ? (
        <AgendaEventEditor
          event={eventEditor.event}
          defaultDate={selected}
          onCancel={() => setEventEditor(null)}
          onSave={async (event) => {
            await saveAgendaEvent(event);
            setEventEditor(null);
          }}
          onDelete={async (id) => {
            await removeAgendaEvent(id);
            setEventEditor(null);
          }}
        />
      ) : null}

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

/** National holidays: on or off, and the country (automatic or chosen). */
function HolidaysCard() {
  const { enabled, country, isAutomatic, setEnabled, setCountry } = useHolidays();
  const [isPicking, setIsPicking] = useState(false);

  return (
    <Card style={styles.holidaysCard}>
      <View style={styles.holidaysHeader}>
        <View style={styles.dayHeaderCopy}>
          <Text style={styles.sectionTitle}>Feriados nacionais</Text>
          {enabled ? (
            <Text style={styles.secondaryText}>
              {countryName(country)}
              {isAutomatic ? ' · automático, pela sua conta Google' : ''}
            </Text>
          ) : (
            <Text style={styles.secondaryText}>Desligados</Text>
          )}
        </View>
        <Switch
          accessibilityLabel="Mostrar feriados nacionais"
          value={enabled}
          onValueChange={(value) => {
            setEnabled(value).catch(() => null);
            if (!value) setIsPicking(false);
          }}
          trackColor={{ false: colors.silver, true: colors.primary }}
          thumbColor="#FFFFFF"
        />
      </View>

      {enabled ? (
        <Pressable accessibilityRole="button" onPress={() => setIsPicking((open) => !open)} hitSlop={6}>
          <Text style={styles.todayLink}>{isPicking ? 'Fechar' : 'Trocar país'}</Text>
        </Pressable>
      ) : null}

      {enabled && isPicking ? (
        <View style={styles.countryList}>
          <CountryChip
            label="Automático"
            isSelected={isAutomatic}
            onPress={() => {
              setCountry(null).catch(() => null);
              setIsPicking(false);
            }}
          />
          {HOLIDAY_COUNTRIES.map((option) => (
            <CountryChip
              key={option.code}
              label={option.name}
              isSelected={!isAutomatic && option.code === country}
              onPress={() => {
                setCountry(option.code).catch(() => null);
                setIsPicking(false);
              }}
            />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function CountryChip({ label, isSelected, onPress }: { label: string; isSelected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.countryChip,
        isSelected ? styles.countryChipSelected : null,
        pressed ? styles.pressed : null,
      ]}>
      <Text style={[styles.countryChipText, isSelected ? styles.countryChipTextSelected : null]}>{label}</Text>
    </Pressable>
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

function EventCard({
  event,
  isCancelled,
  onPress,
}: {
  event: ClassEvent;
  isCancelled: boolean;
  onPress: () => void;
}) {
  const isManual = event.source === 'manual';
  const accent = isManual ? colors.cyan : colors.primary;
  const detail = [event.location, event.professor].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${event.start} até ${event.end}${isCancelled ? ', cancelada neste dia' : ''}`}
      accessibilityHint={isCancelled ? 'Toque para desfazer o cancelamento' : 'Toque para cancelar'}
      onPress={onPress}
      style={({ pressed }) => [
        styles.eventCard,
        isCancelled ? styles.eventCancelled : null,
        pressed ? styles.pressed : null,
      ]}>
      <View style={[styles.eventStripe, { backgroundColor: accent }]} />
      <View style={styles.eventTime}>
        <Text style={styles.eventStart}>{event.start}</Text>
        <Text style={styles.eventEnd}>{event.end}</Text>
      </View>
      <View style={styles.eventBody}>
        <Text style={[styles.eventTitle, isCancelled ? styles.strike : null]}>
          {emojiOr(event.emoji, 'subject')} {event.title}
        </Text>
        {isCancelled ? <Text style={styles.cancelledTag}>Cancelada neste dia</Text> : null}
        {detail ? <LinkedText style={styles.secondaryText}>{detail}</LinkedText> : null}
        {event.notes ? <LinkedText style={styles.eventNotes}>{event.notes}</LinkedText> : null}
        <SubjectLinkButtons subject={event.title} />
        <View style={styles.tags}>
          <Text style={[styles.tag, isManual ? styles.tagManual : styles.tagPrint]}>
            {isManual ? 'Adicionado por você' : 'Do print'}
          </Text>
          <Text style={[styles.tag, styles.tagNeutral]}>
            {event.date ? 'Só neste dia' : event.everyOtherWeekFrom ? 'A cada 15 dias' : 'Toda semana'}
          </Text>
        </View>
      </View>
      <Text style={styles.editHint}>{isCancelled ? 'Desfazer' : 'Editar'}</Text>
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
  const { events, setSubjectEmoji } = useSchedule();
  // Shared by every class with this name.
  const [emoji, setEmoji] = useState<string | undefined>(event?.emoji);
  const [conflicts, setConflicts] = useState<{ draft: ClassEvent; with: ClassEvent[] } | null>(null);
  const [title, setTitle] = useState(event?.title ?? '');
  // Classes repeat every week or every other week; only a new or one-off event can be "só uma vez".
  const [repeats, setRepeats] = useState<Repetition>(
    !event || event.date ? 'once' : event.everyOtherWeekFrom ? 'biweekly' : 'weekly',
  );
  const repetitionOptions: { value: Repetition; label: string }[] = [
    ...(isNew || event?.date ? [{ value: 'once' as const, label: 'Só uma vez' }] : []),
    { value: 'weekly', label: 'Toda semana' },
    { value: 'biweekly', label: 'A cada 15 dias' },
  ];
  const [weekday, setWeekday] = useState<Weekday>(
    event?.weekday ?? todayWeekday(fromISODate(defaultDate)),
  );
  const [date, setDate] = useState(
    formatDueInput(
      event?.date ??
        (event?.everyOtherWeekFrom ? nextEveryOtherWeek(event.everyOtherWeekFrom) : defaultDate),
    ),
  );
  const [start, setStart] = useState(event?.start ?? '');
  const [end, setEnd] = useState(event?.end ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [professor, setProfessor] = useState(event?.professor ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  // Saved per class name, so every weekly slot of it (and a new print) shares them.
  const subjectLinks = useSubjectLinks();
  const savedLinks = subjectLinks.linksFor(event?.title);
  const [classroomLink, setClassroomLink] = useState(savedLinks.classroom ?? '');
  // Connected to Classroom: pick the class from the list instead of pasting its link.
  const classroom = useClassroom();
  const [courseId, setCourseId] = useState<string | null>(
    () => classroom.courseFor(event?.title)?.id ?? null,
  );
  const [courseTouched, setCourseTouched] = useState(false);
  const chosenCourseId = courseTouched
    ? courseId
    : (courseId ?? (title.trim() ? (suggestCourse(title, classroom.courses)?.id ?? null) : null));
  // Any other links (NotebookLM, Drive, YouTube…); "＋ Adicionar link" puts an empty one here.
  const [extraLinks, setExtraLinks] = useState<string[]>(() => otherLinks(savedLinks));
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);
  const [isSaving, setIsSaving] = useState(false);

  async function submit() {
    if (!title.trim()) return setError('Dê um nome à disciplina.');
    const problem = rangeProblem(start, end);
    if (problem) return setError(problem);
    if (!classroom.connected && normalizeLink(classroomLink, 'classroom') === null) {
      return setError(
        `Não encontrei um link do ${LINK_KINDS.classroom.label} no que foi colado. No Classroom, abra a turma e copie o endereço (ou use Compartilhar → Copiar link). Ele começa com ${LINK_KINDS.classroom.example.split('/')[0]}.`,
      );
    }
    if (extraLinks.some((link) => normalizeAnyLink(link) === null)) {
      return setError('Um dos links não parece um endereço. Copie o link completo (ex.: https://…).');
    }

    let isoDate: string | undefined;
    let everyOtherWeekFrom: string | undefined;
    let eventWeekday = weekday;
    if (repeats !== 'weekly') {
      // One-off: that day. Every other week: that day is one of the classes; the weekday follows.
      const parsed = parseDueInput(date);
      if (!parsed) return setError('Use uma data no formato dd/mm/aaaa.');
      if (repeats === 'once') isoDate = parsed;
      else everyOtherWeekFrom = parsed;
      eventWeekday = todayWeekday(fromISODate(parsed));
    }

    const draft: ClassEvent = {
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
      everyOtherWeekFrom,
    };
    const overlapping = findConflicts(draft, events);
    if (overlapping.length > 0) {
      setConflicts({ draft, with: overlapping });
      return;
    }
    await save(draft);
  }

  async function save(draft: ClassEvent) {
    setConflicts(null);
    setError('');
    setIsSaving(true);
    try {
      // Connected: the class picked from the list gives the link; otherwise the pasted one.
      const course = classroom.courses.find((c) => c.id === chosenCourseId);
      await subjectLinks.setLinks(draft.title, {
        classroom: classroom.connected
          ? course?.alternateLink
          : (normalizeLink(classroomLink, 'classroom') ?? undefined),
        others: extraLinks.map((link) => normalizeAnyLink(link)).filter((link): link is string => !!link),
      });
      if (classroom.connected) {
        const before = classroom.courseFor(draft.title)?.id ?? null;
        await classroom.linkSubject(draft.title, chosenCourseId, { updateLink: false });
        if (chosenCourseId && chosenCourseId !== before) {
          classroom.syncActivities().catch((e) => console.warn('[agenda] classroom sync failed', e));
        }
      }
      await setSubjectEmoji(draft.title, emoji);
      await onSave(draft);
    } catch (e) {
      console.error('[agenda] failed to save event', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsSaving(false);
    }
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior="padding"
        style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetContent}>
            <View style={styles.titleRow}>
              <EmojiField value={emoji} kind="subject" onChange={setEmoji} label="Emoji da disciplina" />
              <Text accessibilityRole="header" style={[styles.sheetTitle, styles.titleText]}>
                {isNew ? 'Nova disciplina' : 'Editar disciplina'}
              </Text>
            </View>
            {event?.source === 'print' ? (
              <Text style={styles.secondaryText}>
                Lido do seu print. Corrija o que a IA tiver entendido errado.
              </Text>
            ) : null}

            {isNew ? <ClassroomSuggestion /> : null}

            <TextField
              label="Nome"
              placeholder="Ex.: Cálculo I"
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.fieldLabel}>Repetição</Text>
            <View style={styles.segment}>
              {repetitionOptions.map((option) => (
                <Chip
                  key={option.label}
                  label={option.label}
                  selected={repeats === option.value}
                  onPress={() => setRepeats(option.value)}
                />
              ))}
            </View>

            {repeats === 'weekly' ? (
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
            ) : repeats === 'biweekly' ? (
              <>
                <DateField label="Próxima aula" value={date} onChange={setDate} />
                <Text style={styles.secondaryText}>
                  Repete no mesmo dia da semana, a cada 15 dias a partir desta data.
                </Text>
              </>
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

            <Text style={styles.fieldLabel}>Links da turma (opcional)</Text>
            <Text style={styles.secondaryText}>
              Classroom, NotebookLM, Drive, YouTube, o site da matéria… Eles valem para todos os horários de
              “{title.trim() || 'esta disciplina'}”.
            </Text>
            {classroom.connected ? (
              <CoursePicker
                value={chosenCourseId}
                onChange={(id) => {
                  setCourseTouched(true);
                  setCourseId(id);
                }}
              />
            ) : (
              <TextField
                label="Google Classroom"
                placeholder={LINK_KINDS.classroom.example}
                value={classroomLink}
                onChangeText={setClassroomLink}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            )}
            {extraLinks.map((link, index) => (
              <View key={index} style={styles.linkRow}>
                <View style={styles.linkField}>
                  <TextField
                    label={`Link ${index + 1}`}
                    placeholder="Cole o link aqui"
                    value={link}
                    onChangeText={(text) =>
                      setExtraLinks((current) => current.map((item, i) => (i === index ? text : item)))
                    }
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    autoFocus={!link}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remover link ${index + 1}`}
                  hitSlop={6}
                  onPress={() => setExtraLinks((current) => current.filter((_, i) => i !== index))}
                  style={({ pressed }) => [styles.linkRemove, pressed ? styles.pressed : null]}>
                  <Text style={styles.linkRemoveText}>✕</Text>
                </Pressable>
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => setExtraLinks((current) => [...current, ''])}
              style={({ pressed }) => [styles.addLinkButton, pressed ? styles.pressed : null]}>
              <Text style={styles.addLinkText}>＋ Adicionar link</Text>
            </Pressable>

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

        {conflicts ? (
          <ConflictPopup
            conflicts={conflicts.with}
            repeats={
              conflicts.draft.date ? null : conflicts.draft.everyOtherWeekFrom ? 'A cada 15 dias' : 'Toda semana'
            }
            onBack={() => setConflicts(null)}
            onSaveAnyway={() => save(conflicts.draft)}
          />
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

type Repetition = 'once' | 'weekly' | 'biweekly';

/** The next day (today on) of an every-other-week class, from any day it happens. */
function nextEveryOtherWeek(anchor: string) {
  const today = toISODate();
  let day = fromISODate(anchor);
  while (toISODate(day) < today) day = addDays(day, 14);
  while (toISODate(addDays(day, -14)) >= today) day = addDays(day, -14);
  return toISODate(day);
}

function describeWhen(event: ClassEvent) {
  const day = event.date
    ? fromISODate(event.date).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' })
    : `${event.everyOtherWeekFrom ? 'a cada 15 dias,' : 'toda'} ${WEEKDAY_LABELS[event.weekday].toLowerCase()}`;
  return `${day} · ${event.start}–${event.end}`;
}

/** Shown over the editor when the new time overlaps events already in the agenda. */
function ConflictPopup({
  conflicts,
  repeats,
  onBack,
  onSaveAnyway,
}: {
  conflicts: ClassEvent[];
  /** "Toda semana" / "A cada 15 dias"; null for a one-off event. */
  repeats: string | null;
  onBack: () => void;
  onSaveAnyway: () => void;
}) {
  return (
    <View style={styles.popupLayer}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onBack} accessibilityLabel="Voltar" />
      <View style={styles.popup} accessibilityViewIsModal accessibilityLiveRegion="assertive">
        <Text accessibilityRole="header" style={styles.sheetTitle}>
          Conflito de horário
        </Text>
        <Text style={styles.secondaryText}>
          {repeats ? `${repeats}, este horário` : 'Este horário'} coincide com{' '}
          {conflicts.length === 1 ? 'um evento que já está' : `${conflicts.length} eventos que já estão`} na
          sua agenda:
        </Text>
        <View style={styles.conflictList}>
          {conflicts.map((other) => (
            <View key={other.id} style={styles.conflictItem}>
              <Text style={styles.conflictTitle}>{other.title}</Text>
              <Text style={styles.secondaryText}>{describeWhen(other)}</Text>
            </View>
          ))}
        </View>
        <ActionButton label="Voltar e ajustar" onPress={onBack} />
        <ActionButton label="Salvar mesmo assim" variant="secondary" onPress={onSaveAnyway} />
      </View>
    </View>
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
      <Text numberOfLines={compact ? 1 : undefined} style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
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
  linkRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  linkField: {
    flex: 1,
  },
  linkRemove: {
    width: 40,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkRemoveText: {
    color: colors.muted,
    fontSize: 16,
    fontWeight: '700',
  },
  addLinkButton: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  addLinkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  dayHoliday: {
    backgroundColor: colors.tintSky,
  },
  holidayText: {
    color: colors.skyText,
    fontSize: 13,
    fontWeight: '600',
  },
  holidaysCard: {
    gap: 10,
  },
  holidaysHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  countryList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  countryChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  countryChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  countryChipText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  countryChipTextSelected: {
    color: colors.ink,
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
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  newEventButton: {
    minHeight: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  newEventText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  addButtonText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
  emptyCard: {
    alignItems: 'center',
  },
  eventCancelled: {
    opacity: 0.6,
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  cancelledTag: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '700',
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
    fontWeight: '700',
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
    color: colors.cyanText,
    backgroundColor: colors.tintCyan,
  },
  tagNeutral: {
    color: colors.muted,
    backgroundColor: colors.subtle,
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
    color: colors.danger,
    fontSize: 14,
  },
  popupLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    padding: 28,
    backgroundColor: 'rgba(15, 46, 64, 0.35)',
  },
  popup: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    gap: 12,
    padding: 20,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderTopWidth: 4,
    borderTopColor: colors.danger,
  },
  conflictList: {
    gap: 8,
  },
  conflictItem: {
    gap: 2,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
  },
  conflictTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  titleText: {
    flex: 1,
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
  /** The seven days always on one line, sharing the width. */
  weekdayChips: {
    flexDirection: 'row',
    gap: 4,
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
    minWidth: 0,
    paddingHorizontal: 0,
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
    backgroundColor: colors.dangerSoft,
  },
  confirmText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  deleteChip: {
    backgroundColor: colors.danger,
    borderColor: colors.danger,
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
    color: colors.danger,
    fontSize: 15,
    fontWeight: '700',
  },
}));
