'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Pressable, Text, View } from 'react-native';

import { colors, themedStyles } from '@/components/mvp-ui';
import { sortWeekdays } from '@/lib/routine';
import { SHORT_WEEKDAY_LABELS, WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/schedule-model';

/** The seven days on one line, each one a toggle. */
export function WeekdayPicker({ value, onChange }: { value: Weekday[]; onChange: (days: Weekday[]) => void }) {
  return (
    <View style={styles.row} accessibilityLabel="Dias da semana">
      {WEEKDAYS.map((day) => {
        const selected = value.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={WEEKDAY_LABELS[day]}
            hitSlop={2}
            onPress={() =>
              onChange(sortWeekdays(selected ? value.filter((d) => d !== day) : [...value, day]))
            }
            style={({ pressed }) => [
              styles.chip,
              selected ? styles.chipSelected : null,
              pressed ? styles.pressed : null,
            ]}>
            <Text numberOfLines={1} style={[styles.chipText, selected ? styles.chipTextSelected : null]}>
              {SHORT_WEEKDAY_LABELS[day]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = themedStyles(() => ({
  row: {
    flexDirection: 'row',
    gap: 4,
  },
  chip: {
    flex: 1,
    minWidth: 0,
    minHeight: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  chipTextSelected: {
    color: colors.surface,
  },
  pressed: {
    opacity: 0.7,
  },
}));
