'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { colors, themedStyles } from '@/components/mvp-ui';
import { createAlarm, isAlarmAvailable, openClockAlarms } from '@/lib/alarm';
import type { SavedAlarm } from '@/lib/routine';
import type { Weekday } from '@/lib/schedule-model';
import { toMinutes } from '@/lib/time';

/**
 * "⏰ Adicionar despertador": creates an alarm in the phone's Clock app for this item, at its
 * time and on its days. Hidden where the app can't create alarms (iPhone, older builds).
 * With `saved`, the item already has one: it shows "Remover despertador" instead, which forgets
 * it and opens the Clock app's list (Android doesn't let apps delete alarms themselves).
 */
export function AlarmButton({
  time,
  label,
  weekdays,
  hint,
  saved,
  onSavedChange,
}: {
  /** "HH:MM" */
  time: string;
  /** Name shown in the Clock app ("Atente · Remédio"). */
  label: string;
  /** Repeats on these days; none = rings once. */
  weekdays?: Weekday[];
  /** Extra line under the button (e.g. when a one-time alarm will ring). */
  hint?: string;
  /** The alarm this item already has in the Clock app, if any. */
  saved?: SavedAlarm;
  /** Remembers a new alarm, or forgets it (undefined) after "Remover despertador". */
  onSavedChange?: (alarm: SavedAlarm | undefined) => void;
}) {
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  if (!isAlarmAvailable) return null;
  const valid = toMinutes(time) !== null;

  function create() {
    const error = createAlarm(time, label, weekdays);
    if (!error) onSavedChange?.({ time, days: [...(weekdays ?? [])] });
    setStatus(
      error
        ? { ok: false, text: error }
        : { ok: true, text: `Despertador criado no Relógio para ${time}.` },
    );
  }

  function remove() {
    if (!saved) return;
    onSavedChange?.(undefined);
    const error = openClockAlarms();
    setStatus({
      ok: !error,
      text: error ?? `No Relógio, apague o alarme “Atente · ${label}” das ${saved.time}.`,
    });
  }

  if (saved && onSavedChange) {
    return (
      <View style={styles.box}>
        <View style={styles.savedRow}>
          <Text style={styles.savedText}>⏰ Despertador às {saved.time}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remover despertador das ${saved.time} de ${label}`}
            onPress={remove}
            style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}>
            <Text style={[styles.text, styles.error]}>Remover despertador</Text>
          </Pressable>
        </View>
        {status ? (
          <Text accessibilityLiveRegion="polite" style={[styles.hint, status.ok ? styles.ok : styles.error]}>
            {status.ok ? '✓ ' : ''}
            {status.text}
          </Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Adicionar despertador do Android às ${time} para ${label}`}
        disabled={!valid}
        onPress={create}
        style={({ pressed }) => [styles.button, !valid ? styles.disabled : null, pressed ? styles.pressed : null]}>
        <Text style={styles.text}>⏰ Adicionar despertador{valid ? ` · ${time}` : ''}</Text>
      </Pressable>
      {hint && !status ? <Text style={styles.hint}>{hint}</Text> : null}
      {status ? (
        <Text accessibilityLiveRegion="polite" style={[styles.hint, status.ok ? styles.ok : styles.error]}>
          {status.ok ? '✓ ' : ''}
          {status.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  box: {
    gap: 4,
  },
  button: {
    alignSelf: 'flex-start',
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  savedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  savedText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  text: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  hint: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  ok: {
    color: colors.success,
  },
  error: {
    color: colors.danger,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
}));
