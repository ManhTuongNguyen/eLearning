/**
 * Feedback persistence/merge tests (TASK-WJ-010).
 *
 * Runs against the real in-memory sql.js driver: merged sentence reviews are
 * written once per index and re-runs are idempotent; overall reviews append and
 * mark the entry reviewed; AI-call rows keep raw text even on failure, reject
 * API-key-shaped secrets and never need the key as an argument.
 */
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { WritingOverallReview, WritingSentenceReview } from '../src/db/types';
import { createWritingEntry, getWritingEntryById } from '../src/db/writingRepository';
import {
  loadWritingReviewSnapshot,
  persistOverallReview,
  persistSentenceReviews,
  recordWritingAiCall,
  redactSecrets,
  writingErrorMessage,
} from '../src/writing/feedbackStore';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

function sentenceReview(index: number, corrected = `Corrected ${index}.`): WritingSentenceReview {
  return {
    index,
    corrected,
    rewrite: `Rewritten ${index}.`,
    issues: [],
    vocabulary_upgrades: [],
    naturalness: { level: 'natural', note: '' },
    coherence: { note: '' },
    register: 'neutral',
    rewrite_reason: '',
    major_change: false,
  };
}

function overallReview(summary: string): WritingOverallReview {
  return {
    estimated_level: 'B1',
    level_confidence: 'medium',
    level_rationale: '',
    summary,
    strengths: [],
    weaknesses: [],
    recurring_errors: [],
    grammar_notes: [],
    vocabulary_notes: [],
    coherence_notes: [],
    next_steps: [],
    encouragement: '',
    level_plus_paragraph: '',
    level_plus_explanation: '',
    suggested_prompts: [],
  };
}

describe('persistSentenceReviews (TASK-WJ-010)', () => {
  let db: SqlDriver;
  let entryId: number;
  const content = 'I go home. She stays out. It rains.';

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
    entryId = (await createWritingEntry(db, { content })).id;
  });

  afterEach(async () => {
    await db.close();
  });

  test('writes exactly one merged row per sentence index with the original text', async () => {
    const saved = await persistSentenceReviews(db, {
      entryId,
      content,
      reviews: [
        sentenceReview(0, 'I went home.'),
        sentenceReview(1, 'She stayed out.'),
        sentenceReview(0, 'second answer for the same sentence'),
        sentenceReview(2, 'It rained.'),
      ],
    });

    expect(saved.map(record => record.sentence_index)).toEqual([0, 1, 2]);
    expect(saved.map(record => record.original_text)).toEqual([
      'I go home.',
      'She stays out.',
      'It rains.',
    ]);
    // The first non-empty duplicate wins.
    expect(saved[0]?.review_json.corrected).toBe('I went home.');

    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_sentence_reviews');
    expect(Number(count.rows[0]?.n)).toBe(3);
  });

  test('re-running persistence is idempotent', async () => {
    const input = {
      entryId,
      content,
      reviews: [sentenceReview(0), sentenceReview(1), sentenceReview(2)],
    };
    const first = await persistSentenceReviews(db, input);
    const second = await persistSentenceReviews(db, input);

    expect(second.map(record => record.id)).toEqual(first.map(record => record.id));
    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_sentence_reviews');
    expect(Number(count.rows[0]?.n)).toBe(3);
  });

  test('later persistence updates a changed review in place', async () => {
    await persistSentenceReviews(db, {
      entryId,
      content,
      reviews: [sentenceReview(0, 'first')],
    });
    const saved = await persistSentenceReviews(db, {
      entryId,
      content,
      reviews: [sentenceReview(0, 'updated')],
    });

    expect(saved).toHaveLength(1);
    expect(saved[0]?.review_json.corrected).toBe('updated');
    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_sentence_reviews');
    expect(Number(count.rows[0]?.n)).toBe(1);
  });
});

