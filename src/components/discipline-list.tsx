'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Card, colors, themedStyles } from '@/components/mvp-ui';
import { SubjectLinkButtons } from '@/components/subject-link-buttons';
import { LinkedText } from '@/components/linked-text';
import { emojiOr } from '@/lib/emoji';
import { useActivities, type Activity, type Priority } from '@/lib/activities';
import { formatDeadline, formatDueInput, toISODate } from '@/lib/dates';
import { deadlineOf } from '@/lib/focus-time';
import {
  SHORT_WEEKDAY_LABELS,
  subjectKey,
  WEEKDAYS,
  type ClassEvent,
} from '@/lib/schedule-model';
import { useClassroom, type SyncSummary } from '@/lib/classroom';
import { classroomErrorMessage } from '@/lib/google-classroom';
import { otherLinks, useSubjectLinks } from '@/lib/subject-links';

const PRIORITY_DOT: Record<Priority, string> = { Alta: '🔴', Média: '🟡', Baixa: '🔵' };

type Discipline = {
  key: string;
  name: string;
  /** Only one-off events (no weekly class): shown as an event, not a class. */
  isEvent: boolean;
  /** Weekly slots (Monday first), then upcoming one-off dates. */
  slots: ClassEvent[];
  rooms: string[];
  professors: string[];
  /** Chosen for the subject, if any. */
  emoji?: string;
  pending: Activity[];
  done: number;
};

const unique = (values: (string | undefined)[]) =>
  [...new Set(values.map((value) => value?.trim()).filter((value): value is string => !!value))];

/**
 * One entry per class or event name: its weekly slots and upcoming one-off dates, plus any
 * subject an activity points to. Editing lives here (the day's list only cancels).
 */
