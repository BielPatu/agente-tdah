import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';

import { useAuth } from './auth';
import { GoogleError, hasDriveBackupScope, requestDriveBackupAccess } from './google';
import {
  deleteBackupFile,
  DriveApiError,
  findBackupFile,
  readBackupFile,
  writeBackupFile,
  type BackupFileInfo,
} from './google-drive';
import { useUserData } from './user-data';

const SETTINGS_KEY = 'drive_backup';
/** Every table of the local database (see db.ts). */
const TABLES = ['class_events', 'app_settings', 'day_items', 'behavior_log'] as const;
/**
 * Settings that never travel in the backup: the consent is given on each device, and the
 * backup's own state belongs to this device.
 */
const LOCAL_ONLY_SETTINGS = ['privacy_consent', SETTINGS_KEY];
const FORMAT = 1;
/** Automatic backup: when the app goes to the background, at most this often. */
const AUTO_BACKUP_EVERY_MS = 10 * 60 * 1000;

type Stored = {
  /** Google account the backup belongs to. */
  account: string;
  enabled: boolean;
  lastBackupAt?: string;
  fileId?: string;
};

type BackupFile = {
  format: number;
  app: 'Atente';
  account: string;
  createdAt: string;
  /** PRAGMA user_version of the database that made it. */
  dbVersion: number;
  tables: Record<string, Record<string, unknown>[]>;
};

export type FoundBackup = BackupFileInfo;

/** Message ready to show. */
export function backupErrorMessage(error: unknown) {
  if (error instanceof GoogleError) return error.message;
  if (error instanceof DriveApiError && /SERVICE_DISABLED|accessNotConfigured|has not been used/.test(error.message)) {
    // Setup problem on the developer's side, not something the student can fix.
    return 'A Google Drive API não está ativada no projeto do Google Cloud do Atente.';
  }
  if (error instanceof DriveApiError && (error.status === 401 || error.status === 403)) {
    return 'O Google recusou o acesso ao Drive. Desligue e ligue o backup de novo.';
  }
  if (error instanceof DriveApiError && error.status === 507) {
    return 'Seu Google Drive está sem espaço.';
  }
  if (error instanceof TypeError) return 'Sem internet agora. Tente de novo depois.';
  if (error instanceof Error && error.message.startsWith('Atente:')) return error.message.slice(7).trim();
  return 'Não foi possível falar com o Google Drive agora. Tente de novo.';
}

async function databaseVersion(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

async function buildBackup(db: SQLiteDatabase, account: string): Promise<BackupFile> {
  const tables: BackupFile['tables'] = {};
  for (const table of TABLES) {
    const rows = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${table}`);
    tables[table] =
      table === 'app_settings' ? rows.filter((row) => !LOCAL_ONLY_SETTINGS.includes(String(row.key))) : rows;
  }
  return {
    format: FORMAT,
    app: 'Atente',
    account,
    createdAt: new Date().toISOString(),
    dbVersion: await databaseVersion(db),
    tables,
  };
}

/** Replaces everything on this device with the backup (the consent given here stays). */
async function applyBackup(db: SQLiteDatabase, file: BackupFile, state: Stored) {
  if (file.app !== 'Atente' || typeof file.tables !== 'object' || file.format > FORMAT) {
    throw new Error('Atente: Esse backup não pôde ser lido. Atualize o app e tente de novo.');
  }
  if (file.dbVersion > (await databaseVersion(db))) {
    throw new Error('Atente: Esse backup foi feito numa versão mais nova do Atente. Atualize o app primeiro.');
  }
  // Only the columns this database has: a backup from an older version may miss newer ones.
  const columns: Record<string, string[]> = {};
  for (const table of TABLES) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    columns[table] = info.map((column) => column.name);
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM class_events');
    await db.runAsync('DELETE FROM day_items');
    await db.runAsync('DELETE FROM behavior_log');
    await db.runAsync(
      `DELETE FROM app_settings WHERE key NOT IN (${LOCAL_ONLY_SETTINGS.map(() => '?').join(', ')})`,
      LOCAL_ONLY_SETTINGS,
    );
    for (const table of TABLES) {
      for (const row of file.tables[table] ?? []) {
        if (table === 'app_settings' && LOCAL_ONLY_SETTINGS.includes(String(row.key))) continue;
        const names = Object.keys(row).filter((name) => columns[table].includes(name));
        if (!names.length) continue;
        await db.runAsync(
          `INSERT OR REPLACE INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
          names.map((name) => {
            const value = row[name];
            return typeof value === 'number' || typeof value === 'string' || value === null ? value : String(value);
          }),
        );
      }
    }
    // Someone with a backup already went through the first-run setup.
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      'onboarding',
      JSON.stringify({ done: true, step: 'welcome' }),
    ]);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(state),
    ]);
  });
}

