import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import {
  googleRestoreSession,
  googleRevokeAccess,
  googleSignIn,
  googleSignOut,
  isGoogleAvailable,
  type GoogleUser,
} from './google';

export type AuthUser = GoogleUser & {
  /** True for the offline test account used where Google sign-in can't run (Expo Go, web). */
  isDemo?: boolean;
};

export type AuthSession = {
  /** When this session started on this device, or was restored at app launch. */
  since: Date;
  /** True when the app reopened with a saved Google session instead of a fresh sign-in. */
  restored: boolean;
};

type AuthContextValue = {
  user: AuthUser | null;
  session: AuthSession | null;
  /** False until the saved Google session has been checked. */
  isRestored: boolean;
  isSigningIn: boolean;
  /** Whether this build can sign in with Google (not in Expo Go or on web). */
  canUseGoogle: boolean;
  /** Throws a GoogleError with a message ready to show. */
  signInWithGoogle: () => Promise<void>;
  /** Development only: enter without Google where it isn't available. */
  signInDemo: (() => void) | null;
  signOut: () => Promise<void>;
  /** Signs out and removes every permission Atente got from the Google account. */
  disconnectGoogle: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_USER: AuthUser = {
  name: 'Estudante Atente',
  email: 'teste@atente.app',
  isDemo: true,
};

/**
 * Google sign-in with @react-native-google-signin/google-signin. The session itself is kept by
 * the Google SDK on the device; we restore it silently on launch.
 */
export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isRestored, setIsRestored] = useState(!isGoogleAvailable);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    if (!isGoogleAvailable) return;
    let cancelled = false;
    googleRestoreSession()
      .then((restored) => {
        if (cancelled || !restored) return;
        setUser(restored);
        setSession({ since: new Date(), restored: true });
      })
      .finally(() => {
        if (!cancelled) setIsRestored(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function startSession(next: AuthUser) {
    setUser(next);
    setSession({ since: new Date(), restored: false });
  }

  async function signInWithGoogle() {
    setIsSigningIn(true);
    try {
      startSession(await googleSignIn());
    } finally {
      setIsSigningIn(false);
    }
  }

  /** Leave the app state first so nothing (e.g. calendar sync) runs for a signed-out user. */
  function endSession() {
    const wasDemo = user?.isDemo ?? false;
    setUser(null);
    setSession(null);
    return wasDemo;
  }

  async function signOut() {
    if (!endSession()) await googleSignOut();
  }

  async function disconnectGoogle() {
    if (!endSession()) await googleRevokeAccess();
  }

  return (
    <AuthContext
      value={{
        user,
        session,
        isRestored,
        isSigningIn,
        canUseGoogle: isGoogleAvailable,
        signInWithGoogle,
        signInDemo: !isGoogleAvailable && __DEV__ ? () => startSession(DEMO_USER) : null,
        signOut,
        disconnectGoogle,
      }}>
      {children}
    </AuthContext>
  );
}

export function useAuth() {
  const context = use(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return context;
}
