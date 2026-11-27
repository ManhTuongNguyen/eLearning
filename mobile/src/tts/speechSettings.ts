/**
 * Persistence for TTS preferences (TASK-TTS-001). Speech settings are tiny
 * non-secret device preferences stored in the shared local SQLite database
 * (`app_key_values`, via op-sqlite) — the same policy as the application-mode
 * flag (modeStorage.ts). Missing, corrupted or unreadable values fall back
 * deterministically to the defaults instead of failing speech playback.
 */
import { getStoredValue, removeStoredValue, setStoredValue } from '../db/keyValueStore';
import type { SpeechPreferences } from './types';
import { normalizeSpeechPreferences } from './types';

const SPEECH_SETTINGS_KEY = 'app.speechPreferences';

/** Persist the current preferences; partial writes replace the whole entry. */
export async function saveSpeechPreferences(preferences: SpeechPreferences): Promise<void> {
  await setStoredValue(SPEECH_SETTINGS_KEY, JSON.stringify(preferences));
}

/** Load the persisted preferences; anything invalid resolves to defaults. */
export async function loadSpeechPreferences(): Promise<SpeechPreferences> {
  try {
    const raw = await getStoredValue(SPEECH_SETTINGS_KEY);
    if (raw === null) {
      return normalizeSpeechPreferences(null);
    }
    return normalizeSpeechPreferences(JSON.parse(raw));
  } catch {
    return normalizeSpeechPreferences(null);
  }
}

/** Remove stored preferences (used by local-data clearing flows). */
export async function clearSpeechPreferences(): Promise<void> {
  try {
    await removeStoredValue(SPEECH_SETTINGS_KEY);
  } catch {
    // Removing an absent/unreadable entry is not an error.
  }
}
