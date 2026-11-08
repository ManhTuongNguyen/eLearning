/**
 * Writing entry review kickoff tests (TASK-WJ-015).
 *
 * The runner is exercised end-to-end with the real in-memory sql.js database
 * and a fake `complete` seam: confirmation, cancellation, request estimates,
 * finish hand-off, failure + resume, unconfigured provider and reviewed
 * entries are all pinned here.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { WritingOverallReview, WritingSentenceReview } from '../src/db/types';
import {
  createWritingEntry,
  getWritingEntryById,
  insertOverallReview,
  listSentenceReviews,
  setWritingEntryStatus,
  upsertFeedbackJob,
  upsertSentenceReview,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingEntryScreenProps } from '../src/navigation/types';
import { WritingEntryScreen } from '../src/screens/WritingEntryScreen';
import { LLMAuthenticationError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult } from '../src/serverless/types';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { requestWritingReview, resetWritingReviewSession } from '../src/writing/reviewSession';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

let db: SqlDriver;

jest.mock('../src/db/database', () => {
  const actualMigrations = jest.requireActual('../src/db/migrations').migrateDatabase;
  const handle: { db: SqlDriver; migrated: boolean } = {
    db: undefined as never,
    migrated: false,
  };
  return {
    getLocalDatabase: jest.fn(async () => {
      if (!handle.migrated) {
        await actualMigrations(handle.db);
        handle.migrated = true;
      }
      return handle.db;
    }),
    resetLocalDatabase: jest.fn(),
    __setDriver: (driver: SqlDriver) => {
      handle.db = driver;
      handle.migrated = false;
    },
  };
});

jest.mock('../src/serverless/settings', () => ({
  loadServerlessConfig: jest.fn(),
}));

jest.mock('../src/serverless/providerRegistry', () => ({
  createProviderClient: jest.fn(),
}));

const database = jest.mocked(require('../src/db/database'));
const settings = jest.mocked(require('../src/serverless/settings'));
const registry = jest.mocked(require('../src/serverless/providerRegistry'));

const CONFIG = {
  provider: 'openrouter' as const,
  apiKey: 'test-key',
  primaryModel: 'test-model',
  fallbackModels: ['fallback-model'],
};

const OVERALL: WritingOverallReview = {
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

function narrate(count: number): string {
  return Array.from({ length: count }, (_, index) => `Sentence number ${index}.`).join(' ');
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

function defaultRespond(request: CompletionRequest): string {
  return isOverallRequest(request)
    ? JSON.stringify(OVERALL)
    : sentencePayload(reviewIndices(request));
}

interface FakeComplete {
  complete: jest.Mock;
  requests: CompletionRequest[];
}

/** Fake provider client whose `complete` is recorded and fully controllable. */
function fakeComplete(
  respond: (request: CompletionRequest, callIndex: number) => string | Promise<string>,
): FakeComplete {
  const requests: CompletionRequest[] = [];
  const complete = jest.fn(async (request: CompletionRequest): Promise<CompletionResult> => {
    const callIndex = requests.length;
    requests.push(request);
    const text = await respond(request, callIndex);
    return { text, model: 'fake-model', finishReason: 'stop', requestId: null };
  });
  return { complete, requests };
}

