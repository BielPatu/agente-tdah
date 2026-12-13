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

import { DateField, TimeField } from '@/components/date-time-field';
import { EmojiField } from '@/components/emoji-field';
import { useKeepFocusedInputVisible } from '@/components/keyboard';
import { emojiOr } from '@/lib/emoji';
import { LinkButtons, LinkedText } from '@/components/linked-text';
import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import {
  describeRepeat,
  isAllDay,
  parseLinks,
  REPEAT_LABELS,
  UNIT_LABELS,
  type AgendaEvent,
  type Repeat,
  type RepeatKind,
  type RepeatUnit,
} from '@/lib/agenda-events';
import { formatDueInput, parseDueInput } from '@/lib/dates';
import { normalizeTime, oneHourAfter, rangeProblem } from '@/lib/time';

const REPEAT_KINDS = Object.keys(REPEAT_LABELS) as RepeatKind[];
const UNITS = Object.keys(UNIT_LABELS) as RepeatUnit[];

/** Window for creating or editing one of the calendar's events (not a class). */
export function AgendaEventEditor({
  event,
  defaultDate,
  onCancel,
  onSave,
  onDelete,
}: {
  event: AgendaEvent | null;
  defaultDate: string;
  onCancel: () => void;
  onSave: (event: AgendaEvent) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const isNew = event === null;
  const [title, setTitle] = useState(event?.title ?? '');
  const [emoji, setEmoji] = useState<string | undefined>(event?.emoji);
  const [repeatKind, setRepeatKind] = useState<RepeatKind>(event?.repeat.kind ?? 'once');
  const [every, setEvery] = useState(
    String(event?.repeat.kind === 'custom' ? event.repeat.every : 2),
  );
  const [unit, setUnit] = useState<RepeatUnit>(
    event?.repeat.kind === 'custom' ? event.repeat.unit : 'week',
  );
  const [date, setDate] = useState(formatDueInput(event?.date ?? defaultDate));
  const [start, setStart] = useState(event?.start ?? '');
  const [end, setEnd] = useState(event?.end ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [links, setLinks] = useState((event?.links ?? []).join('\n'));
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);

  async function submit() {
    if (!title.trim()) return setError('Dê um nome ao evento.');
    const isoDate = parseDueInput(date);
    if (!isoDate) return setError('Escolha a data do evento.');

    let repeat: Repeat;
    if (repeatKind === 'custom') {
      const n = Number(every.trim());
      if (!Number.isInteger(n) || n < 1 || n > 99) {
        return setError('Na repetição personalizada, use um número de 1 a 99.');
      }
      repeat = { kind: 'custom', every: n, unit };
    } else {
      repeat = { kind: repeatKind };
    }

    // Period is optional: none = the whole day; only the start = one hour long.
    let startTime: string | undefined;
    let endTime: string | undefined;
    if (start.trim() || end.trim()) {
      startTime = normalizeTime(start) ?? undefined;
      endTime = normalizeTime(end) ?? (startTime ? oneHourAfter(startTime) : undefined);
      if (!startTime) return setError('Escolha o horário de início, ou deixe o período vazio.');
      const problem = rangeProblem(startTime, endTime ?? '');
      if (problem) return setError(problem);
    }

    if (links.trim() && parseLinks(links).length === 0) {
      return setError('Não encontrei nenhum link no que foi colado. Cole um endereço por linha.');
    }

    setError('');
    setIsSaving(true);
    try {
      await onSave({
        id: event?.id ?? `event-${Date.now().toString(36)}`,
        title: title.trim(),
        date: isoDate,
        repeat,
        start: startTime,
        end: endTime,
        location: location.trim() || undefined,
        notes: notes.trim() || undefined,
        links: links.trim() ? parseLinks(links) : undefined,
        emoji,
      });
    } catch (e) {
      console.error('[agenda] failed to save calendar event', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsSaving(false);
    }
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView
            ref={scrollRef}
            onScroll={onScroll}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.sheetContent}>
            <View style={styles.titleRow}>
              <EmojiField value={emoji} kind="event" onChange={setEmoji} label="Emoji do evento" />
              <Text accessibilityRole="header" style={[styles.sheetTitle, styles.titleText]}>
                {isNew ? 'Novo evento' : 'Editar evento'}
              </Text>
            </View>

            <TextField
              label="Nome"
              placeholder="Ex.: Consulta, prova, aniversário"
              value={title}
              onChangeText={setTitle}
            />

            <Text style={styles.fieldLabel}>Repetição</Text>
            <View style={styles.chips}>
              {REPEAT_KINDS.map((kind) => (
                <Chip
                  key={kind}
                  label={REPEAT_LABELS[kind]}
                  selected={repeatKind === kind}
                  onPress={() => setRepeatKind(kind)}
                />
              ))}
            </View>
            {repeatKind === 'custom' ? (
              <View style={styles.customRow}>
                <Text style={styles.customText}>A cada</Text>
                <View style={styles.everyField}>
                  <TextField
                    label="Quantidade"
                    value={every}
                    onChangeText={(text) => setEvery(text.replace(/\D/g, '').slice(0, 2))}
                    keyboardType="number-pad"
                    maxLength={2}
                  />
                </View>
                <View style={styles.unitChips}>
                  {UNITS.map((u) => (
                    <Chip
                      key={u}
                      label={UNIT_LABELS[u][Number(every) === 1 ? 0 : 1]}
                      selected={unit === u}
                      onPress={() => setUnit(u)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <DateField
              label={repeatKind === 'once' ? 'Data' : 'Primeira data'}
              value={date}
              onChange={setDate}
            />

            <Text style={styles.fieldLabel}>Período (opcional)</Text>
            <Text style={styles.secondaryText}>Sem horário, o evento vale para o dia todo.</Text>
            <View style={styles.timeFields}>
              <View style={styles.timeField}>
                <TimeField label="Começa" placeholder="Início" value={start} onChange={setStart} clearable />
              </View>
              <View style={styles.timeField}>
                <TimeField
                  label="Termina"
                  placeholder="Fim"
                  value={end}
                  onChange={setEnd}
                  defaultTime={oneHourAfter(start)}
                  clearable
                />
              </View>
            </View>

            <TextField
              label="Local (opcional)"
              placeholder="Ex.: Clínica, auditório"
              value={location}
              onChangeText={setLocation}
            />
            <TextField label="Observações (opcional)" value={notes} onChangeText={setNotes} multiline />
            <TextField
              label="Links (opcional)"
              placeholder="Cole um endereço por linha"
              value={links}
              onChangeText={setLinks}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              multiline
            />

            {error ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            ) : null}

            <ActionButton
              label={isSaving ? 'Salvando…' : isNew ? 'Adicionar ao calendário' : 'Salvar alterações'}
              onPress={submit}
              disabled={isSaving}
            />

            {!isNew ? (
              confirmDelete ? (
                <View style={styles.confirmBox}>
                  <Text style={styles.confirmText}>
                    Excluir “{event.title}”
                    {event.repeat.kind === 'once' ? '' : ' e todas as repetições'}?
                  </Text>
                  <View style={styles.row}>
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

/** A calendar event in the day's list; tap to edit it. */
export function AgendaEventCard({ event, onPress }: { event: AgendaEvent; onPress: () => void }) {
  const allDay = isAllDay(event);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${allDay ? 'dia todo' : `${event.start} até ${event.end}`}`}
      accessibilityHint="Toque para editar"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}>
      <View style={styles.stripe} />
      <View style={styles.time}>
        {allDay ? (
          <Text style={styles.allDay}>Dia todo</Text>
        ) : (
          <>
            <Text style={styles.start}>{event.start}</Text>
            <Text style={styles.end}>{event.end}</Text>
          </>
        )}
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>
          {emojiOr(event.emoji, 'event')} {event.title}
        </Text>
        {event.location ? <LinkedText style={styles.secondaryText}>{event.location}</LinkedText> : null}
        {event.notes ? <LinkedText style={styles.notes}>{event.notes}</LinkedText> : null}
        <LinkButtons links={event.links} />
        <View style={styles.tags}>
          <Text style={[styles.tag, styles.tagEvent]}>Evento</Text>
          <Text style={[styles.tag, styles.tagNeutral]}>{describeRepeat(event.repeat)}</Text>
        </View>
      </View>
      <Text style={styles.editHint}>Editar</Text>
    </Pressable>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.chip, selected ? styles.chipSelected : null]}>
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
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
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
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
  customRow: {
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
  },
  customText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  everyField: {
    width: 120,
  },
  unitChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  timeFields: {
    flexDirection: 'row',
    gap: 12,
  },
  timeField: {
    flex: 1,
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
    flex: 1,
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
  pressed: {
    opacity: 0.75,
  },
  card: {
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
  stripe: {
    width: 5,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: colors.navySoft,
  },
  time: {
    width: 48,
    gap: 2,
  },
  start: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  end: {
    color: colors.muted,
    fontSize: 13,
  },
  allDay: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  body: {
    flex: 1,
    gap: 4,
  },
  title: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  notes: {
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
  tagEvent: {
    color: colors.warning,
    backgroundColor: colors.warningSoft,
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
}));
