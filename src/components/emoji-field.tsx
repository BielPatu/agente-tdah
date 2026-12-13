'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ActionButton, colors, TextField, themedStyles } from '@/components/mvp-ui';
import { cleanEmoji, DEFAULT_EMOJI, EMOJI_GROUPS, type EmojiKind } from '@/lib/emoji';

/**
 * The item's emoji as a small icon with a pencil, meant to sit next to a title. Tapping it
 * opens the window to pick another, type any emoji from the keyboard or go back to the default.
 */
export function EmojiField({
  value,
  kind,
  onChange,
  label = 'Emoji',
  compact = false,
  readOnly = false,
}: {
  /** Chosen emoji; undefined = the kind's default. */
  value: string | undefined;
  kind: EmojiKind;
  onChange: (emoji: string | undefined) => void;
  label?: string;
  /** Smaller, for list rows. */
  compact?: boolean;
  /** Just the emoji, no pencil and no picker (e.g. while its item is closed). */
  readOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = value || DEFAULT_EMOJI[kind];

  if (readOnly) {
    return (
      <View accessibilityLabel={`${label}: ${shown}`} style={compact ? styles.iconCompact : styles.icon}>
        <Text style={compact ? styles.emojiCompact : styles.emojiIcon}>{shown}</Text>
      </View>
    );
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}${value ? '' : ' (padrão)'}. Toque para trocar`}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [compact ? styles.iconCompact : styles.icon, pressed ? styles.pressed : null]}>
        <Text style={compact ? styles.emojiCompact : styles.emojiIcon}>{shown}</Text>
        <View style={styles.pencil}>
          <Text style={styles.pencilText}>✎</Text>
        </View>
      </Pressable>
      {open ? (
        <EmojiPickerModal
          value={value}
          kind={kind}
          onClose={() => setOpen(false)}
          onPick={(emoji) => {
            onChange(emoji);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function EmojiPickerModal({
  value,
  kind,
  onClose,
  onPick,
}: {
  value: string | undefined;
  kind: EmojiKind;
  onClose: () => void;
  onPick: (emoji: string | undefined) => void;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const fallback = DEFAULT_EMOJI[kind];

  function applyTyped() {
    const emoji = cleanEmoji(typed);
    if (!emoji) {
      setError('Digite só um emoji, pelo teclado de emojis do celular.');
      return;
    }
    onPick(emoji);
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>
              Escolha um emoji
            </Text>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: !value }}
              onPress={() => onPick(undefined)}
              style={({ pressed }) => [
                styles.defaultOption,
                !value ? styles.optionSelected : null,
                pressed ? styles.pressed : null,
              ]}>
              <Text style={styles.emoji}>{fallback}</Text>
              <Text style={styles.defaultText}>Usar o padrão</Text>
            </Pressable>

            {EMOJI_GROUPS.map((group) => (
              <View key={group.title} style={styles.group}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                <View style={styles.grid}>
                  {group.emojis.map((emoji) => {
                    const selected = value === emoji;
                    return (
                      <Pressable
                        key={emoji}
                        accessibilityRole="button"
                        accessibilityLabel={emoji}
                        accessibilityState={{ selected }}
                        onPress={() => onPick(emoji)}
                        style={({ pressed }) => [
                          styles.cell,
                          selected ? styles.optionSelected : null,
                          pressed ? styles.pressed : null,
                        ]}>
                        <Text style={styles.cellEmoji}>{emoji}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))}

            <View style={styles.group}>
              <Text style={styles.groupTitle}>Outro emoji</Text>
              <View style={styles.typedRow}>
                <View style={styles.typedField}>
                  <TextField
                    label="Digite pelo teclado"
                    placeholder="😀"
                    value={typed}
                    onChangeText={(text) => {
                      setTyped(text);
                      setError('');
                    }}
                    maxLength={16}
                    autoCorrect={false}
                    returnKeyType="done"
                    onSubmitEditing={applyTyped}
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={applyTyped}
                  style={({ pressed }) => [styles.useButton, pressed ? styles.pressed : null]}>
                  <Text style={styles.useButtonText}>Usar</Text>
                </Pressable>
              </View>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
            </View>

            <ActionButton label="Cancelar" variant="quiet" onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = themedStyles(() => ({
  icon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCompact: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiIcon: {
    fontSize: 28,
  },
  emojiCompact: {
    fontSize: 22,
  },
  /** The little pencil at the corner: this icon can be changed. */
  pencil: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pencilText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 13,
  },
  emoji: {
    fontSize: 28,
  },
  pressed: {
    opacity: 0.7,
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
    maxHeight: '90%',
    alignSelf: 'center',
    borderRadius: 20,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  sheetContent: {
    gap: 14,
    padding: 20,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  defaultOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  defaultText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  optionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  group: {
    gap: 8,
  },
  groupTitle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cell: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cellEmoji: {
    fontSize: 26,
  },
  typedRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  typedField: {
    flex: 1,
  },
  useButton: {
    minHeight: 50,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  useButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  error: {
    color: colors.danger,
    fontSize: 14,
  },
}));
