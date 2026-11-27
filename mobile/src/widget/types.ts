/**
 * Shared types and constants for the Android home-screen word widget
 * (WORD_WIDGET_V1, TASK-WW-001).
 *
 * The widget is a **derived view** of the existing word bank, not a second
 * database. React Native builds a compact JSON snapshot from the `words` /
 * `word_topics` tables and the existing preference stores; the native
 * AppWidgetProvider renders it. Consequently this feature adds **no database
 * schema or migration** — no tables or columns are created for it. The
 * snapshot is the only bridge to native code, which never opens SQLite.
 *
 * These modules deliberately contain no React and no native imports so the
 * snapshot contract stays importable in Jest and on iOS.
 */

/** Which words the widget draws from (confirmed product decision, §1.4). */
export type WidgetScope =
  | { kind: 'collected' }
  | { kind: 'topic'; topicId: number }
  | { kind: 'all' };

/** One word as the widget renders it; already sanitized and shortened. */
export interface WidgetWord {
  /** words.id — used for the deep link and the no-repeat check. */
  id: number;
  text: string;
  /** First non-empty IPA, or null. */
  ipa: string | null;
  /** Part of speech of the selected sense, or null. */
  partOfSpeech: string | null;
  /** First definition of the selected sense (already shortened). */
  definition: string;
  /** Further definitions, primary sense first, for the large tier only. */
  extraDefinitions: string[];
  /** First available example (already shortened), or null. */
  example: string | null;
  topicId: number;
  topicTitle: string;
  /** Number of dictionary sense groups, for a small "+N meanings" hint. */
  senseCount: number;
}

/** One topic reference for the settings picker / a future native picker. */
export interface WidgetTopicRef {
  id: number;
  title: string;
  isSystem: boolean;
  /** Complete, non-suspended words eligible for the widget in this topic. */
  wordCount: number;
}

/** Why the widget cannot show a word. */
export type WidgetUnavailableReason = 'server-mode' | 'cleared' | 'no-words' | 'not-configured';

/** The compact snapshot pushed to native storage on every sync. */
export interface WidgetSnapshot {
  version: 1;
  generatedAt: string;
  /** false when the widget must show a notice instead of a word. */
  available: boolean;
  unavailableReason: WidgetUnavailableReason | null;
  scope: { kind: WidgetScope['kind']; topicId: number | null; label: string };
  /** The shuffled rotation deck. Native advances through it and wraps. */
  words: WidgetWord[];
  /** Topics available for the settings picker / a future native picker. */
  topics: WidgetTopicRef[];
  /** Content switches the native renderer must respect (the size tier caps these). */
  display: {
    showDefinition: boolean;
    showExample: boolean;
    showPartOfSpeech: boolean;
  };
  /** Rotation schedule the native scheduler must apply. */
  refresh: {
    minutes: number;
    onUnlock: boolean;
  };
  /** Mirrors the app's TTS preferences so native TTS matches the app. */
  speech: { rate: number; pitch: number; voiceId: string | null };
  /** Total complete/eligible words before the display cap. */
  eligibleWordCount: number;
}

/**
 * User preferences for the widget. Persisted in the local SQLite key/value
 * store and copied into the snapshot so native code needs no second settings
 * channel.
 */
export interface WidgetSettings {
  scope: WidgetScope;
  /** Rotation period in minutes; `0` means manual only. */
  refreshMinutes: number;
  refreshOnUnlock: boolean;
  showDefinition: boolean;
  showExample: boolean;
  showPartOfSpeech: boolean;
}

/** Snapshot format version written by the JS builder and validated by native. */
export const WIDGET_SNAPSHOT_VERSION = 1;

/** Default rotation period (30 minutes). */
export const WIDGET_DEFAULT_REFRESH_MINUTES = 30;

/**
 * Every supported rotation period. `0` means manual only; the other values
 * respect Android's battery-friendly 15-minute floor.
 */
export const WIDGET_ALLOWED_REFRESH_MINUTES: readonly number[] = [0, 15, 30, 60, 180];

/** Android battery-friendly floor for periodic refreshes. */
export const WIDGET_MIN_REFRESH_MINUTES = 15;

/** Ignore duplicate unlock broadcasts within this many seconds. */
export const WIDGET_UNLOCK_DEDUPE_SECONDS = 5;

/** Snapshot display cap; `eligibleWordCount` still reports the real total. */
export const WIDGET_MAX_WORDS = 300;

/** Definition truncation length. */
export const WIDGET_DEFINITION_MAX_CHARS = 180;

/** Additional definitions carried for the large tier. */
export const WIDGET_EXTRA_DEFINITION_MAX = 2;

/** Example truncation length. */
export const WIDGET_EXAMPLE_MAX_CHARS = 160;

/** IPA truncation length. */
export const WIDGET_IPA_MAX_CHARS = 40;

/** Topic label truncation length. */
export const WIDGET_TOPIC_MAX_CHARS = 40;

/** Reject a runaway snapshot (512 KiB). */
export const WIDGET_MAX_SNAPSHOT_BYTES = 524288;

/** Home-screen cell size used to derive the size tier. */
export const WIDGET_TIER_CELL_DP = 70;

/** Constant in the cell formula `cells = (dp + 30) / 70`. */
export const WIDGET_TIER_GUTTER_DP = 30;

/** Two columns is the narrowest span the widget accepts. */
export const WIDGET_TIER_MIN_COLS = 2;

/** One-row and two-row cards share the compact card (word, IPA, actions). */
export const WIDGET_TIER_COMPACT_MAX_ROWS = 2;

/** The full card (large card plus topic footer) needs four columns and five rows. */
export const WIDGET_TIER_FULL_MIN_COLS = 4;
export const WIDGET_TIER_FULL_MIN_ROWS = 5;

/**
 * Narrow cards (two columns) at four rows use the large layout without the
 * example: there is no vertical room for a sentence beside the definition.
 * A 2x5 card has the room, so it shows the example.
 */
export const WIDGET_TIER_NARROW_MAX_COLS = 2;
export const WIDGET_TIER_NARROW_LARGE_MIN_ROWS = 4;
export const WIDGET_TIER_NARROW_LARGE_MAX_ROWS = 4;
