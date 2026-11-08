/**
 * Writing repository tests (TASK-WJ-003).
 *
 * Runs every typed function against the real in-memory sql.js driver: topics,
 * entries, daily prompts, feedback jobs, review persistence and the AI-call
 * audit trail, including pagination, draft-only writes, upserts and cascade
 * ownership.
 */
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { WritingOverallReview, WritingSentenceReview } from '../src/db/types';
import {
  countWritingEntriesForDay,
  createTopicDraftEntry,
  createWritingEntry,
  createWritingTopic,
  deleteWritingEntry,
  deleteWritingTopic,
  deleteWritingTopicWithEntries,
  getDailyPrompt,
  getFeedbackJob,
  getLatestOverallReview,
  getWritingEntryById,
  getWritingTopicById,
  insertAiCall,
  insertOverallReview,
  listSentenceReviews,
  listWritingEntries,
  listWritingTopics,
  markWritingEntrySubmitted,
  refreshTopicDraftPrompts,
  setWritingEntryCefrEstimate,
  setWritingEntryStatus,
  updateFeedbackJobProgress,
  updateWritingEntryDraft,
  updateWritingTopic,
  upsertDailyPrompt,
  upsertFeedbackJob,
  upsertSentenceReview,
} from '../src/db/writingRepository';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

function localDayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function tick(ms = 5): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sentenceReview(index: number, corrected = 'I went home.'): WritingSentenceReview {
  return {
    index,
    corrected,
    rewrite: 'I headed home.',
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

describe('writing topics (TASK-WJ-003)', () => {
  let db: SqlDriver;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
  });

  afterEach(async () => {
    await db.close();
  });

  test('create, read, list and update a topic', async () => {
    const created = await createWritingTopic(db, {
      title: '  Travel  ',
      description: '  Trips abroad ',
      extra_prompt: ' Use the past tense. ',
    });

    expect(created).toMatchObject({
      title: 'Travel',
      description: 'Trips abroad',
      extra_prompt: 'Use the past tense.',
      is_system: false,
      source: 'learner',
    });
    expect(await getWritingTopicById(db, created.id)).toEqual(created);
    expect(await getWritingTopicById(db, 9999)).toBeNull();

    const updated = await updateWritingTopic(db, created.id, {
      title: 'Journeys',
      extra_prompt: 'Mention the weather.',
    });
    expect(updated).toMatchObject({ title: 'Journeys', extra_prompt: 'Mention the weather.' });

    const topics = await listWritingTopics(db);
    expect(topics.map(topic => topic.title)).toEqual(['Journeys']);
  });

  test('the source records where a topic came from', async () => {
    const learner = await createWritingTopic(db, { title: 'My topic' });
    const ai = await createWritingTopic(db, { title: 'AI topic', source: 'ai' });

    expect(learner.source).toBe('learner');
    expect(ai.source).toBe('ai');
    expect(await getWritingTopicById(db, ai.id)).toMatchObject({ source: 'ai' });
  });

  test('createTopicDraftEntry creates the topic empty draft', async () => {
    const topic = await createWritingTopic(db, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });

    const draft = await createTopicDraftEntry(db, topic);

    expect(draft).toMatchObject({
      topic_id: topic.id,
      prompt_text: 'Morning routines: Describe how your day starts.',
      prompt_source: 'topic',
      prompt_day: null,
      content: '',
      word_count: 0,
      status: 'draft',
    });
    // A description-less topic drafts with the bare title.
    const bare = await createWritingTopic(db, { title: 'Weekend plans' });
    const bareDraft = await createTopicDraftEntry(db, bare);
    expect(bareDraft.prompt_text).toBe('Weekend plans');
  });

  test('refreshTopicDraftPrompts re-syncs untouched drafts and skips written ones', async () => {
    const topic = await createWritingTopic(db, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });
    const draft = await createTopicDraftEntry(db, topic);
    const written = await createWritingEntry(db, {
      topic_id: topic.id,
      prompt_text: 'Morning routines: Describe how your day starts.',
      prompt_source: 'topic',
      content: 'I wake up at seven.',
      word_count: 5,
      status: 'submitted',
    });

    await updateWritingTopic(db, topic.id, {
      title: 'Evening routines',
      description: 'Wind down.',
    });
    await refreshTopicDraftPrompts(db, topic.id);

    expect(await getWritingEntryById(db, draft.id)).toMatchObject({
      prompt_text: 'Evening routines: Wind down.',
    });
    expect(await getWritingEntryById(db, written.id)).toMatchObject({
      prompt_text: 'Morning routines: Describe how your day starts.',
    });
    // An unknown topic is a no-op.
    await expect(refreshTopicDraftPrompts(db, 9999)).resolves.toBeUndefined();
  });

  test('a topic needs a title and unknown ids update nothing', async () => {
    await expect(createWritingTopic(db, { title: '   ' })).rejects.toThrow();
    await expect(updateWritingTopic(db, 1, { title: '' })).rejects.toThrow();
    await expect(updateWritingTopic(db, 9999, { description: 'x' })).resolves.toBeNull();
  });

  test('deleting a topic keeps its entries with topic_id = NULL', async () => {
    const topic = await createWritingTopic(db, { title: 'Travel' });
    const entry = await createWritingEntry(db, { topic_id: topic.id });

    await deleteWritingTopic(db, topic.id);

    const stored = await getWritingEntryById(db, entry.id);
    expect(stored).not.toBeNull();
    expect(stored?.topic_id).toBeNull();
  });

  test('deleteWritingTopicWithEntries removes the topic, its entries and their data', async () => {
    const topic = await createWritingTopic(db, { title: 'Travel' });
    const entry = await createWritingEntry(db, { topic_id: topic.id });
    await insertAiCall(db, {
      entry_id: entry.id,
      purpose: 'overall',
      request_summary: 'overall review',
      raw_response: '{}',
      model: 'test-model',
    });

    await deleteWritingTopicWithEntries(db, topic.id);

    expect(await getWritingTopicById(db, topic.id)).toBeNull();
    expect(await getWritingEntryById(db, entry.id)).toBeNull();
    const calls = await db.execute('SELECT COUNT(*) AS n FROM writing_ai_calls');
    expect(Number(calls.rows[0]?.n)).toBe(0);
  });
});

