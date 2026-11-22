/**
 * DB → snapshot → native sync pipeline for the home-screen word widget
 * (TASK-WW-007, spec §2.9).
 *
 * The widget snapshot is a **derived view** of the word bank: this is the only
 * place that reads the mode, preferences, topics and words and hands the built
 * snapshot to the native bridge. It is intentionally side-effect-light so it is
 * testable with the in-memory SQL driver and a fake bridge.
 *
 * Two guarantees make it safe to call from anywhere:
 * - **Mode gating.** In server mode the word database is never touched; the
 *   snapshot is the `server-mode` unavailable state (which also cancels the
 *   native alarm) and the topic list comes from the persisted settings only.
 * - **Never throws.** A transient DB or bridge failure is swallowed so the
 *   widget keeps showing the previous data instead of breaking the app.
 *
 * Concurrent calls are serialized (one in-flight run) and a burst coalesces into
 * at most one follow-up run.
 */

import type { SqlDriver } from '../db/driver';
import type { WordRecord, WordTopicRecord } from '../db/types';
import { getSystemWordTopic, listAllWords, listWordTopics } from '../db/wordRepository';
import { loadApplicationMode } from '../mode/modeStorage';
import type { ApplicationMode } from '../mode/types';
import { loadSpeechPreferences } from '../tts/speechSettings';
import type { SpeechPreferences } from '../tts/types';
import { DEFAULT_SPEECH_PREFERENCES } from '../tts/types';
import type { WordWidgetSyncResult } from './nativeWidget';
import { syncNativeWidgetSnapshot } from './nativeWidget';
import type { WidgetSettings, WidgetSnapshot } from './types';
import { DEFAULT_WIDGET_SETTINGS, loadWidgetSettings } from './widgetSettings';
import { buildWidgetSnapshot } from './widgetSnapshot';

/**
 * The narrow native surface the sync needs. The production bridge wraps
 * `nativeWidget`; tests supply a fake that records the pushed snapshots.
 */
export interface WidgetBridge {
  syncSnapshot(snapshot: WidgetSnapshot): Promise<WordWidgetSyncResult>;
}

/** The production bridge: the lazy native module seam. */
export const nativeWidgetBridge: WidgetBridge = {
  syncSnapshot: snapshot => syncNativeWidgetSnapshot(snapshot),
};

/** Optional overrides so callers can pass values they already loaded. */
export interface SyncWordWidgetOptions {
  settings?: WidgetSettings;
  speech?: SpeechPreferences;
  mode?: ApplicationMode;
}

/** The most recent successfully pushed snapshot, kept for failure fallbacks. */
let lastSnapshot: WidgetSnapshot | null = null;

/** The single in-flight run; `null` when idle. */
let active: Promise<WidgetSnapshot> | null = null;

/** Overrides queued by calls that arrived while a run was in flight. */
let queuedOptions: SyncWordWidgetOptions | null = null;

/** A best-effort snapshot used only when every read fails (never pushed). */
function fallbackSnapshot(options?: SyncWordWidgetOptions): WidgetSnapshot {
  return buildWidgetSnapshot({
    words: [],
    topics: [],
    settings: options?.settings ?? DEFAULT_WIDGET_SETTINGS,
    systemTopicId: null,
    mode: options?.mode ?? 'serverless',
    speech: options?.speech ?? DEFAULT_SPEECH_PREFERENCES,
    generatedAt: new Date().toISOString(),
  });
}

/** Build one snapshot and push it, swallowing a bridge failure. */
async function runOnce(
  db: SqlDriver,
  bridge: WidgetBridge,
  options?: SyncWordWidgetOptions,
): Promise<WidgetSnapshot> {
  // The mode is read first so server mode never opens the word database.
  const mode = options?.mode ?? (await loadApplicationMode());
  const settings = options?.settings ?? (await loadWidgetSettings());
  const speech = options?.speech ?? (await loadSpeechPreferences());
  const generatedAt = new Date().toISOString();

  let words: readonly WordRecord[] = [];
  let topics: readonly WordTopicRecord[] = [];
  let systemTopicId: number | null = null;

  if (mode === 'serverless') {
    topics = await listWordTopics(db);
    const systemTopic = await getSystemWordTopic(db);
    systemTopicId = systemTopic?.id ?? null;
    words = await listAllWords(db);
  }

  const snapshot = buildWidgetSnapshot({
    words,
    topics,
    settings,
    systemTopicId,
    mode,
    speech,
    generatedAt,
  });

  let pushed = false;
  try {
    await bridge.syncSnapshot(snapshot);
    pushed = true;
  } catch {
    // A bridge failure leaves the previous widget data in place.
  }
  if (pushed) {
    lastSnapshot = snapshot;
  }
  return snapshot;
}

/** One run that never rejects: failures keep the previous widget data. */
async function safeRun(
  db: SqlDriver,
  bridge: WidgetBridge,
  options?: SyncWordWidgetOptions,
): Promise<WidgetSnapshot> {
  try {
    return await runOnce(db, bridge, options);
  } catch {
    // A transient DB failure: return the last good snapshot without pushing,
    // so the widget is not replaced by an empty/incorrect deck.
    return lastSnapshot ?? fallbackSnapshot(options);
  }
}

/** Serialize runs and drain at most one coalesced follow-up. */
async function drain(
  db: SqlDriver,
  bridge: WidgetBridge,
  options?: SyncWordWidgetOptions,
): Promise<WidgetSnapshot> {
  let result = await safeRun(db, bridge, options);
  while (queuedOptions !== null) {
    const next = queuedOptions;
    queuedOptions = null;
    result = await safeRun(db, bridge, next);
  }
  active = null;
  return result;
}

/**
 * Read the mode, preferences and word bank, build the snapshot and push it to
 * native. Never throws; a failure is a no-op with the previous widget data
 * still visible. Concurrent calls share the in-flight run and a burst collapses
 * into a single extra run.
 */
export function syncWordWidget(
  db: SqlDriver,
  bridge: WidgetBridge,
  options?: SyncWordWidgetOptions,
): Promise<WidgetSnapshot> {
  if (active !== null) {
    // Coalesce: merge overrides and ride the in-flight run.
    queuedOptions = { ...queuedOptions, ...options };
    return active;
  }
  const run = drain(db, bridge, options);
  active = run;
  return run;
}

/** Test helper: clear the in-flight/queued state between suites. */
export function __resetWordWidgetSyncForTests(): void {
  lastSnapshot = null;
  active = null;
  queuedOptions = null;
}
