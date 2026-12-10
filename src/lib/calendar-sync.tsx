import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import { useActivities } from './activities';
import { useAuth } from './auth';
import {
  currentWeekAnchor,
  desiredEvents,
  deviceTimeZone,
  hashBody,
  type SyncedEntry,
} from './calendar-sync-model';
import { GoogleError, hasCalendarScope, requestCalendarAccess } from './google';
import {
  CalendarApiError,
  createCalendar,
  deleteEvent,
  getCalendar,
  insertEvent,
  isGone,
  updateEvent,
} from './google-calendar';
import { useSchedule } from './schedule';
import { subjectKey } from './schedule-model';

const SETTINGS_KEY = 'google_calendar_sync';
const CALENDAR_NAME = 'Atente';
/** Wait for the student to stop editing before talking to Google. */
const AUTO_SYNC_DELAY_MS = 2000;

type StoredSync = {
  /** Google account this state belongs to; another account starts from scratch. */
  account: string | null;
  enabled: boolean;
  calendarId?: string;
  /** App item key → event created in Google. */
  entries: Record<string, SyncedEntry>;
  lastSyncedAt?: string;
  /** `subjectKey`s of subjects the student took out of Google; they stay in the app. */
  excludedSubjects?: string[];
};

const EMPTY: StoredSync = { account: null, enabled: false, entries: {} };

type CalendarSyncContextValue = {
  /** False for the test account and in builds without Google (Expo Go, web). */
  canSync: boolean;
  isEnabled: boolean;
  isSyncing: boolean;
  /** ISO timestamp of the last successful sync. */
  lastSyncedAt?: string;
  /** Message ready to show, or empty. */
  error: string;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** False when the student took this subject out of Google Calendar. */
  isSubjectSynced: (title: string) => boolean;
  /** Takes every class of the subject out of Google (or sends them again). */
  setSubjectSynced: (title: string, synced: boolean) => Promise<void>;
};

const CalendarSyncContext = createContext<CalendarSyncContextValue | null>(null);

function errorMessage(error: unknown) {
  if (error instanceof GoogleError) return error.message;
  if (
    error instanceof CalendarApiError &&
    /SERVICE_DISABLED|accessNotConfigured|has not been used/.test(error.message)
  ) {
    // Setup problem on the developer's side, not something the student can fix.
    return 'A Google Calendar API não está ativada no projeto do Google Cloud do Atente.';
  }
  if (error instanceof CalendarApiError && (error.status === 401 || error.status === 403)) {
    return 'O Google recusou o acesso à agenda. Desligue e ligue a sincronização de novo.';
  }
  if (error instanceof TypeError) return 'Sem internet agora. Vamos tentar de novo depois.';
  return 'Não foi possível sincronizar agora. Tente de novo.';
}

/**
 * One-way sync: classes and open activities from Atente are mirrored into an "Atente"
 * calendar in the student's Google account. Nothing is read back from Google.
 */
