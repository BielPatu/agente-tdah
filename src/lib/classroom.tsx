import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';

import { useActivities, type Activity } from './activities';
import { addDays, toISODate } from './dates';
import { hasClassroomScopes, isGoogleAvailable, requestClassroomAccess } from './google';
import {
  listActiveCourses,
  listCourseWork,
  listTurnedIn,
  type ClassroomCourse,
} from './google-classroom';
import { subjectKey } from './schedule-model';
import { useSubjectLinks } from './subject-links';

// Google Classroom connection: the student's active classes, which class of the agenda each
// one belongs to, and the import of their coursework as activities.

const SETTINGS_KEY = 'classroom';
/** Imported activities get this id prefix + the coursework id, so a new sync updates them. */
export const CLASSROOM_ID_PREFIX = 'classroom-';
/** Coursework due longer ago than this isn't brought in (it would only be noise). */
const PAST_DAYS = 7;
/** Automatic sync when the app opens, at most this often. */
const AUTO_SYNC_MS = 6 * 3_600_000;

type ClassroomState = {
  connected: boolean;
  courses: ClassroomCourse[];
  /** subjectKey(class name) → { course id, class name as shown }. */
  links: Record<string, { courseId: string; subject: string }>;
  /** Coursework ids ever imported: one the student deleted isn't brought back. */
  imported: string[];
  /** ms epoch of the last activity sync. */
  lastSync?: number;
  /** The student said "agora não" to the suggestion to connect. */
  promptDismissed?: boolean;
};

const EMPTY: ClassroomState = { connected: false, courses: [], links: {}, imported: [] };

export type SyncSummary = { added: number; updated: number; withoutDueDate: number };

type ClassroomContextValue = ClassroomState & {
  isLoaded: boolean;
  /** Google sign-in is there (not Expo Go / web), so Classroom can be offered. */
  isAvailable: boolean;
  /** Show the "conectar Classroom" suggestion. */
  shouldSuggest: boolean;
  isBusy: boolean;
  /** Asks Google for access and loads the active classes. */
  connect: () => Promise<void>;
  refreshCourses: () => Promise<void>;
  dismissPrompt: () => void;
  courseFor: (subject: string | undefined) => ClassroomCourse | undefined;
  /** Links (or unlinks, with null) a class of the agenda to a Classroom class. */
  linkSubject: (
    subject: string,
    courseId: string | null,
    options?: { updateLink?: boolean },
  ) => Promise<void>;
  /** Brings the coursework of every linked class in as activities. */
  syncActivities: () => Promise<SyncSummary>;
};

const ClassroomContext = createContext<ClassroomContextValue | null>(null);

/** Same name after accents/case are ignored, or one contains the other ("Cálculo I" / "Cálculo"). */
export function suggestCourse(subject: string, courses: ClassroomCourse[]) {
  const key = subjectKey(subject);
  if (!key) return undefined;
  return (
    courses.find((course) => subjectKey(course.name) === key) ??
    courses.find((course) => {
      const name = subjectKey(course.name);
      return name.length >= 4 && key.length >= 4 && (name.includes(key) || key.includes(name));
    })
  );
}