type BackupContextValue = {
  /** False for the test account and in builds without Google (Expo Go, web). */
  canUse: boolean;
  isEnabled: boolean;
  isBusy: boolean;
  lastBackupAt?: string;
  /** Message of the last automatic backup that failed, or empty. */
  error: string;
  /** Asks for the Drive permission and looks for a backup of this account. */
  findBackup: () => Promise<FoundBackup | null>;
  /** Turns the backup on and sends this device's data now (replacing any older copy). */
  turnOn: () => Promise<void>;
  backupNow: () => Promise<void>;
  /** Brings the backup's data to this device, replacing what is here. */
  restore: (file: FoundBackup) => Promise<void>;
  /** Stops backing up; with `deleteCopy`, also deletes the copy in Drive. */
  turnOff: (deleteCopy: boolean) => Promise<void>;
  /** Deletes the copy in Drive, if there is one (used by "Apagar meus dados"). */
  deleteCopy: () => Promise<void>;
};

const BackupContext = createContext<BackupContextValue | null>(null);

/**
 * Backup in the student's own Google Drive (the app's hidden folder): a copy of everything the
 * app keeps, sent when the app goes to the background and before signing out, and brought back
 * when the same account signs in on any phone.
 */
export function BackupProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user, canUseGoogle } = useAuth();
  const { reloadAll } = useUserData();
  const [stored, setStored] = useState<Stored | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const runningRef = useRef(false);

  const canUse = canUseGoogle && user !== null && !user.isDemo;
  const isEnabled = canUse && stored?.enabled === true && stored.account === user?.email;

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) setStored(JSON.parse(row.value) as Stored);
      })
      .catch((e) => console.error('[backup] failed to load', e));
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function save(next: Stored | null) {
    setStored(next);
    if (next) {
      await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        SETTINGS_KEY,
        JSON.stringify(next),
      ]);
    } else {
      await db.runAsync('DELETE FROM app_settings WHERE key = ?', [SETTINGS_KEY]);
    }
  }

  /** One Drive operation at a time. */
  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (runningRef.current) throw new Error('Atente: Já tem um backup em andamento. Aguarde um pouco.');
    runningRef.current = true;
    setIsBusy(true);
    try {
      return await work();
    } finally {
      runningRef.current = false;
      setIsBusy(false);
    }
  }

  async function ensureAccess() {
    if (!canUse || !user) throw new Error('Atente: Entre com sua conta Google para usar o backup.');
    if (!hasDriveBackupScope()) await requestDriveBackupAccess();
    return user.email;
  }

  async function upload(account: string, fileId?: string) {
    const content = JSON.stringify(await buildBackup(db, account));
    let info: BackupFileInfo;
    try {
      info = await writeBackupFile(content, fileId);
    } catch (e) {
      // The copy was deleted in Drive meanwhile: make a new one.
      if (!(fileId && e instanceof DriveApiError && e.status === 404)) throw e;
      info = await writeBackupFile(content);
    }
    await save({ account, enabled: true, fileId: info.id, lastBackupAt: new Date().toISOString() });
    setError('');
  }

  const findBackup = () =>
    exclusive(async () => {
      await ensureAccess();
      return findBackupFile();
    });

  const turnOn = () =>
    exclusive(async () => {
      const account = await ensureAccess();
      const existing = await findBackupFile();
      await upload(account, existing?.id);
    });

  const backupNow = () =>
    exclusive(async () => {
      if (!stored || !user) return;
      if (!hasDriveBackupScope()) await requestDriveBackupAccess();
      await upload(user.email, stored.fileId);
    });

  const restore = (file: FoundBackup) =>
    exclusive(async () => {
      const account = await ensureAccess();
      const content = await readBackupFile(file.id);
      let parsed: BackupFile;
      try {
        parsed = JSON.parse(content) as BackupFile;
      } catch {
        throw new Error('Atente: Esse backup não pôde ser lido.');
      }
      await applyBackup(db, parsed, {
        account,
        enabled: true,
        fileId: file.id,
        lastBackupAt: parsed.createdAt ?? file.modifiedTime,
      });
    }).then(reloadAll);

  const deleteCopy = () =>
    exclusive(async () => {
      if (!canUse || !hasDriveBackupScope()) return;
      const fileId = stored?.fileId ?? (await findBackupFile())?.id;
      if (fileId) await deleteBackupFile(fileId);
    });

  async function turnOff(deleteRemote: boolean) {
    if (deleteRemote) await deleteCopy();
    await save(null);
    setError('');
  }

  // Automatic backup: when the app leaves the screen, if the last one isn't recent.
  const autoBackup = useEffectEvent(() => {
    if (!isEnabled || runningRef.current) return;
    const last = stored?.lastBackupAt ? Date.parse(stored.lastBackupAt) : 0;
    if (Date.now() - last < AUTO_BACKUP_EVERY_MS) return;
    backupNow().catch((e) => {
      console.warn('[backup] automatic backup failed', e);
      setError(backupErrorMessage(e));
    });
  });
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') autoBackup();
    });
    return () => subscription.remove();
  }, []);

  return (
    <BackupContext
      value={{
        canUse,
        isEnabled,
        isBusy,
        lastBackupAt: isEnabled ? stored?.lastBackupAt : undefined,
        error: isEnabled ? error : '',
        findBackup,
        turnOn,
        backupNow,
        restore,
        turnOff,
        deleteCopy,
      }}>
      {children}
    </BackupContext>
  );
}

export function useBackup() {
  const context = use(BackupContext);
  if (!context) throw new Error('useBackup must be used inside <BackupProvider>.');
  return context;
}
