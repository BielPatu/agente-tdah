'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { colors, themedStyles } from '@/components/mvp-ui';
import { useClassroom } from '@/lib/classroom';
import { GoogleError } from '@/lib/google';
import { classroomErrorMessage } from '@/lib/google-classroom';

function errorText(error: unknown) {
  // In the device log (adb logcat), to tell a missing permission from a blocked account.
  console.warn('[classroom] failed', error);
  if (error instanceof GoogleError) return error.cancelled ? '' : error.message;
  return classroomErrorMessage(error);
}

/**
 * "Conectar com o Google Classroom?": offered the first time the student sets up the timetable
 * (by print or by hand). Once connected or dismissed, it doesn't show again.
 */
export function ClassroomSuggestion() {
  const classroom = useClassroom();
  const [error, setError] = useState('');
  const [justConnected, setJustConnected] = useState(false);

  if (justConnected) {
    return (
      <View style={[styles.card, styles.cardDone]} accessibilityLiveRegion="polite">
        <Text style={styles.title}>🏫 Classroom conectado</Text>
        <Text style={styles.body}>
          {classroom.courses.length
            ? `${classroom.courses.length} ${classroom.courses.length === 1 ? 'turma ativa encontrada' : 'turmas ativas encontradas'}. Ao revisar cada matéria, escolha a turma dela: as atividades da turma vêm para o app.`
            : 'Nenhuma turma ativa encontrada nesta conta Google.'}
        </Text>
      </View>
    );
  }
  if (!classroom.shouldSuggest) return null;

  async function connect() {
    setError('');
    try {
      await classroom.connect();
      setJustConnected(true);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>🏫 Conectar com o Google Classroom?</Text>
      <Text style={styles.body}>
        O Atente busca suas turmas ativas para você ligar cada uma à matéria certa, e traz as
        atividades com prazo de cada turma. Só leitura: o app não muda nada no Classroom.
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={classroom.isBusy}
          onPress={connect}
          style={({ pressed }) => [styles.primary, pressed || classroom.isBusy ? styles.pressed : null]}>
          {classroom.isBusy ? (
            <ActivityIndicator color={colors.surface} />
          ) : (
            <Text style={styles.primaryText}>Conectar</Text>
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={classroom.isBusy}
          onPress={classroom.dismissPrompt}
          style={({ pressed }) => [styles.quiet, pressed ? styles.pressed : null]}>
          <Text style={styles.quietText}>Agora não</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * "Turma no Classroom": picks one of the student's active classes for a subject. Offers to
 * connect when Classroom isn't connected yet.
 */
export function CoursePicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (courseId: string | null) => void;
}) {
  const classroom = useClassroom();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  if (!classroom.isAvailable) return null;

  async function run(work: () => Promise<void>) {
    setError('');
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!classroom.connected) {
    return (
      <View style={styles.field}>
        <Text style={styles.label}>Turma no Classroom</Text>
        <Pressable
          accessibilityRole="button"
          disabled={classroom.isBusy}
          onPress={() => run(classroom.connect)}
          style={({ pressed }) => [styles.button, pressed || classroom.isBusy ? styles.pressed : null]}>
          <Text style={styles.linkText}>
            {classroom.isBusy ? 'Conectando…' : '🏫 Conectar Google Classroom'}
          </Text>
        </Pressable>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    );
  }

  const selected = classroom.courses.find((course) => course.id === value);
  const pick = (courseId: string | null) => {
    onChange(courseId);
    setOpen(false);
  };

  return (
    <View style={styles.field}>
      <Text style={styles.label}>Turma no Classroom</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Turma no Classroom: ${selected?.name ?? 'nenhuma'}`}
        onPress={() => setOpen((current) => !current)}
        style={({ pressed }) => [styles.button, styles.select, pressed ? styles.pressed : null]}>
        <Text style={[styles.value, selected ? null : styles.placeholder]} numberOfLines={1}>
          {selected ? `🏫 ${selected.name}${selected.section ? ` · ${selected.section}` : ''}` : 'Nenhuma'}
        </Text>
        <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.list} accessibilityRole="radiogroup">
          {[null, ...classroom.courses].map((course) => {
            const isSelected = (course?.id ?? null) === (value ?? null);
            return (
              <Pressable
                key={course?.id ?? '__none__'}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected }}
                onPress={() => pick(course?.id ?? null)}
                style={({ pressed }) => [
                  styles.option,
                  isSelected ? styles.optionSelected : null,
                  pressed ? styles.pressed : null,
                ]}>
                <View style={styles.optionCopy}>
                  <Text style={styles.optionText}>{course?.name ?? 'Nenhuma'}</Text>
                  {course?.section || course?.room ? (
                    <Text style={styles.optionDetail}>
                      {[course.section, course.room].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </View>
                {isSelected ? <Text style={styles.check}>✓</Text> : null}
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            disabled={classroom.isBusy}
            onPress={() => run(classroom.refreshCourses)}
            style={({ pressed }) => [styles.option, pressed ? styles.pressed : null]}>
            <Text style={styles.linkText}>
              {classroom.isBusy ? 'Atualizando…' : '↻ Atualizar lista de turmas'}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  card: {
    gap: 8,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    backgroundColor: colors.primarySoft,
  },
  cardDone: {
    borderColor: colors.mint,
    backgroundColor: colors.yellow,
  },
  title: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  primary: {
    minHeight: 44,
    minWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  primaryText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  quiet: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  quietText: {
    color: colors.muted,
    fontSize: 15,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  field: {
    gap: 6,
  },
  label: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  button: {
    minHeight: 50,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  value: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
  },
  placeholder: {
    color: colors.muted,
  },
  chevron: {
    color: colors.muted,
    fontSize: 16,
  },
  linkText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  list: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionSelected: {
    backgroundColor: colors.primarySoft,
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionText: {
    color: colors.ink,
    fontSize: 15,
  },
  optionDetail: {
    color: colors.muted,
    fontSize: 12,
  },
  check: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '700',
  },
}));
