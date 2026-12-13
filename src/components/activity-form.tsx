'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { DateField, TimeField } from '@/components/date-time-field';
import { EmojiField } from '@/components/emoji-field';
import { linkHost } from '@/components/linked-text';
import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import { useActivities, type Activity, type Priority, type ReservedSlot } from '@/lib/activities';
import { parseLinks, useBusyEvents } from '@/lib/agenda-events';
import { createAlarm, isAlarmAvailable, nextRingDay } from '@/lib/alarm';
import { useDayProgress } from '@/lib/day-progress';
import { formatDueInput, fromISODate, parseDueInput, toISODate } from '@/lib/dates';
import { focusChanges, planFocus, type FocusSlot, type FocusSuggestion } from '@/lib/focus-plan';
import { formatFocus } from '@/lib/focus-time';
import { useRoutine } from '@/lib/routine';
import { useSchedule } from '@/lib/schedule';
import type { ClassEvent } from '@/lib/schedule-model';
import { normalizeTime, rangeProblem } from '@/lib/time';
import { formatMinutes } from '@/lib/today';

const DRAFT_ID = '__draft__';

/** Fields a new activity starts with (from a notification, or a "vago" in Hoje). */
export type ActivityDefaults = {
  /** "YYYY-MM-DD" */
  due?: string;
  dueTime?: string;
  subject?: string;
  /** Time set aside for it (a "vago" in Hoje). */
  reserved?: ReservedSlot;
};

/**
 * The create/edit activity form, used inline in Atividades and in a window in Hoje. Saving
 * adds (or updates) the activity in the shared list, so it shows up everywhere.
 */
