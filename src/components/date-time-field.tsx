'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import { formatDueInput, parseDueInput, toISODate } from '@/lib/dates';
import { toMinutes } from '@/lib/time';

type Mode = 'date' | 'time';

/** "dd/mm/aaaa" → Date at local midnight, or null if it isn't a real date. */
function dateFromText(text: string) {
  const iso = parseDueInput(text);
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "HH:MM" → today at that time, or null if it isn't a real time. */
function timeFromText(text: string) {
  const minutes = toMinutes(text);
  if (minutes === null) return null;
  const date = new Date();
  date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
}

const timeToText = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

/** "14/12/2026 · segunda": the weekday helps place the date in the week. */
function describeDate(date: Date) {
  const weekday = date.toLocaleDateString('pt-BR', { weekday: 'long' }).split('-')[0];
  return `${formatDueInput(toISODate(date))} · ${weekday}`;
}

/** Starting point when the field is empty: the next full hour. */
function nextFullHour() {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return date;
}

/**
 * Field that opens the system date/time picker, so only real dates and times can be chosen.
 * Android: Material dialog. iOS: calendar/wheel in a sheet with "Confirmar". Web has no
 * native picker, so it stays a text field (the forms still validate what is typed).
 */
function PickerField({
  label,
  mode,
  value,
  text,
  placeholder,
  fallbackValue,
  minimumDate,
  onPick,
  onClear,
  hideLabel = false,
}: {
  label: string;
  /** Label only for screen readers (the layout around it already says what it is). */
  hideLabel?: boolean;
  mode: Mode;
  value: Date | null;
  /** What the field shows when it has a value. */
  text: string;
  placeholder: string;
  /** Where the picker starts when the field is empty. */
  fallbackValue: Date;
  minimumDate?: Date;
  onPick: (date: Date) => void;
  /** Shows an "×" to empty an optional field. */
  onClear?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(value ?? fallbackValue);
  const start = value ?? fallbackValue;

  function open() {
    setDraft(start);
    setIsOpen(true);
  }

  return (
    <View style={styles.field}>
      {hideLabel ? null : <Text style={styles.label}>{label}</Text>}
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ? text : placeholder}`}
          accessibilityHint={mode === 'date' ? 'Abre o calendário' : 'Abre o seletor de horário'}
          onPress={open}
          style={({ pressed }) => [styles.input, pressed ? styles.pressed : null]}>
          <Text style={styles.icon}>{mode === 'date' ? '📅' : '🕒'}</Text>
          <Text style={[styles.value, value ? null : styles.placeholder]} numberOfLines={1}>
            {value ? text : placeholder}
          </Text>
        </Pressable>
        {onClear && value ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Limpar ${label}`}
            onPress={onClear}
            hitSlop={8}
            style={styles.clear}>
            <Text style={styles.clearText}>×</Text>
          </Pressable>
        ) : null}
      </View>

      {isOpen && Platform.OS === 'android' ? (
        <DateTimePicker
          value={start}
          mode={mode}
          presentation="dialog"
          is24Hour
          minimumDate={minimumDate}
          accentColor={colors.primary}
          onValueChange={(_, date) => {
            setIsOpen(false);
            onPick(date);
          }}
          onDismiss={() => setIsOpen(false)}
        />
      ) : null}

      {isOpen && Platform.OS === 'ios' ? (
        <Modal transparent animationType="fade" visible onRequestClose={() => setIsOpen(false)}>
          <View style={styles.backdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setIsOpen(false)}
              accessibilityLabel="Fechar"
            />
            <View style={styles.sheet} accessibilityViewIsModal>
              <Text accessibilityRole="header" style={styles.sheetTitle}>
                {label}
              </Text>
              <DateTimePicker
                value={draft}
                mode={mode}
                display={mode === 'date' ? 'inline' : 'spinner'}
                locale="pt_BR"
                minimumDate={minimumDate}
                accentColor={colors.primary}
                onValueChange={(_, date) => setDraft(date)}
              />
              <ActionButton
                label="Confirmar"
                onPress={() => {
                  setIsOpen(false);
                  onPick(draft);
                }}
              />
              <ActionButton label="Cancelar" variant="quiet" onPress={() => setIsOpen(false)} />
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/**
 * Just the system calendar, opened right away (no field): Android's dialog, or on iOS an
 * inline calendar in a sheet with "Confirmar". Closes itself after a pick or a cancel.
 */
export function CalendarDialog({
  title,
  value,
  minimumDate,
  maximumDate,
  onPick,
  onClose,
}: {
  title: string;
  value: Date;
  minimumDate?: Date;
  maximumDate?: Date;
  onPick: (date: Date) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Date>(value);
  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={value}
        mode="date"
        presentation="dialog"
        minimumDate={minimumDate}
        maximumDate={maximumDate}
        accentColor={colors.primary}
        onValueChange={(_, date) => {
          onClose();
          onPick(date);
        }}
        onDismiss={onClose}
      />
    );
  }
  if (Platform.OS !== 'ios') return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            {title}
          </Text>
          <DateTimePicker
            value={draft}
            mode="date"
            display="inline"
            locale="pt_BR"
            minimumDate={minimumDate}
            maximumDate={maximumDate}
            accentColor={colors.primary}
            onValueChange={(_, date) => setDraft(date)}
          />
          <ActionButton
            label="Confirmar"
            onPress={() => {
              onClose();
              onPick(draft);
            }}
          />
          <ActionButton label="Cancelar" variant="quiet" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/** A day picked from the calendar. Reads and writes "dd/mm/aaaa". */
export function DateField({
  label,
  value,
  onChange,
  placeholder = 'Escolher data',
  minimumDate,
  hideLabel = false,
}: {
  label: string;
  hideLabel?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  minimumDate?: Date;
}) {
  if (Platform.OS === 'web') {
    return (
      <TextField
        label={hideLabel ? '' : label}
        accessibilityLabel={label}
        placeholder="dd/mm/aaaa"
        value={value}
        onChangeText={onChange}
      />
    );
  }
  const date = dateFromText(value);
  return (
    <PickerField
      label={label}
      mode="date"
      value={date}
      text={date ? describeDate(date) : ''}
      placeholder={placeholder}
      fallbackValue={new Date()}
      minimumDate={minimumDate}
      hideLabel={hideLabel}
      onPick={(picked) => onChange(formatDueInput(toISODate(picked)))}
    />
  );
}

/** A time picked from the clock (24h). Reads and writes "HH:MM". */
export function TimeField({
  label,
  value,
  onChange,
  placeholder = 'Escolher horário',
  defaultTime,
  clearable = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** "HH:MM" where the picker starts when the field is empty (default: next full hour). */
  defaultTime?: string;
  /** Optional field: shows an "×" that empties it. */
  clearable?: boolean;
}) {
  if (Platform.OS === 'web') {
    return (
      <TextField
        label={label}
        placeholder="HH:MM"
        value={value}
        onChangeText={onChange}
        maxLength={5}
      />
    );
  }
  const time = timeFromText(value);
  return (
    <PickerField
      label={label}
      mode="time"
      value={time}
      text={time ? timeToText(time) : ''}
      placeholder={placeholder}
      fallbackValue={(defaultTime ? timeFromText(defaultTime) : null) ?? nextFullHour()}
      onPick={(picked) => onChange(timeToText(picked))}
      onClear={clearable ? () => onChange('') : undefined}
    />
  );
}

const styles = themedStyles(() => ({
  field: {
    gap: 7,
  },
  label: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    flex: 1,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.primarySoft,
  },
  icon: {
    fontSize: 16,
  },
  value: {
    flex: 1,
    color: colors.ink,
    fontSize: 16,
  },
  placeholder: {
    color: colors.placeholder,
  },
  clear: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.subtle,
  },
  clearText: {
    color: colors.muted,
    fontSize: 20,
    lineHeight: 22,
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
    maxWidth: 420,
    alignSelf: 'center',
    gap: 12,
    padding: 20,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
}));
