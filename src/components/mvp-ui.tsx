'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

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
import { getThemeMode, setThemeMode, useThemeMode, type ThemeMode } from '@/lib/theme';

/** The brand colors themselves: the same in both modes (tab bar, logo). */
export const brand = {
  cyan: '#0CE1E3',
  silver: '#C1CCD2',
  sky: '#72E6F6',
  mint: '#8CE999',
  blue: '#1F96D8',
  navy: '#0F2E40',
  navySoft: '#1C4A63',
};

const LIGHT = {
  // Identidade visual: #0CE1E3, #C1CCD2, #72E6F6, #8CE999, #1F96D8
  background: '#F3F8FB',
  surface: '#FFFFFF',
  ink: '#123447',
  muted: '#5B7180',
  placeholder: '#8A9AA4',
  primary: '#1F96D8',
  primarySoft: '#E2F3FB',
  border: '#DCE5EA',
  /** Neutral fill for chips and small buttons. */
  subtle: '#EEF3F6',
  /** Light blue line around soft blue boxes. */
  infoBorder: '#C6E6F5',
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
  // Complementares calmos, só para estados que pedem destaque (erro, concluído, atenção).
  danger: '#B5543A',
  dangerSoft: '#FBF0EB',
  dangerBorder: '#F4E0D9',
  success: '#3C8A4A',
  successSoft: '#F1FAF2',
  warning: '#8A7128',
  warningSoft: '#FBF6E6',
  warningBorder: '#F1E9CF',
  sand: '#EBD9A6',
  coral: '#EDB4A3',
  // Fundos quase brancos de cada tipo de item (Hoje) e textos mais fundos de cada cor.
  tintBlue: '#F2F9FD',
  tintSteel: '#F3F7F9',
  tintCyan: '#F0FCFC',
  tintMint: '#F3FBF4',
  tintSilver: '#F5F8F9',
  tintSky: '#F1FBFD',
  skyBorder: '#E1F1F5',
  cyanText: '#0A8F91',
  skyText: '#2A8496',
  /** Text on top of the brand's light fills (mint, sky…), which stay light in dark mode. */
  onLight: '#0F2E40',
};

type Palette = typeof LIGHT;

/** The light palette, fixed: for screens with their own navy design (login, crop editor). */
export const lightColors: Palette = LIGHT;

const DARK: Palette = {
  background: '#0D1C26',
  surface: '#142836',
  ink: '#E4EEF3',
  muted: '#93A8B5',
  placeholder: '#6E8693',
  primary: '#4DB3EA',
  primarySoft: '#16364A',
  border: '#223C4B',
  subtle: '#1C3342',
  infoBorder: '#24506A',
  accent: '#F0915E',
  accentSoft: '#3A2A22',
  lavender: '#13343E',
  yellow: '#173426',
  cyan: '#0CE1E3',
  sky: '#72E6F6',
  mint: '#8CE999',
  silver: '#5E7684',
  navy: '#0A1820',
  navySoft: '#9CC3D8',
  danger: '#E5937C',
  dangerSoft: '#33231F',
  dangerBorder: '#4A3129',
  success: '#86CF93',
  successSoft: '#17301F',
  warning: '#D9BE6A',
  warningSoft: '#302C1B',
  warningBorder: '#4A4429',
  sand: '#B8A266',
  coral: '#C98370',
  tintBlue: '#16303F',
  tintSteel: '#172B37',
  tintCyan: '#123236',
  tintMint: '#15302A',
  tintSilver: '#192C37',
  tintSky: '#14313A',
  skyBorder: '#22434C',
  cyanText: '#3EE3E5',
  skyText: '#72E6F6',
  onLight: '#0F2E40',
};

/**
 * The app's colors in the current mode (☀️ / 🌙). Read when used, so a screen re-rendered after
 * the switch gets the other palette.
 */
export const colors: Palette = new Proxy(LIGHT, {
  get: (_target, key: string) => (getThemeMode() === 'dark' ? DARK : LIGHT)[key as keyof Palette],
});

/**
 * StyleSheet.create for both modes: each mode's styles are made the first time they're used,
 * from `colors` in that mode. Use like StyleSheet.create, with a function.
 */
type StyleMap = Parameters<typeof StyleSheet.create>[0];

export function themedStyles<S extends StyleMap>(make: () => S & StyleMap): Readonly<S> {
  const cache: Partial<Record<ThemeMode, Readonly<S>>> = {};
  return new Proxy({} as Readonly<S>, {
    get: (_target, key) => {
      const current = getThemeMode();
      const sheet = (cache[current] ??= StyleSheet.create(make()));
      return sheet[key as keyof S];
    },
  });
}

export function Screen({ children }: PropsWithChildren) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const onScroll = useKeepFocusedInputVisible(scrollRef);
  // ☀️ / 🌙: re-render, and everything inside with it (this module isn't memoized).
  useThemeMode();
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
      <View style={styles.headerTop}>
        <Text style={styles.eyebrow}>{eyebrow ?? ''}</Text>
        <ThemeToggle />
      </View>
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

/**
 * ☀️ / 🌙 at the top right of the screens: light or dark mode, kept until tapped again.
 */
export function ThemeToggle() {
  const mode = useThemeMode();
  const isDark = mode === 'dark';
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel="Modo escuro"
      accessibilityHint={isDark ? 'Toque para voltar ao modo claro' : 'Toque para usar o modo escuro'}
      hitSlop={10}
      onPress={() => setThemeMode(isDark ? 'light' : 'dark')}
      style={({ pressed }) => [styles.themeToggle, pressed ? styles.pressed : null]}>
      <Text style={styles.themeToggleIcon}>{isDark ? '🌙' : '☀️'}</Text>
    </Pressable>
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
        placeholderTextColor={colors.placeholder}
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

const styles = themedStyles(() => ({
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
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  themeToggle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  themeToggleIcon: {
    fontSize: 15,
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
}));