function storedReview(index: number): WritingSentenceReview {
  return {
    index,
    corrected: `Corrected ${index}.`,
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

const navigate = jest.fn();
const goBack = jest.fn();

function screenProps(entryId: number): WritingEntryScreenProps {
  return {
    navigation: {
      navigate,
      goBack,
      popToTop: jest.fn(),
      addListener: jest.fn(() => () => {}),
    },
    route: { key: 'writing-entry-test', name: 'WritingEntry', params: { entryId } },
  } as unknown as WritingEntryScreenProps;
}

async function renderEntry(entryId: number): Promise<Awaited<ReturnType<typeof render>>> {
  await saveApplicationMode('serverless');
  return render(
    <ModeProvider>
      <ThemeProvider>
        <WritingEntryScreen {...screenProps(entryId)} />
      </ThemeProvider>
    </ModeProvider>,
  );
}

async function seedEntry(
  status: 'draft' | 'submitted' | 'reviewing' | 'reviewed' | 'failed' = 'submitted',
): Promise<number> {
  const entry = await createWritingEntry(db, {
    prompt_text: 'Describe a market you visited.',
    prompt_source: 'daily',
    content: narrate(10),
    word_count: 30,
    status: 'draft',
  });
  if (status !== 'draft') {
    await setWritingEntryStatus(db, entry.id, status);
  }
  return entry.id;
}

beforeEach(async () => {
  jest.clearAllMocks();
  navigate.mockReset();
  goBack.mockReset();
  resetWritingReviewSession();
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await migrateDatabase(db);
  settings.loadServerlessConfig.mockResolvedValue(CONFIG);
});

afterEach(() => {
  resetWritingReviewSession();
  db?.close?.();
});

describe('WritingEntryScreen — review confirmation', () => {
  test('a submitted entry shows the review action and does not auto-start', async () => {
    const { complete, requests } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });
    expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Ready to review');
    expect(view.getByTestId('writing-entry-review-cost')).toHaveTextContent(/About 3 AI requests/);
    expect(complete).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
    expect((await getWritingEntryById(db, entryId))?.status).toBe('submitted');
  });

  test('the modal shows the block estimate and cancelling starts nothing', async () => {
    const { complete } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('writing-entry-review'));

    expect(view.getByTestId('writing-entry-review-confirm-modal')).toBeTruthy();
    expect(view.getByTestId('writing-entry-review-confirm-message')).toHaveTextContent(
      /About 3 AI requests/,
    );
    expect(view.getByTestId('writing-entry-review-confirm-message')).toHaveTextContent(
      /failover chain/,
    );

    await fireEvent.press(view.getByTestId('writing-entry-review-confirm-cancel'));

    await waitFor(() => {
      expect(view.queryByTestId('writing-entry-review-confirm-modal')).toBeFalsy();
    });
    expect(complete).not.toHaveBeenCalled();
    expect((await getWritingEntryById(db, entryId))?.status).toBe('submitted');
  });

  test('confirming runs the job once and transitions submitted → reviewing → reviewed', async () => {
    const { complete, requests } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('writing-entry-review'));
    await fireEvent.press(view.getByTestId('writing-entry-review-confirm-confirm'));

    await waitFor(async () => {
      expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');
    });

    // Two sentence blocks plus one overall request, exactly once.
    expect(complete).toHaveBeenCalledTimes(3);
    expect(requests.filter(isOverallRequest)).toHaveLength(1);
    expect((await getWritingEntryById(db, entryId))?.cefr_estimate).toBe('B1');
    expect(await listSentenceReviews(db, entryId)).toHaveLength(10);

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
    });
    expect(view.getByTestId('writing-entry-overall-summary')).toHaveTextContent(
      'Clear and easy to follow.',
    );
    expect(view.getByTestId('writing-entry-overall-level')).toHaveTextContent('B1');
    expect(view.queryByTestId('writing-entry-review')).toBeNull();

    // The overall review (and its notes) render above the sentence cards.
    const orderedNodes = view.container.queryAll(() => true, { includeSelf: true });
    const overallPosition = orderedNodes.findIndex(
      node => node.props.testID === 'writing-entry-overall',
    );
    const reviewsPosition = orderedNodes.findIndex(
      node => node.props.testID === 'writing-entry-reviews',
    );
    expect(overallPosition).toBeGreaterThan(-1);
    expect(reviewsPosition).toBeGreaterThan(overallPosition);
  });

  test('an unconfigured provider explains the setup and starts no job', async () => {
    settings.loadServerlessConfig.mockResolvedValue(null);
    const { complete } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('writing-entry-review'));
    await fireEvent.press(view.getByTestId('writing-entry-review-confirm-confirm'));

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review-confirm-error')).toHaveTextContent(
        /Set up your AI provider/,
      );
    });
    expect(registry.createProviderClient).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect((await getWritingEntryById(db, entryId))?.status).toBe('submitted');

    await fireEvent.press(view.getByTestId('writing-entry-open-settings'));
    expect(navigate).toHaveBeenCalledWith('AIProviderSettings');
  });
});

