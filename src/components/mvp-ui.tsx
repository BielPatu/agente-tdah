import { Image } from 'expo-image';
import { useRef, type PropsWithChildren } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { notifyInputFocused, useKeepFocusedInputVisible } from '@/components/keyboard';

export const colors = {
  // Identidade visual: #0CE1E3, #C1CCD2, #72E6F6, #8CE999, #1F96D8
  background: '#F3F8FB',
  surface: '#FFFFFF',
  ink: '#123447',
  muted: '#5B7180',
  primary: '#1F96D8',
  primarySoft: '#E2F3FB',
  border: '#DCE5EA',
  accent: '#E0763F',
  accentSoft: '#FDEEE6',
  lavender: '#E6F9FD',
  yellow: '#EAFBEF',
  // Paleta da marca
  cyan: '#0CE1E3',
  sky: '#72E6F6',
  mint: '#8CE999',
  silver: '#C1CCD2',
  navy: '#0F2E40',
  navySoft: '#1C4A63',
};

export function Screen({ children }: PropsWithChildren) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      {/* Edge-to-edge Android doesn't shrink the window for the keyboard: make room here. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          ref={scrollRef}
          onScroll={onScroll}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The app's round logo, shown beside every screen title. */
export function AppLogo({ size = 40 }: { size?: number }) {
  return (
    <Image
      source={require('@/assets/images/brand/logo.png')}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityIgnoresInvertColors
      accessible={false}
    />
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  showLogo = true,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  showLogo?: boolean;
}) {
  return (
    <View style={styles.header}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <View style={styles.titleRow}>
        {showLogo ? <AppLogo /> : null}
        <Text accessibilityRole="header" style={styles.titleText}>
          {title}
        </Text>
      </View>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

export function Card({
  children,
  style,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'quiet';
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' ? styles.primaryButton : null,
        variant === 'secondary' ? styles.secondaryButton : null,
        variant === 'quiet' ? styles.quietButton : null,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}>
      <Text
        style={[
          styles.buttonText,
          variant === 'primary' ? styles.primaryButtonText : null,
          variant === 'quiet' ? styles.quietButtonText : null,
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function TextField({
  label,
  ...props
}: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#8A9AA4"
        style={[styles.input, props.multiline ? styles.multiline : null]}
        {...props}
        onFocus={(event) => {
          props.onFocus?.(event);
          notifyInputFocused();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 20,
  },
  header: {
    gap: 7,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleText: {
    flex: 1,
    color: colors.ink,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 16,
    lineHeight: 23,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  button: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  primaryButton: {
    backgroundColor: colors.primary,
  },
  secondaryButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quietButton: {
    backgroundColor: 'transparent',
  },
  buttonText: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  primaryButtonText: {
    color: colors.surface,
  },
  quietButtonText: {
    color: colors.primary,
  },
  pressed: {
    opacity: 0.78,
  },
  disabled: {
    opacity: 0.5,
  },
  field: {
    gap: 7,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontSize: 16,
  },
  multiline: {
    minHeight: 90,
    textAlignVertical: 'top',
  },
});
