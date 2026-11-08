/**
 * Writing schema migration tests (topics-as-drafts rework).
 *
 * MIGRATION_014 tags every topic with its source (`learner`) and backfills
 * topics that never got an entry as empty topic drafts so they stay reachable
 * in the journal list. The real migration list runs against the in-memory
 * sql.js driver, stopping at version 13 to build a pre-migration database.
 */
import type { SqlDriver } from '../src/db/driver';
import { MIGRATIONS, migrateDatabase } from '../src/db/migrations';
import { listWritingEntries, listWritingTopics } from '../src/db/writingRepository';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

describe('MIGRATION_014 — topics become journal drafts', () => {
  let db: SqlDriver;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    // Build the pre-migration schema: writing_topics has no `source` column.
    await migrateDatabase(db, MIGRATIONS.slice(0, 13));
  });

  afterEach(async () => {
    await db.close();
  });

  test('backfills entry-less topics as empty drafts and defaults the source', async () => {
    await db.execute(
      `INSERT INTO writing_topics
         (title, description, extra_prompt, is_system, created_at, updated_at)
       VALUES ('Morning routines', 'Describe how your day starts.', '', 0,
               '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    );
    // A topic that already has an entry must not gain a second one.
    await db.execute(
      `INSERT INTO writing_topics
         (title, description, extra_prompt, is_system, created_at, updated_at)
       VALUES ('Written topic', '', '', 0,
               '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
    );
    await db.execute(
      `INSERT INTO writing_entries
         (topic_id, prompt_text, prompt_source, prompt_day, content, word_count, status,
          cefr_estimate, error_message, created_at, updated_at, submitted_at, reviewed_at)
       SELECT id, 'Old prompt', 'topic', NULL, 'I wrote something.', 3, 'submitted',
              NULL, NULL, created_at, created_at, NULL, NULL
       FROM writing_topics WHERE title = 'Written topic'`,
    );

    await migrateDatabase(db);

    const topics = await listWritingTopics(db);
    expect(topics).toHaveLength(2);
    expect(topics.every(topic => topic.source === 'learner')).toBe(true);

    const entries = await listWritingEntries(db);
    // Exactly one backfilled draft: for the entry-less topic only.
    expect(entries).toHaveLength(2);
    const backfilled = entries.find(entry => entry.status === 'draft');
    const morning = topics.find(topic => topic.title === 'Morning routines');
    expect(backfilled).toMatchObject({
      topic_id: morning?.id,
      prompt_text: 'Morning routines: Describe how your day starts.',
      prompt_source: 'topic',
      content: '',
      word_count: 0,
      status: 'draft',
    });
    // The already-written entry is untouched.
    const written = entries.find(entry => entry.status === 'submitted');
    expect(written).toMatchObject({ prompt_text: 'Old prompt', content: 'I wrote something.' });
  });
});
