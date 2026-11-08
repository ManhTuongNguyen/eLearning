/**
 * Writing Journal full regression journey (TASK-WJ-023).
 *
 * Runs the real MainNavigator and real writing screens against sql.js:
 * Home → history → composer → five-second auto-save → Finish (no review AI) →
 * confirmed review → progress/results/comparison → history revisit → topic
 * create/edit/delete → local-data clear. Only provider completion seams are
 * faked; navigation, repositories, runner orchestration and UI are real.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AuthProvider } from '../src/auth/AuthContext';
import * as secureStorage from '../src/auth/secureStorage';
import { clearServerlessLocalData } from '../src/db/clearLocalData';
import type { SqlDriver } from '../src/db/driver';
import {
  getLatestOverallReview,
  getWritingEntryById,
  listSentenceReviews,
  listWritingEntries,
  listWritingTopics,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import { setRuntimeApplicationMode } from '../src/mode/runtime';
import { DEFAULT_APPLICATION_MODE } from '../src/mode/types';
import { MainNavigator } from '../src/navigation/MainNavigator';
import { WRITING_AUTOSAVE_INTERVAL_MS } from '../src/screens/WritingComposeScreen';
import * as providerRegistry from '../src/serverless/providerRegistry';
import * as serverlessSettings from '../src/serverless/settings';
import type { CompletionRequest, CompletionResult } from '../src/serverless/types';
import * as writingPromptService from '../src/serverless/writingPrompt';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { resetWritingReviewSession } from '../src/writing/reviewSession';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

let db: SqlDriver;

jest.mock('../src/auth/secureStorage');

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
  ...jest.requireActual('../src/serverless/settings'),
  loadServerlessConfig: jest.fn(),
}));

jest.mock('../src/serverless/providerRegistry', () => ({
  ...jest.requireActual('../src/serverless/providerRegistry'),
  createProviderClient: jest.fn(),
}));

jest.mock('../src/serverless/writingPrompt', () => ({
  ...jest.requireActual('../src/serverless/writingPrompt'),
  generateDailyPrompt: jest.fn(),
}));

const database = jest.mocked(require('../src/db/database'));
const mockedStorage = jest.mocked(secureStorage);
const mockedSettings = jest.mocked(serverlessSettings);
const mockedRegistry = jest.mocked(providerRegistry);
const mockedWritingPrompt = jest.mocked(writingPromptService);
const asyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage> & {
  __resetAsyncStorageStore: () => void;
};

const CONFIG = {
  provider: 'openrouter' as const,
  apiKey: 'test-key-never-persisted',
  primaryModel: 'vendor/primary',
  fallbackModels: ['vendor/fallback'],
};

const GENERATED_PROMPT = {
  prompt: 'Describe a memorable visit to a local market.',
  rawText: '{"prompt":"Describe a memorable visit to a local market."}',
  model: 'prompt-model',
};

const OVERALL = {
  estimated_level: 'B1',
  level_confidence: 'medium',
  level_rationale: 'The entry connects events in a clear sequence.',
  summary: 'A clear story with concrete details.',
  strengths: ['Logical order'],
  weaknesses: ['A few tense choices'],
  recurring_errors: [],
  grammar_notes: ['Keep past-tense forms consistent.'],
  vocabulary_notes: ['Use precise adjectives.'],
  coherence_notes: ['The sequence is easy to follow.'],
  next_steps: ['Write another six-sentence story.'],
  encouragement: 'Your writing is becoming more detailed.',
  level_plus_paragraph: 'Although the market was crowded, the visit remained memorable.',
  level_plus_explanation: 'This version adds a contrast clause.',
  suggested_prompts: ['Describe an unexpected journey.'],
};

const ENTRY_TEXT = [
  'Yesterday I visited a busy market near my home.',
  'The colourful stalls sold fresh fruit and warm bread.',
  'I spoke with a friendly seller about local recipes.',
  'She showed me spices that I had never tried.',
  'I bought enough ingredients to cook dinner for friends.',
  'The whole visit made an ordinary afternoon feel special.',
].join(' ');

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
      corrected: `Corrected sentence ${index + 1}.`,
      rewrite: `Improved sentence ${index + 1}.`,
      issues: [],
      vocabulary_upgrades: [],
      naturalness: { level: 'natural', note: 'Natural and clear.' },
      coherence: { note: 'Connects to the surrounding sentence.' },
      register: 'neutral',
      rewrite_reason: 'A concise improved version.',
      major_change: false,
    })),
  });
}

const complete = jest.fn(
  async (request: CompletionRequest): Promise<CompletionResult> => ({
    text: isOverallRequest(request)
      ? JSON.stringify(OVERALL)
      : sentencePayload(reviewIndices(request)),
    model: 'review-model',
    finishReason: 'stop',
    requestId: null,
  }),
);

async function renderMainStack(mode: 'server' | 'serverless' = 'serverless') {
  await saveApplicationMode(mode);
  setRuntimeApplicationMode(mode);
  await render(
    <ModeProvider>
      <ThemeProvider>
        <AuthProvider>
          <NavigationContainer>
            <MainNavigator />
          </NavigationContainer>
        </AuthProvider>
      </ThemeProvider>
    </ModeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('home-screen')).toBeOnTheScreen());
}

beforeEach(async () => {
  jest.useRealTimers();
  jest.clearAllMocks();
  asyncStorage.__resetAsyncStorageStore();
  resetWritingReviewSession();
  mockedStorage.loadTokens.mockResolvedValue(null);
  mockedSettings.loadServerlessConfig.mockResolvedValue(CONFIG);
  mockedRegistry.createProviderClient.mockReturnValue({ complete } as never);
  mockedWritingPrompt.generateDailyPrompt.mockResolvedValue(GENERATED_PROMPT);

  db = await openSqlJsDriver();
  database.__setDriver(db);
  // Migrate once before screens make parallel database reads.
  await database.getLocalDatabase();
  database.getLocalDatabase.mockClear();
});

afterEach(async () => {
  jest.useRealTimers();
  resetWritingReviewSession();
  setRuntimeApplicationMode(DEFAULT_APPLICATION_MODE);
  await db?.close?.();
});

describe('Writing Journal final journey', () => {
  test('completes, persists and revisits the full serverless workflow', async () => {
    await renderMainStack();

    // Home → history → composer → generated prompt.
    await fireEvent.press(await screen.findByTestId('home-open-writing'));
    expect(await screen.findByTestId('writing-journal-screen')).toBeOnTheScreen();
    // Enable fake timers before the composer mounts so its auto-save interval
    // is controlled by this test.
    jest.useFakeTimers();
    await fireEvent.press(screen.getByTestId('writing-journal-write-today'));
    expect(await screen.findByTestId('writing-prompt-text')).toHaveTextContent(
      GENERATED_PROMPT.prompt,
    );
    expect(mockedWritingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(1);

    // 50–200 words, then the five-second local auto-save cadence.
    expect(ENTRY_TEXT.trim().split(/\s+/)).toHaveLength(54);
    await fireEvent.changeText(screen.getByTestId('writing-content'), ENTRY_TEXT);
    expect(screen.getByTestId('writing-word-count')).toHaveTextContent('54 / 50–200 words');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(WRITING_AUTOSAVE_INTERVAL_MS);
    });
    const [draft] = await listWritingEntries(db);
    expect(draft).toMatchObject({ status: 'draft', content: ENTRY_TEXT, word_count: 54 });
    jest.useRealTimers();

    // Finish is local only: no review completion request.
    await fireEvent.press(screen.getByTestId('writing-finish'));
    await waitFor(() => expect(screen.getByTestId(`writing-entry-${draft.id}`)).toBeOnTheScreen());
    expect(complete).not.toHaveBeenCalled();
    expect((await getWritingEntryById(db, draft.id))?.status).toBe('submitted');

    // Submitted entry asks before review. Cancel starts nothing.
    await fireEvent.press(screen.getByTestId(`writing-entry-${draft.id}`));
    expect(await screen.findByTestId('writing-entry-review')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('writing-entry-review'));
    expect(screen.getByTestId('writing-entry-review-confirm-message')).toHaveTextContent(
      /About 3 AI requests/,
    );
    expect(complete).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('writing-entry-review-confirm-cancel'));
    expect(complete).not.toHaveBeenCalled();

    // Confirmation starts two sentence blocks plus one overall request.
    await fireEvent.press(screen.getByTestId('writing-entry-review'));
    await fireEvent.press(screen.getByTestId('writing-entry-review-confirm-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('writing-entry-status')).toHaveTextContent('Reviewed');
    });
    expect(complete).toHaveBeenCalledTimes(3);
    expect(mockedRegistry.createProviderClient).toHaveBeenCalledWith(CONFIG);
    expect(screen.getByTestId('writing-entry-review-0')).toBeOnTheScreen();
    expect(screen.getByTestId('writing-entry-overall')).toBeOnTheScreen();
    expect(screen.getByTestId('writing-entry-comparison')).toBeOnTheScreen();

    // Every prompt/review response is persisted (one prompt + three review calls).
    const calls = await db.execute(
      'SELECT purpose, raw_response FROM writing_ai_calls ORDER BY id',
    );
    expect(calls.rows).toHaveLength(4);
    expect(calls.rows.map(row => String(row.purpose))).toEqual([
      'prompt',
      'sentence_block',
      'sentence_block',
      'overall',
    ]);
    expect(calls.rows.every(row => String(row.raw_response).trim() !== '')).toBe(true);
    expect(await listSentenceReviews(db, draft.id)).toHaveLength(6);
    expect((await getLatestOverallReview(db, draft.id))?.review_json.summary).toBe(OVERALL.summary);

    // Revisit from history: complete feedback returns with zero new requests.
    await fireEvent.press(screen.getByTestId('writing-entry-back'));
    await waitFor(() => expect(screen.getByTestId(`writing-entry-${draft.id}`)).toBeOnTheScreen());
    const requestsBeforeRevisit = complete.mock.calls.length;
    await fireEvent.press(screen.getByTestId(`writing-entry-${draft.id}`));
    expect(await screen.findByTestId('writing-entry-overall')).toBeOnTheScreen();
    expect(screen.getByTestId('writing-entry-review-5')).toBeOnTheScreen();
    expect(screen.getByTestId('writing-entry-comparison')).toBeOnTheScreen();
    expect(complete).toHaveBeenCalledTimes(requestsBeforeRevisit);

    // Topics: create, edit and delete through the real pushed screens.
    await fireEvent.press(screen.getByTestId('writing-entry-back'));
    await fireEvent.press(await screen.findByTestId('writing-journal-topics'));
    expect(await screen.findByTestId('writing-topics-screen')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('writing-topics-new'));
    await fireEvent.changeText(screen.getByTestId('writing-topic-title'), 'Work meetings');
    await fireEvent.changeText(
      screen.getByTestId('writing-topic-description'),
      'Difficult conversations at work',
    );
    await fireEvent.changeText(
      screen.getByTestId('writing-topic-extra-prompt'),
      'Practise diplomatic language.',
    );
    await fireEvent.press(screen.getByTestId('writing-topic-save'));
    const [topic] = await listWritingTopics(db);
    await waitFor(() => expect(screen.getByTestId(`writing-topic-${topic.id}`)).toBeOnTheScreen());

    await fireEvent.press(screen.getByTestId(`writing-topic-${topic.id}`));
    await waitFor(() => {
      expect(screen.getByTestId('writing-topic-title').props.value).toBe('Work meetings');
    });
    await fireEvent.changeText(screen.getByTestId('writing-topic-title'), 'Team meetings');
    await fireEvent.press(screen.getByTestId('writing-topic-save'));
    await waitFor(() => expect(screen.getByText('Team meetings')).toBeOnTheScreen());

    await fireEvent.press(screen.getByTestId(`writing-topic-menu-${topic.id}`));
    await fireEvent.press(screen.getByTestId('writing-topic-row-menu-delete'));
    await fireEvent.press(screen.getByTestId('writing-topic-delete-confirm'));
    await waitFor(() => expect(screen.getByTestId('writing-topics-empty')).toBeOnTheScreen());
    expect(await listWritingTopics(db)).toEqual([]);

    // The clear-data operation removes every remaining writing row.
    await clearServerlessLocalData(() => Promise.resolve(db));
    for (const table of [
      'writing_ai_calls',
      'writing_sentence_reviews',
      'writing_overall_reviews',
      'writing_feedback_jobs',
      'writing_entries',
      'writing_daily_prompts',
      'writing_topics',
    ]) {
      const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      expect(Number(result.rows[0]?.n)).toBe(0);
    }
  });

  test('the entire feature stays invisible in server mode without a local database read', async () => {
    await renderMainStack('server');

    expect(screen.queryByTestId('home-open-writing')).toBeNull();
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
    expect(mockedWritingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });
});
