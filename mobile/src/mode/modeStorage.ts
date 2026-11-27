/**
 * Persistence for the selected application mode (SPEC TASK-080).
 *
 * The flag is a tiny non-secret preference stored in the shared local SQLite
 * database (`app_key_values`), so the app no longer ships a second storage
 * engine; missing, corrupted or unreadable values fall back deterministically
 * to the default (server) mode instead of failing startup.
 */
import { getStoredValue, setStoredValue } from '../db/keyValueStore';
import type { ApplicationMode } from './types';
import { DEFAULT_APPLICATION_MODE, parseApplicationMode } from './types';

const MODE_STORAGE_KEY = 'app.applicationMode';

export async function saveApplicationMode(mode: ApplicationMode): Promise<void> {
  await setStoredValue(MODE_STORAGE_KEY, mode);
}

/** Load the persisted mode; absent/invalid values resolve to the default. */
export async function loadApplicationMode(): Promise<ApplicationMode> {
  try {
    const raw = await getStoredValue(MODE_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_APPLICATION_MODE;
    }
    return parseApplicationMode(raw) ?? DEFAULT_APPLICATION_MODE;
  } catch {
    return DEFAULT_APPLICATION_MODE;
  }
}