describe('overall review persistence and snapshot (TASK-WJ-010)', () => {
  let db: SqlDriver;
  let entryId: number;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
    entryId = (await createWritingEntry(db, { content: 'I go home.' })).id;
  });

  afterEach(async () => {
    await db.close();
  });

  test('the snapshot reads the entry, sentence reviews and latest overall review', async () => {
    expect(await loadWritingReviewSnapshot(db, 9999)).toBeNull();

    await persistSentenceReviews(db, {
      entryId,
      content: 'I go home.',
      reviews: [sentenceReview(0)],
    });
    const before = await loadWritingReviewSnapshot(db, entryId);
    expect(before?.entry.id).toBe(entryId);
    expect(before?.sentenceReviews.map(record => record.sentence_index)).toEqual([0]);
    expect(before?.overallReview).toBeNull();

    await persistOverallReview(db, {
      entryId,
      review: overallReview('first attempt'),
      rawText: 'raw',
      model: 'model-a',
    });
    const after = await loadWritingReviewSnapshot(db, entryId);
    expect(after?.overallReview?.review_json.summary).toBe('first attempt');
  });

  test('overall reviews append and the entry is marked reviewed with its CEFR estimate', async () => {
    await persistOverallReview(db, {
      entryId,
      review: overallReview('first attempt'),
      rawText: 'raw 1',
      model: 'model-a',
    });
    const latest = await persistOverallReview(db, {
      entryId,
      review: overallReview('second attempt'),
      rawText: 'raw 2',
      model: 'model-b',
    });

    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_overall_reviews');
    expect(Number(count.rows[0]?.n)).toBe(2);

    const snapshot = await loadWritingReviewSnapshot(db, entryId);
    expect(snapshot?.overallReview?.id).toBe(latest.id);
    expect(snapshot?.overallReview?.review_json.summary).toBe('second attempt');

    const entry = await getWritingEntryById(db, entryId);
    expect(entry).toMatchObject({ status: 'reviewed', cefr_estimate: 'B1' });
    expect(entry?.reviewed_at).not.toBeNull();
  });
});

describe('recordWritingAiCall (TASK-WJ-010)', () => {
  let db: SqlDriver;
  let entryId: number;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
    entryId = (await createWritingEntry(db)).id;
  });

  afterEach(async () => {
    await db.close();
  });

  test('stores the purpose, block, raw response and model', async () => {
    const call = await recordWritingAiCall(db, {
      entryId,
      purpose: 'sentence_block',
      blockIndex: 1,
      requestSummary: 'block 1 of 3',
      rawResponse: '{"sentences":[]}',
      model: 'model-a',
    });

    expect(call).toMatchObject({
      entry_id: entryId,
      purpose: 'sentence_block',
      block_index: 1,
      request_summary: 'block 1 of 3',
      raw_response: '{"sentences":[]}',
      model: 'model-a',
      status: 'ok',
    });
  });

  test('records a failed call with its raw response and error message', async () => {
    const call = await recordWritingAiCall(db, {
      entryId,
      purpose: 'overall',
      rawResponse: 'not json',
      status: 'error',
      errorMessage: "Overall review response is missing a valid 'estimated_level'.",
    });

    expect(call.status).toBe('error');
    expect(call.raw_response).toBe('not json');
    expect(call.error_message).toContain('estimated_level');
  });

  test('never persists an API-key-shaped secret', async () => {
    const key = 'sk-or-v1-abcdef0123456789abcdef0123456789';
    await recordWritingAiCall(db, {
      entryId,
      purpose: 'prompt',
      requestSummary: `request with ${key}`,
      rawResponse: `echo ${key}`,
      status: 'error',
      errorMessage: `auth failed for Bearer ${key}`,
    });

    const rows = await db.execute('SELECT * FROM writing_ai_calls');
    const serialized = JSON.stringify(rows.rows);
    expect(serialized).not.toContain(key);
    expect(serialized).toContain('[redacted]');
    expect(serialized).not.toContain('Authorization');
  });

  test('redacts secret shapes in isolation and extracts error messages', () => {
    expect(redactSecrets('key sk-or-v1-abcdefgh12345678')).toBe('key [redacted]');
    expect(redactSecrets('token AIzaSyA1234567890abcdefghijklmnop')).toBe('token [redacted]');
    expect(writingErrorMessage(new Error('boom'))).toBe('boom');
    expect(writingErrorMessage('plain')).toBe('plain');
  });
});
