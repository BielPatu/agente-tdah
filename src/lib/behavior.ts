// On-device behavior history for "Meu board". Nothing here leaves the phone.

import type { SQLiteDatabase } from 'expo-sqlite';

import { toISODate } from './dates';
import type { TodayItemKind } from './today';

export type DayItemStatus = 'pending' | 'done' | 'skipped';

/** One planned item of one day and what the student did with it. */
export type DayItemRecord = {
  day: string;
  itemId: string;
  kind: TodayItemKind;
  /** Meal kind (breakfast/lunch/dinner/snack) for meals. */
  sub?: string;
  title: string;
  /** Minutes since midnight. */
  start: number;
  end: number;
  status: DayItemStatus;
};

export type BehaviorType =
  | 'activity_created'
  | 'activity_completed'
  | 'activity_reopened'
  | 'activity_deleted'
  | 'deadline_changed'
  | 'focus_plan_changed';

export type BehaviorEvent = {
  /** ISO timestamp. */
  at: string;
  type: BehaviorType;
  ref?: string;
  data: Record<string, unknown>;
};

type DayItemRow = {
  day: string;
  item_id: string;
  kind: string;
  sub: string | null;
  title: string;
  start_min: number;
  end_min: number;
  status: string;
};

/**
 * Writes today's plan and its statuses; pending items that left the plan are dropped.
 * One upsert statement (no explicit transaction), so it can't collide with another
 * transaction running at startup.
 */
export async function saveDayItems(db: SQLiteDatabase, day: string, items: DayItemRecord[]) {
  if (items.length) {
    const values = items.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))").join(', ');
    await db.runAsync(
      `INSERT INTO day_items (day, item_id, kind, sub, title, start_min, end_min, status, updated_at)
       VALUES ${values}
       ON CONFLICT (day, item_id) DO UPDATE SET
         kind = excluded.kind, sub = excluded.sub, title = excluded.title,
         start_min = excluded.start_min, end_min = excluded.end_min,
         status = excluded.status, updated_at = excluded.updated_at`,
      items.flatMap((item) => [
        day,
        item.itemId,
        item.kind,
        item.sub ?? null,
        item.title,
        item.start,
        item.end,
        item.status,
      ]),
    );
  }
  const ids = items.map((item) => item.itemId);
  await db.runAsync(
    `DELETE FROM day_items WHERE day = ? AND status = 'pending'${
      ids.length ? ` AND item_id NOT IN (${ids.map(() => '?').join(', ')})` : ''
    }`,
    [day, ...ids],
  );
}

/**
 * Marks one item of a past day (✓ done, ✕ skipped, or back to not marked). Also for items the
 * day had but that were never recorded (the app wasn't opened that day).
 */
export async function setDayItemStatus(db: SQLiteDatabase, item: DayItemRecord) {
  await db.runAsync(
    `INSERT INTO day_items (day, item_id, kind, sub, title, start_min, end_min, status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT (day, item_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
    [item.day, item.itemId, item.kind, item.sub ?? null, item.title, item.start, item.end, item.status],
  );
}

/**
 * The database connection was closed under us: the SQLiteProvider reopens it on reload and
 * after Fast Refresh of db.ts. The next change writes again, so this isn't worth an error.
 */
export function isClosedDatabaseError(error: unknown) {
  return error instanceof Error && /closed resource|database is closed|NativeDatabase/i.test(error.message);
}

export async function logBehavior(db: SQLiteDatabase, event: Omit<BehaviorEvent, 'at'> & { at?: string }) {
  await db.runAsync('INSERT INTO behavior_log (at, type, ref, data) VALUES (?, ?, ?, ?)', [
    event.at ?? new Date().toISOString(),
    event.type,
    event.ref ?? null,
    JSON.stringify(event.data),
  ]);
}

/** How long the "Meu board" history is kept. The board itself looks back 30 days at most. */
export const HISTORY_RETENTION_DAYS = 90;

/** Data minimization (LGPD art. 6, III / art. 15): drops history older than the retention window. */
export async function pruneHistory(db: SQLiteDatabase, now = new Date()) {
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - HISTORY_RETENTION_DAYS);
  const cutoffDay = toISODate(cutoff);
  await db.runAsync('DELETE FROM day_items WHERE day < ?', [cutoffDay]);
  await db.runAsync('DELETE FROM behavior_log WHERE at < ?', [cutoff.toISOString()]);
}

/** Everything from `sinceDay` ("YYYY-MM-DD") on. */
export async function loadBehavior(db: SQLiteDatabase, sinceDay: string) {
  const [itemRows, eventRows] = await Promise.all([
    db.getAllAsync<DayItemRow>('SELECT * FROM day_items WHERE day >= ? ORDER BY day', [sinceDay]),
    db.getAllAsync<{ at: string; type: string; ref: string | null; data: string | null }>(
      'SELECT at, type, ref, data FROM behavior_log WHERE at >= ? ORDER BY at',
      [sinceDay],
    ),
  ]);
  const items: DayItemRecord[] = itemRows.map((row) => ({
    day: row.day,
    itemId: row.item_id,
    kind: row.kind as TodayItemKind,
    sub: row.sub ?? undefined,
    title: row.title,
    start: row.start_min,
    end: row.end_min,
    status: row.status as DayItemStatus,
  }));
  const events: BehaviorEvent[] = eventRows.map((row) => ({
    at: row.at,
    type: row.type as BehaviorType,
    ref: row.ref ?? undefined,
    data: row.data ? (JSON.parse(row.data) as Record<string, unknown>) : {},
  }));
  return { items, events };
}

/**
 * The first day the app has anything recorded ("YYYY-MM-DD"): the plan of a day or something
 * the student did. Hoje's day browser doesn't go back further. Null = nothing yet.
 */
export async function firstRecordedDay(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ day: string | null }>(
    `SELECT MIN(day) AS day FROM (
       SELECT MIN(day) AS day FROM day_items
       UNION ALL
       SELECT MIN(substr(at, 1, 10)) AS day FROM behavior_log
     )`,
  );
  return row?.day ?? null;
}

/** What one day had, in time order (for Hoje's day browser). */
export async function loadDayItems(db: SQLiteDatabase, day: string) {
  const rows = await db.getAllAsync<DayItemRow>(
    'SELECT * FROM day_items WHERE day = ? ORDER BY start_min, end_min',
    [day],
  );
  return rows.map(
    (row): DayItemRecord => ({
      day: row.day,
      itemId: row.item_id,
      kind: row.kind as TodayItemKind,
      sub: row.sub ?? undefined,
      title: row.title,
      start: row.start_min,
      end: row.end_min,
      status: row.status as DayItemStatus,
    }),
  );
}
