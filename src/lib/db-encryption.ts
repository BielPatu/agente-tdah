import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { migrateDbIfNeeded } from './db';

/** The encrypted database. */
export const DATABASE_NAME = 'atente.db';
/** Plaintext database from before encryption; imported once, then deleted. */
const LEGACY_DATABASE_NAME = 'ritmo.db';
const KEY_NAME = 'atente_db_key';
const TABLES = ['class_events', 'app_settings', 'day_items', 'behavior_log'];

/**
 * The database key: 32 random bytes made on first launch, kept in the Android Keystore /
 * iOS Keychain (never in the database or in the app bundle). Excluded from backups.
 */
async function databaseKey() {
  const saved = await SecureStore.getItemAsync(KEY_NAME);
  if (saved) return saved;
  const bytes = await getRandomBytesAsync(32);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(KEY_NAME, key, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
  return key;
}

/** Must be the first statement on the connection. False where SQLCipher isn't in the build. */
async function unlock(db: SQLiteDatabase) {
  const key = await databaseKey();
  // Raw 256-bit key (hex): SQLCipher skips its password key derivation.
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  return cipher != null;
}

/** Copies the old plaintext database into the encrypted one, then deletes it. */
async function importLegacyDatabase(db: SQLiteDatabase) {
  const legacyPath = db.databasePath.replace(/[^/\\]+$/, LEGACY_DATABASE_NAME);
  await db.runAsync(`ATTACH DATABASE ? AS legacy KEY ''`, [legacyPath]);
  const found = await db.getFirstAsync<{ n: number }>(
    "SELECT count(*) AS n FROM legacy.sqlite_master WHERE type = 'table'",
  );
  await db.execAsync('DETACH DATABASE legacy');

  if (found?.n) {
    // Bring the old file to the current schema so the columns line up.
    const legacy = await openDatabaseAsync(LEGACY_DATABASE_NAME, { useNewConnection: true });
    try {
      await migrateDbIfNeeded(legacy);
    } finally {
      await legacy.closeAsync();
    }
    await db.runAsync(`ATTACH DATABASE ? AS legacy KEY ''`, [legacyPath]);
    try {
      await db.withTransactionAsync(async () => {
        for (const table of TABLES) {
          await db.execAsync(`INSERT OR REPLACE INTO main.${table} SELECT * FROM legacy.${table}`);
        }
      });
    } finally {
      await db.execAsync('DETACH DATABASE legacy');
    }
  }
  // ATTACH creates an empty file when there was none; remove it either way.
  await deleteDatabaseAsync(LEGACY_DATABASE_NAME);
}

/**
 * `onInit` of the SQLiteProvider: unlocks the encrypted database, runs migrations and, on the
 * first launch after encryption shipped, moves the old plaintext data in.
 */
export async function initDatabase(db: SQLiteDatabase) {
  if (Platform.OS !== 'web') {
    const encrypted = await unlock(db);
    if (!encrypted) {
      // Expo Go, or a build made before `useSQLCipher` was turned on.
      if (!__DEV__) throw new Error('SQLCipher is not available in this build.');
      console.warn('[db] SQLCipher indisponível neste build: o banco local NÃO está criptografado.');
    }
  }

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const isNew = (row?.user_version ?? 0) === 0;
  await migrateDbIfNeeded(db);

  if (isNew && Platform.OS !== 'web') {
    try {
      await importLegacyDatabase(db);
    } catch (error) {
      // The old file stays on disk; nothing is lost, but it wasn't imported.
      console.error('[db] failed to import the previous database', error);
    }
  }
}
