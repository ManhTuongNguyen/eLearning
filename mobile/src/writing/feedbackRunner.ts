/**
 * Feedback job runner for the Writing Journal (WRITING_JOURNAL_V1 TASK-WJ-011).
 *
 * Pure orchestration — no React, no screens, no HTTP client construction. The
 * runner marks the entry `reviewing`, reviews every planned block through the
 * injected `complete` seam, persists results as it goes, then runs the overall
 * review and marks the entry `reviewed`. It is only started by the learner's
 * explicit confirmation in the review modal.
 *
 * Resume/idempotency: persisted sentence reviews are skipped, so calling the
 * runner again after a failure continues from the last completed block without
 * duplicating rows. `abort()` stops before the next request, leaving the job
 * resumable. Retryable provider failures are retried with bounded exponential
 * backoff; a run that still fails stores the error, marks the entry/job failed
 * and emits `failed` with `retryable` set.
 */
import type { EnglishLevel } from '../api/profile';
import type { SqlDriver } from '../db/driver';
import { getLearningProfile } from '../db/profileStore';
import type {
  WritingAiCallPurpose,
  WritingOverallReview,
  WritingSentenceReview,
} from '../db/types';
import {
  getWritingTopicById,
  listSentenceReviews,
  setWritingEntryCefrEstimate,
  setWritingEntryStatus,
  updateFeedbackJobProgress,
  upsertFeedbackJob,
} from '../db/writingRepository';
import { type LLMError, OpenRouterResponseError } from '../serverless/errors';
import type { CompletionRequest, CompletionResult, LLMClient } from '../serverless/types';
import { reviewWritingOverall } from '../serverless/writingOverallReview';
import { reviewPlannedBlock } from '../serverless/writingReview';
import { buildSentenceBlocks, planSegments, segmentSentences } from './chunking';
import {
  loadWritingReviewSnapshot,
  persistOverallReview,
  persistSentenceReviews,
  recordWritingAiCall,
  writingErrorMessage,
} from './feedbackStore';
import { isBlockReviewComplete } from './reviewParsing';
import type { SentenceBlock, WritingTopicContext } from './types';

/** Provider requests attempted per step before the run is considered failed. */
export const MAX_REQUEST_ATTEMPTS = 3;
/** First backoff delay; each further attempt doubles it. */
export const DEFAULT_RETRY_DELAY_MS = 250;

/** The `LLMClient.complete` seam, injected so tests never touch the network. */
export type WritingCompleteFn = LLMClient['complete'];

/** Dependencies of one feedback run. */
export interface WritingFeedbackDeps {
  db: SqlDriver;
  complete: WritingCompleteFn;
  /** Clock used by callers/tests; defaults to the real time. */
  now?: () => Date;
  /** Base retry backoff in milliseconds (defaults to 250). */
  retryDelayMs?: number;
  /** Injected sleep so retry tests stay fast and deterministic. */
  sleep?: (ms: number) => Promise<void>;
}

/** Input identifying the entry to review. */
export interface WritingFeedbackInput {
  entryId: number;
  /** Override the stored learning level (normally read from the profile). */
  level?: EnglishLevel;
}

/** Events emitted while a run progresses. */
export type WritingFeedbackEvent =
  | { type: 'progress'; completed: number; total: number }
  | { type: 'block'; blockIndex: number; reviews: readonly WritingSentenceReview[] }
  | { type: 'overall'; review: WritingOverallReview }
  | { type: 'done'; entryId: number }
  | { type: 'failed'; message: string; retryable: boolean };

export type WritingFeedbackListener = (event: WritingFeedbackEvent) => void;

/** Final outcome of a run; failures are reported, not thrown. */
export interface WritingFeedbackResult {
  status: 'done' | 'failed' | 'aborted';
  entryId: number;
  message?: string;
  retryable?: boolean;
}

/** Handle returned by the runner. */
export interface WritingFeedbackHandle {
  /** Stop before the next request; the job stays resumable. */
  abort(): void;
  done: Promise<WritingFeedbackResult>;
}

interface CapturedCall {
  request: CompletionRequest;
  result?: CompletionResult;
  error?: unknown;
}

