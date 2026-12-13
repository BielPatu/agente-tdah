import * as SecureStore from 'expo-secure-store';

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

/**
 * Google Drive, only the app's own hidden folder: where the backup is kept. Atente can't see or
 * change any other file of the student's Drive.
 */
export const DRIVE_BACKUP_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

/**
 * Google Classroom, read only: the student's classes, and the coursework of those classes
 * with the student's own submissions (to know what was already turned in).
 */
export const CLASSROOM_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
];

/**
 * Google reports some Classroom permissions under their older names (the Cloud console also
 * lists them that way): both names are the same permission.
 */
const SCOPE_ALIASES: Record<string, string> = {
  'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly':
    'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly':
    'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
};
const canonicalScope = (scope: string) => SCOPE_ALIASES[scope] ?? scope;

/** Every scope of `wanted` is among `granted` (old and new names count as the same). */
function includesScopes(granted: string[], wanted: string[]) {
  const have = new Set(granted.map(canonicalScope));
  return wanted.every((scope) => have.has(canonicalScope(scope)));
}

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

/**
 * Extra permissions (calendar, Classroom) the student already granted. On Android the
 * signed-in account (and so every access token) only carries the scopes passed to
 * `configure`, even after `addScopes`: they must be configured again on every start.
 */
const EXTRA_SCOPES_KEY = 'atente.googleScopes';

function savedExtraScopes(): string[] {
  try {
    const saved = SecureStore.getItem(EXTRA_SCOPES_KEY);
    return saved ? (JSON.parse(saved) as string[]) : [];
  } catch {
    return [];
  }
}

let extraScopes: string[] = [];

/** Configures sign-in to carry `scopes` from now on (and remembers them). */
function configureWith(scopes: string[]) {
  extraScopes = [...new Set(scopes)];
  GoogleSigninLib.GoogleSignin.configure({
    webClientId: WEB_CLIENT_ID,
    iosClientId: IOS_CLIENT_ID,
    scopes: extraScopes,
  });
  try {
    if (extraScopes.length) SecureStore.setItem(EXTRA_SCOPES_KEY, JSON.stringify(extraScopes));
    else SecureStore.deleteItemAsync(EXTRA_SCOPES_KEY).catch(() => null);
  } catch (error) {
    console.warn('[google] could not save scopes', error);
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
  configureWith(savedExtraScopes());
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
    // An extra permission was taken back (e.g. in the Google account settings): keep the
    // login with the basic ones.
    if (extraScopes.length) {
      configureWith([]);
      try {
        const response = await GoogleSignin.signInSilently();
        return response.type === 'success' ? toGoogleUser(response.data) : null;
      } catch (retryError) {
        console.warn('[google] could not restore session', retryError);
        return null;
      }
    }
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
  // The next account starts with the basic permissions only.
  configureWith([]);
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

/**
 * Shows Google's consent screen for `scopes` (if not granted yet), then signs in again
 * carrying them, so access tokens include them. Throws a GoogleError with `messages`.
 */
async function requestScopes(
  scopes: string[],
  messages: { noUser: string; cancelled: string; missing: string },
) {
  ensureConfigured();
  const { GoogleSignin } = GoogleSigninLib;
  const has = () => includesScopes(GoogleSignin.getCurrentUser()?.scopes ?? [], scopes);
  if (has()) return;
  const before = extraScopes;
  try {
    const response = await GoogleSignin.addScopes({ scopes });
    if (!response) throw new GoogleError(messages.noUser);
    if (response.type !== 'success') throw new GoogleError(messages.cancelled, true);
    // Sign in again asking for them too: only then the account (and its tokens) carry them.
    configureWith([...before, ...scopes]);
    try {
      await GoogleSignin.signInSilently();
    } catch {
      // Not granted after all (an option left unchecked): back to what worked.
      configureWith(before);
      await GoogleSignin.signInSilently().catch(() => null);
      throw new GoogleError(messages.missing);
    }
    if (!has()) throw new GoogleError(messages.missing);
  } catch (error) {
    throw toGoogleError(error);
  }
}

/** Asks the student for calendar access (shows Google's consent screen if not granted yet). */
export async function requestCalendarAccess() {
  await requestScopes([CALENDAR_SCOPE], {
    noUser: 'Entre com Google de novo para ligar a agenda.',
    cancelled: 'Acesso à agenda cancelado.',
    missing: 'Sem permissão para a agenda. Marque a opção de agenda na tela do Google.',
  });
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

export function hasClassroomScopes() {
  if (!isGoogleAvailable) return false;
  ensureConfigured();
  return includesScopes(GoogleSigninLib.GoogleSignin.getCurrentUser()?.scopes ?? [], CLASSROOM_SCOPES);
}

/** Asks for Classroom access (Google's consent screen) when not granted yet. */
export async function requestClassroomAccess() {
  await requestScopes(CLASSROOM_SCOPES, {
    noUser: 'Entre com Google de novo para conectar o Classroom.',
    cancelled: 'Conexão com o Classroom cancelada.',
    missing:
      'O Google não liberou o acesso ao Classroom. Toque em Conectar de novo e, na tela do Google, marque as opções de turmas e de trabalhos (ou "Selecionar tudo").',
  });
}

export function hasDriveBackupScope() {
  if (!isGoogleAvailable) return false;
  ensureConfigured();
  return includesScopes(GoogleSigninLib.GoogleSignin.getCurrentUser()?.scopes ?? [], [DRIVE_BACKUP_SCOPE]);
}

/** Asks for the Drive app folder (Google's consent screen) when not granted yet. */
export async function requestDriveBackupAccess() {
  await requestScopes([DRIVE_BACKUP_SCOPE], {
    noUser: 'Entre com Google de novo para usar o backup.',
    cancelled: 'Acesso ao Google Drive cancelado.',
    missing: 'O Google não liberou o acesso ao Drive. Toque de novo e marque a opção do Google Drive.',
  });
}
