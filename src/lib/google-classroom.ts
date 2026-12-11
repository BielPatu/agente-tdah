// Google Classroom REST API (v1), read only. Docs: https://developers.google.com/classroom/reference/rest
import { getGoogleAccessToken } from './google';

const API = 'https://classroom.googleapis.com/v1';

export type ClassroomCourse = {
  id: string;
  name: string;
  section?: string;
  room?: string;
  /** Opens the class in the Classroom app / site. */
  alternateLink: string;
};

export type ClassroomWork = {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  /** Local "YYYY-MM-DD" / "HH:MM" (Classroom sends UTC); absent when there's no due date. */
  dueDate?: string;
  dueTime?: string;
  alternateLink: string;
};

export class ClassroomApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`Google Classroom API ${status}: ${detail}`);
  }
}

/** Message the student can act on. */
export function classroomErrorMessage(error: unknown) {
  if (error instanceof ClassroomApiError) {
    if (error.status === 403 && /SERVICE_DISABLED|has not been used|is disabled/i.test(error.detail)) {
      return 'A API do Google Classroom não está ativada no projeto do app no Google Cloud.';
    }
    if (error.status === 403 && /SCOPE_INSUFFICIENT|insufficient/i.test(error.detail)) {
      return 'Falta permissão para o Classroom. Toque em Conectar de novo e marque as opções de turmas e de trabalhos.';
    }
    if (error.status === 403) {
      return 'O Classroom recusou o acesso. Contas de escola às vezes bloqueiam apps externos: fale com a secretaria ou TI da escola.';
    }
    if (error.status === 401) return 'Sua sessão do Google expirou. Entre de novo e tente outra vez.';
  }
  if (error instanceof Error && !(error instanceof ClassroomApiError)) return error.message;
  return 'Não foi possível falar com o Classroom agora. Tente de novo.';
}

async function get<T>(path: string): Promise<T> {
  let token = await getGoogleAccessToken();
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401 && attempt === 0) {
      token = await getGoogleAccessToken(token);
      continue;
    }
    if (!response.ok) throw new ClassroomApiError(response.status, (await response.text()).slice(0, 300));
    return (await response.json()) as T;
  }
}

/** Every page of a list endpoint. */
async function getAll<T>(path: string, field: string): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 20; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const data = await get<Record<string, unknown> & { nextPageToken?: string }>(
      `${path}${separator}pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
    );
    items.push(...((data[field] as T[] | undefined) ?? []));
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return items;
}

/** The student's active classes. */
export async function listActiveCourses(): Promise<ClassroomCourse[]> {
  type Raw = { id: string; name: string; section?: string; room?: string; alternateLink: string };
  const raw = await getAll<Raw>('/courses?studentId=me&courseStates=ACTIVE', 'courses');
  return raw
    .map(({ id, name, section, room, alternateLink }) => ({ id, name, section, room, alternateLink }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Classroom's due date + time are UTC. Without a time, the end of that day here. */
function localDue(
  date?: { year?: number; month?: number; day?: number },
  time?: { hours?: number; minutes?: number },
) {
  if (!date?.year || !date.month || !date.day) return {};
  if (!time || (time.hours === undefined && time.minutes === undefined)) {
    return { dueDate: `${date.year}-${pad(date.month)}-${pad(date.day)}`, dueTime: '23:59' };
  }
  const due = new Date(
    Date.UTC(date.year, date.month - 1, date.day, time.hours ?? 0, time.minutes ?? 0),
  );
  return {
    dueDate: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`,
    dueTime: `${pad(due.getHours())}:${pad(due.getMinutes())}`,
  };
}

/** Published coursework of a class. */
export async function listCourseWork(courseId: string): Promise<ClassroomWork[]> {
  type Raw = {
    id: string;
    courseId: string;
    title: string;
    description?: string;
    dueDate?: { year?: number; month?: number; day?: number };
    dueTime?: { hours?: number; minutes?: number };
    alternateLink: string;
  };
  const raw = await getAll<Raw>(
    `/courses/${encodeURIComponent(courseId)}/courseWork?courseWorkStates=PUBLISHED`,
    'courseWork',
  );
  return raw.map((work) => ({
    id: work.id,
    courseId: work.courseId,
    title: work.title,
    description: work.description,
    alternateLink: work.alternateLink,
    ...localDue(work.dueDate, work.dueTime),
  }));
}

/** Coursework ids of a class the student already turned in (or got back graded). */
export async function listTurnedIn(courseId: string): Promise<Set<string>> {
  type Raw = { courseWorkId: string; state?: string };
  const raw = await getAll<Raw>(
    `/courses/${encodeURIComponent(courseId)}/courseWork/-/studentSubmissions?userId=me`,
    'studentSubmissions',
  );
  return new Set(
    raw.filter((s) => s.state === 'TURNED_IN' || s.state === 'RETURNED').map((s) => s.courseWorkId),
  );
}
