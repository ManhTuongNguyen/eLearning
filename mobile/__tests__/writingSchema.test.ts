/**
 * Writing Journal schema tests (TASK-WJ-002).
 *
 * Runs against the real in-memory sql.js driver so the v13 DDL is verified
 * with actual SQL semantics: a fresh install, an upgrade from v12 without data
 * loss, cascade/ownership rules, the sentence-review uniqueness constraint and
 * defensive JSON round-trips.
 */
import type { SqlDriver } from '../src/db/driver';
import { MIGRATIONS, migrateDatabase, SCHEMA_VERSION } from '../src/db/migrations';
import {
  type CefrLevel,
  parseWritingOverallReview,
  parseWritingSentenceReview,
  serializeWritingOverallReview,
  serializeWritingSentenceReview,
  type WritingOverallReview,
  type WritingSentenceReview,
} from '../src/db/types';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

const WRITING_TABLES = [
  'writing_topics',
  'writing_entries',
  'writing_daily_prompts',
  'writing_feedback_jobs',
  'writing_sentence_reviews',
  'writing_overall_reviews',
  'writing_ai_calls',
] as const;

const WRITING_INDEXES = [
  'idx_writing_entries_created',
  'idx_writing_sentence_reviews_entry',
  'idx_writing_overall_reviews_entry',
  'idx_writing_feedback_jobs_entry',
] as const;

async function tableNames(db: SqlDriver): Promise<string[]> {
  const result = await db.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  return result.rows.map(row => String(row.name));
}

async function indexNames(db: SqlDriver): Promise<string[]> {
  const result = await db.execute("SELECT name FROM sqlite_master WHERE type = 'index'");
  return result.rows.map(row => String(row.name));
}

async function userVersion(db: SqlDriver): Promise<number> {
  const result = await db.execute('PRAGMA user_version');
  return Number(result.rows[0]?.user_version ?? 0);
}

async function count(db: SqlDriver, table: string): Promise<number> {
  const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(result.rows[0]?.n ?? 0);
}

async function insertTopic(db: SqlDriver, title = 'Travel'): Promise<number> {
  const result = await db.execute(
    `INSERT INTO writing_topics (title, description, extra_prompt, created_at, updated_at)
     VALUES (?, ?, ?, 't', 't')`,
    [title, 'Trips abroad', ''],
  );
  return Number(result.insertId);
}

async function insertEntry(db: SqlDriver, topicId: number | null = null): Promise<number> {
  const result = await db.execute(
    `INSERT INTO writing_entries
       (topic_id, prompt_text, prompt_source, content, word_count, status, created_at, updated_at)
     VALUES (?, 'Write about your day', 'daily', 'I go to school.', 4, 'submitted', 't', 't')`,
    [topicId],
  );
  return Number(result.insertId);
}

describe('writing schema (TASK-WJ-002)', () => {
  test('a fresh database reaches the current version with all tables and indexes', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);

    expect(SCHEMA_VERSION).toBe(15);
    expect(await userVersion(db)).toBe(15);

    const tables = await tableNames(db);
    for (const table of WRITING_TABLES) {
      expect(tables).toContain(table);
    }

    const indexes = await indexNames(db);
    for (const index of WRITING_INDEXES) {
      expect(indexes).toContain(index);
    }

    await db.close();
  });

  test('a version-12 database upgrades to the current version without data loss', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db, MIGRATIONS.slice(0, 12));
    expect(await userVersion(db)).toBe(12);
    await db.execute("INSERT INTO settings (key, value, updated_at) VALUES ('kept', 'yes', 't')");

    await migrateDatabase(db);

    expect(await userVersion(db)).toBe(15);
    const kept = await db.execute("SELECT value FROM settings WHERE key = 'kept'");
    expect(kept.rows[0]?.value).toBe('yes');
    const tables = await tableNames(db);
    for (const table of WRITING_TABLES) {
      expect(tables).toContain(table);
    }

    await db.close();
  });

  test('deleting an entry cascades its job, reviews and AI calls', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);
    const topicId = await insertTopic(db);
    const entryId = await insertEntry(db, topicId);

    await db.execute(
      `INSERT INTO writing_feedback_jobs (entry_id, status, created_at, updated_at)
       VALUES (?, 'running', 't', 't')`,
      [entryId],
    );
    await db.execute(
      `INSERT INTO writing_sentence_reviews
         (entry_id, sentence_index, original_text, review_json, created_at)
       VALUES (?, 0, 'I go to school.', '{}', 't')`,
      [entryId],
    );
    await db.execute(
      `INSERT INTO writing_overall_reviews (entry_id, review_json, created_at)
       VALUES (?, '{}', 't')`,
      [entryId],
    );
    await db.execute(
      `INSERT INTO writing_ai_calls (entry_id, purpose, created_at)
       VALUES (?, 'overall', 't')`,
      [entryId],
    );

    await db.execute('DELETE FROM writing_entries WHERE id = ?', [entryId]);

    expect(await count(db, 'writing_feedback_jobs')).toBe(0);
    expect(await count(db, 'writing_sentence_reviews')).toBe(0);
    expect(await count(db, 'writing_overall_reviews')).toBe(0);
    expect(await count(db, 'writing_ai_calls')).toBe(0);
    await db.close();
  });

  test('deleting a topic keeps its entries with topic_id = NULL', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);
    const topicId = await insertTopic(db);
    const entryId = await insertEntry(db, topicId);

    await db.execute('DELETE FROM writing_topics WHERE id = ?', [topicId]);

    const entry = await db.execute('SELECT topic_id FROM writing_entries WHERE id = ?', [entryId]);
    expect(entry.rows).toHaveLength(1);
    expect(entry.rows[0]?.topic_id).toBeNull();
    await db.close();
  });

  test('(entry_id, sentence_index) is unique', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);
    const entryId = await insertEntry(db);

    const insert = (index: number) =>
      db.execute(
        `INSERT INTO writing_sentence_reviews
           (entry_id, sentence_index, original_text, review_json, created_at)
         VALUES (?, ?, 'x', '{}', 't')`,
        [entryId, index],
      );

    await insert(0);
    await expect(insert(0)).rejects.toThrow();
    await expect(insert(1)).resolves.toBeDefined();
    await db.close();
  });

  test('the daily prompt day_key is unique', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);

    const insert = () =>
      db.execute(
        `INSERT INTO writing_daily_prompts (day_key, prompt_text, created_at)
         VALUES ('2026-11-08', 'Describe your morning.', 't')`,
      );

    await insert();
    await expect(insert()).rejects.toThrow();
    await db.close();
  });
});

