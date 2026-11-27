/**
 * Persistence for the visual theme preference (SPEC TASK-044).
 *
 * A tiny non-secret enum stored in the shared local SQLite database
 * (`app_key_values`, via op-sqlite), because it applies in BOTH modes. Missing,
 * corrupted or unreadable values fall back deterministically to 'system', so a
 * fresh install (or a wiped store) keeps tracking the OS preference instead of
 * failing startup.
 */
import { getStoredValue, setStoredValue } from '../db/keyValueStore';

import type { ThemeMode } from '../theme/ThemeContext';

export const DEFAULT_THEME_MODE: ThemeMode = 'system';

const THEME_STORAGE_KEY = 'app.themeMode';

const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

/** Narrow untrusted stored values to a valid mode; anything else is default. */
export function parseThemeMode(raw: string): ThemeMode {
  return (THEME_MODES as readonly string[]).includes(raw) ? (raw as ThemeMode) : DEFAULT_THEME_MODE;
}

export async function saveThemeMode(mode: ThemeMode): Promise<void> {
  await setStoredValue(THEME_STORAGE_KEY, mode);
}

/** Load the persisted theme; absent/invalid values resolve to the default. */
export async function loadThemeMode(): Promise<ThemeMode> {
  try {
    const raw = await getStoredValue(THEME_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_THEME_MODE;
    }
    return parseThemeMode(raw);
  } catch {
    return DEFAULT_THEME_MODE;
  }
}
