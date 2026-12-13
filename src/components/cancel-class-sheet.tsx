'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton, colors, themedStyles } from '@/components/mvp-ui';
import { addDays, formatDueInput, fromISODate, toISODate } from '@/lib/dates';
import {
  occursOn,
  SHORT_WEEKDAY_LABELS,
  subjectKey,
  todayWeekday,
  useSchedule,
  type ClassEvent,
} from '@/lib/schedule';

/** How far ahead "várias aulas seguidas" looks for the next classes. */
const SEARCH_DAYS = 365;
const MAX_SERIES = 30;

type Choice = 'one' | 'series' | 'all';
type Occurrence = { eventId: string; date: string; start: string };

/** The next `count` classes of the same subject from `from` on (this one first). */
function nextOccurrences(sameSubject: ClassEvent[], from: string, count: number): Occurrence[] {
  const result: Occurrence[] = [];
  for (let offset = 0; offset < SEARCH_DAYS && result.length < count; offset++) {
    const day = addDays(fromISODate(from), offset);
    const iso = toISODate(day);
    const weekday = todayWeekday(day);
    const onDay = sameSubject
      .filter((event) => occursOn(event, iso, weekday))
      .filter((event) => !event.cancelledDates?.includes(iso))
      .sort((a, b) => a.start.localeCompare(b.start));
    for (const event of onDay) {
      if (result.length < count) result.push({ eventId: event.id, date: iso, start: event.start });
    }
  }
  return result;
}

const shortDate = (iso: string) => {
  const date = fromISODate(iso);
  return `${SHORT_WEEKDAY_LABELS[todayWeekday(date)]} ${formatDueInput(iso).slice(0, 5)}`;
};

/**
 * Tapping a class in the day's list: call it off on that day, the next few classes of the
 * subject, or every class of it. A called-off day can be brought back.
 */
