/**
 * Local repository for the Writing Journal (WRITING_JOURNAL_V1 TASK-WJ-003).
 *
 * Every SQL statement for writing topics, entries, daily prompts, feedback
 * jobs, sentence/overall reviews and the AI-call audit trail lives here, so
 * feature code and screens never write SQL themselves (the same rule
 * `wordRepository.ts` / `sentenceRepository.ts` follow). The repository owns
 * row shape only: prompt generation, review parsing and job orchestration stay
 * in their pure/service modules.
 */
import type { SqlDriver, SqlExecutor, SqlParam, SqlRow } from './driver';
import { nowIso } from './driver';
import type {
  CefrLevel,
  NewWritingEntry,
  NewWritingTopic,
  WritingAiCallPurpose,
  WritingAiCallRecord,
  WritingAiCallStatus,
  WritingDailyPromptRecord,
  WritingEntryRecord,
  WritingEntryStatus,
  WritingFeedbackJobRecord,
  WritingFeedbackJobStatus,
  WritingOverallReview,
  WritingOverallReviewRecord,
  WritingPromptSource,
  WritingSentenceReview,
  WritingSentenceReviewRecord,
  WritingTopicRecord,
} from './types';
import {
  parseWritingOverallReview,
  parseWritingSentenceReview,
  serializeWritingOverallReview,
  serializeWritingSentenceReview,
} from './types';

const TOPIC_COLUMNS =
  'id, title, description, extra_prompt, is_system, source, created_at, updated_at';
const ENTRY_COLUMNS =
  'id, topic_id, prompt_text, prompt_source, prompt_day, content, word_count, status, ' +
  'cefr_estimate, error_message, created_at, updated_at, submitted_at, reviewed_at';
const DAILY_PROMPT_COLUMNS = 'id, day_key, topic_id, prompt_text, created_at';
const JOB_COLUMNS =
  'id, entry_id, status, total_blocks, completed_blocks, overall_done, attempts, ' +
  'error_message, created_at, updated_at';
const SENTENCE_REVIEW_COLUMNS =
  'id, entry_id, sentence_index, original_text, review_json, created_at';
const OVERALL_REVIEW_COLUMNS = 'id, entry_id, review_json, raw_text, model, created_at';
const AI_CALL_COLUMNS =
  'id, entry_id, purpose, block_index, request_summary, raw_response, model, status, ' +
  'error_message, created_at';

