import { Platform } from 'react-native';

import type * as GoogleSigninModule from '@react-native-google-signin/google-signin';

/**
 * Loads @react-native-google-signin/google-signin defensively. It has native code, so it is
 * missing in Expo Go and in native builds made before it was installed; the free version
 * also has no web support. In those cases the app keeps working, just without Google.
 */
let loaded: typeof GoogleSigninModule | null = null;
if (Platform.OS !== 'web') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('@react-native-google-signin/google-signin') as typeof GoogleSigninModule;
  } catch (error) {
    console.warn(
      '[google] google-signin indisponível neste build; gere um novo build nativo.',
      error,
    );
  }
}

export const isGoogleSigninModuleAvailable = loaded !== null;

/** Only use after checking `isGoogleSigninModuleAvailable` (or `isGoogleAvailable`). */
export const GoogleSigninLib = loaded as typeof GoogleSigninModule;
