import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { BehaviorTracker } from '@/components/behavior-tracker';
import { NotificationManager } from '@/components/notification-manager';
// Defines the background task that brings back dismissed deadline notifications. It must be
// defined as soon as the bundle loads, also when Android starts the app only to run the task.
import '@/lib/deadline-stickies';
import { ActivitiesProvider, useActivities } from '@/lib/activities';
import { AgendaEventsProvider } from '@/lib/agenda-events';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CalendarSyncProvider } from '@/lib/calendar-sync';
import { DayProgressProvider, useDayProgress } from '@/lib/day-progress';
import { DATABASE_NAME, initDatabase } from '@/lib/db-encryption';
import { PrivacyProvider, usePrivacy } from '@/lib/privacy';
import { ProfileProvider } from '@/lib/profile';
import { RoutineProvider, useRoutine } from '@/lib/routine';
import { ScheduleProvider, useSchedule } from '@/lib/schedule';
import { ClassroomProvider } from '@/lib/classroom';
import { SubjectLinksProvider } from '@/lib/subject-links';
import { UserDataScope } from '@/lib/user-data';

function RootNavigator() {
  const { user, isRestored } = useAuth();
  const { isSetupComplete, isUpdatingSchedule, isLoaded: isScheduleLoaded } = useSchedule();
  const { isLoaded: isRoutineLoaded } = useRoutine();
  const { isLoaded: isActivitiesLoaded } = useActivities();
  const { isLoaded: isDayProgressLoaded } = useDayProgress();
  const { isLoaded: isPrivacyLoaded, hasConsent } = usePrivacy();
  const isLoggedIn = user !== null;
  const needsConsent = isLoggedIn && !hasConsent;
  const showSetup = isLoggedIn && hasConsent && (!isSetupComplete || isUpdatingSchedule);
  const showApp = isLoggedIn && hasConsent && !showSetup;

  // Wait for the Google session and saved data so login/setup don't flash for returning users.
  if (
    !isRestored ||
    !isScheduleLoaded ||
    !isRoutineLoaded ||
    !isActivitiesLoaded ||
    !isDayProgressLoaded ||
    !isPrivacyLoaded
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
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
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
                          <SubjectLinksProvider>
                            <ClassroomProvider>
                              <AgendaEventsProvider>
                                <RootNavigator />
                              </AgendaEventsProvider>
                            </ClassroomProvider>
                          </SubjectLinksProvider>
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
