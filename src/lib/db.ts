import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Bump this and add a new `if (version === N)` block for every schema change.
 * Never edit a block that already shipped: users' databases have already run it.
 */
const DATABASE_VERSION = 4;

export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  if (version >= DATABASE_VERSION) return;

  if (version === 0) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE class_events (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        weekday TEXT NOT NULL,
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        location TEXT,
        notes TEXT,
        source TEXT NOT NULL DEFAULT 'print',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    `);
    version = 1;
  }

  if (version === 1) {
    await db.execAsync(`ALTER TABLE class_events ADD COLUMN professor TEXT;`);
    version = 2;
  }

  if (version === 2) {
    await db.execAsync(`ALTER TABLE class_events ADD COLUMN event_date TEXT;`);
    version = 3;
  }

  if (version === 3) {
    // History for "Meu board". day_items: what was planned each day and what happened
    // (pending / done / skipped). behavior_log: one row per notable action (deliveries,
    // deadline changes, focus plan edits). Both stay on the device.
    await db.execAsync(`
      CREATE TABLE day_items (
        day TEXT NOT NULL,
        item_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        sub TEXT,
        title TEXT NOT NULL,
        start_min INTEGER NOT NULL,
        end_min INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (day, item_id)
      );
      CREATE TABLE behavior_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        type TEXT NOT NULL,
        ref TEXT,
        data TEXT
      );
      CREATE INDEX behavior_log_at ON behavior_log (at);
    `);
    version = 4;
  }

  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
}

/** Kept on sign-out: tied to the Google account it belongs to, and holds no personal content. */
const KEPT_SETTINGS = ['google_calendar_sync'];

/**
 * Removes everything personal this device keeps about the signed-in student: classes, tasks,
 * routine, daily check-ins and the "Meu board" history. Runs when they sign out, so the next
 * person to use the phone starts clean.
 */
export async function clearPersonalData(db: SQLiteDatabase) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM class_events');
    await db.runAsync('DELETE FROM day_items');
    await db.runAsync('DELETE FROM behavior_log');
    await db.runAsync(
      `DELETE FROM app_settings WHERE key NOT IN (${KEPT_SETTINGS.map(() => '?').join(', ')})`,
      KEPT_SETTINGS,
    );
  });
}