/** Internal signal used to unwind cleanly after `abort()`. */
class AbortedRun extends Error {
  constructor() {
    super('Writing feedback run aborted');
    this.name = 'AbortedRun';
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRetryable(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'retryable' in error &&
    (error as LLMError).retryable === true
  );
}

function ownIndices(block: SentenceBlock): number[] {
  const indices: number[] = [];
  for (let index = block.ownStartIndex; index <= block.ownEndIndex; index += 1) {
    indices.push(index);
  }
  return indices;
}

function orderedReviews(
  indices: readonly number[],
  byIndex: ReadonlyMap<number, WritingSentenceReview>,
): WritingSentenceReview[] {
  const reviews: WritingSentenceReview[] = [];
  for (const index of indices) {
    const review = byIndex.get(index);
    if (review) {
      reviews.push(review);
    }
  }
  return reviews;
}

function requestSummary(purpose: WritingAiCallPurpose, blockIndex: number | null): string {
  return purpose === 'overall' ? 'overall review' : `sentence block ${blockIndex ?? 0}`;
}

/** Client adapter that records every request/response for the audit trail. */
function recordingClient(captured: CapturedCall[], deps: WritingFeedbackDeps): LLMClient {
  return {
    async complete(request: CompletionRequest): Promise<CompletionResult> {
      try {
        const result = await deps.complete(request);
        captured.push({ request, result });
        return result;
      } catch (error) {
        captured.push({ request, error });
        throw error;
      }
    },
    streamCompletion() {
      throw new Error('The writing feedback runner does not stream completions.');
    },
    async listModels() {
      return [];
    },
  };
}

/**
 * Persist one AI-call row per captured request. A failed contract parse is
 * recorded once more as `status: 'error'` with the offending raw text, so a
 * malformed response survives even when the request itself succeeded.
 */
async function recordCapturedCalls(
  db: SqlDriver,
  entryId: number,
  purpose: WritingAiCallPurpose,
  blockIndex: number | null,
  captured: readonly CapturedCall[],
  failure?: unknown,
): Promise<void> {
  for (const call of captured) {
    await recordWritingAiCall(db, {
      entryId,
      purpose,
      blockIndex,
      requestSummary: requestSummary(purpose, blockIndex),
      rawResponse: call.result?.text ?? '',
      model: call.result?.model ?? '',
      status: call.error === undefined ? 'ok' : 'error',
      errorMessage: call.error === undefined ? null : writingErrorMessage(call.error),
    });
  }

  if (failure instanceof OpenRouterResponseError && captured.length > 0) {
    const lastResult = [...captured].reverse().find(call => call.result)?.result;
    await recordWritingAiCall(db, {
      entryId,
      purpose,
      blockIndex,
      requestSummary: requestSummary(purpose, blockIndex),
      rawResponse: lastResult?.text ?? '',
      model: lastResult?.model ?? '',
      status: 'error',
      errorMessage: writingErrorMessage(failure),
    });
  }
}

async function withTransientRetry<T>(
  operation: () => Promise<T>,
  deps: WritingFeedbackDeps,
  aborted: () => boolean,
): Promise<T> {
  const baseDelay = deps.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const sleep = deps.sleep ?? sleepMs;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (aborted() || !isRetryable(error) || attempt >= MAX_REQUEST_ATTEMPTS) {
        throw error;
      }
      await sleep(baseDelay * 2 ** (attempt - 1));
      if (aborted()) {
        throw new AbortedRun();
      }
    }
  }
}

/**
 * Start a feedback run and return its abort handle. The promise on `done`
 * always resolves: failures arrive as a `failed` event and a `failed` result.
 */
export function runWritingFeedback(
  input: WritingFeedbackInput,
  deps: WritingFeedbackDeps,
  listener: WritingFeedbackListener = () => {},
): WritingFeedbackHandle {
  let aborted = false;
  const done = execute(input, deps, listener, () => aborted);
  return {
    abort() {
      aborted = true;
    },
    done,
  };
}

