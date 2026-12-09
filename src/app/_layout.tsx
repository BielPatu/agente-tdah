import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { NotificationManager } from '@/components/notification-manager';
import { ActivitiesProvider, useActivities } from '@/lib/activities';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CalendarSyncProvider } from '@/lib/calendar-sync';
import { DayProgressProvider, useDayProgress } from '@/lib/day-progress';
import { migrateDbIfNeeded } from '@/lib/db';
import { RoutineProvider, useRoutine } from '@/lib/routine';
import { ScheduleProvider, useSchedule } from '@/lib/schedule';

function RootNavigator() {
  const { user, isRestored } = useAuth();
  const { isSetupComplete, isUpdatingSchedule, isLoaded: isScheduleLoaded } = useSchedule();
  const { isLoaded: isRoutineLoaded } = useRoutine();
  const { isLoaded: isActivitiesLoaded } = useActivities();
  const { isLoaded: isDayProgressLoaded } = useDayProgress();
  const isLoggedIn = user !== null;
  const showSetup = isLoggedIn && (!isSetupComplete || isUpdatingSchedule);

  // Wait for the Google session and saved data so login/setup don't flash for returning users.
  if (
    !isRestored ||
    !isScheduleLoaded ||
    !isRoutineLoaded ||
    !isActivitiesLoaded ||
    !isDayProgressLoaded
  ) {
    return null;
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!isLoggedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>

        <Stack.Protected guard={showSetup}>
          <Stack.Screen name="setup" />
        </Stack.Protected>

        <Stack.Protected guard={isLoggedIn && !showSetup}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
      </Stack>
      {isLoggedIn && !showSetup ? <NotificationManager /> : null}
    </>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <SQLiteProvider databaseName="ritmo.db" onInit={migrateDbIfNeeded}>
          <ScheduleProvider>
            <RoutineProvider>
              <ActivitiesProvider>
                <CalendarSyncProvider>
                  <DayProgressProvider>
                    <RootNavigator />
                  </DayProgressProvider>
                </CalendarSyncProvider>
              </ActivitiesProvider>
            </RoutineProvider>
          </ScheduleProvider>
        </SQLiteProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
