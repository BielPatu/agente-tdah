import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Linking } from 'react-native';

import { subjectKey } from './schedule-model';

// Links of each class (by name, not by event): the Google Classroom class and its
// NotebookLM notebook. Kept apart from the events, so sending a new timetable print
// doesn't lose them.

export type SubjectLinks = { classroom?: string; notebook?: string };
export type LinkKind = keyof SubjectLinks;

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
  notebook: {
    // The class notebook: shared inside the Classroom (opens by a classroom link), a NotebookLM
    // notebook, or a Docs/Drive/Gemini/Colab file.
    label: 'caderno da turma',
    hosts: [
      'classroom.google.com',
      'notebook.google.com',
      'notebooklm.google.com',
      'notebooklm.google',
      'gemini.google.com',
      'docs.google.com',
      'drive.google.com',
      'colab.research.google.com',
    ],
    example: 'notebook.google.com/notebook/…',
    button: 'Caderno',
    icon: '📓',
  },
};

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
      if (links.classroom || links.notebook) next[key] = links;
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
