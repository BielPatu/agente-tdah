import { GoogleSigninLib, isGoogleSigninModuleAvailable } from './google-signin-module';

export type GoogleUser = {
  /** Google account id; absent for the offline test account. */
  id?: string;
  name: string;
  email: string;
  photo?: string;
  givenName?: string;
  familyName?: string;
};

/**
 * Lets the app create its own "Atente" calendar and manage only the events on it.
 * It cannot read or change the student's other calendars.
 */
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';

// Client IDs are public identifiers, not secrets. Empty values count as "not set".
const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined;
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined;

/** True when this build can talk to Google (native module present, not web). */
export const isGoogleAvailable = isGoogleSigninModuleAvailable;

/** Error whose message can be shown to the student as is. */
export class GoogleError extends Error {
  constructor(
    message: string,
    readonly cancelled = false,
  ) {
    super(message);
  }
}

let configured = false;
function ensureConfigured() {
  if (!isGoogleAvailable) {
    throw new GoogleError(
      'O login com Google só funciona no app instalado (build de desenvolvimento ou da loja), não no Expo Go nem na web.',
    );
  }
  if (configured) return;
  GoogleSigninLib.GoogleSignin.configure({
    webClientId: WEB_CLIENT_ID,
    iosClientId: IOS_CLIENT_ID,
  });
  configured = true;
}

function toGoogleUser(data: {
  user: {
    id: string;
    name: string | null;
    email: string;
    photo: string | null;
    givenName: string | null;
    familyName: string | null;
  };
}) {
  return {
    id: data.user.id,
    name: data.user.name ?? data.user.email,
    email: data.user.email,
    photo: data.user.photo ?? undefined,
    givenName: data.user.givenName ?? undefined,
    familyName: data.user.familyName ?? undefined,
  } satisfies GoogleUser;
}

/** Turns native errors into messages the student can act on. */
function toGoogleError(error: unknown): GoogleError {
  if (error instanceof GoogleError) return error;
  const { isErrorWithCode, statusCodes } = GoogleSigninLib;
  if (isErrorWithCode(error)) {
    switch (String(error.code)) {
      case statusCodes.SIGN_IN_CANCELLED:
        return new GoogleError('Login cancelado.', true);
      case statusCodes.IN_PROGRESS:
        return new GoogleError('Já existe um login em andamento.');
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        return new GoogleError('Atualize o Google Play Services para entrar com Google.');
      case '10':
        // Android DEVELOPER_ERROR: package name / SHA-1 not registered in Google Cloud.
        return new GoogleError(
          'Login com Google não configurado para este build (confira pacote e SHA-1 no Google Cloud).',
        );
    }
  }
  console.error('[google] unexpected error', error);
  return new GoogleError('Não foi possível falar com o Google agora. Tente de novo.');
}

export async function googleSignIn(): Promise<GoogleUser> {
  ensureConfigured();
  const { GoogleSignin, isSuccessResponse } = GoogleSigninLib;
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (!isSuccessResponse(response)) throw new GoogleError('Login cancelado.', true);
    return toGoogleUser(response.data);
  } catch (error) {
    throw toGoogleError(error);
  }
}

/** Restores the previous session without showing any screen. Null when there is none. */
export async function googleRestoreSession(): Promise<GoogleUser | null> {
  if (!isGoogleAvailable) return null;
  ensureConfigured();
  const { GoogleSignin } = GoogleSigninLib;
  if (!GoogleSignin.hasPreviousSignIn()) return null;
  try {
    const response = await GoogleSignin.signInSilently();
    return response.type === 'success' ? toGoogleUser(response.data) : null;
  } catch (error) {
    console.warn('[google] could not restore session', error);
    return null;
  }
}

export async function googleSignOut() {
  if (!isGoogleAvailable) return;
  ensureConfigured();
  try {
    await GoogleSigninLib.GoogleSignin.signOut();
  } catch (error) {
    console.warn('[google] sign out failed', error);
  }
}

/** Removes every permission Atente got from this Google account, then signs out. */
export async function googleRevokeAccess() {
  if (!isGoogleAvailable) return;
  ensureConfigured();
  try {
    await GoogleSigninLib.GoogleSignin.revokeAccess();
  } catch (error) {
    console.warn('[google] revoke failed', error);
  }
  await googleSignOut();
}

/** Google permissions granted to Atente right now (e.g. the calendar scope). */
export function grantedScopes(): string[] {
  if (!isGoogleAvailable) return [];
  ensureConfigured();
  return GoogleSigninLib.GoogleSignin.getCurrentUser()?.scopes ?? [];
}

export function hasCalendarScope() {
  if (!isGoogleAvailable) return false;
  ensureConfigured();
  return GoogleSigninLib.GoogleSignin.getCurrentUser()?.scopes.includes(CALENDAR_SCOPE) ?? false;
}

/** Asks the student for calendar access (shows Google's consent screen if not granted yet). */
export async function requestCalendarAccess() {
  ensureConfigured();
  if (hasCalendarScope()) return;
  try {
    const response = await GoogleSigninLib.GoogleSignin.addScopes({ scopes: [CALENDAR_SCOPE] });
    if (!response) throw new GoogleError('Entre com Google de novo para ligar a agenda.');
    if (response.type !== 'success') throw new GoogleError('Acesso à agenda cancelado.', true);
    if (!response.data.scopes.includes(CALENDAR_SCOPE)) {
      throw new GoogleError('Sem permissão para a agenda. Marque a opção de agenda na tela do Google.');
    }
  } catch (error) {
    throw toGoogleError(error);
  }
}

/** Current OAuth access token. Pass the rejected token to get a fresh one after a 401. */
export async function getGoogleAccessToken(rejectedToken?: string) {
  ensureConfigured();
  const { GoogleSignin } = GoogleSigninLib;
  try {
    if (rejectedToken) {
      // Android caches tokens; iOS refreshes on its own and has no such call.
      await GoogleSignin.clearCachedAccessToken(rejectedToken).catch(() => null);
    }
    const { accessToken } = await GoogleSignin.getTokens();
    return accessToken;
  } catch (error) {
    throw toGoogleError(error);
  }
}