describe('writing entries (TASK-WJ-003)', () => {
  let db: SqlDriver;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
  });

  afterEach(async () => {
    await db.close();
  });

  test('create applies draft defaults', async () => {
    const entry = await createWritingEntry(db, { prompt_text: 'Describe your day.' });

    expect(entry).toMatchObject({
      status: 'draft',
      prompt_source: 'daily',
      prompt_day: null,
      content: '',
      word_count: 0,
      cefr_estimate: null,
      submitted_at: null,
      reviewed_at: null,
    });
    expect(await getWritingEntryById(db, entry.id)).toEqual(entry);
  });

  test('draft updates touch only content, word count and updated_at while draft', async () => {
    const entry = await createWritingEntry(db, { prompt_text: 'Prompt', content: 'old' });

    const updated = await updateWritingEntryDraft(db, entry.id, {
      content: 'new text',
      word_count: 2,
    });
    expect(updated).toBe(true);

    const stored = await getWritingEntryById(db, entry.id);
    expect(stored).toMatchObject({
      content: 'new text',
      word_count: 2,
      prompt_text: 'Prompt',
      status: 'draft',
      created_at: entry.created_at,
    });

    await markWritingEntrySubmitted(db, entry.id);
    const afterSubmit = await updateWritingEntryDraft(db, entry.id, {
      content: 'should not stick',
      word_count: 3,
    });
    expect(afterSubmit).toBe(false);
    expect((await getWritingEntryById(db, entry.id))?.content).toBe('new text');
  });

  test('submit and status transitions record the lifecycle', async () => {
    const entry = await createWritingEntry(db);

    expect(await markWritingEntrySubmitted(db, entry.id)).toBe(true);
    const submitted = await getWritingEntryById(db, entry.id);
    expect(submitted?.status).toBe('submitted');
    expect(submitted?.submitted_at).not.toBeNull();

    await setWritingEntryStatus(db, entry.id, 'reviewing');
    expect((await getWritingEntryById(db, entry.id))?.status).toBe('reviewing');

    await setWritingEntryStatus(db, entry.id, 'failed', 'Out of credits');
    const failed = await getWritingEntryById(db, entry.id);
    expect(failed).toMatchObject({ status: 'failed', error_message: 'Out of credits' });

    await setWritingEntryStatus(db, entry.id, 'reviewing');
    expect((await getWritingEntryById(db, entry.id))?.error_message).toBeNull();
  });

  test('the CEFR estimate and reviewed timestamp are stored', async () => {
    const entry = await createWritingEntry(db);

    expect(await setWritingEntryCefrEstimate(db, entry.id, 'B2')).toBe(true);
    const stored = await getWritingEntryById(db, entry.id);
    expect(stored?.cefr_estimate).toBe('B2');
    expect(stored?.reviewed_at).not.toBeNull();
  });

  test('listWritingEntries is newest first and paginates', async () => {
    const first = await createWritingEntry(db, { content: 'first' });
    await tick();
    const second = await createWritingEntry(db, { content: 'second' });
    await tick();
    const third = await createWritingEntry(db, { content: 'third' });

    const all = await listWritingEntries(db);
    expect(all.map(entry => entry.id)).toEqual([third.id, second.id, first.id]);

    const page = await listWritingEntries(db, { limit: 1, offset: 1 });
    expect(page.map(entry => entry.id)).toEqual([second.id]);
  });

  test('countWritingEntriesForDay counts non-draft entries for the local day', async () => {
    const today = localDayKey();
    const draft = await createWritingEntry(db, { prompt_day: today });
    const submitted = await createWritingEntry(db, { prompt_day: today });
    await markWritingEntrySubmitted(db, submitted.id);

    expect((await getWritingEntryById(db, draft.id))?.status).toBe('draft');
    expect(await countWritingEntriesForDay(db, today)).toBe(1);

    // An entry from another local day never counts toward today.
    const oldDate = new Date(2000, 0, 1, 12, 0, 0);
    const oldIso = oldDate.toISOString();
    const oldDay = localDayKey(oldDate);
    await db.execute(
      `INSERT INTO writing_entries
         (prompt_text, prompt_source, prompt_day, content, word_count, status, created_at, updated_at)
       VALUES ('old', 'daily', ?, 'old', 1, 'submitted', ?, ?)`,
      [oldDay, oldIso, oldIso],
    );
    expect(await countWritingEntriesForDay(db, today)).toBe(1);
    expect(await countWritingEntriesForDay(db, oldDay)).toBe(1);
  });
});