async function execute(
  input: WritingFeedbackInput,
  deps: WritingFeedbackDeps,
  listener: WritingFeedbackListener,
  aborted: () => boolean,
): Promise<WritingFeedbackResult> {
  const { db } = deps;
  const entryId = input.entryId;

  const snapshot = await loadWritingReviewSnapshot(db, entryId);
  if (!snapshot) {
    const message = `Writing entry ${entryId} was not found.`;
    listener({ type: 'failed', message, retryable: false });
    return { status: 'failed', entryId, message, retryable: false };
  }

  const { entry } = snapshot;
  if (entry.status === 'reviewed' && snapshot.overallReview) {
    listener({ type: 'overall', review: snapshot.overallReview.review_json });
    listener({ type: 'done', entryId });
    return { status: 'done', entryId };
  }

  const level = input.level ?? (await getLearningProfile(db)).level;
  const topicRecord =
    entry.topic_id === null ? null : await getWritingTopicById(db, entry.topic_id);
  const topic: WritingTopicContext | null = topicRecord
    ? {
        title: topicRecord.title,
        description: topicRecord.description,
        // Writing topics are title + situation context. The former extra
        // guidance field remains in the shipped schema for compatibility but
        // is intentionally no longer sent to the model.
        extra_prompt: '',
      }
    : null;

  const sentences = segmentSentences(entry.content);
  const blocks = buildSentenceBlocks(planSegments(sentences.length));
  const totalBlocks = blocks.length;

  await setWritingEntryStatus(db, entryId, 'reviewing');
  const job = await upsertFeedbackJob(db, {
    entry_id: entryId,
    status: 'running',
    total_blocks: totalBlocks,
  });

  const fail = async (error: unknown): Promise<WritingFeedbackResult> => {
    const retryable = isRetryable(error);
    const message = writingErrorMessage(error);
    await setWritingEntryStatus(db, entryId, 'failed', message);
    await updateFeedbackJobProgress(db, entryId, {
      status: 'failed',
      error_message: message,
      attempts: job.attempts + 1,
    });
    listener({ type: 'failed', message, retryable });
    return { status: 'failed', entryId, message, retryable };
  };

  const pause = async (): Promise<WritingFeedbackResult> => {
    await updateFeedbackJobProgress(db, entryId, { status: 'queued' });
    return { status: 'aborted', entryId };
  };

  if (blocks.length === 0) {
    return fail(new Error('The entry has no text to review.'));
  }

  const byIndex = new Map<number, WritingSentenceReview>();
  for (const record of snapshot.sentenceReviews) {
    byIndex.set(record.sentence_index, record.review_json);
  }

  /** Blocks already fully persisted from an earlier run (or this one). */
  const persistedBlockIndexes = new Set<number>();
  for (const block of blocks) {
    const indices = ownIndices(block);
    if (isBlockReviewComplete(orderedReviews(indices, byIndex), indices)) {
      persistedBlockIndexes.add(block.blockIndex);
    }
  }

  let completed = Math.min(totalBlocks, Math.max(job.completed_blocks, persistedBlockIndexes.size));
  await updateFeedbackJobProgress(db, entryId, {
    status: 'running',
    total_blocks: totalBlocks,
    completed_blocks: completed,
  });

  for (const block of blocks) {
    if (aborted()) {
      return pause();
    }

    const indices = ownIndices(block);
    if (isBlockReviewComplete(orderedReviews(indices, byIndex), indices)) {
      listener({ type: 'progress', completed, total: totalBlocks });
      listener({
        type: 'block',
        blockIndex: block.blockIndex,
        reviews: orderedReviews(indices, byIndex),
      });
      continue;
    }

    const captured: CapturedCall[] = [];
    try {
      const run = await withTransientRetry(
        () =>
          reviewPlannedBlock(recordingClient(captured, deps), {
            content: entry.content,
            block,
            level,
            topic,
          }),
        deps,
        aborted,
      );

      await recordCapturedCalls(db, entryId, 'sentence_block', block.blockIndex, captured);
      await persistSentenceReviews(db, {
        entryId,
        content: entry.content,
        reviews: run.reviews,
      });
      for (const review of run.reviews) {
        byIndex.set(review.index, review);
      }

      completed = Math.min(totalBlocks, completed + 1);
      await updateFeedbackJobProgress(db, entryId, {
        status: 'running',
        total_blocks: totalBlocks,
        completed_blocks: completed,
        error_message: null,
      });
      listener({ type: 'progress', completed, total: totalBlocks });
      listener({ type: 'block', blockIndex: block.blockIndex, reviews: run.reviews });
    } catch (error) {
      await recordCapturedCalls(
        db,
        entryId,
        'sentence_block',
        block.blockIndex,
        captured,
        error instanceof AbortedRun ? undefined : error,
      );
      if (error instanceof AbortedRun || aborted()) {
        return pause();
      }
      return fail(error);
    }
  }

  if (aborted()) {
    return pause();
  }

  if (snapshot.overallReview) {
    const review = snapshot.overallReview.review_json;
    await setWritingEntryCefrEstimate(db, entryId, review.estimated_level);
    await setWritingEntryStatus(db, entryId, 'reviewed');
    await updateFeedbackJobProgress(db, entryId, {
      status: 'done',
      overall_done: true,
      total_blocks: totalBlocks,
      completed_blocks: totalBlocks,
      error_message: null,
    });
    listener({ type: 'overall', review });
    listener({ type: 'done', entryId });
    return { status: 'done', entryId };
  }

  const persistedReviews = (await listSentenceReviews(db, entryId)).map(
    record => record.review_json,
  );
  const captured: CapturedCall[] = [];
  try {
    const result = await withTransientRetry(
      () =>
        reviewWritingOverall(recordingClient(captured, deps), {
          content: entry.content,
          level,
          sentenceReviews: persistedReviews,
        }),
      deps,
      aborted,
    );

    await recordCapturedCalls(db, entryId, 'overall', null, captured);
    await persistOverallReview(db, {
      entryId,
      review: result.review,
      rawText: result.rawText,
      model: result.model,
    });
    await updateFeedbackJobProgress(db, entryId, {
      status: 'done',
      overall_done: true,
      total_blocks: totalBlocks,
      completed_blocks: totalBlocks,
      error_message: null,
    });
    listener({ type: 'overall', review: result.review });
    listener({ type: 'done', entryId });
    return { status: 'done', entryId };
  } catch (error) {
    await recordCapturedCalls(
      db,
      entryId,
      'overall',
      null,
      captured,
      error instanceof AbortedRun ? undefined : error,
    );
    if (error instanceof AbortedRun || aborted()) {
      return pause();
    }
    return fail(error);
  }
}
