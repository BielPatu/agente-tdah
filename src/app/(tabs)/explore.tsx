'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ActivityHistory } from '@/components/activity-history';
import { ActivityForm, dayLabel, slotLabel, type ActivityDefaults } from '@/components/activity-form';
import { LinkButtons, LinkedText } from '@/components/linked-text';
import { ActionButton, Card, colors, PageHeader, Screen, themedStyles } from '@/components/mvp-ui';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { useActivities, type Activity } from '@/lib/activities';
import { useBusyEvents } from '@/lib/agenda-events';
import { formatDeadline, toISODate } from '@/lib/dates';
import { useDayProgress } from '@/lib/day-progress';
import { emojiOr } from '@/lib/emoji';
import { planFocus, type FocusSuggestion } from '@/lib/focus-plan';
import { formatFocus } from '@/lib/focus-time';
import { useRoutine } from '@/lib/routine';
import { compareTimes } from '@/lib/time';
import { useThemeMode } from '@/lib/theme';

export default function ActivitiesScreen() {
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { activities, updateActivity, removeActivity: deleteActivity } = useActivities();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  // A new key remounts the form with fresh fields (new, editing another, from a notification).
  const [formKey, setFormKey] = useState(0);
  const [defaults, setDefaults] = useState<ActivityDefaults | undefined>();
  // What takes up time (classes and the calendar's timed events), for the focus plan.
  const busyEvents = useBusyEvents();
  const { routine } = useRoutine();
  // What was released from "Hoje" frees its time for focus.
  const { isDismissed } = useDayProgress();

  // Suggested focus periods for every open activity, from the free time and focus periods.
  const focusPlan = useMemo(
    () => planFocus({ activities, events: busyEvents, routine, isDismissedToday: isDismissed }),
    [activities, busyEvents, routine, isDismissed],
  );

  // Arriving from an "end of class" notification: open the form already filled in.
  const params = useLocalSearchParams<{ draft?: string; subject?: string; due?: string }>();
  const [handledDraft, setHandledDraft] = useState<string | undefined>();
  // Came from the notification: put the cursor in "Nome" so the student can type right away.
  const [focusName, setFocusName] = useState(false);
  if (params.draft && params.draft !== handledDraft) {
    setHandledDraft(params.draft);
    setFocusName(true);
    setEditingId(null);
    setDefaults({ subject: params.subject, due: params.due });
    setFormKey((key) => key + 1);
    setIsFormOpen(true);
  }

  function closeForm() {
    setIsFormOpen(false);
    setEditingId(null);
    setDefaults(undefined);
    setFocusName(false);
  }

  function openNewForm() {
    setEditingId(null);
    setDefaults(undefined);
    setFocusName(false);
    setFormKey((key) => key + 1);
    setIsFormOpen(true);
  }

  function startEditing(activity: Activity) {
    setEditingId(activity.id);
    setDefaults(undefined);
    setFocusName(false);
    setFormKey((key) => key + 1);
    setIsFormOpen(true);
  }

  function removeActivity(id: string) {
    deleteActivity(id);
    if (editingId === id) closeForm();
  }

  const sortedActivities = activities
    .filter((activity) => !activity.completed)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || compareTimes(a.dueTime, b.dueTime));
  // Finished ones: the history, most recently done first (older ones without a date: by deadline).
  const finished = activities
    .filter((activity) => activity.completed)
    .sort(
      (a, b) =>
        (b.completedAt ?? '').localeCompare(a.completedAt ?? '') ||
        b.dueDate.localeCompare(a.dueDate),
    );
  const [showHistory, setShowHistory] = useState(false);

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
        <Card key={formKey}>
          <ActivityForm
            activity={activities.find((item) => item.id === editingId) ?? null}
            defaults={defaults}
            autoFocusName={focusName}
            onClose={closeForm}
          />
        </Card>
      ) : null}

      <View style={styles.listHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Próximas
        </Text>
        <Text style={styles.countText}>
          {sortedActivities.length} {sortedActivities.length === 1 ? 'atividade' : 'atividades'}
        </Text>
      </View>

      {activities.length === 0 ? (
        <Text style={styles.emptyText}>Nenhuma atividade por aqui. Que tal adicionar uma?</Text>
      ) : sortedActivities.length === 0 ? (
        <Text style={styles.emptyText}>Tudo concluído por aqui. 🎉</Text>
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

      {finished.length > 0 ? (
        <View style={styles.history}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showHistory }}
            onPress={() => setShowHistory((value) => !value)}
            style={({ pressed }) => [styles.historyHeader, pressed ? styles.historyPressed : null]}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Histórico
            </Text>
            <Text style={styles.countText}>
              {finished.length} {finished.length === 1 ? 'concluída' : 'concluídas'} {showHistory ? '⌃' : '⌄'}
            </Text>
          </Pressable>
          {showHistory ? (
            <ActivityHistory
              activities={finished}
              onReopen={(activity) => updateActivity(activity.id, { completed: false })}
              onRemove={(activity) => removeActivity(activity.id)}
            />
          ) : null}
        </View>
      ) : null}

      <Text style={styles.prototypeNote}>
        Atividades com deadline para hoje também aparecem na aba Hoje.
      </Text>
    </Screen>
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
  // Description, links and the ✓ ✎ ✕ buttons stay folded until the card is opened.
  const [isOpen, setIsOpen] = useState(false);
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
      {/* What it is: the emoji, the name and, under it, the subject. Tap to show the rest. */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        accessibilityHint={isOpen ? 'Toque para recolher' : 'Toque para ver detalhes, concluir, editar ou remover'}
        onPress={() => {
          setIsOpen((open) => !open);
          setConfirmingRemoval(false);
        }}
        style={({ pressed }) => [styles.activityHeading, pressed ? styles.pressedQuick : null]}>
        <View
          importantForAccessibility="no-hide-descendants"
          style={[styles.activityMark, activity.completed ? styles.activityMarkDone : null]}>
          <Text style={styles.activityEmoji}>{emojiOr(activity.emoji, 'activity')}</Text>
          {activity.completed ? (
            <View style={styles.doneBadge}>
              <Text style={styles.doneBadgeText}>✓</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.activityCopy}>
          <Text style={[styles.activityTitle, activity.completed ? styles.doneTitle : null]}>
            {activity.name}
          </Text>
          {activity.subject ? (
            <Text style={styles.subjectLine} numberOfLines={1}>
              {activity.subject}
            </Text>
          ) : null}
        </View>
        <Text style={styles.chevron}>{isOpen ? '⌃' : '⌄'}</Text>
      </Pressable>

      {/* Apart from the title: how urgent, then when. */}
      <View style={styles.metaRow}>
        <Text style={[styles.priorityTag, priorityStyle]}>Prioridade {activity.priority.toLowerCase()}</Text>
        <Text style={[styles.metaChip, activity.completed ? styles.metaChipDone : null]}>
          {activity.completed ? '✓ Concluída' : `📅 ${formatDeadline(activity.dueDate, activity.dueTime)}`}
        </Text>
        {activity.reserved && !activity.completed && activity.reserved.date >= toISODate() ? (
          <Text style={styles.metaChip}>
            🕒 {dayLabel(activity.reserved.date)} {activity.reserved.start}–{activity.reserved.end}
          </Text>
        ) : null}
      </View>
      {isOpen ? (
        <>
          {activity.details ? <LinkedText style={styles.detailsText}>{activity.details}</LinkedText> : null}
          <LinkButtons links={activity.links} />
          <SubjectLinkButtons subject={activity.subject} />
        </>
      ) : null}
      {focus && !activity.completed ? (
        <Text style={styles.focusLine}>
          {focus.slots.length > 0
            ? `🎯 Foco sugerido: ${formatFocus(focus.minutes)} · próximo ${slotLabel(focus.slots[0])}`
            : activity.priority === 'Alta'
              ? '🎯 Sem horário vago ou de foco até a deadline'
              : '🎯 Sem período de foco até a deadline'}
        </Text>
      ) : null}

      {!isOpen ? null : confirmingRemoval ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>Remover “{activity.name}”?</Text>
          <View style={styles.actionsRow}>
            <SmallButton label="Cancelar" onPress={() => setConfirmingRemoval(false)} />
            <SmallButton label="Remover" tone="danger" filled onPress={onRemove} />
          </View>
        </View>
      ) : (
        <View style={styles.footerRow}>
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
  const toneColor = tone === 'danger' ? colors.danger : colors.primary;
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


const styles = themedStyles(() => ({
  formTitle: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  titleText: {
    flex: 1,
  },
  alarmBox: {
    gap: 8,
  },
  alarmToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  checkboxMark: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  linksBox: {
    gap: 8,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  linkRowText: {
    flex: 1,
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  linkRowPath: {
    color: colors.muted,
    fontWeight: '400',
  },
  linkRemove: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkRemoveText: {
    color: colors.muted,
    fontSize: 22,
    fontWeight: '600',
  },
  addLinkButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
  },
  addLinkText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  addLinkConfirm: {
    flex: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  addLinkConfirmText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  flexOne: {
    flex: 1,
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
    color: colors.danger,
    fontSize: 14,
  },
  // The whole history in one box, apart from the activities still to do.
  history: {
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    // A shade darker than the screen, so the box stands out and the white months inside too.
    backgroundColor: colors.subtle,
  },
  // Its own header (not "Próximas"'s, which pulls the list up): centered, with room around it.
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 4,
  },
  historyPressed: {
    opacity: 0.7,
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
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevron: {
    color: colors.muted,
    fontSize: 18,
    fontWeight: '700',
  },
  activityEmoji: {
    fontSize: 26,
  },
  doneBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.primary,
  },
  doneBadgeText: {
    color: colors.surface,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13,
  },
  subjectLine: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  metaChip: {
    overflow: 'hidden',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
    backgroundColor: colors.subtle,
  },
  metaChipDone: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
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
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  mediumTag: {
    color: colors.warning,
    backgroundColor: colors.warningSoft,
  },
  lowTag: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  activityCardDone: {
    opacity: 0.6,
  },
  activityMarkDone: {
    opacity: 0.7,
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
    justifyContent: 'flex-end',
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
    fontWeight: '700',
  },
  iconTextDanger: {
    color: colors.danger,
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
    backgroundColor: colors.dangerSoft,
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
  prototypeNote: {
    color: colors.muted,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
  },
}));
