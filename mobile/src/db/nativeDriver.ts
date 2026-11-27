/**
 * op-sqlite adapter for the local serverless database (SPEC TASK-081).
 *
 * Wraps the native module behind the driver seam in `driver.ts`. Foreign-key
 * enforcement is enabled per connection so deleting a session cascades to its
 * messages and summary.
 */
import { IOS_LIBRARY_PATH, open } from '@op-engineering/op-sqlite';
import { Platform } from 'react-native';

import type { SqlDriver, SqlExecutor, SqlParam, SqlResult } from './driver';

/** On-device database file name inside the app's default storage location. */
export const LOCAL_DB_NAME = 'elearning-serverless.db';

/**
 * Directory prefix for the database file, or `undefined` for the library
 * default.
 *
 * On Android the default is the app's private `databases/` directory, which is
 * where `react-native-sqlite-storage` (`location: 'default'`) already put this
 * database, so the file is picked up as-is. On iOS that library used
 * `Library/LocalDatabase`, while op-sqlite defaults to `Library`; the explicit
 * prefix keeps an existing installation's data readable after the upgrade.
 */
function databaseLocation(): string | undefined {
  return Platform.OS === 'ios' ? `${IOS_LIBRARY_PATH}/LocalDatabase` : undefined;
}

function mapResult(result: {
  rows?: Array<Record<string, unknown>>;
  rowsAffected?: number;
  insertId?: number;
}): SqlResult {
  return {
    // op-sqlite returns plain objects keyed by column name; normalize values.
    rows: (result.rows ?? []).map(row => {
      const mapped: Record<string, SqlParam> = {};
      for (const [key, value] of Object.entries(row)) {
        if (value === null || typeof value === 'string' || typeof value === 'number') {
          mapped[key] = value;
        } else if (typeof value === 'boolean') {
          mapped[key] = value ? 1 : 0;
        } else {
          mapped[key] = String(value);
        }
      }
      return mapped;
    }),
    rowsAffected: result.rowsAffected ?? 0,
    insertId: result.insertId ?? null,
  };
}

class NativeSqliteDriver implements SqlDriver {
  constructor(private readonly db: ReturnType<typeof open>) {}

  async execute(sql: string, params: readonly SqlParam[] = []): Promise<SqlResult> {
    return mapResult(await this.db.execute(sql, [...params]));
  }

  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    let outcome: T | undefined;
    // op-sqlite wraps the callback in BEGIN/COMMIT and rolls back when it
    // throws; run() resolves only after the commit, so the captured value is
    // safe to return.
    return this.db
      .transaction(async tx => {
        outcome = await work({
          execute: async (sql, params) => mapResult(await tx.execute(sql, [...(params ?? [])])),
        });
      })
      .then(() => outcome as T);
  }

  /**
   * `closeAsync` is the library's promise-shaped close (the only form that
   * works on its web backend); on native it performs the same synchronous
   * teardown as `close()`, wrapped in a resolved promise.
   */
  close(): Promise<void> {
    return this.db.closeAsync();
  }
}

/**
 * Open (creating if needed) the on-device database and enable foreign keys.
 *
 * `open()` is synchronous: it creates the directory and calls `sqlite3_open_v2`
 * inline, so it blocks the JS thread for the duration of the open (unlike the
 * previous library, which opened on a native module thread). op-sqlite's
 * `openAsync()` is not an escape hatch — on native it is literally
 * `return open(params)`; it only differs on web, where `open()` throws. The cost
 * is therefore paid once per app session: `getLocalDatabase()` in `database.ts`
 * caches this connection and every caller awaits that init off the first render.
 */
export async function openNativeDriver(name: string = LOCAL_DB_NAME): Promise<SqlDriver> {
  // `open()` tells "no location" apart from "location is undefined" only by
  // property presence (`hasProperty`), then calls JSI `asString()` on it, so an
  // explicit `location: undefined` throws "Value is undefined, expected a
  // String". Omit the key entirely to get the library's default path.
  const location = databaseLocation();
  const db = open(location === undefined ? { name } : { name, location });
  const driver = new NativeSqliteDriver(db);
  await driver.execute('PRAGMA foreign_keys = ON');
  return driver;
}
