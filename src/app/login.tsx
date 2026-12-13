'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton, lightColors, themedStyles } from '@/components/mvp-ui';
import { useAuth } from '@/lib/auth';
import { GoogleError } from '@/lib/google';
import { useThemeMode } from '@/lib/theme';

const HIGHLIGHTS = [
  { icon: '📸', label: 'Sua grade pelo print' },
  { icon: '🔔', label: 'Lembretes na hora certa' },
  { icon: '📅', label: 'Integra com o Google Agenda' },
];

export default function LoginScreen() {
  // ☀️ / 🌙: drawn again with the other lightColors.
  useThemeMode();
  const { signInWithGoogle, signInDemo, canUseGoogle, isSigningIn } = useAuth();
  const [error, setError] = useState('');

  async function handleGoogle() {
    setError('');
    try {
      await signInWithGoogle();
    } catch (e) {
      if (e instanceof GoogleError && e.cancelled) return;
      setError(
        e instanceof GoogleError
          ? e.message
          : 'Não foi possível entrar agora. Tente de novo quando quiser.',
      );
    }
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled">
          <View style={styles.hero}>
            {/* Soft brand-colored shapes behind the logo. */}
            <View style={[styles.blob, styles.blobCyan]} />
            <View style={[styles.blob, styles.blobMint]} />
            <View style={[styles.blob, styles.blobBlue]} />

            <View style={styles.logoHalo}>
              <Image
                source={require('@/assets/images/brand/splash-icon.png')}
                style={styles.logo}
                contentFit="contain"
                accessibilityLabel="Logo do Atente"
              />
            </View>

            <Text accessibilityRole="header" style={styles.wordmark}>
              Atente<Text style={styles.wordmarkDot}>.</Text>
            </Text>
            <Text style={styles.tagline}>Foco no que importa, um passo de cada vez.</Text>
          </View>

          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Boas-vindas</Text>
              <Text style={styles.bodyText}>
                Organize aulas, prazos e rotina num só lugar, no seu ritmo.
              </Text>
            </View>

            <View style={styles.highlights}>
              {HIGHLIGHTS.map((item) => (
                <View key={item.label} style={styles.highlight}>
                  <Text style={styles.highlightIcon}>{item.icon}</Text>
                  <Text style={styles.highlightLabel}>{item.label}</Text>
                </View>
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Continuar com Google"
              accessibilityState={{ disabled: isSigningIn, busy: isSigningIn }}
              disabled={isSigningIn}
              onPress={handleGoogle}
              style={({ pressed }) => [
                styles.googleButton,
                pressed ? styles.googleButtonPressed : null,
                isSigningIn ? styles.disabled : null,
              ]}>
              {isSigningIn ? (
                <ActivityIndicator color={lightColors.primary} />
              ) : (
                <View style={styles.googleIcon}>
                  <Text style={styles.googleIconText}>G</Text>
                </View>
              )}
              <Text style={styles.googleButtonText}>
                {isSigningIn ? 'Entrando…' : 'Continuar com Google'}
              </Text>
            </Pressable>

            {error ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            ) : null}

            {signInDemo ? (
              <ActionButton label="Entrar sem Google (teste)" variant="quiet" onPress={signInDemo} />
            ) : null}

            <Text style={styles.footnote}>
              {canUseGoogle
                ? 'Usamos sua conta só para identificar você. Seus dados ficam neste aparelho.'
                : 'O login com Google só funciona no app instalado (build de desenvolvimento), não no Expo Go nem na web.'}
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const LOGO_SIZE = 128;

const styles = themedStyles(() => ({
  root: {
    flex: 1,
    backgroundColor: lightColors.navy,
  },
  safeArea: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
  },
  hero: {
    flexGrow: 1,
    minHeight: 340,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingTop: 32,
    paddingBottom: 48,
    overflow: 'hidden',
  },
  blob: {
    position: 'absolute',
    borderRadius: 999,
  },
  blobCyan: {
    width: 260,
    height: 260,
    top: -90,
    right: -80,
    backgroundColor: lightColors.cyan,
    opacity: 0.12,
  },
  blobMint: {
    width: 180,
    height: 180,
    bottom: 10,
    left: -70,
    backgroundColor: lightColors.mint,
    opacity: 0.12,
  },
  blobBlue: {
    width: 120,
    height: 120,
    top: 60,
    left: 30,
    backgroundColor: lightColors.primary,
    opacity: 0.18,
  },
  logoHalo: {
    width: LOGO_SIZE + 28,
    height: LOGO_SIZE + 28,
    borderRadius: (LOGO_SIZE + 28) / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(114, 230, 246, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(114, 230, 246, 0.35)',
  },
  logo: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },
  wordmark: {
    marginTop: 22,
    color: lightColors.surface,
    fontSize: 48,
    lineHeight: 54,
    fontWeight: '800',
    letterSpacing: -1.5,
  },
  wordmarkDot: {
    color: lightColors.mint,
  },
  tagline: {
    marginTop: 6,
    color: lightColors.sky,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    textAlign: 'center',
  },
  sheet: {
    gap: 18,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 36,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    backgroundColor: lightColors.background,
  },
  sheetHeader: {
    gap: 6,
  },
  sheetTitle: {
    color: lightColors.ink,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  bodyText: {
    color: lightColors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  highlights: {
    gap: 10,
  },
  highlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  highlightIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    overflow: 'hidden',
    textAlign: 'center',
    textAlignVertical: 'center',
    lineHeight: 36,
    fontSize: 18,
    backgroundColor: lightColors.primarySoft,
  },
  highlightLabel: {
    color: lightColors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  googleButton: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#C7D2D9',
    backgroundColor: lightColors.surface,
    shadowColor: lightColors.navy,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  googleButtonPressed: {
    backgroundColor: '#F1F5F8',
  },
  disabled: {
    opacity: 0.7,
  },
  googleIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: lightColors.subtle,
  },
  googleIconText: {
    color: '#4285F4',
    fontSize: 16,
    fontWeight: '800',
  },
  googleButtonText: {
    color: lightColors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  errorText: {
    color: '#C2453A',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  footnote: {
    color: lightColors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
}));