export function ClassroomProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { activities, isLoaded: activitiesLoaded, upsertActivities } = useActivities();
  const subjectLinks = useSubjectLinks();
  const [state, setState] = useState<ClassroomState>(EMPTY);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  // Latest values for the async sync (it reads them after awaits).
  const stateRef = useRef(state);
  const activitiesRef = useRef(activities);
  useEffect(() => {
    stateRef.current = state;
    activitiesRef.current = activities;
  });

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) setState({ ...EMPTY, ...(JSON.parse(row.value) as ClassroomState) });
      })
      .catch((error) => console.error('[classroom] failed to load', error))
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const save = useCallback(
    async (change: (current: ClassroomState) => ClassroomState) => {
      const next = change(stateRef.current);
      stateRef.current = next;
      setState(next);
      await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]);
    },
    [db],
  );

  async function busy<T>(work: () => Promise<T>) {
    setIsBusy(true);
    try {
      return await work();
    } finally {
      setIsBusy(false);
    }
  }

  async function refreshCourses() {
    const courses = await listActiveCourses();
    await save((current) => ({ ...current, connected: true, courses }));
  }

  async function connect() {
    await busy(async () => {
      await requestClassroomAccess();
      await refreshCourses();
    });
  }

  async function linkSubject(
    subject: string,
    courseId: string | null,
    { updateLink = true }: { updateLink?: boolean } = {},
  ) {
    const key = subjectKey(subject);
    if (!key) return;
    const course = courseId ? stateRef.current.courses.find((c) => c.id === courseId) : undefined;
    await save((current) => {
      const links = { ...current.links };
      if (course) links[key] = { courseId: course.id, subject: subject.trim() };
      else delete links[key];
      return { ...current, links };
    });
    // The "🏫 Classroom" button of the class opens the linked one.
    if (!updateLink) return;
    const existing = subjectLinks.linksFor(subject);
    await subjectLinks.setLinks(subject, { ...existing, classroom: course?.alternateLink });
  }

  const syncActivities = useCallback(async (): Promise<SyncSummary> => {
    const current = stateRef.current;
    const summary: SyncSummary = { added: 0, updated: 0, withoutDueDate: 0 };
    const links = Object.values(current.links);
    if (!links.length) return summary;

    const since = toISODate(addDays(new Date(), -PAST_DAYS));
    const existingIds = new Set(activitiesRef.current.map((a) => a.id));
    const incoming: Activity[] = [];
    const importedNow = new Set(current.imported);

    for (const { courseId, subject } of links) {
      const [work, turnedIn] = await Promise.all([listCourseWork(courseId), listTurnedIn(courseId)]);
      for (const item of work) {
        const id = `${CLASSROOM_ID_PREFIX}${item.id}`;
        if (!item.dueDate) {
          summary.withoutDueDate += 1;
          continue;
        }
        const isHere = existingIds.has(id);
        // Deleted by the student after an earlier import: leave it out.
        if (!isHere && current.imported.includes(item.id)) continue;
        // Old or already turned in: only kept up to date if it's already here.
        if (!isHere && (item.dueDate < since || turnedIn.has(item.id))) continue;
        importedNow.add(item.id);
        if (isHere) summary.updated += 1;
        else summary.added += 1;
        incoming.push({
          id,
          name: item.title,
          dueDate: item.dueDate,
          dueTime: item.dueTime,
          priority: 'Média',
          details: [item.description?.trim().slice(0, 500), `Classroom: ${item.alternateLink}`]
            .filter(Boolean)
            .join('\n\n'),
          completed: turnedIn.has(item.id),
          subject,
        });
      }
    }

    upsertActivities(incoming, (existing, fresh) => ({
      ...existing,
      // Classroom is the source of the name and deadline; priority and notes are the student's.
      name: fresh.name,
      dueDate: fresh.dueDate,
      dueTime: fresh.dueTime,
      subject: existing.subject ?? fresh.subject,
      completed: existing.completed || fresh.completed,
    }));
    await save((state) => ({ ...state, imported: [...importedNow], lastSync: Date.now() }));
    return summary;
  }, [save, upsertActivities]);

  // Keeps activities fresh: once in a while when the app opens.
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!isLoaded || !activitiesLoaded || autoSynced.current) return;
    if (!state.connected || !Object.keys(state.links).length || !hasClassroomScopes()) return;
    if (state.lastSync && Date.now() - state.lastSync < AUTO_SYNC_MS) return;
    autoSynced.current = true;
    syncActivities().catch((error) => console.warn('[classroom] auto sync failed', error));
  }, [isLoaded, activitiesLoaded, state, syncActivities]);

  const value: ClassroomContextValue = {
    ...state,
    isLoaded,
    isAvailable: isGoogleAvailable,
    shouldSuggest: isLoaded && isGoogleAvailable && !state.connected && !state.promptDismissed,
    isBusy,
    connect,
    refreshCourses: () => busy(refreshCourses),
    dismissPrompt: () => {
      save((current) => ({ ...current, promptDismissed: true })).catch((error) =>
        console.error('[classroom] failed to save', error),
      );
    },
    courseFor: (subject) => {
      const link = subject ? state.links[subjectKey(subject)] : undefined;
      return link ? state.courses.find((course) => course.id === link.courseId) : undefined;
    },
    linkSubject,
    syncActivities: () => busy(syncActivities),
  };

  return <ClassroomContext value={value}>{children}</ClassroomContext>;
}

export function useClassroom() {
  const context = use(ClassroomContext);
  if (!context) throw new Error('useClassroom must be used inside <ClassroomProvider>');
  return context;
}