export function CalendarSyncProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user, canUseGoogle } = useAuth();
  const { events, isSetupComplete } = useSchedule();
  const { activities } = useActivities();

  const [stored, setStored] = useState<StoredSync>(EMPTY);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState('');

  // Latest values for the sync loop, which outlives a single render.
  const storedRef = useRef(stored);
  const dataRef = useRef({ events, activities });
  const runningRef = useRef(false);
  const pendingRef = useRef<{ force: boolean } | null>(null);

  useEffect(() => {
    dataRef.current = { events, activities };
  }, [events, activities]);

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (cancelled || !row) return;
        const saved = { ...EMPTY, ...(JSON.parse(row.value) as StoredSync) };
        storedRef.current = saved;
        setStored(saved);
      })
      .catch((e) => console.error('[calendar-sync] failed to load', e))
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const canSync = canUseGoogle && user !== null && !user.isDemo;
  const isMine = canSync && stored.account === user?.email;
  const isEnabled = isMine && stored.enabled;

  async function save(next: StoredSync) {
    storedRef.current = next;
    setStored(next);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]);
  }

  async function syncOnce(force: boolean) {
    const timeZone = deviceTimeZone();
    const state = storedRef.current;
    let calendarId = state.calendarId;
    let entries = { ...state.entries };

    try {
      if (calendarId) {
        try {
          await getCalendar(calendarId);
        } catch (e) {
          if (!isGone(e)) throw e;
          // The student deleted the calendar in Google: start a new one.
          calendarId = undefined;
        }
      }
      if (!calendarId) {
        calendarId = await createCalendar(CALENDAR_NAME, timeZone);
        entries = {};
      }

      const { events: classes, activities: tasks } = dataRef.current;
      const excluded = new Set(storedRef.current.excludedSubjects ?? []);
      const desired = desiredEvents(classes, tasks, timeZone, excluded);
      const wanted = new Set(desired.map((item) => item.key));

      for (const item of desired) {
        const previous = entries[item.key];
        const anchor = previous?.anchor ?? currentWeekAnchor();
        const body = item.build(anchor);
        const hash = hashBody(body);
        if (previous && previous.hash === hash && !force) continue;

        if (previous) {
          try {
            await updateEvent(calendarId, previous.eventId, body);
            entries[item.key] = { ...previous, hash };
            continue;
          } catch (e) {
            if (!isGone(e)) throw e;
          }
        }
        entries[item.key] = { eventId: await insertEvent(calendarId, body), hash, anchor };
      }

      for (const key of Object.keys(entries)) {
        if (wanted.has(key)) continue;
        await deleteEvent(calendarId, entries[key].eventId);
        delete entries[key];
      }

      await save({ ...storedRef.current, calendarId, entries, lastSyncedAt: new Date().toISOString() });
    } catch (e) {
      // Keep what already reached Google, so the next try doesn't create duplicates.
      await save({ ...storedRef.current, calendarId, entries });
      throw e;
    }
  }

  /** Runs one sync at a time; changes made meanwhile trigger one more run afterwards. */
  async function requestSync(force: boolean) {
    if (runningRef.current) {
      pendingRef.current = { force: force || (pendingRef.current?.force ?? false) };
      return;
    }
    runningRef.current = true;
    setIsSyncing(true);
    setError('');
    try {
      let next: { force: boolean } | null = { force };
      while (next) {
        pendingRef.current = null;
        if (!hasCalendarScope()) {
          throw new GoogleError('O acesso à agenda foi removido. Ligue a sincronização de novo.');
        }
        await syncOnce(next.force);
        next = pendingRef.current;
      }
    } catch (e) {
      console.warn('[calendar-sync] sync failed', e);
      setError(errorMessage(e));
    } finally {
      pendingRef.current = null;
      runningRef.current = false;
      setIsSyncing(false);
    }
  }

  const onDataChanged = useEffectEvent(() => {
    if (isEnabled) void requestSync(false);
  });

  // Not before setup is done: an empty schedule would wipe the student's Google calendar
  // (e.g. right after signing back in on a phone that was cleared at sign-out).
  useEffect(() => {
    if (!isLoaded || !isEnabled || !isSetupComplete) return;
    const timer = setTimeout(onDataChanged, AUTO_SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isLoaded, isEnabled, isSetupComplete, events, activities]);

  async function enable() {
    if (!canSync || !user) return;
    setError('');
    try {
      await requestCalendarAccess();
    } catch (e) {
      if (!(e instanceof GoogleError && e.cancelled)) setError(errorMessage(e));
      return;
    }
    // A different Google account than last time: forget the old calendar.
    const base = storedRef.current.account === user.email ? storedRef.current : EMPTY;
    await save({ ...base, account: user.email, enabled: true });
    await requestSync(true);
  }

  async function disable() {
    setError('');
    await save({ ...storedRef.current, enabled: false });
  }

  function isSubjectSynced(title: string) {
    return !(stored.excludedSubjects ?? []).includes(subjectKey(title));
  }

  async function setSubjectSynced(title: string, synced: boolean) {
    const key = subjectKey(title);
    const current = storedRef.current.excludedSubjects ?? [];
    const excludedSubjects = synced
      ? current.filter((k) => k !== key)
      : [...new Set([...current, key])];
    await save({ ...storedRef.current, excludedSubjects });
    // The next sync deletes (or recreates) that subject's events in Google.
    if (isEnabled) await requestSync(false);
  }

  return (
    <CalendarSyncContext
      value={{
        canSync,
        isEnabled,
        isSyncing,
        lastSyncedAt: isMine ? stored.lastSyncedAt : undefined,
        error,
        enable,
        disable,
        syncNow: () => requestSync(true),
        isSubjectSynced,
        setSubjectSynced,
      }}>
      {children}
    </CalendarSyncContext>
  );
}

export function useCalendarSync() {
  const context = use(CalendarSyncContext);
  if (!context) {
    throw new Error('useCalendarSync must be used inside <CalendarSyncProvider>.');
  }
  return context;
}