export function CancelClassSheet({
  event,
  date,
  onClose,
}: {
  event: ClassEvent;
  /** "YYYY-MM-DD" of the day it was tapped on. */
  date: string;
  onClose: () => void;
}) {
  const { events, cancelOccurrences, restoreOccurrence, removeEvents } = useSchedule();
  const [choice, setChoice] = useState<Choice>('one');
  const [count, setCount] = useState(2);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');

  const isOneOff = !!event.date;
  const noun = isOneOff ? 'evento' : 'aula';
  const key = subjectKey(event.title);
  const sameSubject = events.filter((e) => subjectKey(e.title) === key);
  const isCancelled = !!event.cancelledDates?.includes(date);
  const series = nextOccurrences(sameSubject, date, count);
  const lastOfSeries = series[series.length - 1];

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError('');
    try {
      await action();
      onClose();
    } catch (e) {
      console.error('[agenda] cancel failed', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsBusy(false);
    }
  }

  function confirm() {
    if (choice === 'one') return run(() => cancelOccurrences([{ eventId: event.id, date }]));
    if (choice === 'series') return run(() => cancelOccurrences(series));
    return run(() => removeEvents(sameSubject.map((e) => e.id)));
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.title}>
              {event.title}
            </Text>
            <Text style={styles.muted}>
              {shortDate(date)} · {event.start}–{event.end}
            </Text>

            {isCancelled ? (
              <>
                <View style={styles.notice}>
                  <Text style={styles.noticeText}>
                    {isOneOff ? 'Este evento está cancelado.' : 'Esta aula está cancelada neste dia.'}
                  </Text>
                </View>
                <ActionButton
                  label={isBusy ? 'Salvando…' : '↩ Desfazer cancelamento'}
                  disabled={isBusy}
                  onPress={() => run(() => restoreOccurrence(event.id, date))}
                />
              </>
            ) : (
              <>
                <Option
                  selected={choice === 'one'}
                  title={`Cancelar só ${isOneOff ? 'este evento' : 'esta aula'}`}
                  description={`Só em ${shortDate(date)}. As outras continuam.`}
                  onPress={() => setChoice('one')}
                />
                {sameSubject.length > 1 || !isOneOff ? (
                  <Option
                    selected={choice === 'series'}
                    title={`Cancelar várias ${noun === 'aula' ? 'aulas' : 'vezes'} seguidas`}
                    description={
                      lastOfSeries
                        ? `${series.length} ${series.length === 1 ? noun : `${noun}s`}: de ${shortDate(date)} até ${shortDate(lastOfSeries.date)}.`
                        : ''
                    }
                    onPress={() => setChoice('series')}>
                    {choice === 'series' ? (
                      <View style={styles.stepper}>
                        <StepButton
                          label="−"
                          accessibilityLabel="Uma a menos"
                          disabled={count <= 2}
                          onPress={() => setCount((n) => Math.max(2, n - 1))}
                        />
                        <Text style={styles.stepValue} accessibilityLiveRegion="polite">
                          {series.length}
                        </Text>
                        <StepButton
                          label="+"
                          accessibilityLabel="Uma a mais"
                          disabled={count >= MAX_SERIES || series.length < count}
                          onPress={() => setCount((n) => Math.min(MAX_SERIES, n + 1))}
                        />
                      </View>
                    ) : null}
                  </Option>
                ) : null}
                <Option
                  selected={choice === 'all'}
                  danger
                  title={`Cancelar todas as ${noun === 'aula' ? 'aulas' : 'ocorrências'} de “${event.title}”`}
                  description={`Apaga ${sameSubject.length === 1 ? 'o horário' : `os ${sameSubject.length} horários`} de “${event.title}” da agenda. Não dá para desfazer.`}
                  onPress={() => setChoice('all')}
                />

                <Pressable
                  accessibilityRole="button"
                  disabled={isBusy}
                  onPress={confirm}
                  style={({ pressed }) => [
                    styles.confirm,
                    choice === 'all' ? styles.confirmDanger : null,
                    pressed || isBusy ? styles.pressed : null,
                  ]}>
                  <Text style={styles.confirmText}>
                    {isBusy
                      ? 'Salvando…'
                      : choice === 'all'
                        ? 'Apagar todas'
                        : choice === 'series'
                          ? `Cancelar ${series.length} ${series.length === 1 ? noun : `${noun}s`}`
                          : `Cancelar ${isOneOff ? 'evento' : 'aula'}`}
                  </Text>
                </Pressable>
              </>
            )}

            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            <Text style={styles.muted}>
              Para mudar nome, horário, sala ou links, use a disciplina em “Disciplinas”.
            </Text>
            <ActionButton label="Voltar" variant="quiet" onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Option({
  selected,
  danger,
  title,
  description,
  onPress,
  children,
}: {
  selected: boolean;
  danger?: boolean;
  title: string;
  description: string;
  onPress: () => void;
  children?: React.ReactNode;
}) {
  const accent = danger ? colors.danger : colors.primary;
  return (
    <View style={[styles.option, selected ? { borderColor: accent, backgroundColor: danger ? colors.dangerSoft : colors.primarySoft } : null]}>
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        onPress={onPress}
        style={styles.optionHeader}>
        <View style={[styles.radio, { borderColor: selected ? accent : colors.silver }]}>
          {selected ? <View style={[styles.radioDot, { backgroundColor: accent }]} /> : null}
        </View>
        <View style={styles.optionCopy}>
          <Text style={[styles.optionTitle, danger ? { color: colors.danger } : null]}>{title}</Text>
          {description ? <Text style={styles.muted}>{description}</Text> : null}
        </View>
      </Pressable>
      {children}
    </View>
  );
}

function StepButton({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.stepButton, disabled ? styles.pressed : null]}>
      <Text style={styles.stepButtonText}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 46, 64, 0.45)',
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: colors.surface,
  },
  content: {
    gap: 12,
    padding: 20,
    paddingBottom: 28,
  },
  title: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  muted: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  notice: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  noticeText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  option: {
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  optionHeader: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  optionCopy: {
    flex: 1,
    gap: 2,
  },
  optionTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginLeft: 32,
  },
  stepButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  stepButtonText: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  stepValue: {
    minWidth: 24,
    textAlign: 'center',
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  confirm: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.primary,
  },
  confirmDanger: {
    backgroundColor: colors.danger,
  },
  confirmText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.5,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '600',
  },
}));
