import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Linking } from 'react-native';

import { subjectKey } from './schedule-model';

// Links of each class (by name, not by event): the Google Classroom class and any other
// links the student adds (NotebookLM, Drive, YouTube, the course site…). Kept apart from the
// events, so sending a new timetable print doesn't lose them.

export type SubjectLinks = {
  classroom?: string;
  /** Any other links, in the order they were added. */
  others?: string[];
  /** Older versions: the class notebook. Read as one of `others`. */
  notebook?: string;
};
export type LinkKind = 'classroom';

const SETTINGS_KEY = 'subject-links';

export const LINK_KINDS: Record<
  LinkKind,
  { label: string; hosts: string[]; example: string; button: string; icon: string }
> = {
  classroom: {
    label: 'Google Classroom',
    hosts: ['classroom.google.com'],
    example: 'classroom.google.com/c/…',
    button: 'Classroom',
    icon: '🏫',
  },
};

/** The other links, with the notebook of older versions among them. */
export function otherLinks(links: SubjectLinks) {
  return [...(links.notebook ? [links.notebook] : []), ...(links.others ?? [])].filter(
    (link, index, all) => all.indexOf(link) === index,
  );
}

/** A short name for a link's button: "NotebookLM", "Drive", "YouTube"… or its site. */
const LINK_NAMES: [RegExp, string, string][] = [
  [/notebooklm\.google|notebook\.google/, 'NotebookLM', '📔'],
  [/docs\.google\.com\/presentation/, 'Slides', '📊'],
  [/docs\.google\.com\/spreadsheets/, 'Planilha', '📊'],
  [/docs\.google\.com\/forms|forms\.gle/, 'Formulário', '📝'],
  [/docs\.google\.com/, 'Docs', '📄'],
  [/drive\.google\.com/, 'Drive', '📁'],
  [/meet\.google\.com/, 'Meet', '🎥'],
  [/classroom\.google\.com/, 'Classroom', '🏫'],
  [/gemini\.google\.com/, 'Gemini', '✨'],
  [/colab\.research\.google\.com/, 'Colab', '💻'],
  [/youtube\.com|youtu\.be/, 'YouTube', '▶️'],
  [/zoom\.us/, 'Zoom', '🎥'],
  [/teams\.microsoft\.com/, 'Teams', '🎥'],
  [/notion\.(so|site)/, 'Notion', '📒'],
  [/github\.com/, 'GitHub', '💻'],
  [/moodle/, 'Moodle', '🎓'],
];

export function linkLabel(url: string) {
  const host = url.replace(/^https?:\/\//i, '').toLowerCase().replace(/^www\./, '');
  const known = LINK_NAMES.find(([pattern]) => pattern.test(host));
  if (known) return { name: known[1], icon: known[2] };
  return { name: host.split(/[/?#]/)[0], icon: '🔗' };
}

/**
 * Any pasted link, cleaned up (with or without "https://", picked out of a shared text).
 * `undefined` for an empty field, `null` when there's no link in it.
 */
export function normalizeAnyLink(text: string): string | undefined | null {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const candidate = trimmed.match(/(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s<>"']*)?/i)?.[0];
  if (!candidate) return null;
  return (/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`)
    .replace(/^http:/i, 'https:')
    .replace(/[).,;!?]+$/, '');
}

/**
 * The pasted link, cleaned up. Accepts the whole text from a "Compartilhar" button (the link
 * is picked out of it), with or without "https://" and "www.". `undefined` for an empty field,
 * `null` when there's no link of that service in it.
 */
export function normalizeLink(text: string, kind: LinkKind): string | undefined | null {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  // Every link-looking piece of the text, with or without the scheme.
  const candidates = trimmed.match(/(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s<>"']*)?/gi) ?? [];
  for (const candidate of candidates) {
    const url = (/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`)
      .replace(/^http:/i, 'https:')
      // Punctuation that ends a sentence isn't part of the link.
      .replace(/[).,;!?]+$/, '');
    const host = url.replace(/^https:\/\//i, '').split(/[/?#]/)[0].toLowerCase().replace(/^www\./, '');
    if (LINK_KINDS[kind].hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`) || host.includes(allowed.split('.')[0]))) {
      return url;
    }
  }
  return null;
}

/** Opens in the Classroom / NotebookLM app when installed (Android app links), else the browser. */
export async function openSubjectLink(url: string) {
  try {
    await Linking.openURL(url);
    return true;
  } catch (error) {
    console.error('[subject-links] could not open', error);
    return false;
  }
}

type SubjectLinksContextValue = {
  linksFor: (subject: string | undefined) => SubjectLinks;
  setLinks: (subject: string, links: SubjectLinks) => Promise<void>;
};

const SubjectLinksContext = createContext<SubjectLinksContextValue | null>(null);

export function SubjectLinksProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [all, setAll] = useState<Record<string, SubjectLinks>>({});
  // Latest saved value: several subjects can be saved one after the other in the same tick.
  const latest = useRef(all);

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) {
          latest.current = JSON.parse(row.value) as Record<string, SubjectLinks>;
          setAll(latest.current);
        }
      })
      .catch((error) => console.error('[subject-links] failed to load', error));
    return () => {
      cancelled = true;
    };
  }, [db]);

  const value: SubjectLinksContextValue = {
    // `all` and the ref hold the same object; the ref is also current mid-tick, after a save.
    linksFor: (subject) => (subject ? ((all === latest.current ? all : latest.current)[subjectKey(subject)] ?? {}) : {}),
    setLinks: async (subject, links) => {
      const key = subjectKey(subject);
      if (!key) return;
      const next = { ...latest.current };
      const others = otherLinks(links);
      const cleaned: SubjectLinks = {
        ...(links.classroom ? { classroom: links.classroom } : {}),
        ...(others.length ? { others } : {}),
      };
      if (cleaned.classroom || cleaned.others) next[key] = cleaned;
      else delete next[key];
      latest.current = next;
      setAll(next);
      await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]);
    },
  };

  return <SubjectLinksContext value={value}>{children}</SubjectLinksContext>;
}

export function useSubjectLinks() {
  const context = use(SubjectLinksContext);
  if (!context) throw new Error('useSubjectLinks must be used inside <SubjectLinksProvider>');
  return context;
}
