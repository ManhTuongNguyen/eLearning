/**
 * Writing composer tests (TASK-WJ-014, updated by the topics-flow rework).
 *
 * The screen resolves a prompt (a resumed draft keeps its own prompt; a new
 * entry uses a cached or generated daily prompt), offers a live word counter,
 * auto-saves drafts locally every five seconds and can finish an entry without
 * any AI request. The provider and prompt service are mocked at their module
 * seams; persistence runs against the real in-memory sql.js database.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import { saveLearningProfile } from '../src/db/profileStore';
import {
  createTopicDraftEntry,
  createWritingEntry,
  createWritingTopic,
  getWritingEntryById,
  listWritingEntries,
  upsertDailyPrompt,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingComposeScreenProps } from '../src/navigation/types';
import {
  localDayKey,
  WRITING_AUTOSAVE_INTERVAL_MS,
  WritingComposeScreen,
} from '../src/screens/WritingComposeScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import {
  consumeWritingReviewRequest,
  resetWritingReviewSession,
} from '../src/writing/reviewSession';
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
      // The composer resolves the prompt and reads the profile/entries in
      // parallel; migrate once per driver so the calls cannot race their
      // transactions (the real connection migrates once at startup).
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

jest.mock('../src/serverless/writingPrompt', () => ({
  generateDailyPrompt: jest.fn(),
}));

const database = jest.mocked(require('../src/db/database'));
const settings = jest.mocked(require('../src/serverless/settings'));
const registry = jest.mocked(require('../src/serverless/providerRegistry'));
const writingPrompt = jest.mocked(require('../src/serverless/writingPrompt'));

const CONFIG = {
  provider: 'openrouter' as const,
  apiKey: 'test-key',
  primaryModel: 'test-model',
  fallbackModels: [],
};

const GENERATED = {
  prompt: 'Describe the first meal you cooked for someone else.',
  rawText: '{"prompt":"Describe the first meal you cooked for someone else."}',
  model: 'test-model',
};

const navigate = jest.fn();
const goBack = jest.fn();
let listeners: Record<string, (() => void)[]> = {};

function screenProps(entryId?: number): WritingComposeScreenProps {
  return {
    navigation: {
      navigate,
      goBack,
      popToTop: jest.fn(),
      addListener: (event: string, callback: () => void) => {
        listeners[event] = listeners[event] ?? [];
        listeners[event].push(callback);
        return () => {
          listeners[event] = listeners[event].filter(cb => cb !== callback);
        };
      },
    },
    route: {
      key: 'writing-compose-test',
      name: 'WritingCompose',
      params: entryId === undefined ? undefined : { entryId },
    },
  } as unknown as WritingComposeScreenProps;
}

async function renderComposer(
  entryId?: number,
  mode: 'server' | 'serverless' = 'serverless',
): Promise<Awaited<ReturnType<typeof render>>> {
  await saveApplicationMode(mode);
  return render(
    <ModeProvider>
      <ThemeProvider>
        <WritingComposeScreen {...screenProps(entryId)} />
      </ThemeProvider>
    </ModeProvider>,
  );
}

function flushListener(event: string): Promise<void> {
  return act(async () => {
    (listeners[event] ?? []).forEach(callback => {
      callback();
    });
  });
}

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `word${index}`).join(' ');
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.useRealTimers();
  navigate.mockReset();
  goBack.mockReset();
  listeners = {};
  resetWritingReviewSession();
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await migrateDatabase(db);
  settings.loadServerlessConfig.mockResolvedValue(CONFIG);
  registry.createProviderClient.mockReturnValue({ complete: jest.fn() } as never);
  writingPrompt.generateDailyPrompt.mockResolvedValue(GENERATED);
});

afterEach(() => {
  jest.useRealTimers();
  db?.close?.();
});

describe('WritingComposeScreen — prompt resolution', () => {
  test('generates a daily prompt with the learner level and shows it selectably', async () => {
    await saveLearningProfile(db, 'B1');

    const view = await renderComposer();

    await waitFor(() => {
      expect(view.getByTestId('writing-prompt-text')).toBeTruthy();
    });

    expect(view.getByTestId('writing-prompt-text')).toHaveTextContent(GENERATED.prompt);
    expect(view.getByTestId('writing-prompt-text').props.selectable).toBe(true);
    expect(view.getByText('AI-created once and cached for today.')).toBeTruthy();
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(1);
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ level: 'B1', recentPrompts: [], topic: null }),
    );
    expect(registry.createProviderClient).toHaveBeenCalledWith(CONFIG);
  });

  test('uses the cached daily prompt without an AI request', async () => {
    const dayKey = localDayKey(new Date());
    await upsertDailyPrompt(db, {
      day_key: dayKey,
      prompt_text: 'Describe a walk through your neighbourhood.',
    });

    const view = await renderComposer();

    await waitFor(() => {
      expect(view.getByTestId('writing-prompt-text')).toBeTruthy();
    });

    expect(view.getByTestId('writing-prompt-text')).toHaveTextContent(
      'Describe a walk through your neighbourhood.',
    );
    expect(writingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
    expect(registry.createProviderClient).not.toHaveBeenCalled();
  });

  test('a generation failure shows the error and can be retried', async () => {
    writingPrompt.generateDailyPrompt.mockRejectedValueOnce(new Error('rate limited'));

    const view = await renderComposer();

    await waitFor(() => {
      expect(view.getByTestId('writing-compose-error')).toHaveTextContent(/rate limited/);
    });

    writingPrompt.generateDailyPrompt.mockResolvedValueOnce(GENERATED);
    await fireEvent.press(view.getByTestId('writing-compose-retry'));

    await waitFor(() => {
      expect(view.getByTestId('writing-prompt-text')).toHaveTextContent(GENERATED.prompt);
    });
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(2);
  });

  test('an unconfigured provider explains how to fix it and offers settings', async () => {
    settings.loadServerlessConfig.mockResolvedValue(null);

    const view = await renderComposer();

    await waitFor(() => {
      expect(view.getByTestId('writing-compose-error')).toHaveTextContent(
        /Set up your AI provider in Settings/,
      );
    });
    expect(view.getByTestId('writing-compose-open-settings')).toBeTruthy();
    expect(registry.createProviderClient).not.toHaveBeenCalled();

    await fireEvent.press(view.getByTestId('writing-compose-open-settings'));
    expect(navigate).toHaveBeenCalledWith('AIProviderSettings');
  });

  test('server mode explains the restriction without generating a prompt', async () => {
    const view = await renderComposer(undefined, 'server');

    await waitFor(() => {
      expect(view.getByTestId('writing-compose-mode-notice')).toBeTruthy();
    });
    expect(writingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
  });
});

describe('WritingComposeScreen — word counter and guidance', () => {
  test('updates live and warns outside the 50–200 target without blocking', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    expect(view.getByTestId('writing-word-count')).toHaveTextContent('0 / 50–200 words');
    expect(view.getByTestId('writing-word-guidance')).toHaveTextContent('Target: 50–200 words.');

    await fireEvent.changeText(view.getByTestId('writing-content'), words(10));
    expect(view.getByTestId('writing-word-count')).toHaveTextContent('10 / 50–200 words');
    expect(view.getByTestId('writing-word-guidance')).toHaveTextContent(/A little short/);

    await fireEvent.changeText(view.getByTestId('writing-content'), words(60));
    expect(view.getByTestId('writing-word-count')).toHaveTextContent('60 / 50–200 words');
    expect(view.getByTestId('writing-word-guidance')).toHaveTextContent(
      'Within the 50–200 word target.',
    );
    expect(view.getByTestId('writing-finish')).not.toBeDisabled();
    expect(view.getByTestId('writing-review-ai')).not.toBeDisabled();

    await fireEvent.changeText(view.getByTestId('writing-content'), words(210));
    expect(view.getByTestId('writing-word-count')).toHaveTextContent('210 / 50–200 words');
    expect(view.getByTestId('writing-word-guidance')).toHaveTextContent(/Longer than 200 words/);
    expect(view.getByTestId('writing-finish')).not.toBeDisabled();
  });

  test('empty text cannot be finished or reviewed', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    expect(view.getByTestId('writing-finish')).toBeDisabled();
    expect(view.getByTestId('writing-review-ai')).toBeDisabled();

    // Whitespace still counts as empty for the actions.
    await fireEvent.changeText(view.getByTestId('writing-content'), '   \n  ');
    expect(view.getByTestId('writing-finish')).toBeDisabled();
    expect(view.getByTestId('writing-review-ai')).toBeDisabled();
  });
});

describe('WritingComposeScreen — resumed topic draft and composer input', () => {
  test('a topic draft resumes with its own prompt without an AI request', async () => {
    const topic = await createWritingTopic(db, {
      title: 'A difficult conversation',
      description: 'Talking to a manager about a deadline.',
      extra_prompt: 'Use the past simple.',
    });
    const draft = await createTopicDraftEntry(db, topic);

    const view = await renderComposer(draft.id);

    await waitFor(() => {
      expect(view.getByTestId('writing-prompt-text')).toHaveTextContent(
        'A difficult conversation: Talking to a manager about a deadline.',
      );
    });
    expect(view.getByText('Your situation')).toBeTruthy();
    expect(view.getByText('Your situation will also guide the AI review.')).toBeTruthy();
    // The topic is a local brief: no provider, no prompt request.
    expect(writingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
    expect(registry.createProviderClient).not.toHaveBeenCalled();
  });

  test('the composer input grows within a bounded height and scrolls internally', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    const input = view.getByTestId('writing-content');
    expect(input.props.scrollEnabled).toBe(true);
    expect(input.props.multiline).toBe(true);
    expect(StyleSheet.flatten(input.props.style)).toMatchObject({
      minHeight: 120,
      maxHeight: 240,
    });
  });
});

describe('WritingComposeScreen — draft persistence', () => {
  test('auto-saves locally every five seconds and makes no AI request', async () => {
    jest.useFakeTimers();
    await saveApplicationMode('serverless');

    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(1);
    const generationCalls = writingPrompt.generateDailyPrompt.mock.calls.length;
    const providerCalls = registry.createProviderClient.mock.calls.length;

    await fireEvent.changeText(view.getByTestId('writing-content'), words(60));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(WRITING_AUTOSAVE_INTERVAL_MS);
    });

    await waitFor(async () => {
      expect(await listWritingEntries(db)).toHaveLength(1);
    });

    const [entry] = await listWritingEntries(db);
    expect(entry).toMatchObject({
      content: words(60),
      word_count: 60,
      status: 'draft',
      prompt_text: GENERATED.prompt,
      prompt_source: 'daily',
    });
    expect(view.getByTestId('writing-save-status')).toHaveTextContent('Saved');

    // The cadence is a local write only: no extra prompt or provider calls.
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(generationCalls);
    expect(registry.createProviderClient).toHaveBeenCalledTimes(providerCalls);
  });

  test('does not create a draft until the text differs from what was saved', async () => {
    jest.useFakeTimers();
    await saveApplicationMode('serverless');

    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(WRITING_AUTOSAVE_INTERVAL_MS);
    });

    expect(await listWritingEntries(db)).toEqual([]);
    expect(view.queryByTestId('writing-save-status')).toBeNull();
  });

  test('saves immediately when the screen loses focus', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    await fireEvent.changeText(view.getByTestId('writing-content'), words(20));
    await flushListener('blur');

    await waitFor(async () => {
      expect(await listWritingEntries(db)).toHaveLength(1);
    });
    expect(writingPrompt.generateDailyPrompt).toHaveBeenCalledTimes(1);
  });

  test('Save draft persists the entry without finishing it', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    await fireEvent.changeText(view.getByTestId('writing-content'), words(30));
    await fireEvent.press(view.getByTestId('writing-save-draft'));

    await waitFor(async () => {
      expect(await listWritingEntries(db)).toHaveLength(1);
    });
    const [entry] = await listWritingEntries(db);
    expect(entry.status).toBe('draft');
    expect(entry.word_count).toBe(30);
    expect(goBack).not.toHaveBeenCalled();
  });

  test('resumes a saved draft with its own prompt and content', async () => {
    const draft = await createWritingEntry(db, {
      prompt_text: 'Describe a market you visited.',
      prompt_source: 'daily',
      prompt_day: localDayKey(new Date()),
      content: words(35),
      word_count: 35,
      status: 'draft',
    });

    const view = await renderComposer(draft.id);

    await waitFor(() => {
      expect(view.getByTestId('writing-prompt-text')).toHaveTextContent(
        'Describe a market you visited.',
      );
    });
    expect(view.getByTestId('writing-content').props.value).toBe(words(35));
    expect(view.getByText('Edit draft')).toBeTruthy();
    expect(writingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
  });
});

describe('WritingComposeScreen — finish and review hand-off', () => {
  test('finishing marks the entry submitted without an AI request', async () => {
    const dayKey = localDayKey(new Date());
    await upsertDailyPrompt(db, { day_key: dayKey, prompt_text: 'Describe your morning.' });

    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    await fireEvent.changeText(view.getByTestId('writing-content'), words(60));
    await fireEvent.press(view.getByTestId('writing-finish'));

    await waitFor(() => {
      expect(goBack).toHaveBeenCalledTimes(1);
    });

    const [entry] = await listWritingEntries(db);
    expect(entry).toMatchObject({ status: 'submitted', word_count: 60 });
    expect(await getWritingEntryById(db, entry.id)).toMatchObject({ status: 'submitted' });
    // Cached prompt plus finish: zero AI requests.
    expect(writingPrompt.generateDailyPrompt).not.toHaveBeenCalled();
    expect(registry.createProviderClient).not.toHaveBeenCalled();
  });

  test('Review with AI asks for confirmation, then marks submitted and hands off', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    await fireEvent.changeText(view.getByTestId('writing-content'), words(55));
    await fireEvent.press(view.getByTestId('writing-review-ai'));

    expect(view.getByTestId('writing-review-confirm-modal')).toBeTruthy();
    expect(view.getByTestId('writing-review-confirm-message')).toHaveTextContent(
      /About 2 AI requests/,
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(await listWritingEntries(db)).toEqual([]);

    // Cancelling starts nothing and saves nothing.
    await fireEvent.press(view.getByTestId('writing-review-confirm-cancel'));
    await waitFor(() => {
      expect(view.queryByTestId('writing-review-confirm-modal')).toBeFalsy();
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(await listWritingEntries(db)).toEqual([]);

    // Confirming saves the draft, marks it submitted and navigates.
    await fireEvent.press(view.getByTestId('writing-review-ai'));
    await fireEvent.press(view.getByTestId('writing-review-confirm-confirm'));

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('WritingEntry', { entryId: expect.any(Number) });
    });
    const [[, params]] = navigate.mock.calls;
    const entry = await getWritingEntryById(db, params.entryId);
    expect(entry).toMatchObject({ status: 'submitted', word_count: 55 });
    expect(consumeWritingReviewRequest(params.entryId)).toBe(true);
  });

  test('the confirmation estimate is one request per sentence block plus overall', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    // Ten sentences plan two blocks (5 + 5), plus the single overall request.
    const sentences = Array.from({ length: 10 }, (_, index) => `Sentence number ${index}.`);
    await fireEvent.changeText(view.getByTestId('writing-content'), sentences.join(' '));
    await fireEvent.press(view.getByTestId('writing-review-ai'));

    expect(view.getByTestId('writing-review-confirm-message')).toHaveTextContent(
      /About 3 AI requests/,
    );
  });

  test('shows the request-cost explanation before review', async () => {
    const view = await renderComposer();
    await waitFor(() => {
      expect(view.getByTestId('writing-content')).toBeTruthy();
    });

    expect(view.getByTestId('writing-review-cost')).toHaveTextContent(
      /Review uses several AI requests/,
    );
  });
});