describe('WritingEntryScreen — resume and retry', () => {
  test('a composer-confirmed entry starts automatically without asking again', async () => {
    const { complete } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');
    requestWritingReview(entryId);

    const view = await renderEntry(entryId);

    await waitFor(async () => {
      expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');
    });
    expect(complete).toHaveBeenCalledTimes(3);
    expect(view.queryByTestId('writing-entry-review-confirm-modal')).toBeNull();
    expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
  });

  test('a reviewed entry never starts a second job', async () => {
    const { complete } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('draft');
    // A finished review with its overall row.
    await setWritingEntryStatus(db, entryId, 'reviewed');
    await insertOverallReview(db, {
      entry_id: entryId,
      review: OVERALL,
      raw_text: JSON.stringify(OVERALL),
      model: 'fake-model',
    });
    await upsertFeedbackJob(db, { entry_id: entryId, status: 'done', overall_done: true });

    const view = await renderEntry(entryId);

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
    });
    expect(complete).not.toHaveBeenCalled();
  });

  test('a failed run offers Retry and resumes without repeating completed blocks', async () => {
    let secondBlockFails = true;
    const { complete, requests } = fakeComplete(request => {
      if (
        secondBlockFails &&
        !isOverallRequest(request) &&
        reviewIndices(request).some(index => index >= 5)
      ) {
        throw new LLMAuthenticationError('invalid API key');
      }
      return defaultRespond(request);
    });
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });
    await fireEvent.press(view.getByTestId('writing-entry-review'));
    await fireEvent.press(view.getByTestId('writing-entry-review-confirm-confirm'));

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-retry-review')).toBeTruthy();
    });
    expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Review failed');
    expect(view.getByTestId('writing-entry-run-error')).toHaveTextContent(/invalid API key/);
    expect((await getWritingEntryById(db, entryId))?.status).toBe('failed');
    // Block 0 persisted before block 1 failed.
    expect(await listSentenceReviews(db, entryId)).toHaveLength(5);

    secondBlockFails = false;
    const callsBeforeRetry = complete.mock.calls.length;
    await fireEvent.press(view.getByTestId('writing-entry-retry-review'));

    await waitFor(async () => {
      expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');
    });
    // Retry only ran block 1 and the overall request; block 0 was skipped.
    expect(complete.mock.calls.length - callsBeforeRetry).toBe(2);
    const retryRequests = requests.slice(callsBeforeRetry);
    expect(retryRequests.some(request => reviewIndices(request).includes(0))).toBe(false);
    expect(await listSentenceReviews(db, entryId)).toHaveLength(10);
    expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
  });

  test('an entry already reviewing resumes on mount without asking', async () => {
    const { complete } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('reviewing');

    const view = await renderEntry(entryId);

    await waitFor(async () => {
      expect((await getWritingEntryById(db, entryId))?.status).toBe('reviewed');
    });
    expect(complete).toHaveBeenCalledTimes(3);
    expect(view.queryByTestId('writing-entry-review')).toBeNull();
  });
});

