'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { BehaviorTracker } from '@/components/behavior-tracker';
import { colors } from '@/components/mvp-ui';
import { NotificationManager } from '@/components/notification-manager';
// Defines the background task that brings back dismissed deadline notifications. It must be
// defined as soon as the bundle loads, also when Android starts the app only to run the task.
import '@/lib/deadline-stickies';
import { ActivitiesProvider, useActivities } from '@/lib/activities';
import { AgendaEventsProvider } from '@/lib/agenda-events';
import { AuthProvider, useAuth } from '@/lib/auth';
import { BackupProvider } from '@/lib/backup';
import { CalendarSyncProvider } from '@/lib/calendar-sync';
import { DayProgressProvider, useDayProgress } from '@/lib/day-progress';
import { DATABASE_NAME, initDatabase } from '@/lib/db-encryption';
import { HolidaysProvider } from '@/lib/holidays';
import { OnboardingProvider, useOnboarding } from '@/lib/onboarding';
import { PrivacyProvider, usePrivacy } from '@/lib/privacy';
import { ProfileProvider } from '@/lib/profile';
import { RoutineProvider, useRoutine } from '@/lib/routine';
import { ScheduleProvider, useSchedule } from '@/lib/schedule';
import { ClassroomProvider } from '@/lib/classroom';
import { SubjectLinksProvider } from '@/lib/subject-links';
import { useThemeMode } from '@/lib/theme';
import { UserDataScope } from '@/lib/user-data';

function RootNavigator() {
  const { user, isRestored } = useAuth();
  const { isUpdatingSchedule, isLoaded: isScheduleLoaded } = useSchedule();
  const { isLoaded: isRoutineLoaded } = useRoutine();
  const { isLoaded: isActivitiesLoaded } = useActivities();
  const { isLoaded: isDayProgressLoaded } = useDayProgress();
  const { isLoaded: isPrivacyLoaded, hasConsent } = usePrivacy();
  const { isLoaded: isOnboardingLoaded, isDone: isOnboardingDone } = useOnboarding();
  const isLoggedIn = user !== null;
  const needsConsent = isLoggedIn && !hasConsent;
  // First-run setup (profile, sleep, classes, routine, reminders), right after the consent.
  const showOnboarding = isLoggedIn && hasConsent && !isOnboardingDone;
  // "Nova grade", opened from the Agenda.
  const showSetup = isLoggedIn && hasConsent && isOnboardingDone && isUpdatingSchedule;
  const showApp = isLoggedIn && hasConsent && isOnboardingDone && !showSetup;

  // Wait for the Google session and saved data so login/setup don't flash for returning users.
  if (
    !isRestored ||
    !isScheduleLoaded ||
    !isRoutineLoaded ||
    !isActivitiesLoaded ||
    !isDayProgressLoaded ||
    !isPrivacyLoaded ||
    !isOnboardingLoaded
  ) {
    return null;
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!isLoggedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>

        <Stack.Protected guard={needsConsent}>
          <Stack.Screen name="consent" />
        </Stack.Protected>

        <Stack.Protected guard={showOnboarding}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>

        <Stack.Protected guard={showSetup}>
          <Stack.Screen name="setup" />
        </Stack.Protected>

        <Stack.Protected guard={showApp}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>

        {/* Always reachable: from the consent screen and from the profile. */}
        <Stack.Screen name="privacy" options={{ headerShown: true, title: 'Política de privacidade' }} />
        <Stack.Screen name="terms" options={{ headerShown: true, title: 'Termos de uso' }} />
      </Stack>
      {showApp ? <NotificationManager /> : null}
      {showApp ? <BehaviorTracker /> : null}
    </>
  );
}

export default function RootLayout() {
  // ☀️ / 🌙 chosen in the app (not the phone's setting), kept until switched again.
  const mode = useThemeMode();
  const base = mode === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: { ...base.colors, background: colors.background, card: colors.surface, text: colors.ink, border: colors.border, primary: colors.primary },
  };
  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <AuthProvider>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase}>
          <UserDataScope>
            <ScheduleProvider>
              <RoutineProvider>
                <ActivitiesProvider>
                  <CalendarSyncProvider>
                    <DayProgressProvider>
                      <PrivacyProvider>
                        <ProfileProvider>
                          <OnboardingProvider>
                          <BackupProvider>
                          <SubjectLinksProvider>
                            <ClassroomProvider>
                              <AgendaEventsProvider>
                                <HolidaysProvider>
                                  <RootNavigator />
                                </HolidaysProvider>
                              </AgendaEventsProvider>
                            </ClassroomProvider>
                          </SubjectLinksProvider>
                          </BackupProvider>
                          </OnboardingProvider>
                        </ProfileProvider>
                      </PrivacyProvider>
                    </DayProgressProvider>
                  </CalendarSyncProvider>
                </ActivitiesProvider>
              </RoutineProvider>
            </ScheduleProvider>
          </UserDataScope>
        </SQLiteProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