export function ActivityForm({
  activity,
  defaults,
  autoFocusName = false,
  showCancel = false,
  onClose,
}: {
  /** The activity being edited; none = a new one. */
  activity?: Activity | null;
  defaults?: ActivityDefaults;
  autoFocusName?: boolean;
  /** "Cancelar" for new activities too (in a window there's no other way out). */
  showCancel?: boolean;
  /** After saving or cancelling. */
  onClose: () => void;
}) {
  const { activities, addActivity, updateActivity } = useActivities();
  const editingId = activity?.id ?? null;
  const isEditing = editingId !== null;
  const [name, setName] = useState(activity?.name ?? '');
  const [due, setDue] = useState(
    activity ? formatDueInput(activity.dueDate) : defaults?.due ? formatDueInput(defaults.due) : '',
  );
  const [dueTime, setDueTime] = useState(activity?.dueTime ?? defaults?.dueTime ?? '');
  const [priority, setPriority] = useState<Priority>(activity?.priority ?? 'Média');
  const [details, setDetails] = useState(activity?.details ?? '');
  const [subject, setSubject] = useState(activity?.subject ?? defaults?.subject ?? '');
  const [links, setLinks] = useState<string[]>(activity?.links ?? []);
  const [emoji, setEmoji] = useState<string | undefined>(activity?.emoji);
  const [reserved, setReserved] = useState<ReservedSlot | undefined>(
    activity?.reserved ?? defaults?.reserved,
  );
  // "⏰ Adicionar despertador": a one-time alarm in the Clock app when saving.
  const [withAlarm, setWithAlarm] = useState(false);
  const [alarmTime, setAlarmTime] = useState('');
  // "Adicionar link": the field shows up only when asked for.
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const focusName = autoFocusName;
  const { events } = useSchedule();
  // What takes up time (classes and the calendar's timed events), for the focus plan.
  const busyEvents = useBusyEvents();
  const { routine } = useRoutine();
  // What was released from "Hoje" frees its time for focus.
  const { isDismissed } = useDayProgress();

  const focusPlan = useMemo(
    () => planFocus({ activities, events: busyEvents, routine, isDismissedToday: isDismissed }),
    [activities, busyEvents, routine, isDismissed],
  );

  // While the form is filled in: what the new (or edited) activity would get, and how the
  // others would be readjusted to make room for it.
  const draftDueDate = due.trim() ? parseDueInput(due) : null;
  const draftDueTime = dueTime.trim() ? normalizeTime(dueTime) : undefined;
  const preview = useMemo(() => {
    if (!draftDueDate || draftDueTime === null) return null;
    const draft: Activity = {
      id: editingId ?? DRAFT_ID,
      name: name.trim() || 'Nova atividade',
      dueDate: draftDueDate,
      dueTime: draftDueTime,
      priority,
      details: '',
      completed: false,
      reserved,
    };
    const withDraft = editingId
      ? activities.map((item) => (item.id === editingId ? { ...item, ...draft } : item))
      : [...activities, draft];
    const next = planFocus({ activities: withDraft, events: busyEvents, routine, isDismissedToday: isDismissed });
    return {
      suggestion: next.get(draft.id) ?? { slots: [], minutes: 0 },
      changes: focusChanges(focusPlan, next, draft.id).map((change) => ({
        ...change,
        name: activities.find((item) => item.id === change.id)?.name ?? '',
      })),
    };
  }, [draftDueDate, draftDueTime, editingId, name, priority, reserved, activities, busyEvents, routine, isDismissed, focusPlan]);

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

    if (reserved) {
      const problem = rangeProblem(reserved.start, reserved.end);
      if (problem) {
        setError(`Horário reservado: ${problem}`);
        return;
      }
    }

    // A link still in the field counts too, as if "Adicionar" had been tapped.
    let allLinks = links;
    if (linkDraft?.trim()) {
      const found = parseLinks(linkDraft);
      if (found.length === 0) {
        setError('Não encontrei um link no campo. Cole o endereço (ex.: https://…) ou apague o campo.');
        return;
      }
      allLinks = [...new Set([...links, ...found])];
    }

    const data = {
      name: name.trim(),
      dueDate,
      dueTime: normalizedDueTime,
      priority,
      details: details.trim(),
      subject: subject || undefined,
      links: allLinks.length ? allLinks : undefined,
      emoji,
      reserved: reserved
        ? { ...reserved, start: normalizeTime(reserved.start)!, end: normalizeTime(reserved.end)! }
        : undefined,
    };

    if (withAlarm) {
      const time = alarmTime || normalizedDueTime;
      if (!time) {
        setError('Escolha o horário do despertador.');
        return;
      }
      const alarmError = createAlarm(time, data.name);
      if (alarmError) {
        setError(alarmError);
        return;
      }
    }

    if (editingId !== null) {
      updateActivity(editingId, data);
    } else {
      addActivity(data);
    }
    onClose();
  }

  return (
    <>
          <View style={styles.titleRow}>
            <EmojiField value={emoji} kind="activity" onChange={setEmoji} label="Emoji da atividade" />
            <Text accessibilityRole="header" style={[styles.formTitle, styles.titleText]}>
              {isEditing ? 'Editar atividade' : 'Nova atividade'}
            </Text>
          </View>
          {reserved ? (
            <View style={styles.reservedBox}>
              <Text style={styles.focusTitle}>
                🕒 Horário reservado · {dayLabel(reserved.date)}
              </Text>
              <View style={styles.dateRow}>
                <View style={styles.flexOne}>
                  <TimeField
                    label="Começa"
                    value={reserved.start}
                    onChange={(start) => setReserved({ ...reserved, start })}
                  />
                </View>
                <View style={styles.flexOne}>
                  <TimeField
                    label="Termina"
                    value={reserved.end}
                    onChange={(end) => setReserved({ ...reserved, end })}
                  />
                </View>
              </View>
              <Text style={styles.hintText}>
                Esse tempo fica para esta atividade em Hoje e deixa de aparecer como vago.
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setReserved(undefined)} hitSlop={6}>
                <Text style={styles.removeReserved}>Não reservar horário</Text>
              </Pressable>
            </View>
          ) : null}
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
          {isAlarmAvailable ? (
            <View style={styles.alarmBox}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: withAlarm }}
                onPress={() => setWithAlarm((value) => !value)}
                style={({ pressed }) => [styles.alarmToggle, pressed ? styles.pressedQuick : null]}>
                <View style={[styles.checkbox, withAlarm ? styles.checkboxOn : null]}>
                  {withAlarm ? <Text style={styles.checkboxMark}>✓</Text> : null}
                </View>
                <Text style={[styles.label, styles.flexOne]}>⏰ Adicionar despertador para esta atividade</Text>
              </Pressable>
              {withAlarm ? (
                <>
                  <TimeField
                    label="Horário do despertador"
                    placeholder={dueTime || 'Escolher horário'}
                    value={alarmTime || dueTime}
                    onChange={setAlarmTime}
                    defaultTime={dueTime || '08:00'}
                  />
                  <Text style={styles.hintText}>
                    Cria um alarme no Relógio do Android. Ele toca uma vez
                    {nextRingDay(alarmTime || dueTime) ? `, ${nextRingDay(alarmTime || dueTime)}` : ''}{' '}
                    {alarmTime || dueTime ? `às ${alarmTime || dueTime}` : 'no horário escolhido'}.
                  </Text>
                </>
              ) : null}
            </View>
          ) : null}
          <TextField
            label="Detalhes (opcional)"
            placeholder="Ex.: capítulos 3 e 4, entregar impresso, levar material..."
            value={details}
            onChangeText={setDetails}
            multiline
            numberOfLines={4}
          />
          <LinksEditor
            links={links}
            draft={linkDraft}
            onChangeDraft={setLinkDraft}
            onChangeLinks={(next) => {
              setLinks(next);
              setError('');
            }}
            onError={setError}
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
          {isEditing || showCancel ? <ActionButton label="Cancelar" variant="quiet" onPress={onClose} /> : null}
    </>
  );
}

