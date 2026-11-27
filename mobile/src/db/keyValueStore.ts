/**
 * Device-wide key/value preferences backed by the local SQLite database.
 *
 * Small non-secret preferences (theme, application mode, TTS settings, widget
 * settings, practice modes, …) used to live in AsyncStorage, which duplicated a
 * storage engine and bloated the APK. They now share the single local database
 * that serverless mode already opens through op-sqlite, so the app ships one
 * native storage engine instead of two.
 *
 * Rows live in the dedicated `app_key_values` table rather than `settings`:
 * `settings` belongs to serverless-mode configuration and is wiped by
 * "clear local data", whereas these device preferences must survive that wipe
 * (theme and application mode are deliberately preserved).
 *
 * Secrets never belong here — API keys and auth tokens stay in the keychain.
 */
import { getLocalDatabase } from './database';
import type { SqlExecutor } from './driver';
import { nowIso } from './driver';

/** Read one value; resolves null when the key was never stored. */
export async function readKeyValue(db: SqlExecutor, key: string): Promise<string | null> {
  const result = await db.execute('SELECT value FROM app_key_values WHERE key = ?', [key]);
  const row = result.rows[0];
  return row && row.value !== null ? String(row.value) : null;
}

/** Upsert one value. */
export async function writeKeyValue(db: SqlExecutor, key: string, value: string): Promise<void> {
  // INSERT OR REPLACE instead of ON CONFLICT DO UPDATE: the UPSERT syntax
  // requires SQLite >= 3.24 while many Android devices (e.g. Android 9)
  // ship older engines.
  await db.execute(
    'INSERT OR REPLACE INTO app_key_values (key, value, updated_at) VALUES (?, ?, ?)',
    [key, value, nowIso()],
  );
}

/** Remove one value; deleting an absent key is not an error. */
export async function deleteKeyValue(db: SqlExecutor, key: string): Promise<void> {
  await db.execute('DELETE FROM app_key_values WHERE key = ?', [key]);
}

/**
 * Read one value from the shared local database, opening and migrating it on
 * first use. Missing keys resolve to null.
 */
export async function getStoredValue(key: string): Promise<string | null> {
  return readKeyValue(await getLocalDatabase(), key);
}

/** Persist one value in the shared local database. */
export async function setStoredValue(key: string, value: string): Promise<void> {
  await writeKeyValue(await getLocalDatabase(), key, value);
}

/** Remove one value from the shared local database. */
export async function removeStoredValue(key: string): Promise<void> {
  await deleteKeyValue(await getLocalDatabase(), key);
}
