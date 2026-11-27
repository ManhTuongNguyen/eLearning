/**
 * Persistence for the grammar auto-check preference.
 *
 * A tiny non-secret on/off flag stored in the shared local SQLite database
 * (`app_key_values`), because it applies in BOTH modes: server mode asks the
 * backend improvement endpoint after each sent message, serverless mode runs
 * the identical check through the user's own provider key. Missing, corrupted
 * or unreadable values fall back deterministically to the default (disabled),
 * so enabling it always costs an extra provider request per sent message — a
 * deliberate, explicit choice.
 */
import { getStoredValue, setStoredValue } from '../db/keyValueStore';

const GRAMMAR_CHECK_STORAGE_KEY = 'app.grammarCheckEnabled';

/** The feature is opt-in: every absent/unreadable value means "off". */
export async function loadGrammarCheckEnabled(): Promise<boolean> {
  try {
    return (await getStoredValue(GRAMMAR_CHECK_STORAGE_KEY)) === 'true';
  } catch {
    return false;
  }
}

export async function saveGrammarCheckEnabled(enabled: boolean): Promise<void> {
  await setStoredValue(GRAMMAR_CHECK_STORAGE_KEY, enabled ? 'true' : 'false');
}