/** "hoje", "amanhã", "seg 15/12". */
export function dayLabel(iso: string) {
  const today = toISODate();
  if (iso === today) return 'hoje';
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (iso === toISODate(tomorrow)) return 'amanhã';
  const date = fromISODate(iso);
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  return `${weekday} ${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function slotLabel(slot: FocusSlot) {
  return `${dayLabel(slot.date)} ${formatMinutes(slot.start)}–${formatMinutes(slot.end)}`;
}

/** The agenda's classes and events, one entry per title (plus the current one, if gone). */
function subjectOptions(events: ClassEvent[], current: string) {
  const titles = new Set(events.map((event) => event.title.trim()).filter(Boolean));
  if (current) titles.add(current);
  return [...titles].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** The activity's links: "Adicionar link" opens a field; each added link can be taken out. */
function LinksEditor({
  links,
  draft,
  onChangeDraft,
  onChangeLinks,
  onError,
}: {
  links: string[];
  /** Text in the field; null while the field is closed. */
  draft: string | null;
  onChangeDraft: (draft: string | null) => void;
  onChangeLinks: (links: string[]) => void;
  onError: (message: string) => void;
}) {
  function add() {
    const found = parseLinks(draft ?? '');
    if (found.length === 0) {
      onError('Não encontrei um link no que foi colado. Ele começa com https:// ou www.');
      return;
    }
    onChangeLinks([...new Set([...links, ...found])]);
    onChangeDraft(null);
  }

  return (
    <View style={styles.linksBox}>
      {links.length ? <Text style={styles.label}>Links</Text> : null}
      {links.map((link) => (
        <View key={link} style={styles.linkRow}>
          <Text style={styles.linkRowText} numberOfLines={1}>
            🔗 {linkHost(link)}
            <Text style={styles.linkRowPath}>{link.replace(/^https?:\/\/(www\.)?[^/?#]+/i, '')}</Text>
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Tirar o link ${linkHost(link)}`}
            hitSlop={8}
            onPress={() => onChangeLinks(links.filter((l) => l !== link))}
            style={({ pressed }) => [styles.linkRemove, pressed ? styles.pressedQuick : null]}>
            <Text style={styles.linkRemoveText}>×</Text>
          </Pressable>
        </View>
      ))}
      {draft === null ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onChangeDraft('')}
          style={({ pressed }) => [styles.addLinkButton, pressed ? styles.pressedQuick : null]}>
          <Text style={styles.addLinkText}>🔗 Adicionar link</Text>
        </Pressable>
      ) : (
        <>
          <TextField
            label="Link"
            placeholder="Cole o endereço (ex.: https://…)"
            value={draft}
            onChangeText={onChangeDraft}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={add}
          />
          <View style={styles.dateRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => onChangeDraft(null)}
              style={({ pressed }) => [styles.dateQuick, styles.flexOne, pressed ? styles.pressedQuick : null]}>
              <Text style={styles.priorityText}>Cancelar</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={add}
              style={({ pressed }) => [styles.addLinkConfirm, pressed ? styles.pressedQuick : null]}>
              <Text style={styles.addLinkConfirmText}>Adicionar</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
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
  reservedBox: {
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
  },
  removeReserved: {
    color: colors.primary,
    fontSize: 14,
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
  encouragement: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.coral,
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
}));
