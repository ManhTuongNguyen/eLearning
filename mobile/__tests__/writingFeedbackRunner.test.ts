/**
 * Feedback job runner tests (TASK-WJ-011).
 *
 * Uses the real in-memory sql.js driver and a fake `complete` seam: these pin
 * the full run/event order, bounded transient retries, failure persistence,
 * idempotent resume, abort/resume and the already-reviewed shortcut.
 */
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import {
  createWritingEntry,
  getFeedbackJob,
  getWritingEntryById,
} from '../src/db/writingRepository';
import { LLMAuthenticationError, LLMRequestError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult } from '../src/serverless/types';
import {
  MAX_REQUEST_ATTEMPTS,
  runWritingFeedback,
  type WritingCompleteFn,
  type WritingFeedbackEvent,
  type WritingFeedbackHandle,
  type WritingFeedbackResult,
} from '../src/writing/feedbackRunner';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

function narrate(count: number): string {
  return Array.from({ length: count }, (_, index) => `S${index}.`).join(' ');
}

function userText(request: CompletionRequest): string {
  return request.messages.find(message => message.role === 'user')?.content ?? '';
}

function isOverallRequest(request: CompletionRequest): boolean {
  return userText(request).includes('Per-sentence findings:');
}

function reviewIndices(request: CompletionRequest): number[] {
  const indices: number[] = [];
  for (const match of userText(request).matchAll(/\[REVIEW\] #(\d+):/g)) {
    indices.push(Number(match[1]));
  }
  return indices;
}

function sentencePayload(indices: readonly number[]): string {
  return JSON.stringify({
    sentences: indices.map(index => ({
      index,
      corrected: `Corrected ${index}.`,
      rewrite: `Rewritten ${index}.`,
      issues: [],
    })),
  });
}

const OVERALL = {
  estimated_level: 'B1',
  level_confidence: 'medium',
  level_rationale: 'Connected sentences.',
  summary: 'Clear and easy to follow.',
  strengths: ['Clear structure'],
  weaknesses: [],
  recurring_errors: [],
  grammar_notes: [],
  vocabulary_notes: [],
  coherence_notes: [],
  next_steps: ['Keep writing.'],
  encouragement: 'Good progress.',
  level_plus_paragraph: 'A reach paragraph.',
  level_plus_explanation: 'One small step up.',
  suggested_prompts: ['Describe a journey.'],
};

type Responder = (request: CompletionRequest, callIndex: number) => string;

function defaultRespond(request: CompletionRequest): string {
  return isOverallRequest(request)
    ? JSON.stringify(OVERALL)
    : sentencePayload(reviewIndices(request));
}

function fakeComplete(respond: Responder = defaultRespond): {
  complete: WritingCompleteFn;
  requests: CompletionRequest[];
} {
  const requests: CompletionRequest[] = [];
  const complete: WritingCompleteFn = async (request: CompletionRequest) => {
    const callIndex = requests.length;
    requests.push(request);
    const text = respond(request, callIndex);
    const result: CompletionResult = {
      text,
      model: 'fake-model',
      finishReason: 'stop',
      requestId: null,
    };
    return result;
  };
  return { complete, requests };
}

async function setup(content: string): Promise<{ db: SqlDriver; entryId: number }> {
  const db = await openSqlJsDriver();
  await migrateDatabase(db);
  const entry = await createWritingEntry(db, { content, status: 'submitted' });
  return { db, entryId: entry.id };
}

async function countRows(db: SqlDriver, table: string): Promise<number> {
  const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(result.rows[0]?.n ?? 0);
}

async function run(
  db: SqlDriver,
  entryId: number,
  complete: WritingCompleteFn,
  onEvent?: (event: WritingFeedbackEvent) => void,
): Promise<{ result: WritingFeedbackResult; events: WritingFeedbackEvent[] }> {
  const events: WritingFeedbackEvent[] = [];
  const handle = runWritingFeedback(
    { entryId, level: 'B1' },
    { db, complete, sleep: async () => {} },
    event => {
      events.push(event);
      onEvent?.(event);
    },
  );
  const result = await handle.done;
  return { result, events };
}

describe('full feedback run (TASK-WJ-011)', () => {
  test('emits progress per block, then overall and done, and persists everything', async () => {
    const { db, entryId } = await setup(narrate(8));
    const { complete, requests } = fakeComplete();

    const { result, events } = await run(db, entryId, complete);

    expect(result).toEqual({ status: 'done', entryId });
    expect(events.map(event => event.type)).toEqual([
      'progress',
      'block',
      'progress',
      'block',
      'overall',
      'done',
    ]);
    expect(events.filter(event => event.type === 'progress').map(event => event.completed)).toEqual(
      [1, 2],
    );
    expect(events.filter(event => event.type === 'block')).toHaveLength(2);
    expect(events.find(event => event.type === 'overall')).toMatchObject({
      review: { estimated_level: 'B1', summary: 'Clear and easy to follow.' },
    });

    // Two sentence blocks plus the single overall request.
    expect(requests).toHaveLength(3);
    expect(requests.filter(isOverallRequest)).toHaveLength(1);

    const entry = await getWritingEntryById(db, entryId);
    expect(entry).toMatchObject({ status: 'reviewed', cefr_estimate: 'B1' });
    expect(entry?.reviewed_at).not.toBeNull();

    const job = await getFeedbackJob(db, entryId);
    expect(job).toMatchObject({
      status: 'done',
      total_blocks: 2,
      completed_blocks: 2,
      overall_done: true,
    });

    expect(await countRows(db, 'writing_sentence_reviews')).toBe(8);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(1);
    expect(await countRows(db, 'writing_ai_calls')).toBe(3);

    const calls = await db.execute('SELECT purpose, status FROM writing_ai_calls ORDER BY id');
    expect(calls.rows.map(row => row.purpose)).toEqual([
      'sentence_block',
      'sentence_block',
      'overall',
    ]);
    expect(calls.rows.every(row => row.status === 'ok')).toBe(true);

    await db.close();
  });

  test('a second run on a reviewed entry makes no request and duplicates nothing', async () => {
    const { db, entryId } = await setup(narrate(4));
    const first = fakeComplete();
    await run(db, entryId, first.complete);

    const second = fakeComplete();
    const { result, events } = await run(db, entryId, second.complete);

    expect(result.status).toBe('done');
    expect(second.requests).toHaveLength(0);
    expect(events.map(event => event.type)).toEqual(['overall', 'done']);
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(4);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(1);

    await db.close();
  });
});

describe('failures and retries (TASK-WJ-011)', () => {
  test('a retryable block failure is retried up to the bound, then fails the run', async () => {
    const { db, entryId } = await setup(narrate(4));
    const { complete, requests } = fakeComplete(() => {
      throw new LLMRequestError('network down');
    });

    const { result, events } = await run(db, entryId, complete);

    expect(requests).toHaveLength(MAX_REQUEST_ATTEMPTS);
    expect(result).toMatchObject({
      status: 'failed',
      retryable: true,
      message: 'network down',
    });
    expect(events).toEqual([{ type: 'failed', message: 'network down', retryable: true }]);

    const entry = await getWritingEntryById(db, entryId);
    expect(entry).toMatchObject({ status: 'failed', error_message: 'network down' });

    const job = await getFeedbackJob(db, entryId);
    expect(job).toMatchObject({ status: 'failed', error_message: 'network down', attempts: 1 });

    // Every failed attempt is still audited.
    const calls = await db.execute('SELECT status, error_message FROM writing_ai_calls');
    expect(calls.rows).toHaveLength(MAX_REQUEST_ATTEMPTS);
    expect(calls.rows.every(row => row.status === 'error')).toBe(true);
    expect(calls.rows.every(row => row.error_message === 'network down')).toBe(true);

    await db.close();
  });

  test('a non-retryable failure is not retried in a loop', async () => {
    const { db, entryId } = await setup(narrate(4));
    const { complete, requests } = fakeComplete(() => {
      throw new LLMAuthenticationError('invalid API key');
    });

    const { result } = await run(db, entryId, complete);

    expect(requests).toHaveLength(1);
    expect(result).toMatchObject({ status: 'failed', retryable: false });
    expect((await getWritingEntryById(db, entryId))?.status).toBe('failed');

    await db.close();
  });

  test('a failed run resumes without repeating completed blocks or reviews', async () => {
    const { db, entryId } = await setup(narrate(8));
    let firstRun = true;
    const first = fakeComplete(request => {
      if (!isOverallRequest(request) && reviewIndices(request).includes(4) && firstRun) {
        throw new LLMRequestError('temporary outage');
      }
      return defaultRespond(request);
    });

    const failed = await run(db, entryId, first.complete);
    expect(failed.result.status).toBe('failed');
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(4);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(0);
    firstRun = false;

    const second = fakeComplete();
    const resumed = await run(db, entryId, second.complete);

    expect(resumed.result.status).toBe('done');
    // Block 0 is skipped; only the second block and the overall request run.
    expect(second.requests).toHaveLength(2);
    const blockRequests = second.requests.filter(request => !isOverallRequest(request));
    expect(blockRequests).toHaveLength(1);
    expect(reviewIndices(blockRequests[0] as CompletionRequest)).toEqual([4, 5, 6, 7]);

    expect(await countRows(db, 'writing_sentence_reviews')).toBe(8);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(1);
    expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');
    expect((await getFeedbackJob(db, entryId))?.status).toBe('done');

    await db.close();
  });

  test('an overall failure leaves the sentence results and resumes at the overall step', async () => {
    const { db, entryId } = await setup(narrate(4));
    const first = fakeComplete(request => {
      if (isOverallRequest(request)) {
        throw new LLMAuthenticationError('credit limit reached');
      }
      return defaultRespond(request);
    });

    const failed = await run(db, entryId, first.complete);
    expect(failed.result).toMatchObject({ status: 'failed', retryable: false });
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(4);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(0);

    const second = fakeComplete();
    const resumed = await run(db, entryId, second.complete);

    expect(resumed.result.status).toBe('done');
    expect(second.requests).toHaveLength(1);
    expect(isOverallRequest(second.requests[0] as CompletionRequest)).toBe(true);
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(4);
    expect(await countRows(db, 'writing_overall_reviews')).toBe(1);

    await db.close();
  });

  test('an empty entry fails without any request', async () => {
    const { db, entryId } = await setup('   ');
    const { complete, requests } = fakeComplete();

    const { result } = await run(db, entryId, complete);

    expect(requests).toHaveLength(0);
    expect(result).toMatchObject({ status: 'failed', retryable: false });
    expect((await getWritingEntryById(db, entryId))?.status).toBe('failed');

    await db.close();
  });
});

describe('abort and resume (TASK-WJ-011)', () => {
  test('abort stops before the next request and leaves the job resumable', async () => {
    const { db, entryId } = await setup(narrate(12));
    const first = fakeComplete();
    const events: WritingFeedbackEvent[] = [];
    let handle: WritingFeedbackHandle | undefined;
    let requested = false;

    handle = runWritingFeedback(
      { entryId, level: 'B1' },
      { db, complete: first.complete, sleep: async () => {} },
      event => {
        events.push(event);
        if (!requested && event.type === 'progress') {
          requested = true;
          handle?.abort();
        }
      },
    );
    const result = await handle.done;

    expect(result).toMatchObject({ status: 'aborted' });
    expect(first.requests).toHaveLength(1);
    expect(events.some(event => event.type === 'done')).toBe(false);

    const entry = await getWritingEntryById(db, entryId);
    expect(entry?.status).toBe('reviewing');
    const job = await getFeedbackJob(db, entryId);
    expect(job).toMatchObject({ status: 'queued', completed_blocks: 1 });
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(4);

    const second = fakeComplete();
    const resumed = await run(db, entryId, second.complete);

    expect(resumed.result.status).toBe('done');
    expect(second.requests).toHaveLength(3); // blocks 1–2 + overall
    expect(await countRows(db, 'writing_sentence_reviews')).toBe(12);
    expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');

    const duplicates = await db.execute(
      `SELECT sentence_index, COUNT(*) AS n
         FROM writing_sentence_reviews
        GROUP BY sentence_index
       HAVING n > 1`,
    );
    expect(duplicates.rows).toHaveLength(0);

    await db.close();
  });
});
