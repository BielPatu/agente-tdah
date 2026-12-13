import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { createContext, Fragment, use, useState, type PropsWithChildren } from 'react';
import { Share } from 'react-native';

import { useAuth, type AuthUser } from './auth';
import { clearPersonalData } from './db';

type UserDataContextValue = {
  /** Deletes every personal record on this device (and the consent) and reloads the app state. */
  eraseAll: () => Promise<void>;
  /** Reloads every data provider from the database (after a backup was restored). */
  reloadAll: () => void;
};

const UserDataContext = createContext<UserDataContextValue | null>(null);

/**
 * Remounts the data providers when the account changes or the data is erased, so nothing from
 * before stays in memory.
 */
export function UserDataScope({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const [generation, setGeneration] = useState(0);

  async function eraseAll() {
    await clearPersonalData(db);
    setGeneration((g) => g + 1);
  }

  return (
    <UserDataContext value={{ eraseAll, reloadAll: () => setGeneration((g) => g + 1) }}>
      <Fragment key={`${user?.email ?? 'signed-out'}:${generation}`}>{children}</Fragment>
    </UserDataContext>
  );
}

export function useUserData() {
  const context = use(UserDataContext);
  if (!context) throw new Error('useUserData must be used inside <UserDataScope>.');
  return context;
}

function parseSetting(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Everything the app keeps about the student, in a readable JSON (LGPD art. 18, II and V). */
export async function buildDataExport(db: SQLiteDatabase, user: AuthUser | null) {
  const [classes, settings, dayItems, history] = await Promise.all([
    db.getAllAsync('SELECT * FROM class_events ORDER BY weekday, start_time'),
    db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM app_settings ORDER BY key'),
    db.getAllAsync('SELECT * FROM day_items ORDER BY day, start_min'),
    db.getAllAsync<{ data: string | null }>('SELECT * FROM behavior_log ORDER BY at'),
  ]);
  return {
    geradoEm: new Date().toISOString(),
    app: 'Atente',
    conta: user ? { nome: user.name, email: user.email } : null,
    aulas: classes,
    configuracoes: Object.fromEntries(settings.map((s) => [s.key, parseSetting(s.value)])),
    acompanhamentoDiario: dayItems,
    historico: history.map((h) => ({ ...h, data: h.data ? parseSetting(h.data) : null })),
  };
}

/** Opens the share sheet with the export, so the student can save or send it where they want. */
export async function shareDataExport(db: SQLiteDatabase, user: AuthUser | null) {
  const data = await buildDataExport(db, user);
  await Share.share({
    title: 'Meus dados no Atente',
    message: JSON.stringify(data, null, 2),
  });
}
