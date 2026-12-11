import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DateField, TimeField } from '@/components/date-time-field';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import { useActivities, type Activity, type Priority } from '@/lib/activities';
import { useDayProgress } from '@/lib/day-progress';
import { formatDeadline, formatDueInput, fromISODate, parseDueInput, toISODate } from '@/lib/dates';
import { focusChanges, planFocus, type FocusSlot, type FocusSuggestion } from '@/lib/focus-plan';
import { formatFocus } from '@/lib/focus-time';
import { useRoutine } from '@/lib/routine';
import { useSchedule } from '@/lib/schedule';
import type { ClassEvent } from '@/lib/schedule-model';
import { compareTimes, normalizeTime } from '@/lib/time';
import { formatMinutes } from '@/lib/today';

const DRAFT_ID = '__draft__';

export default function ActivitiesScreen() {
  const { activities, addActivity, updateActivity, removeActivity: deleteActivity } =
    useActivities();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [due, setDue] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<Priority>('Média');
  const [details, setDetails] = useState('');
  const [subject, setSubject] = useState('');
  const [error, setError] = useState('');
  const { events } = useSchedule();
  const { routine } = useRoutine();
  // What was released from "Hoje" frees its time for focus.
  const { isDismissed } = useDayProgress();

  // Suggested focus periods for every open activity, from the free time and focus periods.
  const focusPlan = useMemo(
    () => planFocus({ activities, events, routine, isDismissedToday: isDismissed }),
    [activities, events, routine, isDismissed],
  );

  // While the form is filled in: what the new (or edited) activity would get, and how the
  // others would be readjusted to make room for it.
  const draftDueDate = due.trim() ? parseDueInput(due) : null;
  const draftDueTime = dueTime.trim() ? normalizeTime(dueTime) : undefined;
  const preview = useMemo(() => {
    if (!isFormOpen || !draftDueDate || draftDueTime === null) return null;
    const draft: Activity = {
      id: editingId ?? DRAFT_ID,
      name: name.trim() || 'Nova atividade',
      dueDate: draftDueDate,
      dueTime: draftDueTime,
      priority,
      details: '',
      completed: false,
    };
    const withDraft = editingId
      ? activities.map((activity) => (activity.id === editingId ? { ...activity, ...draft } : activity))
      : [...activities, draft];
    const next = planFocus({ activities: withDraft, events, routine, isDismissedToday: isDismissed });
    return {
      suggestion: next.get(draft.id) ?? { slots: [], minutes: 0 },
      changes: focusChanges(focusPlan, next, draft.id).map((change) => ({
        ...change,
        name: activities.find((activity) => activity.id === change.id)?.name ?? '',
      })),
    };
  }, [isFormOpen, draftDueDate, draftDueTime, editingId, name, priority, activities, events, routine, isDismissed, focusPlan]);

  // Arriving from an "end of class" notification: open the form already filled in.
  const params = useLocalSearchParams<{ draft?: string; subject?: string; due?: string }>();
  const [handledDraft, setHandledDraft] = useState<string | undefined>();
  // Came from the notification: put the cursor in "Nome" so the student can type right away.
  const [focusName, setFocusName] = useState(false);
  if (params.draft && params.draft !== handledDraft) {
    setHandledDraft(params.draft);
    setFocusName(true);
    setEditingId(null);
    setName('');
    setSubject(params.subject ?? '');
    setDue(params.due ? formatDueInput(params.due) : '');
    setDueTime('');
    setPriority('Média');
    setDetails('');
    setError('');
    setIsFormOpen(true);
  }

  function resetForm() {
    setName('');
    setSubject('');
    setDue('');
    setDueTime('');
    setPriority('Média');
    setDetails('');
    setError('');
    setEditingId(null);
    setFocusName(false);
  }

  function closeForm() {
    resetForm();
    setIsFormOpen(false);
  }

  function openNewForm() {
    resetForm();
    setIsFormOpen(true);
  }

  function startEditing(activity: Activity) {
    setName(activity.name);
    setSubject(activity.subject ?? '');
    setDue(formatDueInput(activity.dueDate));
    setDueTime(activity.dueTime ?? '');
    setPriority(activity.priority);
    setDetails(activity.details);
    setError('');
    setEditingId(activity.id);
    setFocusName(false);
    setIsFormOpen(true);
  }

  function saveActivity() {
    if (!name.trim() || !due.trim()) {
      setError('Preencha o nome e a data da deadline para continuar.');
      return;
    }
    const dueDate = parseDueInput(due);
    if (!dueDate) {
      setError('Use uma data no formato dd/mm/aaaa (ex.: 12/11/2026).');
      return;
    }

    const normalizedDueTime = dueTime.trim() ? normalizeTime(dueTime) : undefined;
    if (normalizedDueTime === null) {
      setError('Use o horário limite no formato HH:MM (ex.: 23:59).');
      return;
    }

    const data = {
      name: name.trim(),
      dueDate,
      dueTime: normalizedDueTime,
      priority,
      details: details.trim(),
      subject: subject || undefined,
    };

    if (editingId !== null) {
      updateActivity(editingId, data);
    } else {
      addActivity(data);
    }
    closeForm();
  }

  function removeActivity(id: string) {
    deleteActivity(id);
    if (editingId === id) closeForm();
  }

  const sortedActivities = [...activities].sort(
    (a, b) =>
      Number(a.completed) - Number(b.completed) ||
      a.dueDate.localeCompare(b.dueDate) ||
      compareTimes(a.dueTime, b.dueTime),
  );

  const isEditing = editingId !== null;

  return (
    <Screen>
      <PageHeader
        eyebrow="SEU ESPAÇO"
        title="Atividades"
        subtitle="Tire as tarefas da cabeça e coloque tudo em um só lugar." />

      <ActionButton
        label={isFormOpen ? 'Fechar formulário' : '+ Adicionar atividade'}
        onPress={isFormOpen ? closeForm : openNewForm}
      />

      {isFormOpen ? (
        // A new key per notification remounts the form, so autoFocus fires every time.
        <Card key={handledDraft ?? 'form'}>
          <Text accessibilityRole="header" style={styles.formTitle}>
            {isEditing ? 'Editar atividade' : 'Nova atividade'}
          </Text>
          <TextField
            label="Nome"
            placeholder="Ex.: trabalho de biologia"
            value={name}
            onChangeText={setName}
            returnKeyType="next"
            autoFocus={focusName}
          />
          <SubjectPicker
            options={subjectOptions(events, subject)}
            value={subject}
            onChange={setSubject}
          />
          <Text style={styles.label}>Deadline</Text>
          {/* Quick picks on the left of the date field. */}
          <View style={styles.dateRow}>
            {[
              { label: 'Hoje', value: 'hoje' },
              { label: 'Amanhã', value: 'amanhã' },
            ].map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={`Deadline: ${option.label}`}
                onPress={() => setDue(formatDueInput(parseDueInput(option.value)!))}
                style={({ pressed }) => [styles.dateQuick, pressed ? styles.pressedQuick : null]}>
                <Text style={styles.priorityText}>{option.label}</Text>
              </Pressable>
            ))}
            <View style={styles.dateField}>
              <DateField label="Data da deadline" hideLabel value={due} onChange={setDue} />
            </View>
          </View>
          <TimeField
            label="Horário limite"
            placeholder="Sem horário"
            value={dueTime}
            onChange={setDueTime}
            defaultTime="23:59"
            clearable
          />
          <Text style={styles.hintText}>O horário limite é opcional.</Text>
          <TextField
            label="Detalhes (opcional)"
            placeholder="Ex.: capítulos 3 e 4, entregar impresso, levar material..."
            value={details}
            onChangeText={setDetails}
            multiline
            numberOfLines={4}
          />
          <Text style={styles.label}>Prioridade</Text>
          <View style={styles.priorityRow}>
            {(['Baixa', 'Média', 'Alta'] as const).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: priority === option }}
                onPress={() => setPriority(option)}
                style={[
                  styles.priorityOption,
                  priority === option ? styles.prioritySelected : null,
                ]}>
                <Text
                  style={[
                    styles.priorityText,
                    priority === option ? styles.priorityTextSelected : null,
                  ]}>
                  {option}
                </Text>
              </Pressable>
            ))}
          </View>
          {preview ? <FocusPreview
              suggestion={preview.suggestion}
              changes={preview.changes}
              isHigh={priority === 'Alta'}
            /> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <ActionButton
            label={isEditing ? 'Salvar alterações' : 'Salvar atividade'}
            onPress={saveActivity}
          />
          {isEditing ? <ActionButton label="Cancelar" variant="quiet" onPress={closeForm} /> : null}
        </Card>
      ) : null}

      <View style={styles.listHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Próximas
        </Text>
        <Text style={styles.countText}>
          {activities.length} {activities.length === 1 ? 'atividade' : 'atividades'}
        </Text>
      </View>

      {activities.length === 0 ? (
        <Text style={styles.emptyText}>Nenhuma atividade por aqui. Que tal adicionar uma?</Text>
      ) : null}

      {sortedActivities.map((activity) => (
        <ActivityCard
          key={activity.id}
          activity={activity}
          focus={focusPlan.get(activity.id)}
          isBeingEdited={activity.id === editingId}
          onEdit={() => startEditing(activity)}
          onRemove={() => removeActivity(activity.id)}
          onToggleCompleted={() =>
            updateActivity(activity.id, { completed: !activity.completed })
          }
        />
      ))}

      <Card style={styles.encouragement}>
        <Text style={styles.encouragementTitle}>Comece pequeno</Text>
        <Text style={styles.secondaryText}>
          Uma atividade registrada já é um passo. Você pode ajustar os detalhes depois.
        </Text>
      </Card>
      <Text style={styles.prototypeNote}>
        Atividades com deadline para hoje também aparecem na aba Hoje.
      </Text>
    </Screen>
  );
}

