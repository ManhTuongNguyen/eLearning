/**
 * Feedback persistence and merge for the Writing Journal (WRITING_JOURNAL_V1
 * TASK-WJ-010).
 *
 * The feedback runner never writes SQL itself: it calls these helpers to read
 * the entry snapshot, merge block results into one review per global sentence
 * index, append the overall review and record every AI request/response. All
 * writes are idempotent so a resumed job can safely repeat a step.
 *
 * Secret safety: AI-call rows accept no API-key argument. As a second line of
 * defence, any secret-shaped token in a summary, raw response or error message
 * is redacted before it can reach the database.
 */

import type { SqlExecutor } from '../db/driver';
import type {
  WritingAiCallPurpose,
  WritingAiCallRecord,
  WritingAiCallStatus,
  WritingEntryRecord,
  WritingOverallReview,
  WritingOverallReviewRecord,
  WritingSentenceReview,
  WritingSentenceReviewRecord,
} from '../db/types';
import {
  getLatestOverallReview,
  getWritingEntryById,
  insertAiCall,
  insertOverallReview,
  listSentenceReviews,
  setWritingEntryCefrEstimate,
  setWritingEntryStatus,
  upsertSentenceReview,
} from '../db/writingRepository';
import { mergeBlockReviews, segmentSentences } from './chunking';

/** API-key shapes that must never be persisted or logged. */
const SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi,
];

/** Replace secret-shaped tokens with `[redacted]`. */
export function redactSecrets(text: string): string {
  return SECRET_PATTERNS.reduce((current, pattern) => current.replace(pattern, '[redacted]'), text);
}

/** Human-readable message from an unknown thrown value. */
export function writingErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/** The state a runner needs before (re)starting review work. */
export interface WritingReviewSnapshot {
  entry: WritingEntryRecord;
  /** Persisted per-sentence reviews, ordered by index. */
  sentenceReviews: WritingSentenceReviewRecord[];
  /** The most recent overall review, or null before the first one. */
  overallReview: WritingOverallReviewRecord | null;
}

/** Read the entry, its persisted sentence reviews and its latest overall review. */
export async function loadWritingReviewSnapshot(
  db: SqlExecutor,
  entryId: number,
): Promise<WritingReviewSnapshot | null> {
  const entry = await getWritingEntryById(db, entryId);
  if (!entry) {
    return null;
  }
  const sentenceReviews = await listSentenceReviews(db, entryId);
  const overallReview = await getLatestOverallReview(db, entryId);
  return { entry, sentenceReviews, overallReview };
}

/**
 * Upsert merged per-sentence reviews for one entry. Duplicate indices are
 * folded first (first non-empty wins), each `original_text` is re-derived from
 * the learner's immutable content, and re-running the same input leaves
 * exactly one row per index.
 */
export async function persistSentenceReviews(
  db: SqlExecutor,
  input: {
    entryId: number;
    /** The learner's immutable entry text. */
    content: string;
    reviews: readonly WritingSentenceReview[];
  },
): Promise<WritingSentenceReviewRecord[]> {
  const sentences = segmentSentences(input.content);
  const saved: WritingSentenceReviewRecord[] = [];
  for (const review of mergeBlockReviews(input.reviews)) {
    const originalText = sentences[review.index]?.text ?? '';
    saved.push(
      await upsertSentenceReview(db, {
        entry_id: input.entryId,
        sentence_index: review.index,
        original_text: originalText,
        review,
      }),
    );
  }
  return saved;
}

/**
 * Append the overall review (older attempts are kept), store the informational
 * CEFR estimate on the entry and mark it `reviewed`. Re-running appends a new
 * attempt instead of overwriting history.
 */
export async function persistOverallReview(
  db: SqlExecutor,
  input: {
    entryId: number;
    review: WritingOverallReview;
    rawText?: string;
    model?: string;
  },
): Promise<WritingOverallReviewRecord> {
  const record = await insertOverallReview(db, {
    entry_id: input.entryId,
    review: input.review,
    raw_text: input.rawText ?? '',
    model: input.model ?? '',
  });
  await setWritingEntryCefrEstimate(db, input.entryId, input.review.estimated_level);
  await setWritingEntryStatus(db, input.entryId, 'reviewed');
  return record;
}

/** One AI-call audit row; the API key is never part of this shape. */
export interface WritingAiCallInput {
  entryId?: number | null;
  purpose: WritingAiCallPurpose;
  blockIndex?: number | null;
  requestSummary?: string;
  rawResponse?: string;
  model?: string;
  status?: WritingAiCallStatus;
  errorMessage?: string | null;
}

/**
 * Record one AI request/response. Raw text is preserved even for failed calls
 * (status `error`), and secret-shaped tokens are redacted first.
 */
export async function recordWritingAiCall(
  db: SqlExecutor,
  input: WritingAiCallInput,
): Promise<WritingAiCallRecord> {
  return insertAiCall(db, {
    entry_id: input.entryId ?? null,
    purpose: input.purpose,
    block_index: input.blockIndex ?? null,
    request_summary: redactSecrets(input.requestSummary ?? ''),
    raw_response: redactSecrets(input.rawResponse ?? ''),
    model: input.model ?? '',
    status: input.status ?? 'ok',
    error_message: input.errorMessage == null ? null : redactSecrets(input.errorMessage),
  });
}
