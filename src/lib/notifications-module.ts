import type * as NotificationsModule from 'expo-notifications';

/**
 * Loads expo-notifications defensively: a native build made before the package was
 * installed has no native module, and importing it there throws at startup. In that
 * case the app keeps working, just without notifications.
 */
let loaded: typeof NotificationsModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  loaded = require('expo-notifications') as typeof NotificationsModule;
} catch (error) {
  console.warn(
    '[notifications] expo-notifications indisponível neste build; gere um novo build nativo.',
    error,
  );
}

export const isNotificationsModuleAvailable = loaded !== null;

/** Only use after checking `isNotificationsModuleAvailable` (or `isNotificationsSupported`). */
export const Notifications = loaded as typeof NotificationsModule;