/** "hoje", "amanhã", "seg 15/12". */
function dayLabel(iso: string) {
  const today = toISODate();
  if (iso === today) return 'hoje';
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (iso === toISODate(tomorrow)) return 'amanhã';
  const date = fromISODate(iso);
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return `${weekday} ${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function slotLabel(slot: FocusSlot) {
  return `${dayLabel(slot.date)} ${formatMinutes(slot.start)}–${formatMinutes(slot.end)}`;
}

/** The agenda's classes and events, one entry per title (plus the current one, if gone). */
function subjectOptions(events: ClassEvent[], current: string) {
  const titles = new Set(events.map((event) => event.title.trim()).filter(Boolean));
  if (current) titles.add(current);
  return [...titles].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** "Disciplina": a closed field that opens the list of the agenda's classes and events. */
function SubjectPicker({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <View style={styles.subjectField}>
      <Text style={styles.label}>Disciplina</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Disciplina: ${value || 'nenhuma'}`}
        accessibilityHint="Abre a lista de disciplinas e eventos da agenda"
        onPress={() => setOpen((current) => !current)}
        style={({ pressed }) => [styles.subjectButton, pressed ? styles.pressedQuick : null]}>
        <Text style={[styles.subjectValue, value ? null : styles.subjectPlaceholder]} numberOfLines={1}>
          {value || 'Nenhuma'}
        </Text>
        <Text style={styles.subjectChevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.subjectList} accessibilityRole="radiogroup">
          {options.length === 0 ? (
            <Text style={styles.hintText}>
              Nenhuma disciplina ou evento na Agenda ainda. Adicione pela aba Agenda.
            </Text>
          ) : null}
          {['', ...options].map((option) => {
            const selected = option === value;
            return (
              <Pressable
                key={option || '__none__'}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => pick(option)}
                style={({ pressed }) => [
                  styles.subjectOption,
                  selected ? styles.subjectOptionSelected : null,
                  pressed ? styles.pressedQuick : null,
                ]}>
                <Text style={[styles.subjectOptionText, selected ? styles.priorityTextSelected : null]}>
                  {option || 'Nenhuma'}
                </Text>
                {selected ? <Text style={styles.priorityTextSelected}>✓</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Inside the form: the suggested periods for this activity and the readjustment of the others. */
function FocusPreview({
  suggestion,
  changes,
  isHigh,
}: {
  suggestion: FocusSuggestion;
  changes: { id: string; name: string; from: number; to: number }[];
  /** Alta priority also gets free time; Média and Baixa only the routine's focus periods. */
  isHigh: boolean;
}) {
  const shown = suggestion.slots.slice(0, 4);
  const hidden = suggestion.slots.length - shown.length;
  return (
    <View style={styles.focusBox} accessibilityLiveRegion="polite">
      <Text style={styles.focusTitle}>Sugestão de foco</Text>
      {suggestion.minutes > 0 ? (
        <>
          <Text style={styles.secondaryText}>
            {formatFocus(suggestion.minutes)} no total, {isHigh ? 'nos seus horários vagos e de foco' : 'nos seus períodos de foco'}:
          </Text>
          {shown.map((slot) => (
            <Text key={`${slot.date}-${slot.start}`} style={styles.focusSlot}>
              • {slotLabel(slot)}
            </Text>
          ))}
          {hidden > 0 ? <Text style={styles.secondaryText}>+ {hidden} outros períodos</Text> : null}
        </>
      ) : (
        <Text style={styles.secondaryText}>
          {isHigh
            ? 'Não há horário vago nem de foco antes dessa deadline. Que tal liberar algo na rotina?'
            : 'Prioridade média e baixa usam só os períodos de foco, e não há nenhum livre antes dessa deadline.'}
        </Text>
      )}
      {changes.length > 0 ? (
        <>
          <Text style={[styles.focusTitle, styles.focusSubtitle]}>Reajuste nas outras atividades</Text>
          {changes.map((change) => (
            <Text key={change.id} style={styles.focusSlot}>
              • {change.name}: {formatFocus(change.from)} → {formatFocus(change.to)}
            </Text>
          ))}
          <Text style={styles.hintText}>Ao salvar, o tempo de foco é redividido pela prioridade.</Text>
        </>
      ) : null}
    </View>
  );
}

function ActivityCard({
  activity,
  focus,
  isBeingEdited,
  onEdit,
  onRemove,
  onToggleCompleted,
}: {
  activity: Activity;
  focus?: FocusSuggestion;
  isBeingEdited: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onToggleCompleted: () => void;
}) {
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const priorityStyle =
    activity.priority === 'Alta'
      ? styles.highTag
      : activity.priority === 'Baixa'
        ? styles.lowTag
        : styles.mediumTag;

  return (
    <Card
      style={[
        styles.activityCard,
        isBeingEdited ? styles.activityCardEditing : null,
        activity.completed ? styles.activityCardDone : null,
      ]}>
      <View style={styles.activityHeading}>
        <View
          importantForAccessibility="no-hide-descendants"
          style={[styles.activityMark, activity.completed ? styles.activityMarkDone : null]}>
          <Text style={[styles.activityMarkText, activity.completed ? styles.onStrong : null]}>
            {activity.completed ? '✓' : 'A'}
          </Text>
        </View>
        <View style={styles.activityCopy}>
          <Text style={[styles.activityTitle, activity.completed ? styles.doneTitle : null]}>
            {activity.name}
          </Text>
          {activity.subject ? <Text style={styles.subjectTag}>📘 {activity.subject}</Text> : null}
          <Text style={styles.secondaryText}>
            Deadline: {formatDeadline(activity.dueDate, activity.dueTime)}
            {activity.completed ? ' · Concluída' : ''}
          </Text>
        </View>
      </View>
      {activity.details ? <Text style={styles.detailsText}>{activity.details}</Text> : null}
      <SubjectLinkButtons subject={activity.subject} />
      {focus && !activity.completed ? (
        <Text style={styles.focusLine}>
          {focus.slots.length > 0
            ? `🎯 Foco sugerido: ${formatFocus(focus.minutes)} · próximo ${slotLabel(focus.slots[0])}`
            : activity.priority === 'Alta'
              ? '🎯 Sem horário vago ou de foco até a deadline'
              : '🎯 Sem período de foco até a deadline'}
        </Text>
      ) : null}

      {confirmingRemoval ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>Remover “{activity.name}”?</Text>
          <View style={styles.actionsRow}>
            <SmallButton label="Cancelar" onPress={() => setConfirmingRemoval(false)} />
            <SmallButton label="Remover" tone="danger" filled onPress={onRemove} />
          </View>
        </View>
      ) : (
        <View style={styles.footerRow}>
          <Text style={[styles.priorityTag, priorityStyle, styles.priorityInRow]}>
            Prioridade {activity.priority.toLowerCase()}
          </Text>
          <View style={styles.iconActions}>
            <IconButton
              icon="✓"
              role="checkbox"
              checked={activity.completed}
              label={
                activity.completed
                  ? `Desmarcar ${activity.name} como concluída`
                  : `Marcar ${activity.name} como concluída`
              }
              onPress={onToggleCompleted}
            />
            <IconButton icon="✎" label={`Editar ${activity.name}`} onPress={onEdit} />
            <IconButton
              icon="✕"
              tone="danger"
              label={`Remover ${activity.name}`}
              onPress={() => setConfirmingRemoval(true)}
            />
          </View>
        </View>
      )}
    </Card>
  );
}

/** Small round icon button for the activity card (check, edit, remove). */
function IconButton({
  icon,
  label,
  onPress,
  tone = 'primary',
  role = 'button',
  checked,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'danger';
  role?: 'button' | 'checkbox';
  checked?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={role === 'checkbox' ? { checked: !!checked } : undefined}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        checked ? styles.iconButtonChecked : null,
        pressed ? styles.pressed : null,
      ]}>
      <Text
        style={[
          styles.iconText,
          tone === 'danger' ? styles.iconTextDanger : null,
          checked ? styles.onStrong : null,
        ]}>
        {icon}
      </Text>
    </Pressable>
  );
}

function SmallButton({
  label,
  onPress,
  tone = 'primary',
  filled = false,
}: {
  label: string;
  onPress: () => void;
  tone?: 'primary' | 'danger';
  filled?: boolean;
}) {
  const toneColor = tone === 'danger' ? dangerColor : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        { borderColor: toneColor },
        filled ? { backgroundColor: toneColor } : null,
        pressed ? styles.pressed : null,
      ]}>
      <Text style={[styles.smallButtonText, { color: filled ? colors.surface : toneColor }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const dangerColor = '#C2453A';

const styles = StyleSheet.create({
  formTitle: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
  },
  label: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  hintText: {
    color: colors.muted,
    fontSize: 13,
    marginTop: -4,
  },
  subjectField: {
    gap: 6,
  },
  subjectButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  subjectValue: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
  },
  subjectPlaceholder: {
    color: colors.muted,
  },
  subjectChevron: {
    color: colors.muted,
    fontSize: 16,
  },
  subjectList: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  subjectOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  subjectOptionSelected: {
    backgroundColor: colors.primarySoft,
  },
  subjectOptionText: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
  },
  subjectTag: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  dateQuick: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressedQuick: {
    opacity: 0.7,
  },
  dateField: {
    flex: 1,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityOption: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  prioritySelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  priorityText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  priorityTextSelected: {
    color: colors.primary,
  },
  error: {
    color: '#A64B3F',
    fontSize: 14,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: -10,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  countText: {
    color: colors.muted,
    fontSize: 13,
  },
  activityCard: {
    gap: 14,
  },
  activityHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  activityMark: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityMarkText: {
    color: '#0A8F99',
    fontSize: 17,
    fontWeight: '700',
  },
  activityCopy: {
    flex: 1,
    gap: 4,
  },
  activityTitle: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  priorityTag: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    fontWeight: '600',
  },
  highTag: {
    color: '#9A493E',
    backgroundColor: '#F8E8E4',
  },
  mediumTag: {
    color: '#856529',
    backgroundColor: '#F7F0D9',
  },
  lowTag: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  activityCardDone: {
    opacity: 0.6,
  },
  activityMarkDone: {
    backgroundColor: colors.primary,
  },
  doneTitle: {
    textDecorationLine: 'line-through',
  },
  onStrong: {
    color: colors.surface,
  },
  activityCardEditing: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  detailsText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  priorityInRow: {
    alignSelf: 'center',
  },
  focusBox: {
    gap: 6,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
  },
  focusTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  focusSubtitle: {
    marginTop: 6,
  },
  focusSlot: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  focusLine: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  iconActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.silver,
    backgroundColor: colors.surface,
  },
  iconButtonChecked: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  iconText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  iconTextDanger: {
    color: dangerColor,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  smallButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  smallButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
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
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  encouragement: {
    backgroundColor: colors.accentSoft,
    borderColor: '#F0DED4',
  },
  encouragementTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  prototypeNote: {
    color: colors.muted,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
  },
});