function nullableString(value: SqlParam | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableNumber(value: SqlParam | undefined): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function mapTopicRow(row: SqlRow): WritingTopicRecord {
  return {
    id: Number(row.id),
    title: String(row.title ?? ''),
    description: String(row.description ?? ''),
    extra_prompt: String(row.extra_prompt ?? ''),
    is_system: Number(row.is_system ?? 0) === 1,
    source: String(row.source ?? 'learner') === 'ai' ? 'ai' : 'learner',
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mapEntryRow(row: SqlRow): WritingEntryRecord {
  const cefr = nullableString(row.cefr_estimate);
  return {
    id: Number(row.id),
    topic_id: nullableNumber(row.topic_id),
    prompt_text: String(row.prompt_text ?? ''),
    prompt_source: String(row.prompt_source ?? 'daily') as WritingPromptSource,
    prompt_day: nullableString(row.prompt_day),
    content: String(row.content ?? ''),
    word_count: Number(row.word_count ?? 0),
    status: String(row.status ?? 'draft') as WritingEntryStatus,
    cefr_estimate: cefr === null ? null : (cefr as CefrLevel),
    error_message: nullableString(row.error_message),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
    submitted_at: nullableString(row.submitted_at),
    reviewed_at: nullableString(row.reviewed_at),
  };
}

function mapDailyPromptRow(row: SqlRow): WritingDailyPromptRecord {
  return {
    id: Number(row.id),
    day_key: String(row.day_key ?? ''),
    topic_id: nullableNumber(row.topic_id),
    prompt_text: String(row.prompt_text ?? ''),
    created_at: String(row.created_at ?? ''),
  };
}

function mapJobRow(row: SqlRow): WritingFeedbackJobRecord {
  return {
    id: Number(row.id),
    entry_id: Number(row.entry_id),
    status: String(row.status ?? 'queued') as WritingFeedbackJobStatus,
    total_blocks: Number(row.total_blocks ?? 0),
    completed_blocks: Number(row.completed_blocks ?? 0),
    overall_done: Number(row.overall_done ?? 0) === 1,
    attempts: Number(row.attempts ?? 0),
    error_message: nullableString(row.error_message),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mapOverallReviewRow(row: SqlRow): WritingOverallReviewRecord | null {
  const review = parseWritingOverallReview(row.review_json);
  if (!review) {
    return null;
  }
  return {
    id: Number(row.id),
    entry_id: Number(row.entry_id),
    review_json: review,
    raw_text: String(row.raw_text ?? ''),
    model: String(row.model ?? ''),
    created_at: String(row.created_at ?? ''),
  };
}

function mapAiCallRow(row: SqlRow): WritingAiCallRecord {
  return {
    id: Number(row.id),
    entry_id: nullableNumber(row.entry_id),
    purpose: String(row.purpose) as WritingAiCallPurpose,
    block_index: nullableNumber(row.block_index),
    request_summary: String(row.request_summary ?? ''),
    raw_response: String(row.raw_response ?? ''),
    model: String(row.model ?? ''),
    status: String(row.status ?? 'ok') as WritingAiCallStatus,
    error_message: nullableString(row.error_message),
    created_at: String(row.created_at ?? ''),
  };
}

// --- Topics -----------------------------------------------------------------

/** Create a writing topic; title is required, description/extra prompt optional. */
export async function createWritingTopic(
  db: SqlExecutor,
  input: NewWritingTopic,
): Promise<WritingTopicRecord> {
  const title = input.title.trim();
  if (!title) {
    throw new Error('createWritingTopic: a topic needs a title');
  }
  const description = input.description?.trim() ?? '';
  const extraPrompt = input.extra_prompt?.trim() ?? '';
  const source = input.source ?? 'learner';
  const timestamp = nowIso();
  const result = await db.execute(
    `INSERT INTO writing_topics
       (title, description, extra_prompt, is_system, source, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?, ?)`,
    [title, description, extraPrompt, source, timestamp, timestamp],
  );
  const id = result.insertId;
  if (id === null || id === undefined) {
    throw new Error('createWritingTopic: database did not report an inserted row id');
  }
  return {
    id,
    title,
    description,
    extra_prompt: extraPrompt,
    is_system: false,
    source,
    created_at: timestamp,
    updated_at: timestamp,
  };
}

/** List learner topics, newest first (system topics, if any, pinned first). */
export async function listWritingTopics(db: SqlExecutor): Promise<WritingTopicRecord[]> {
  const result = await db.execute(
    `SELECT ${TOPIC_COLUMNS} FROM writing_topics
      ORDER BY is_system DESC, created_at DESC, id DESC`,
  );
  return result.rows.map(mapTopicRow);
}

export async function getWritingTopicById(
  db: SqlExecutor,
  id: number,
): Promise<WritingTopicRecord | null> {
  const result = await db.execute(`SELECT ${TOPIC_COLUMNS} FROM writing_topics WHERE id = ?`, [id]);
  const row = result.rows[0];
  return row ? mapTopicRow(row) : null;
}

/** Update a topic's title/description/extra prompt; a system topic is locked. */
export async function updateWritingTopic(
  db: SqlExecutor,
  id: number,
  patch: { title?: string; description?: string; extra_prompt?: string },
): Promise<WritingTopicRecord | null> {
  if (
    patch.title !== undefined ||
    patch.description !== undefined ||
    patch.extra_prompt !== undefined
  ) {
    const existing = await getWritingTopicById(db, id);
    if (existing?.is_system) {
      throw new Error('updateWritingTopic: a system topic cannot be edited');
    }
  }
  const assignments: string[] = [];
  const params: SqlParam[] = [];
  if (patch.title !== undefined) {
    const title = patch.title.trim();
    if (!title) {
      throw new Error('updateWritingTopic: a topic needs a title');
    }
    assignments.push('title = ?');
    params.push(title);
  }
  if (patch.description !== undefined) {
    assignments.push('description = ?');
    params.push(patch.description.trim());
  }
  if (patch.extra_prompt !== undefined) {
    assignments.push('extra_prompt = ?');
    params.push(patch.extra_prompt.trim());
  }
  if (assignments.length === 0) {
    return getWritingTopicById(db, id);
  }
  assignments.push('updated_at = ?');
  params.push(nowIso(), id);
  await db.execute(`UPDATE writing_topics SET ${assignments.join(', ')} WHERE id = ?`, params);
  return getWritingTopicById(db, id);
}

/**
 * Delete a topic. Its entries survive with `topic_id = NULL` (history is never
 * lost), matching the schema's `ON DELETE SET NULL`.
 */
export async function deleteWritingTopic(db: SqlExecutor, id: number): Promise<void> {
  await db.execute('DELETE FROM writing_topics WHERE id = ?', [id]);
}

/**
 * Delete a topic together with every journal entry written from it. Deleting
 * the entries cascades their feedback jobs, reviews and AI-call rows; unlike
 * {@link deleteWritingTopic} nothing written from the topic survives.
 */
export async function deleteWritingTopicWithEntries(db: SqlExecutor, id: number): Promise<void> {
  await db.execute('DELETE FROM writing_entries WHERE topic_id = ?', [id]);
  await db.execute('DELETE FROM writing_topics WHERE id = ?', [id]);
}

/**
 * The prompt text a topic renders as: `title` alone, or `title: description`
 * when the topic has a description. Kept in sync with the migration backfill.
 */
function topicPromptText(topic: Pick<WritingTopicRecord, 'title' | 'description'>): string {
  return topic.description ? `${topic.title}: ${topic.description}` : topic.title;
}

/**
 * Create the empty draft entry a topic starts as. Topics live in the journal
 * as drafts (TASK-WJ topics-as-drafts): the row shows the topic's title and
 * situation, and opening it goes to the composer.
 */
export async function createTopicDraftEntry(
  db: SqlExecutor,
  topic: Pick<WritingTopicRecord, 'id' | 'title' | 'description'>,
): Promise<WritingEntryRecord> {
  return createWritingEntry(db, {
    topic_id: topic.id,
    prompt_text: topicPromptText(topic),
    prompt_source: 'topic',
    prompt_day: null,
    content: '',
    status: 'draft',
  });
}

/**
 * Re-sync the prompt text of a topic's untouched drafts after the topic was
 * edited. Drafts the learner already wrote into (non-empty content, or no
 * longer drafts) keep the prompt text they started from.
 */
export async function refreshTopicDraftPrompts(db: SqlExecutor, topicId: number): Promise<void> {
  const topic = await getWritingTopicById(db, topicId);
  if (!topic) {
    return;
  }
  await db.execute(
    `UPDATE writing_entries
       SET prompt_text = ?, updated_at = ?
     WHERE topic_id = ? AND prompt_source = 'topic' AND status = 'draft' AND content = ''`,
    [topicPromptText(topic), nowIso(), topicId],
  );
}

// --- Entries ----------------------------------------------------------------

/** Create a journal entry (normally a draft); omitted fields default. */
export async function createWritingEntry(
  db: SqlExecutor,
  input: NewWritingEntry = {},
): Promise<WritingEntryRecord> {
  const timestamp = nowIso();
  const promptText = input.prompt_text?.trim() ?? '';
  const promptSource = input.prompt_source ?? 'daily';
  const promptDay = input.prompt_day ?? null;
  const content = input.content ?? '';
  const wordCount = input.word_count ?? 0;
  const status = input.status ?? 'draft';
  const result = await db.execute(
    `INSERT INTO writing_entries
       (topic_id, prompt_text, prompt_source, prompt_day, content, word_count, status,
        cefr_estimate, error_message, created_at, updated_at, submitted_at, reviewed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, NULL)`,
    [
      input.topic_id ?? null,
      promptText,
      promptSource,
      promptDay,
      content,
      wordCount,
      status,
      timestamp,
      timestamp,
    ],
  );
  const id = result.insertId;
  if (id === null || id === undefined) {
    throw new Error('createWritingEntry: database did not report an inserted row id');
  }
  return {
    id,
    topic_id: input.topic_id ?? null,
    prompt_text: promptText,
    prompt_source: promptSource,
    prompt_day: promptDay,
    content,
    word_count: wordCount,
    status,
    cefr_estimate: null,
    error_message: null,
    created_at: timestamp,
    updated_at: timestamp,
    submitted_at: null,
    reviewed_at: null,
  };
}

export async function getWritingEntryById(
  db: SqlExecutor,
  id: number,
): Promise<WritingEntryRecord | null> {
  const result = await db.execute(`SELECT ${ENTRY_COLUMNS} FROM writing_entries WHERE id = ?`, [
    id,
  ]);
  const row = result.rows[0];
  return row ? mapEntryRow(row) : null;
}

/**
 * List entries newest first with simple pagination. `limit` defaults to 50 and
 * `offset` to 0.
 */
export async function listWritingEntries(
  db: SqlExecutor,
  options: { limit?: number; offset?: number } = {},
): Promise<WritingEntryRecord[]> {
  const limit = Math.max(0, Math.trunc(options.limit ?? 50));
  const offset = Math.max(0, Math.trunc(options.offset ?? 0));
  const result = await db.execute(
    `SELECT ${ENTRY_COLUMNS} FROM writing_entries
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?`,
    [limit, offset],
  );
  return result.rows.map(mapEntryRow);
}

/**
 * Update the draft body only. The write is a no-op unless the entry is still a
 * `draft`, and it touches only `content`, `word_count` and `updated_at`.
 * Returns whether the row was updated.
 */
export async function updateWritingEntryDraft(
  db: SqlExecutor,
  id: number,
  patch: { content: string; word_count: number },
): Promise<boolean> {
  const result = await db.execute(
    `UPDATE writing_entries
        SET content = ?, word_count = ?, updated_at = ?
      WHERE id = ? AND status = 'draft'`,
    [patch.content, Math.max(0, Math.trunc(patch.word_count)), nowIso(), id],
  );
  return result.rowsAffected > 0;
}

/** Mark a draft submitted and stamp `submitted_at`. */
export async function markWritingEntrySubmitted(db: SqlExecutor, id: number): Promise<boolean> {
  const timestamp = nowIso();
  const result = await db.execute(
    `UPDATE writing_entries
        SET status = 'submitted', submitted_at = ?, updated_at = ?
      WHERE id = ?`,
    [timestamp, timestamp, id],
  );
  return result.rowsAffected > 0;
}

/**
 * Set the lifecycle status. `error_message` is stored only for failures and
 * cleared for every other transition.
 */
export async function setWritingEntryStatus(
  db: SqlExecutor,
  id: number,
  status: WritingEntryStatus,
  errorMessage: string | null = null,
): Promise<boolean> {
  const result = await db.execute(
    `UPDATE writing_entries
        SET status = ?, error_message = ?, updated_at = ?
      WHERE id = ?`,
    [status, status === 'failed' ? errorMessage : null, nowIso(), id],
  );
  return result.rowsAffected > 0;
}

/** Store the informational CEFR estimate and stamp `reviewed_at`. */
export async function setWritingEntryCefrEstimate(
  db: SqlExecutor,
  id: number,
  cefr: CefrLevel,
): Promise<boolean> {
  const timestamp = nowIso();
  const result = await db.execute(
    `UPDATE writing_entries
        SET cefr_estimate = ?, reviewed_at = ?, updated_at = ?
      WHERE id = ?`,
    [cefr, timestamp, timestamp, id],
  );
  return result.rowsAffected > 0;
}

/**
 * Count non-draft entries written on one local day (`YYYY-MM-DD`). A daily
 * entry matches its `prompt_day`; any other entry matches the local date of
 * `created_at`. Drafts never count.
 */
export async function countWritingEntriesForDay(db: SqlExecutor, dayKey: string): Promise<number> {
  const result = await db.execute(
    `SELECT COUNT(*) AS total FROM writing_entries
      WHERE status != 'draft'
        AND (prompt_day = ? OR strftime('%Y-%m-%d', created_at, 'localtime') = ?)`,
    [dayKey, dayKey],
  );
  return Number(result.rows[0]?.total ?? 0);
}

// --- Daily prompts ----------------------------------------------------------

export async function getDailyPrompt(
  db: SqlExecutor,
  dayKey: string,
): Promise<WritingDailyPromptRecord | null> {
  const result = await db.execute(
    `SELECT ${DAILY_PROMPT_COLUMNS} FROM writing_daily_prompts WHERE day_key = ?`,
    [dayKey],
  );
  const row = result.rows[0];
  return row ? mapDailyPromptRow(row) : null;
}

/** Insert or replace the cached prompt for one local day. */
export async function upsertDailyPrompt(
  db: SqlExecutor,
  input: { day_key: string; prompt_text: string; topic_id?: number | null },
): Promise<WritingDailyPromptRecord> {
  const timestamp = nowIso();
  await db.execute(
    `INSERT INTO writing_daily_prompts (day_key, topic_id, prompt_text, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(day_key) DO UPDATE SET
       topic_id = excluded.topic_id,
       prompt_text = excluded.prompt_text`,
    [input.day_key, input.topic_id ?? null, input.prompt_text, timestamp],
  );
  const saved = await getDailyPrompt(db, input.day_key);
  if (!saved) {
    throw new Error('upsertDailyPrompt: saved prompt could not be read back');
  }
  return saved;
}

// --- Feedback jobs ----------------------------------------------------------

export async function getFeedbackJob(
  db: SqlExecutor,
  entryId: number,
): Promise<WritingFeedbackJobRecord | null> {
  const result = await db.execute(
    `SELECT ${JOB_COLUMNS} FROM writing_feedback_jobs WHERE entry_id = ?`,
    [entryId],
  );
  const row = result.rows[0];
  return row ? mapJobRow(row) : null;
}

/**
 * Ensure a job row exists for the entry. On an existing row only the supplied
 * fields are updated, so resuming never resets recorded progress.
 */
export async function upsertFeedbackJob(
  db: SqlExecutor,
  input: {
    entry_id: number;
    status?: WritingFeedbackJobStatus;
    total_blocks?: number;
    completed_blocks?: number;
    overall_done?: boolean;
    attempts?: number;
    error_message?: string | null;
  },
): Promise<WritingFeedbackJobRecord> {
  const timestamp = nowIso();
  const fields: Array<{ column: string; value: SqlParam; provided: boolean }> = [
    { column: 'status', value: input.status ?? 'queued', provided: input.status !== undefined },
    {
      column: 'total_blocks',
      value: input.total_blocks ?? 0,
      provided: input.total_blocks !== undefined,
    },
    {
      column: 'completed_blocks',
      value: input.completed_blocks ?? 0,
      provided: input.completed_blocks !== undefined,
    },
    {
      column: 'overall_done',
      value: input.overall_done === true ? 1 : 0,
      provided: input.overall_done !== undefined,
    },
    {
      column: 'attempts',
      value: input.attempts ?? 0,
      provided: input.attempts !== undefined,
    },
    {
      column: 'error_message',
      value: input.error_message ?? null,
      provided: input.error_message !== undefined,
    },
  ];
  const columns = ['entry_id', ...fields.map(field => field.column), 'created_at', 'updated_at'];
  const params: SqlParam[] = [
    input.entry_id,
    ...fields.map(field => field.value),
    timestamp,
    timestamp,
  ];
  const updates = fields
    .filter(field => field.provided)
    .map(field => `${field.column} = excluded.${field.column}`);
  updates.push('updated_at = excluded.updated_at');
  await db.execute(
    `INSERT INTO writing_feedback_jobs (${columns.join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})
     ON CONFLICT(entry_id) DO UPDATE SET ${updates.join(', ')}`,
    params,
  );
  const saved = await getFeedbackJob(db, input.entry_id);
  if (!saved) {
    throw new Error('upsertFeedbackJob: saved job could not be read back');
  }
  return saved;
}

/** Apply a partial progress patch to an existing job. */
export async function updateFeedbackJobProgress(
  db: SqlExecutor,
  entryId: number,
  patch: {
    status?: WritingFeedbackJobStatus;
    total_blocks?: number;
    completed_blocks?: number;
    overall_done?: boolean;
    attempts?: number;
    error_message?: string | null;
  },
): Promise<boolean> {
  const assignments: string[] = [];
  const params: SqlParam[] = [];
  if (patch.status !== undefined) {
    assignments.push('status = ?');
    params.push(patch.status);
  }
  if (patch.total_blocks !== undefined) {
    assignments.push('total_blocks = ?');
    params.push(patch.total_blocks);
  }
  if (patch.completed_blocks !== undefined) {
    assignments.push('completed_blocks = ?');
    params.push(patch.completed_blocks);
  }
  if (patch.overall_done !== undefined) {
    assignments.push('overall_done = ?');
    params.push(patch.overall_done ? 1 : 0);
  }
  if (patch.attempts !== undefined) {
    assignments.push('attempts = ?');
    params.push(patch.attempts);
  }
  if (patch.error_message !== undefined) {
    assignments.push('error_message = ?');
    params.push(patch.error_message);
  }
  if (assignments.length === 0) {
    return false;
  }
  assignments.push('updated_at = ?');
  params.push(nowIso(), entryId);
  const result = await db.execute(
    `UPDATE writing_feedback_jobs SET ${assignments.join(', ')} WHERE entry_id = ?`,
    params,
  );
  return result.rowsAffected > 0;
}

// --- Reviews and AI calls ---------------------------------------------------

/**
 * Insert or replace the merged review for one global sentence index. Re-running
 * persistence for the same entry/index leaves exactly one row.
 */
export async function upsertSentenceReview(
  db: SqlExecutor,
  input: {
    entry_id: number;
    sentence_index: number;
    original_text: string;
    review: WritingSentenceReview;
  },
): Promise<WritingSentenceReviewRecord> {
  await db.execute(
    `INSERT INTO writing_sentence_reviews
       (entry_id, sentence_index, original_text, review_json, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(entry_id, sentence_index) DO UPDATE SET
       original_text = excluded.original_text,
       review_json = excluded.review_json`,
    [
      input.entry_id,
      input.sentence_index,
      input.original_text,
      serializeWritingSentenceReview(input.review),
      nowIso(),
    ],
  );
  const result = await db.execute(
    `SELECT ${SENTENCE_REVIEW_COLUMNS} FROM writing_sentence_reviews
      WHERE entry_id = ? AND sentence_index = ?`,
    [input.entry_id, input.sentence_index],
  );
  const row = result.rows[0];
  const review = row ? parseWritingSentenceReview(row.review_json) : null;
  if (!row || !review) {
    throw new Error('upsertSentenceReview: saved review could not be read back');
  }
  return {
    id: Number(row.id),
    entry_id: Number(row.entry_id),
    sentence_index: Number(row.sentence_index),
    original_text: String(row.original_text ?? ''),
    review_json: review,
    created_at: String(row.created_at ?? ''),
  };
}

/** All persisted sentence reviews for an entry, in sentence order. */
export async function listSentenceReviews(
  db: SqlExecutor,
  entryId: number,
): Promise<WritingSentenceReviewRecord[]> {
  const result = await db.execute(
    `SELECT ${SENTENCE_REVIEW_COLUMNS} FROM writing_sentence_reviews
      WHERE entry_id = ?
      ORDER BY sentence_index ASC`,
    [entryId],
  );
  const records: WritingSentenceReviewRecord[] = [];
  for (const row of result.rows) {
    const review = parseWritingSentenceReview(row.review_json);
    if (!review) {
      continue;
    }
    records.push({
      id: Number(row.id),
      entry_id: Number(row.entry_id),
      sentence_index: Number(row.sentence_index),
      original_text: String(row.original_text ?? ''),
      review_json: review,
      created_at: String(row.created_at ?? ''),
    });
  }
  return records;
}

/** The most recent overall review of an entry, or null before the first one. */
export async function getLatestOverallReview(
  db: SqlExecutor,
  entryId: number,
): Promise<WritingOverallReviewRecord | null> {
  const result = await db.execute(
    `SELECT ${OVERALL_REVIEW_COLUMNS} FROM writing_overall_reviews
      WHERE entry_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [entryId],
  );
  const row = result.rows[0];
  return row ? mapOverallReviewRow(row) : null;
}

/** Append one overall review attempt (never overwrites older attempts). */
export async function insertOverallReview(
  db: SqlExecutor,
  input: {
    entry_id: number;
    review: WritingOverallReview;
    raw_text?: string;
    model?: string;
  },
): Promise<WritingOverallReviewRecord> {
  const timestamp = nowIso();
  const result = await db.execute(
    `INSERT INTO writing_overall_reviews (entry_id, review_json, raw_text, model, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      input.entry_id,
      serializeWritingOverallReview(input.review),
      input.raw_text ?? '',
      input.model ?? '',
      timestamp,
    ],
  );
  const id = result.insertId;
  if (id === null || id === undefined) {
    throw new Error('insertOverallReview: database did not report an inserted row id');
  }
  return {
    id,
    entry_id: input.entry_id,
    review_json: input.review,
    raw_text: input.raw_text ?? '',
    model: input.model ?? '',
    created_at: timestamp,
  };
}

/**
 * Record one AI request/response. `request_summary` must never contain the
 * provider API key; callers pass only a short description of the request.
 */
export async function insertAiCall(
  db: SqlExecutor,
  input: {
    entry_id?: number | null;
    purpose: WritingAiCallPurpose;
    block_index?: number | null;
    request_summary?: string;
    raw_response?: string;
    model?: string;
    status?: WritingAiCallStatus;
    error_message?: string | null;
  },
): Promise<WritingAiCallRecord> {
  const timestamp = nowIso();
  const result = await db.execute(
    `INSERT INTO writing_ai_calls
       (entry_id, purpose, block_index, request_summary, raw_response, model, status,
        error_message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.entry_id ?? null,
      input.purpose,
      input.block_index ?? null,
      input.request_summary ?? '',
      input.raw_response ?? '',
      input.model ?? '',
      input.status ?? 'ok',
      input.error_message ?? null,
      timestamp,
    ],
  );
  const id = result.insertId;
  if (id === null || id === undefined) {
    throw new Error('insertAiCall: database did not report an inserted row id');
  }
  return {
    id,
    entry_id: input.entry_id ?? null,
    purpose: input.purpose,
    block_index: input.block_index ?? null,
    request_summary: input.request_summary ?? '',
    raw_response: input.raw_response ?? '',
    model: input.model ?? '',
    status: input.status ?? 'ok',
    error_message: input.error_message ?? null,
    created_at: timestamp,
  };
}

/** Raw AI-call rows of an entry, newest first (audit/debug helper). */
export async function listAiCalls(
  db: SqlExecutor,
  entryId: number,
): Promise<WritingAiCallRecord[]> {
  const result = await db.execute(
    `SELECT ${AI_CALL_COLUMNS} FROM writing_ai_calls
      WHERE entry_id = ?
      ORDER BY created_at DESC, id DESC`,
    [entryId],
  );
  return result.rows.map(mapAiCallRow);
}

/** Delete an entry; its job, reviews and AI calls cascade away. */
export async function deleteWritingEntry(db: SqlDriver, id: number): Promise<void> {
  await db.execute('DELETE FROM writing_entries WHERE id = ?', [id]);
}
