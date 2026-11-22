/**
 * Local data clearing for serverless mode (SPEC TASK-094,
 * TASK-AUDIT-013, TASK-SENT-014, TASK-WJ-022).
 *
 * Removes all serverless-mode data from on-device storage while preserving
 * the authentication tokens used by server mode. The operation is
 * transactional: either everything is cleared or nothing is.
 */

import { SUPPORTED_PROVIDER_IDS } from '../serverless/providerRegistry';
import { clearServerlessApiKey } from '../serverless/secureApiKey';
import { clearNativeWidgetSnapshot } from '../widget/nativeWidget';
import { clearWidgetSettings } from '../widget/widgetSettings';
import { getLocalDatabase } from './database';
import type { SqlDriver, SqlExecutor } from './driver';

/**
 * Clear all serverless local data.
 *
 * Deletes:
 * - All chat, mock and custom conversation sessions, messages, and summaries
 *   (cascade via FKs)
 * - All sentence topics, sentences and their review log (TASK-SENT-014)
 * - All word topics, words and their review log (WORD_BANK_V1 TASK-WB-015),
 *   except the seeded collected-words topic, which survives empty
 * - The FSRS collection config: weights, retention, steps, rollover hour
 *   (TASK-SENT-015)
 * - The cross-topic ("all topics") practice settings for both banks (v12)
 * - All writing topics, entries, daily prompts, feedback jobs, sentence and
 *   overall reviews, and raw AI-call audit rows (WRITING_JOURNAL_V1)
 * - Learning profile row
 * - Serverless settings (model selections)
 * - Secure provider API keys from the keychain, for every supported
 *   provider namespace (TASK-AUDIT-013)
 *
 * Does NOT delete:
 * - Authentication tokens (server mode credentials)
 * - Theme preference
 * - Application mode selection
 */
export async function clearServerlessLocalData(
  openDb: () => Promise<SqlDriver> = getLocalDatabase,
): Promise<void> {
  const db = await openDb();

  await db.transaction(async (tx: SqlExecutor) => {
    // Drop all serverless tables data. The ON DELETE CASCADE foreign keys
    // on messages.session_id and summaries.session_id remove dependent rows.
    await tx.execute('DELETE FROM sessions');
    await tx.execute('DELETE FROM learning_profile');
    await tx.execute('DELETE FROM settings');

    // Real-life sentence bank: delete the dependent review log first, then
    // the sentences and their topics (TASK-SENT-014). Deleting the topics
    // alone would cascade too; the explicit order keeps the wipe legible.
    await tx.execute('DELETE FROM sentence_review_log');
    await tx.execute('DELETE FROM sentences');
    await tx.execute('DELETE FROM sentence_topics');
    // Word bank (WORD_BANK_V1 TASK-WB-015): same explicit order. The seeded
    // collected-words topic survives (its words are already gone above); it
    // is the fixed destination for captured words, not learner-created data.
    await tx.execute('DELETE FROM word_review_log');
    await tx.execute('DELETE FROM words');
    await tx.execute('DELETE FROM word_topics WHERE is_system = 0');
    // Collection-level FSRS config (weights, retention, rollover hour).
    await tx.execute('DELETE FROM srs_config');
    // Cross-topic ("all topics") practice settings (migration v12).
    await tx.execute('DELETE FROM practice_all_settings');

    // Writing journal (TASK-WJ-022): keep the explicit dependency order even
    // though deleting an entry would cascade most review rows. Daily prompts
    // and entries clear their nullable topic references before topics go.
    await tx.execute('DELETE FROM writing_ai_calls');
    await tx.execute('DELETE FROM writing_sentence_reviews');
    await tx.execute('DELETE FROM writing_overall_reviews');
    await tx.execute('DELETE FROM writing_feedback_jobs');
    await tx.execute('DELETE FROM writing_entries');
    await tx.execute('DELETE FROM writing_daily_prompts');
    await tx.execute('DELETE FROM writing_topics');

    // Reset the auto-increment counters so new sessions start from 1.
    // SQLite keeps counters in sqlite_sequence; deleting from that table
    // resets AUTOINCREMENT for the named tables.
    await tx.execute(
      'DELETE FROM sqlite_sequence WHERE name IN ' +
        "('sessions', 'messages', 'summaries', 'sentence_topics', 'sentences', " +
        "'sentence_review_log', 'word_topics', 'words', 'word_review_log', " +
        "'writing_ai_calls', 'writing_sentence_reviews', 'writing_overall_reviews', " +
        "'writing_feedback_jobs', 'writing_entries', 'writing_daily_prompts', 'writing_topics')",
    );
  });

  // The widget (WORD_WIDGET_V1 TASK-WW-007) is a derived view of the word bank,
  // so the wipe must remove its native snapshot and reset its settings. This
  // runs only after the SQLite transaction committed: a failed wipe never
  // leaves the widget pointing at data that still exists.
  await clearNativeWidgetSnapshot();
  await clearWidgetSettings();

  // Secure storage is outside the SQLite transaction; clear it after
  // the database succeeds so a database failure does not orphan the keys.
  // Every provider namespace is wiped: stale credentials must never
  // survive a "clear local data" operation.
  for (const provider of SUPPORTED_PROVIDER_IDS) {
    await clearServerlessApiKey(provider);
  }
}

/**
 * Development/test helper: clear and re-initialize the database.
 * Not used in production flows.
 */
export async function resetLocalDatabaseForTests(
  openDb: () => Promise<SqlDriver> = getLocalDatabase,
): Promise<void> {
  await clearServerlessLocalData(openDb);

  // Re-seed the single learning_profile row with the default level so
  // callers that read the profile immediately get a valid result.
  const db = await openDb();
  await db.execute(
    `INSERT OR REPLACE INTO learning_profile (id, level, updated_at) VALUES (1, 'A1', datetime('now'))`,
  );
}
