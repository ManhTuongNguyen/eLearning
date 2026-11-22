/**
 * Persistence for the home-screen word widget preferences (TASK-WW-001).
 *
 * The widget snapshot is a **derived view** of the existing word bank, never a
 * second database: settings live in plain AsyncStorage and the snapshot is
 * rebuilt from SQLite whenever data changes. No schema migration is involved.
 *
 * Following the same policy as the TTS and application-mode stores, missing,
 * corrupted or unreadable values fall back deterministically to the defaults
 * instead of throwing, so a bad preference can never break widget syncing.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WidgetScope, WidgetSettings } from './types';
import { WIDGET_ALLOWED_REFRESH_MINUTES, WIDGET_DEFAULT_REFRESH_MINUTES } from './types';

const WIDGET_SETTINGS_KEY = 'app.wordWidgetSettings';

/** Defaults confirmed by the product owner: Collected words, 30 min, all on. */
export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  scope: { kind: 'collected' },
  refreshMinutes: WIDGET_DEFAULT_REFRESH_MINUTES,
  refreshOnUnlock: true,
  showDefinition: true,
  showExample: true,
  showPartOfSpeech: true,
};

/**
 * Snap an unsupported interval onto the nearest allowed value. Values exactly
 * between two options resolve to the lower one, which keeps the result
 * deterministic (`17` → `15`, `8` → `0`).
 */
function nearestAllowedRefreshMinutes(value: number): number {
  let best = WIDGET_ALLOWED_REFRESH_MINUTES[0];
  let bestDistance = Math.abs(value - best);
  for (const candidate of WIDGET_ALLOWED_REFRESH_MINUTES) {
    const distance = Math.abs(value - candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** Normalize a persisted scope; unknown shapes become Collected words. */
function normalizeScope(raw: unknown): WidgetScope {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { kind: 'collected' };
  }
  const record = raw as Record<string, unknown>;
  if (record.kind === 'all') {
    return { kind: 'all' };
  }
  if (record.kind === 'topic') {
    const topicId =
      typeof record.topicId === 'number' && Number.isFinite(record.topicId)
        ? Math.trunc(record.topicId)
        : 0;
    return topicId > 0 ? { kind: 'topic', topicId } : { kind: 'collected' };
  }
  return { kind: 'collected' };
}

/** Read a boolean flag, falling back to its default unless it is a literal boolean. */
function normalizeFlag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Normalize a parsed-or-corrupt settings record into a fully valid
 * {@link WidgetSettings}. Never throws: unknown scopes, missing topic ids,
 * unsupported intervals and non-boolean flags all resolve deterministically.
 */
export function normalizeWidgetSettings(raw: unknown): WidgetSettings {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const refreshMinutes =
    typeof source.refreshMinutes === 'number' && Number.isFinite(source.refreshMinutes)
      ? nearestAllowedRefreshMinutes(source.refreshMinutes)
      : DEFAULT_WIDGET_SETTINGS.refreshMinutes;
  return {
    scope: normalizeScope(source.scope),
    refreshMinutes,
    refreshOnUnlock: normalizeFlag(source.refreshOnUnlock, DEFAULT_WIDGET_SETTINGS.refreshOnUnlock),
    showDefinition: normalizeFlag(source.showDefinition, DEFAULT_WIDGET_SETTINGS.showDefinition),
    showExample: normalizeFlag(source.showExample, DEFAULT_WIDGET_SETTINGS.showExample),
    showPartOfSpeech: normalizeFlag(
      source.showPartOfSpeech,
      DEFAULT_WIDGET_SETTINGS.showPartOfSpeech,
    ),
  };
}

/** Persist the preferences; the stored value is normalized first. */
export async function saveWidgetSettings(settings: WidgetSettings): Promise<void> {
  await AsyncStorage.setItem(
    WIDGET_SETTINGS_KEY,
    JSON.stringify(normalizeWidgetSettings(settings)),
  );
}

/** Load the persisted preferences; anything invalid resolves to defaults. */
export async function loadWidgetSettings(): Promise<WidgetSettings> {
  try {
    const raw = await AsyncStorage.getItem(WIDGET_SETTINGS_KEY);
    if (raw === null) {
      return { ...DEFAULT_WIDGET_SETTINGS };
    }
    return normalizeWidgetSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_WIDGET_SETTINGS };
  }
}

/** Remove stored preferences (used by local-data clearing flows). */
export async function clearWidgetSettings(): Promise<void> {
  try {
    await AsyncStorage.removeItem(WIDGET_SETTINGS_KEY);
  } catch {
    // Removing an absent/unreadable entry is not an error.
  }
}