describe('daily prompts (TASK-WJ-003)', () => {
  let db: SqlDriver;

  beforeEach(async () => {
    db = await openSqlJsDriver();
    await migrateDatabase(db);
  });

  afterEach(async () => {
    await db.close();
  });

  test('a day is cached once and upserts update the prompt', async () => {
    expect(await getDailyPrompt(db, '2026-11-08')).toBeNull();

    const first = await upsertDailyPrompt(db, {
      day_key: '2026-11-08',
      prompt_text: 'Describe your morning.',
    });
    expect(first.prompt_text).toBe('Describe your morning.');

    const second = await upsertDailyPrompt(db, {
      day_key: '2026-11-08',
      prompt_text: 'Describe your evening.',
      topic_id: null,
    });
    expect(second.id).toBe(first.id);
    expect(second.prompt_text).toBe('Describe your evening.');

    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_daily_prompts');
    expect(Number(count.rows[0]?.n)).toBe(1);
  });
});

describe('feedback jobs (TASK-WJ-003)', () => {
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

  test('ensure, progress and partial updates keep recorded progress', async () => {
    expect(await getFeedbackJob(db, entryId)).toBeNull();

    const job = await upsertFeedbackJob(db, { entry_id: entryId });
    expect(job).toMatchObject({
      status: 'queued',
      total_blocks: 0,
      completed_blocks: 0,
      overall_done: false,
      attempts: 0,
    });

    await updateFeedbackJobProgress(db, entryId, {
      status: 'running',
      total_blocks: 3,
      completed_blocks: 1,
    });
    const running = await getFeedbackJob(db, entryId);
    expect(running).toMatchObject({ status: 'running', total_blocks: 3, completed_blocks: 1 });

    // A resume upsert that only changes the status must not reset progress.
    await upsertFeedbackJob(db, { entry_id: entryId, status: 'running' });
    expect(await getFeedbackJob(db, entryId)).toMatchObject({
      total_blocks: 3,
      completed_blocks: 1,
    });

    expect(await updateFeedbackJobProgress(db, 9999, { status: 'failed' })).toBe(false);
  });
});

