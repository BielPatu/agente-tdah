'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { router, Stack } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
import { BackHandler, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, themedStyles } from '@/components/mvp-ui';
import { useAuth } from '@/lib/auth';
import type { LegalSection } from '@/lib/legal';
import { useOnboarding } from '@/lib/onboarding';
import { usePrivacy } from '@/lib/privacy';
import { useSchedule } from '@/lib/schedule';
import { useThemeMode } from '@/lib/theme';

type Destination = '/login' | '/consent' | '/onboarding' | '/setup' | '/';

/** A long legal text, section by section. The screen title comes from the Stack header. */
export function LegalDocument({ intro, sections }: { intro: string; sections: LegalSection[] }) {
  useThemeMode();
  const { user } = useAuth();
  const { hasConsent } = usePrivacy();
  const { isUpdatingSchedule } = useSchedule();
  const { isDone: isOnboardingDone } = useOnboarding();
  // Where the app would be without this screen. Spelled out because a guarded route ('/' before
  // consent) makes the router fall back to the first open screen, which can be this one again.
  const home: Destination = !user
    ? '/login'
    : !hasConsent
      ? '/consent'
      : !isOnboardingDone
        ? '/onboarding'
        : isUpdatingSchedule
          ? '/setup'
          : '/';

  /**
   * Back to where the student came from. This screen can also be the only one in the stack
   * (app reloaded on it, or opened from an atente://terms link): then go to `home`.
   */
  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace(home);
  }

  // Android back button: same rule, instead of closing the app.
  const onHardwareBack = useEffectEvent(() => {
    leave();
    return true;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaView edges={['left', 'right', 'bottom']} style={styles.safeArea}>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Voltar"
              hitSlop={12}
              onPress={leave}
              style={styles.headerBack}>
              <Text style={styles.headerBackText}>←</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>{intro}</Text>
        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text accessibilityRole="header" style={styles.title}>
              {section.title}
            </Text>
            <Text style={styles.body}>{section.body}</Text>
          </View>
        ))}
        <Pressable accessibilityRole="button" onPress={leave} style={styles.backButton}>
          <Text style={styles.backButtonText}>Voltar</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    padding: 20,
    gap: 18,
  },
  intro: {
    color: colors.muted,
    fontSize: 15,
    lineHeight: 22,
  },
  section: {
    gap: 6,
  },
  title: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  headerBack: {
    paddingRight: 16,
    paddingVertical: 4,
  },
  headerBackText: {
    color: colors.primary,
    fontSize: 24,
    fontWeight: '700',
  },
  backButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  backButtonText: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  body: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 22,
  },
}));