describe('writing JSON round-trip (TASK-WJ-002)', () => {
  const sentenceReview: WritingSentenceReview = {
    index: 2,
    corrected: 'I went to school yesterday.',
    rewrite: 'Yesterday I headed to school as usual.',
    issues: [
      {
        type: 'tense',
        wrong: 'go',
        suggestion: 'went',
        explanation: 'The action happened yesterday.',
        rule: 'past simple for finished actions',
      },
    ],
    vocabulary_upgrades: [{ from: 'go', to: 'head to', reason: 'more natural for a routine trip' }],
    naturalness: { level: 'slightly_unnatural', note: 'Missing the past tense.' },
    coherence: { note: 'Good link with the previous sentence.' },
    register: 'neutral',
    rewrite_reason: 'Keeps the same idea in a more natural order.',
    major_change: false,
  };

  const overallReview: WritingOverallReview = {
    estimated_level: 'B1',
    level_confidence: 'medium',
    level_rationale: 'Uses connected sentences with mostly accurate past tense.',
    summary: 'Clear and easy to follow.',
    strengths: ['Clear structure'],
    weaknesses: ['Tense consistency'],
    recurring_errors: [
      { type: 'articles', note: "Missing 'the' before specific nouns", example: 'I go to school' },
    ],
    grammar_notes: ['Past simple needs irregular forms.'],
    vocabulary_notes: ['Try more precise verbs.'],
    coherence_notes: ['Link ideas with time markers.'],
    next_steps: ['Write five past-tense sentences.'],
    encouragement: 'You are making steady progress.',
    level_plus_paragraph: 'Yesterday, I made my way to school as I usually do.',
    level_plus_explanation: 'Same idea with a slightly richer verb and connector.',
    suggested_prompts: ['Describe a memorable journey.'],
  };

  test('a sentence review survives serialize → parse unchanged', () => {
    const encoded = serializeWritingSentenceReview(sentenceReview);
    expect(parseWritingSentenceReview(encoded)).toEqual(sentenceReview);
  });

  test('an overall review survives serialize → parse unchanged', () => {
    const encoded = serializeWritingOverallReview(overallReview);
    expect(parseWritingOverallReview(encoded)).toEqual(overallReview);
  });

  test('malformed JSON yields a safe null, never a throw', () => {
    expect(parseWritingSentenceReview('{not json')).toBeNull();
    expect(parseWritingOverallReview('{not json')).toBeNull();
    expect(parseWritingSentenceReview(null)).toBeNull();
    expect(parseWritingOverallReview(42)).toBeNull();
  });

  test('optional fields default safely and unknown issue types normalize to other', () => {
    const parsed = parseWritingSentenceReview({
      index: 1,
      corrected: 'He is here.',
      rewrite: 'He is here now.',
      issues: [{ type: 'made_up', wrong: 'he', suggestion: 'He' }],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.issues).toHaveLength(1);
    expect(parsed?.issues[0]?.type).toBe('other');
    expect(parsed?.vocabulary_upgrades).toEqual([]);
    expect(parsed?.naturalness).toEqual({ level: 'natural', note: '' });
    expect(parsed?.coherence).toEqual({ note: '' });
    expect(parsed?.register).toBe('neutral');
    expect(parsed?.major_change).toBe(false);
  });

  test('an overall review without a valid CEFR estimate is rejected safely', () => {
    expect(parseWritingOverallReview({ summary: 'Nice work' })).toBeNull();
    expect(
      parseWritingOverallReview({ estimated_level: 'Z9' as CefrLevel, summary: 'Nice work' }),
    ).toBeNull();
  });

  test('a partial overall review defaults the optional arrays to empty', () => {
    const parsed = parseWritingOverallReview({
      estimated_level: 'A2',
      summary: 'Good start.',
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.strengths).toEqual([]);
    expect(parsed?.weaknesses).toEqual([]);
    expect(parsed?.recurring_errors).toEqual([]);
    expect(parsed?.suggested_prompts).toEqual([]);
    expect(parsed?.level_confidence).toBe('medium');
  });
});
