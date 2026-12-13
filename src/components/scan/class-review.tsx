'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { CoursePicker } from '@/components/classroom-ui';
import { TimeField } from '@/components/date-time-field';
import { useKeepFocusedInputVisible } from '@/components/keyboard';
import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import { SHORT_WEEKDAY_LABELS, WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/schedule';
import type { DraftClass, ReviewField } from '@/lib/scanner/types';
import { oneHourAfter, rangeProblem } from '@/lib/time';

export function needsReview(item: DraftClass) {
  return item.uncertain.length > 0 || item.issues.length > 0;
}

/** One class in the review list. Fields the reader isn't sure about are highlighted. */
export function ClassReviewCard({
  item,
  courseName,
  onPress,
}: {
  item: DraftClass;
  /** The Google Classroom class linked to this subject, if any. */
  courseName?: string;
  onPress: () => void;
}) {
  const flagged = (field: ReviewField) => item.uncertain.includes(field);
  const details = (
    [
      { field: 'location', text: item.location ?? '' },
      { field: 'professor', text: item.professor ?? '' },
    ] satisfies { field: ReviewField; text: string }[]
  ).filter((d) => d.text);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.start} às ${item.end}${needsReview(item) ? ', precisa conferir' : ''}. Toque para editar.`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, needsReview(item) ? styles.cardFlagged : null, pressed ? styles.pressed : null]}>
      <View style={styles.timeColumn}>
        <Text style={[styles.time, flagged('start') ? styles.flag : null]}>{item.start}</Text>
        <Text style={[styles.time, flagged('end') ? styles.flag : null]}>{item.end}</Text>
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, flagged('title') ? styles.flag : null]}>{item.title}</Text>
        {details.length ? (
          <Text style={styles.details}>
            {details.map((d, i) => (
              <Text key={d.field} style={flagged(d.field) ? styles.flag : null}>
                {i ? ' · ' : ''}
                {d.text}
              </Text>
            ))}
          </Text>
        ) : null}
        {item.notes ? <Text style={styles.details}>{item.notes}</Text> : null}
        {courseName ? <Text style={styles.course}>🏫 {courseName}</Text> : null}
        {flagged('weekday') ? <Text style={styles.issue}>Confira o dia da semana.</Text> : null}
        {item.issues.map((issue) => (
          <Text key={issue} style={styles.issue}>
            {issue}
          </Text>
        ))}
      </View>
      <Text style={styles.editLink}>{needsReview(item) ? 'Conferir' : 'Editar'}</Text>
    </Pressable>
  );
}

/** Edit, confirm or remove a class read from the print (or add one the reader missed). */
export function ClassReviewEditor({
  item,
  courseId: initialCourseId = null,
  onCancel,
  onSave,
  onRemove,
}: {
  item: DraftClass | null;
  /** Google Classroom class linked to this subject (suggested by name when not chosen yet). */
  courseId?: string | null;
  onCancel: () => void;
  onSave: (item: DraftClass, courseId: string | null) => void;
  onRemove: (id: string) => void;
}) {
  const [courseId, setCourseId] = useState<string | null>(initialCourseId);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);
  const isNew = item === null;
  const [title, setTitle] = useState(item?.title ?? '');
  const [weekday, setWeekday] = useState<Weekday>(item?.weekday ?? 'mon');
  const [start, setStart] = useState(item?.start ?? '');
  const [end, setEnd] = useState(item?.end ?? '');
  const [location, setLocation] = useState(item?.location ?? '');
  const [professor, setProfessor] = useState(item?.professor ?? '');
  const [error, setError] = useState('');
  const flagged = (field: ReviewField) => item?.uncertain.includes(field) ?? false;

  function submit() {
    if (!title.trim()) return setError('Dê um nome à aula.');
    const problem = rangeProblem(start, end);
    if (problem) return setError(problem);
    onSave(
      {
      id: item?.id ?? `manual-${Date.now().toString(36)}`,
      title: title.trim(),
      weekday,
      start,
      end,
      location: location.trim() || undefined,
      professor: professor.trim() || undefined,
      notes: item?.notes,
      source: item?.source ?? 'manual',
      // Saved by the student = confirmed.
      uncertain: [],
      issues: [],
      },
      courseId,
    );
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
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              {isNew ? 'Adicionar aula' : 'Conferir aula'}
            </Text>
            {item?.uncertain.length ? (
              <Text style={styles.sheetHint}>Os campos em amarelo foram difíceis de ler. Confira com o print.</Text>
            ) : null}
            {item?.issues.map((issue) => (
              <Text key={issue} style={styles.issue}>
                {issue}
              </Text>
            ))}

            <View style={flagged('title') ? styles.flagBox : null}>
              <TextField label="Disciplina" value={title} onChangeText={setTitle} placeholder="Ex.: Cálculo I" />
            </View>

            <View style={[styles.fieldGroup, flagged('weekday') ? styles.flagBox : null]}>
              <Text style={styles.fieldLabel}>Dia da semana</Text>
              <View style={styles.weekdayChips}>
                {WEEKDAYS.map((day) => (
                  <Pressable
                    key={day}
                    accessibilityRole="radio"
                    accessibilityLabel={WEEKDAY_LABELS[day]}
                    accessibilityState={{ checked: weekday === day }}
                    onPress={() => setWeekday(day)}
                    style={[styles.chip, weekday === day ? styles.chipSelected : null]}>
                    <Text style={[styles.chipText, weekday === day ? styles.chipTextSelected : null]}>
                      {SHORT_WEEKDAY_LABELS[day]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.timeFields}>
              <View style={[styles.timeField, flagged('start') ? styles.flagBox : null]}>
                <TimeField label="Começa" placeholder="Início" value={start} onChange={setStart} />
              </View>
              <View style={[styles.timeField, flagged('end') ? styles.flagBox : null]}>
                <TimeField
                  label="Termina"
                  placeholder="Fim"
                  value={end}
                  onChange={setEnd}
                  defaultTime={oneHourAfter(start)}
                />
              </View>
            </View>

            <View style={flagged('location') ? styles.flagBox : null}>
              <TextField label="Sala (opcional)" value={location} onChangeText={setLocation} placeholder="Ex.: LAB05" />
            </View>
            <View style={flagged('professor') ? styles.flagBox : null}>
              <TextField label="Professor(a) (opcional)" value={professor} onChangeText={setProfessor} />
            </View>

            <CoursePicker value={courseId} onChange={setCourseId} />

            {error ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            ) : null}

            <ActionButton label={isNew ? 'Adicionar' : 'Confirmar'} onPress={submit} />
            {!isNew ? (
              <ActionButton label="Remover esta aula" variant="secondary" onPress={() => onRemove(item.id)} />
            ) : null}
            <ActionButton label="Cancelar" variant="quiet" onPress={onCancel} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}


const styles = themedStyles(() => ({
  course: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cardFlagged: {
    borderColor: colors.sand,
  },
  pressed: {
    opacity: 0.7,
  },
  timeColumn: {
    width: 48,
    gap: 2,
  },
  time: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
    alignSelf: 'flex-start',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
    alignSelf: 'flex-start',
  },
  details: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  flag: {
    backgroundColor: colors.warningSoft,
  },
  issue: {
    color: colors.accent,
    fontSize: 13,
    lineHeight: 18,
  },
  editLink: {
    color: colors.primary,
    fontSize: 13,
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
  sheetTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  sheetHint: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  flagBox: {
    padding: 8,
    margin: -8,
    borderRadius: 12,
    backgroundColor: colors.warningSoft,
  },
  fieldGroup: {
    gap: 8,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  weekdayChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    minWidth: 52,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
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
  errorText: {
    color: colors.accent,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
}));