function buildDisciplines(events: ClassEvent[], activities: Activity[]): Discipline[] {
  const today = toISODate();
  const byKey = new Map<string, { name: string; slots: ClassEvent[] }>();
  for (const event of events) {
    if (event.date && event.date < today) continue;
    const key = subjectKey(event.title);
    if (!key) continue;
    const entry = byKey.get(key) ?? { name: event.title.trim(), slots: [] };
    entry.slots.push(event);
    byKey.set(key, entry);
  }
  for (const activity of activities) {
    const key = activity.subject ? subjectKey(activity.subject) : '';
    if (key && !byKey.has(key)) byKey.set(key, { name: activity.subject!.trim(), slots: [] });
  }

  return [...byKey.entries()]
    .map(([key, { name, slots }]) => {
      const own = activities.filter((a) => a.subject && subjectKey(a.subject) === key);
      const sorted = [...slots].sort(
        (a, b) =>
          Number(!!a.date) - Number(!!b.date) ||
          (a.date ?? '').localeCompare(b.date ?? '') ||
          WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) ||
          a.start.localeCompare(b.start),
      );
      return {
        key,
        name,
        isEvent: sorted.length > 0 && sorted.every((slot) => slot.date),
        emoji: sorted.find((slot) => slot.emoji)?.emoji,
        slots: sorted,
        rooms: unique(sorted.map((slot) => slot.location)),
        professors: unique(sorted.map((slot) => slot.professor)),
        pending: own
          .filter((a) => !a.completed)
          .sort((a, b) => deadlineOf(a).getTime() - deadlineOf(b).getTime()),
        done: own.filter((a) => a.completed).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** "Disciplinas": everything about each class in one place, each card opening on tap. */
export function DisciplineList({
  events,
  onEditSlot,
}: {
  events: ClassEvent[];
  /** Opens the event editor (where the class's links are set). */
  onEditSlot: (event: ClassEvent) => void;
}) {
  const { activities } = useActivities();
  const classroom = useClassroom();
  const [syncMessage, setSyncMessage] = useState('');
  const disciplines = buildDisciplines(events, activities);
  if (!disciplines.length) return null;
  const canSync = classroom.connected && Object.keys(classroom.links).length > 0;

  async function sync() {
    setSyncMessage('');
    try {
      setSyncMessage(describeSync(await classroom.syncActivities()));
    } catch (error) {
      setSyncMessage(classroomErrorMessage(error));
    }
  }

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Disciplinas
        </Text>
        {canSync ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Buscar atividades no Google Classroom"
            disabled={classroom.isBusy}
            hitSlop={6}
            onPress={sync}
            style={({ pressed }) => [styles.syncButton, pressed || classroom.isBusy ? styles.pressed : null]}>
            <Text style={styles.syncText}>{classroom.isBusy ? 'Buscando…' : '↻ Classroom'}</Text>
          </Pressable>
        ) : null}
      </View>
      {syncMessage ? (
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          {syncMessage}
        </Text>
      ) : null}
      {disciplines.map((discipline) => (
        <DisciplineCard key={discipline.key} discipline={discipline} onEditSlot={onEditSlot} />
      ))}
    </View>
  );
}

function describeSync({ added, updated, withoutDueDate }: SyncSummary) {
  const parts = [
    added ? `${added} ${added === 1 ? 'atividade nova' : 'atividades novas'}` : 'nenhuma atividade nova',
    updated ? `${updated} ${updated === 1 ? 'atualizada' : 'atualizadas'}` : null,
    withoutDueDate ? `${withoutDueDate} sem prazo ${withoutDueDate === 1 ? 'ficou' : 'ficaram'} de fora` : null,
  ];
  return `Classroom: ${parts.filter(Boolean).join(' · ')}.`;
}

function DisciplineCard({
  discipline,
  onEditSlot,
}: {
  discipline: Discipline;
  onEditSlot: (event: ClassEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  // Several times: the pencil first asks which one to edit.
  const [choosing, setChoosing] = useState(false);
  const links = useSubjectLinks().linksFor(discipline.name);
  const hasLinks = !!links.classroom || otherLinks(links).length > 0;
  const days = unique(
    discipline.slots.map((slot) =>
      slot.date ? formatDueInput(slot.date).slice(0, 5) : SHORT_WEEKDAY_LABELS[slot.weekday],
    ),
  );
  const summary = [
    days.length ? days.join(', ') : null,
    discipline.pending.length
      ? `${discipline.pending.length} ${discipline.pending.length === 1 ? 'atividade pendente' : 'atividades pendentes'}`
      : 'nenhuma atividade pendente',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${discipline.name}. ${summary}`}
        accessibilityHint={open ? 'Toque para recolher' : 'Toque para ver detalhes'}
        onPress={() => {
          setOpen((value) => !value);
          setChoosing(false);
        }}
        style={({ pressed }) => [styles.header, pressed ? styles.pressed : null]}>
        <View style={styles.icon}>
          <Text style={styles.iconText}>{emojiOr(discipline.emoji, discipline.isEvent ? 'event' : 'subject')}</Text>
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.name}>{discipline.name}</Text>
          <Text style={styles.muted}>{summary}</Text>
        </View>
        <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>

      {open ? (
        <View style={styles.body}>
          {discipline.slots.length ? (
            <Block title="Horários">
              {discipline.slots.map((slot) => (
                <View key={slot.id} style={styles.slotRow}>
                  <Text style={[styles.line, styles.slotText]}>
                    {slot.date ? formatDueInput(slot.date).slice(0, 5) : SHORT_WEEKDAY_LABELS[slot.weekday]} ·{' '}
                    {slot.start}–{slot.end}
                    {slot.everyOtherWeekFrom ? ' · a cada 15 dias' : ''}
                    {slot.location ? ` · ${slot.location}` : ''}
                  </Text>
                </View>
              ))}
            </Block>
          ) : null}

          {discipline.professors.length ? (
            <Block title={discipline.professors.length === 1 ? 'Professor(a)' : 'Professores'}>
              <Text style={styles.line}>{discipline.professors.join(', ')}</Text>
            </Block>
          ) : null}

          {discipline.rooms.length ? (
            <Block title={discipline.rooms.length === 1 ? 'Sala' : 'Salas'}>
              <LinkedText style={styles.line}>{discipline.rooms.join(', ')}</LinkedText>
            </Block>
          ) : null}

          <Block title="Atividades">
            {discipline.pending.length ? (
              discipline.pending.map((activity) => (
                <Text key={activity.id} style={styles.line}>
                  {PRIORITY_DOT[activity.priority]} {activity.name}
                  <Text style={styles.muted}>
                    {' '}
                    · {formatDeadline(activity.dueDate, activity.dueTime)}
                  </Text>
                </Text>
              ))
            ) : (
              <Text style={styles.muted}>Nenhuma atividade pendente.</Text>
            )}
            {discipline.done ? (
              <Text style={styles.muted}>
                ✓ {discipline.done} {discipline.done === 1 ? 'concluída' : 'concluídas'}
              </Text>
            ) : null}
          </Block>

          {hasLinks ? (
            <Block title="Links da turma">
              <SubjectLinkButtons subject={discipline.name} />
            </Block>
          ) : null}
        </View>
      ) : null}

      {/* Editing: a small pencil at the bottom right of the card. */}
      {open && discipline.slots.length ? (
        <View style={styles.footer}>
          {choosing ? (
            <View style={styles.chooser}>
              <Text style={styles.muted}>Qual horário editar?</Text>
              {discipline.slots.map((slot) => (
                <Pressable
                  key={slot.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setChoosing(false);
                    onEditSlot(slot);
                  }}
                  style={({ pressed }) => [styles.chooserOption, pressed ? styles.pressed : null]}>
                  <Text style={styles.chooserText}>
                    {slot.date ? formatDueInput(slot.date).slice(0, 5) : SHORT_WEEKDAY_LABELS[slot.weekday]} ·{' '}
                    {slot.start}–{slot.end}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={choosing ? 'Fechar a escolha de horário' : `Editar ${discipline.name}`}
            hitSlop={8}
            onPress={() =>
              discipline.slots.length === 1 ? onEditSlot(discipline.slots[0]) : setChoosing((value) => !value)
            }
            style={({ pressed }) => [styles.pencil, choosing ? styles.pencilOn : null, pressed ? styles.pressed : null]}>
            <Text style={[styles.pencilText, choosing ? styles.pencilTextOn : null]}>{choosing ? '✕' : '✎'}</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.block}>
      <Text style={styles.blockTitle}>{title}</Text>
      {children}
    </View>
  );
}

const styles = themedStyles(() => ({
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  syncButton: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: colors.primarySoft,
  },
  syncText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: {
    opacity: 0.7,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  iconText: {
    fontSize: 20,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  name: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  muted: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  chevron: {
    color: colors.muted,
    fontSize: 18,
  },
  body: {
    gap: 14,
    paddingTop: 4,
  },
  block: {
    gap: 4,
  },
  blockTitle: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  line: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slotText: {
    flex: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: -8,
  },
  chooser: {
    flex: 1,
    gap: 6,
  },
  chooserOption: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
  },
  chooserText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  pencil: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pencilOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  pencilText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  pencilTextOn: {
    fontSize: 14,
  },
}));
