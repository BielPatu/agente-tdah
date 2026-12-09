import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DateField, TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import { useActivities, type Activity, type Priority } from '@/lib/activities';
import { formatDeadline, formatDueInput, parseDueInput } from '@/lib/dates';
import { compareTimes, normalizeTime } from '@/lib/time';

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
  const [error, setError] = useState('');

  // Arriving from an "end of class" notification: open the form already filled in.
  const params = useLocalSearchParams<{ draft?: string; subject?: string; due?: string }>();
  const [handledDraft, setHandledDraft] = useState<string | undefined>();
  // Came from the notification: put the cursor in "Nome" so the student can type right away.
  const [focusName, setFocusName] = useState(false);
  if (params.draft && params.draft !== handledDraft) {
    setHandledDraft(params.draft);
    setFocusName(true);
    setEditingId(null);
    setName(params.subject ? `${params.subject}: ` : '');
    setDue(params.due ? formatDueInput(params.due) : '');
    setDueTime('');
    setPriority('Média');
    setDetails('');
    setError('');
    setIsFormOpen(true);
  }

  function resetForm() {
    setName('');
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
          <Text style={styles.label}>Deadline</Text>
          <DateField label="Data" value={due} onChange={setDue} />
          <TimeField
            label="Horário limite"
            placeholder="Sem horário"
            value={dueTime}
            onChange={setDueTime}
            defaultTime="23:59"
            clearable
          />
          <Text style={styles.hintText}>O horário limite é opcional.</Text>
          <View style={styles.priorityRow}>
            {[
              { label: 'Hoje', value: 'hoje' },
              { label: 'Amanhã', value: 'amanhã' },
            ].map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={`Deadline: ${option.label}`}
                onPress={() => setDue(formatDueInput(parseDueInput(option.value)!))}
                style={styles.priorityOption}>
                <Text style={styles.priorityText}>{option.label}</Text>
              </Pressable>
            ))}
          </View>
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

function ActivityCard({
  activity,
  isBeingEdited,
  onEdit,
  onRemove,
  onToggleCompleted,
}: {
  activity: Activity;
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
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: activity.completed }}
          accessibilityLabel={`Marcar ${activity.name} como concluída`}
          hitSlop={6}
          onPress={onToggleCompleted}
          style={[styles.activityMark, activity.completed ? styles.activityMarkDone : null]}>
          <Text style={[styles.activityMarkText, activity.completed ? styles.onStrong : null]}>
            {activity.completed ? '✓' : 'A'}
          </Text>
        </Pressable>
        <View style={styles.activityCopy}>
          <Text style={[styles.activityTitle, activity.completed ? styles.doneTitle : null]}>
            {activity.name}
          </Text>
          <Text style={styles.secondaryText}>
            Deadline: {formatDeadline(activity.dueDate, activity.dueTime)}
            {activity.completed ? ' · Concluída' : ''}
          </Text>
        </View>
      </View>
      {activity.details ? <Text style={styles.detailsText}>{activity.details}</Text> : null}
      <Text style={[styles.priorityTag, priorityStyle]}>Prioridade {activity.priority.toLowerCase()}</Text>

      {confirmingRemoval ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>Remover “{activity.name}”?</Text>
          <View style={styles.actionsRow}>
            <SmallButton label="Cancelar" onPress={() => setConfirmingRemoval(false)} />
            <SmallButton label="Remover" tone="danger" filled onPress={onRemove} />
          </View>
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <SmallButton label="Editar" onPress={onEdit} />
          <SmallButton label="Remover" tone="danger" onPress={() => setConfirmingRemoval(true)} />
        </View>
      )}
    </Card>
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