describe('reviews and AI calls (TASK-WJ-003)', () => {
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

  test('upserting a sentence review replaces the row for the same index', async () => {
    const first = await upsertSentenceReview(db, {
      entry_id: entryId,
      sentence_index: 0,
      original_text: 'I go home.',
      review: sentenceReview(0, 'I went home.'),
    });
    const second = await upsertSentenceReview(db, {
      entry_id: entryId,
      sentence_index: 0,
      original_text: 'I go home.',
      review: sentenceReview(0, 'I went home yesterday.'),
    });

    expect(second.id).toBe(first.id);
    const list = await listSentenceReviews(db, entryId);
    expect(list).toHaveLength(1);
    expect(list[0]?.review_json.corrected).toBe('I went home yesterday.');
  });

  test('sentence reviews are listed in sentence order', async () => {
    await upsertSentenceReview(db, {
      entry_id: entryId,
      sentence_index: 2,
      original_text: 'third',
      review: sentenceReview(2),
    });
    await upsertSentenceReview(db, {
      entry_id: entryId,
      sentence_index: 0,
      original_text: 'first',
      review: sentenceReview(0),
    });

    const list = await listSentenceReviews(db, entryId);
    expect(list.map(row => row.sentence_index)).toEqual([0, 2]);
  });

  test('overall reviews are appended and the latest is returned', async () => {
    expect(await getLatestOverallReview(db, entryId)).toBeNull();

    await insertOverallReview(db, {
      entry_id: entryId,
      review: overallReview('first attempt'),
      raw_text: 'raw 1',
      model: 'model-a',
    });
    await tick();
    const latest = await insertOverallReview(db, {
      entry_id: entryId,
      review: overallReview('second attempt'),
      raw_text: 'raw 2',
      model: 'model-b',
    });

    expect((await getLatestOverallReview(db, entryId))?.id).toBe(latest.id);
    const count = await db.execute('SELECT COUNT(*) AS n FROM writing_overall_reviews');
    expect(Number(count.rows[0]?.n)).toBe(2);
  });

  test('AI calls are recorded and deleting the entry cascades everything', async () => {
    await upsertFeedbackJob(db, { entry_id: entryId });
    await upsertSentenceReview(db, {
      entry_id: entryId,
      sentence_index: 0,
      original_text: 'I go home.',
      review: sentenceReview(0),
    });
    await insertOverallReview(db, { entry_id: entryId, review: overallReview('summary') });
    const call = await insertAiCall(db, {
      entry_id: entryId,
      purpose: 'sentence_block',
      block_index: 0,
      request_summary: 'block 0 of 1',
      raw_response: '{"sentences":[]}',
      model: 'model-a',
      status: 'ok',
    });
    expect(call.entry_id).toBe(entryId);
    expect(call.block_index).toBe(0);

    await deleteWritingEntry(db, entryId);

    expect(await getFeedbackJob(db, entryId)).toBeNull();
    expect(await listSentenceReviews(db, entryId)).toEqual([]);
    expect(await getLatestOverallReview(db, entryId)).toBeNull();
    const calls = await db.execute('SELECT COUNT(*) AS n FROM writing_ai_calls');
    expect(Number(calls.rows[0]?.n)).toBe(0);
  });
});