describe('WritingEntryScreen — progress states', () => {
  test('shows determinate progress and appends sections as blocks finish', async () => {
    let releaseSecondBlock!: () => void;
    const secondBlockGate = new Promise<void>(resolve => {
      releaseSecondBlock = resolve;
    });
    const { complete } = fakeComplete(async request => {
      if (!isOverallRequest(request) && reviewIndices(request).some(index => index >= 5)) {
        await secondBlockGate;
      }
      return defaultRespond(request);
    });
    registry.createProviderClient.mockReturnValue({ complete } as never);
    const entryId = await seedEntry('submitted');

    const view = await renderEntry(entryId);
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review')).toBeTruthy();
    });
    await fireEvent.press(view.getByTestId('writing-entry-review'));
    await fireEvent.press(view.getByTestId('writing-entry-review-confirm-confirm'));

    // First block done: one of two sections, the overall review still pending.
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-review-0')).toBeTruthy();
    });
    expect(view.getByTestId('writing-entry-comparison')).toBeTruthy();
    expect(view.getByTestId('writing-entry-progress-label')).toHaveTextContent(
      'Reviewing 1 of 2 sections',
    );
    expect(view.getByTestId('writing-entry-progress-bar').props.accessibilityValue).toEqual({
      min: 0,
      max: 2,
      now: 1,
    });
    expect(view.getByTestId('writing-entry-overall-placeholder')).toBeTruthy();
    expect(view.getByTestId('writing-entry-overall-placeholder-text')).toHaveTextContent(
      'The overall review will appear here once every section has been reviewed.',
    );
    // Progress already reports 1 of 2, so the explanatory line is gone.
    expect(view.queryByTestId('writing-entry-progress-guidance')).toBeNull();
    expect(view.queryByTestId('writing-entry-overall')).toBeNull();
    expect(view.queryByTestId('writing-entry-review-5')).toBeNull();

    await act(async () => {
      releaseSecondBlock();
    });

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
    });
    expect(view.getByTestId('writing-entry-review-5')).toBeTruthy();
    expect(view.getByTestId('writing-entry-overall')).toBeTruthy();
    expect(view.queryByTestId('writing-entry-overall-placeholder')).toBeNull();
  });

  test('a failed entry resumes on mount from its persisted sections', async () => {
    const entry = await createWritingEntry(db, {
      prompt_text: 'Describe a market you visited.',
      content: narrate(10),
      word_count: 30,
      status: 'draft',
    });
    for (let index = 0; index < 5; index += 1) {
      await upsertSentenceReview(db, {
        entry_id: entry.id,
        sentence_index: index,
        original_text: `Sentence number ${index}.`,
        review: storedReview(index),
      });
    }
    await setWritingEntryStatus(db, entry.id, 'failed', 'invalid API key');

    const { complete, requests } = fakeComplete(defaultRespond);
    registry.createProviderClient.mockReturnValue({ complete } as never);

    const view = await renderEntry(entry.id);

    await waitFor(async () => {
      expect((await getWritingEntryById(db, entry.id))?.status).toBe('reviewed');
    });
    // Only the unpersisted block and the overall request ran.
    expect(complete).toHaveBeenCalledTimes(2);
    expect(requests.some(request => reviewIndices(request).includes(0))).toBe(false);
    expect(view.queryByTestId('writing-entry-review-confirm-modal')).toBeNull();
    expect(view.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
  });
});

describe('WritingEntryScreen — mode gating', () => {
  test('server mode explains the restriction without reading the database', async () => {
    await saveApplicationMode('server');

    const view = await render(
      <ModeProvider>
        <ThemeProvider>
          <WritingEntryScreen {...screenProps(1)} />
        </ThemeProvider>
      </ModeProvider>,
    );

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-mode-notice')).toBeTruthy();
    });
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
  });

  test('a missing entry shows a reloadable error', async () => {
    const view = await renderEntry(9999);

    await waitFor(() => {
      expect(view.getByTestId('writing-entry-error')).toHaveTextContent(
        /This entry no longer exists/,
      );
    });

    await act(async () => {
      await fireEvent.press(view.getByTestId('writing-entry-reload'));
    });
    await waitFor(() => {
      expect(view.getByTestId('writing-entry-error')).toBeTruthy();
    });
    expect(database.getLocalDatabase).toHaveBeenCalledTimes(2);
  });
});
