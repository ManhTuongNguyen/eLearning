/**
 * Writing journal screen tests (TASK-WJ-012, updated by the topics-flow rework).
 *
 * The screen is serverless-only: server mode shows a notice without reading the
 * local database, while serverless mode renders the paginated entry list.
 * Topics live in the list as their empty draft entries and render through the
 * same row as every other entry: a topic draft shows the topic's title and
 * situation (plus the "AI generated" badge on AI topics), tapping it opens the
 * composer on the draft, and its ⋮ menu edits learner topics or deletes any
 * topic together with every entry written from it after confirmation. The
 * database is the real in-memory sql.js driver; rows are asserted against real
 * persistence.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { SqlDriver } from '../src/db/driver';
import {
  createTopicDraftEntry,
  createWritingEntry,
  createWritingTopic,
  getWritingEntryById,
  getWritingTopicById,
  listWritingTopics,
  setWritingEntryCefrEstimate,
  setWritingEntryStatus,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingJournalScreenProps } from '../src/navigation/types';
import { WritingJournalScreen } from '../src/screens/WritingJournalScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { recordWritingAiCall } from '../src/writing/feedbackStore';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

/** A sql.js database wired through the mocked getLocalDatabase. */
let db: SqlDriver;

jest.mock('../src/db/database', () => {
  const actualMigrations = jest.requireActual('../src/db/migrations').migrateDatabase;
  const handle: { db: SqlDriver } = { db: undefined as never };
  return {
    getLocalDatabase: jest.fn(async () => {
      await actualMigrations(handle.db);
      return handle.db;
    }),
    resetLocalDatabase: jest.fn(),
    __setDriver: (driver: SqlDriver) => {
      handle.db = driver;
    },
  };
});

jest.mock('../src/serverless/settings', () => ({
  loadServerlessConfig: jest.fn(),
}));

jest.mock('../src/serverless/providerRegistry', () => ({
  createProviderClient: jest.fn(),
}));

jest.mock('../src/serverless/writingTopic', () => ({
  generateWritingTopic: jest.fn(),
}));

const database = jest.mocked(require('../src/db/database'));
const settings = jest.mocked(require('../src/serverless/settings'));
const registry = jest.mocked(require('../src/serverless/providerRegistry'));
const writingTopic = jest.mocked(require('../src/serverless/writingTopic'));

const CONFIG = {
  provider: 'openrouter' as const,
  apiKey: 'test-key',
  primaryModel: 'test-model',
  fallbackModels: [],
};

const GENERATED_TOPIC = {
  title: 'A rainy evening walk',
  rawText: '{"title":"A rainy evening walk"}',
  model: 'topic-model',
};

const navigate = jest.fn();
let listeners: Record<string, (() => void)[]> = {};

function flushFocus(): Promise<void> {
  return act(async () => {
    (listeners.focus ?? []).forEach(callback => {
      callback();
    });
  });
}

function screenProps(): WritingJournalScreenProps {
  return {
    navigation: {
      navigate,
      goBack: jest.fn(),
      popToTop: jest.fn(),
      addListener: (event: string, callback: () => void) => {
        listeners[event] = listeners[event] ?? [];
        listeners[event].push(callback);
        return () => {
          listeners[event] = listeners[event].filter(cb => cb !== callback);
        };
      },
    },
    route: { key: 'writing-journal-test', name: 'WritingJournal' },
  } as unknown as WritingJournalScreenProps;
}

async function renderInMode(mode: 'server' | 'serverless' = 'serverless') {
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await saveApplicationMode(mode);
  const view = await render(
    <ModeProvider>
      <ThemeProvider>
        <WritingJournalScreen {...screenProps()} />
      </ThemeProvider>
    </ModeProvider>,
  );
  if (mode === 'serverless') {
    await waitFor(() => {
      expect(view.queryByTestId('writing-journal-loading')).toBeFalsy();
    });
  }
  return { view, db };
}

function rowTestIds(view: Awaited<ReturnType<typeof render>>): string[] {
  return view.getAllByTestId(/^writing-entry-\d+$/).map(node => String(node.props.testID));
}

beforeEach(() => {
  jest.clearAllMocks();
  navigate.mockReset();
  listeners = {};
  settings.loadServerlessConfig.mockResolvedValue(CONFIG);
  registry.createProviderClient.mockReturnValue({ complete: jest.fn() } as never);
  writingTopic.generateWritingTopic.mockResolvedValue(GENERATED_TOPIC);
});

afterEach(() => {
  db?.close?.();
});

describe('WritingJournalScreen — mode gating and states', () => {
  test('server mode shows the notice and reads no database', async () => {
    const { view } = await renderInMode('server');

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-mode-notice')).toBeTruthy();
    });
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
  });

  test('an empty journal shows the empty state with the primary action', async () => {
    const { view } = await renderInMode();

    expect(view.getByTestId('writing-journal-empty')).toBeTruthy();
    expect(view.getByText('No entries yet')).toBeTruthy();
    expect(view.getByTestId('writing-journal-write-today')).toBeTruthy();
  });

  test('a database failure shows the error and recovers through Try again', async () => {
    db = await openSqlJsDriver();
    database.__setDriver(db);
    await saveApplicationMode('serverless');
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));

    const view = await render(
      <ModeProvider>
        <ThemeProvider>
          <WritingJournalScreen {...screenProps()} />
        </ThemeProvider>
      </ModeProvider>,
    );

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-error')).toHaveTextContent('disk full');
    });

    await fireEvent.press(view.getByTestId('writing-journal-retry'));

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-empty')).toBeTruthy();
    });
    expect(view.queryByTestId('writing-journal-error')).toBeNull();
    expect(database.getLocalDatabase).toHaveBeenCalledTimes(2);
  });
});

describe('WritingJournalScreen — entry list', () => {
  test('lists entries newest first with date, prompt, word count and status', async () => {
    const { view, db: localDb } = await renderInMode();

    const draft = await createWritingEntry(localDb, {
      prompt_text: 'Describe a trip to the coast.',
      content: 'We drove to the sea.',
      word_count: 6,
      status: 'draft',
    });
    const reviewed = await createWritingEntry(localDb, {
      prompt_text: 'Describe your morning routine.',
      content: 'I usually wake up early.',
      word_count: 5,
      status: 'reviewed',
    });
    await setWritingEntryCefrEstimate(localDb, reviewed.id, 'B1');
    const reviewing = await createWritingEntry(localDb, {
      prompt_text: 'Describe a difficult conversation.',
      content: 'I talked to my manager.',
      word_count: 5,
      status: 'submitted',
    });
    await setWritingEntryStatus(localDb, reviewing.id, 'reviewing');

    await flushFocus();

    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${reviewing.id}`)).toBeTruthy();
    });

    // Newest first: the last inserted entry leads the list.
    expect(rowTestIds(view)).toEqual([
      `writing-entry-${reviewing.id}`,
      `writing-entry-${reviewed.id}`,
      `writing-entry-${draft.id}`,
    ]);

    expect(view.getByTestId(`writing-entry-prompt-${draft.id}`)).toHaveTextContent(
      'Describe a trip to the coast.',
    );
    expect(view.getByTestId(`writing-entry-prompt-${draft.id}`).props.selectable).toBe(true);
    expect(view.getByTestId(`writing-entry-words-${draft.id}`)).toHaveTextContent('6 words');
    expect(view.getByTestId(`writing-entry-status-${draft.id}`)).toHaveTextContent('Draft');
    expect(view.getByTestId(`writing-entry-status-${reviewing.id}`)).toHaveTextContent('Reviewing');
    expect(view.getByTestId(`writing-entry-status-${reviewed.id}`)).toHaveTextContent('Reviewed');

    // Only a reviewed entry carries the CEFR badge.
    expect(view.getByTestId(`writing-entry-cefr-${reviewed.id}`)).toHaveTextContent('B1');
    expect(view.queryByTestId(`writing-entry-cefr-${draft.id}`)).toBeNull();
    expect(view.queryByTestId(`writing-entry-cefr-${reviewing.id}`)).toBeNull();

    // A reviewed row is visually distinct from a draft row.
    const reviewedStyle = StyleSheet.flatten(
      view.getByTestId(`writing-entry-row-${reviewed.id}`).props.style,
    );
    const draftStyle = StyleSheet.flatten(
      view.getByTestId(`writing-entry-row-${draft.id}`).props.style,
    );
    expect(reviewedStyle.borderColor).not.toBe(draftStyle.borderColor);
    expect(reviewedStyle.backgroundColor).not.toBe(draftStyle.backgroundColor);
  });

  test('paginates the history at the page size', async () => {
    const { view, db: localDb } = await renderInMode();

    for (let index = 0; index < 21; index += 1) {
      await createWritingEntry(localDb, {
        prompt_text: `Prompt ${index}`,
        content: `Entry ${index}`,
        word_count: 2,
        status: 'draft',
      });
    }

    await flushFocus();

    await waitFor(() => {
      expect(rowTestIds(view)).toHaveLength(20);
    });
    expect(rowTestIds(view)[0]).toBe('writing-entry-21');
  });

  test('tapping a draft opens the composer and a submitted entry opens the entry screen', async () => {
    const { view, db: localDb } = await renderInMode();
    const draft = await createWritingEntry(localDb, {
      prompt_text: 'Describe a trip.',
      content: 'We went away.',
      word_count: 3,
      status: 'draft',
    });
    const submitted = await createWritingEntry(localDb, {
      prompt_text: 'Describe a trip.',
      content: 'We went away.',
      word_count: 3,
      status: 'submitted',
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${submitted.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-entry-${draft.id}`));
    expect(navigate).toHaveBeenCalledWith('WritingCompose', { entryId: draft.id });

    await fireEvent.press(view.getByTestId(`writing-entry-${submitted.id}`));
    expect(navigate).toHaveBeenCalledWith('WritingEntry', { entryId: submitted.id });
  });

  test('an entry without a topic offers a confirmed delete entry action', async () => {
    const { view, db: localDb } = await renderInMode();
    const entry = await createWritingEntry(localDb, {
      prompt_text: 'Describe a trip.',
      content: 'We went away.',
      word_count: 3,
      status: 'submitted',
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${entry.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${entry.id}`));

    // No topic: the row menu deletes the entry itself.
    expect(view.getByTestId('writing-journal-row-menu-delete-entry')).toBeTruthy();
    expect(view.queryByTestId('writing-journal-row-menu-delete')).toBeNull();
    expect(view.queryByTestId('writing-journal-row-menu-edit')).toBeNull();

    await fireEvent.press(view.getByTestId('writing-journal-row-menu-delete-entry'));
    expect(view.getByTestId('writing-journal-entry-delete-modal')).toBeTruthy();
    expect(view.getByTestId('writing-journal-entry-delete-message')).toHaveTextContent(
      /This journal entry and its feedback will be removed/,
    );

    await fireEvent.press(view.getByTestId('writing-journal-entry-delete-confirm'));
    await waitFor(() => {
      expect(view.queryByTestId(`writing-entry-${entry.id}`)).toBeNull();
    });
    expect(await getWritingEntryById(localDb, entry.id)).toBeNull();
  });
});

describe('WritingJournalScreen — topics as draft entries', () => {
  test('a learner topic renders as a draft row without an AI badge and opens the composer', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });
    const draft = await createTopicDraftEntry(localDb, topic);

    await flushFocus();

    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });
    expect(view.getByText('Morning routines')).toBeTruthy();
    expect(view.getByText('Describe how your day starts.')).toBeTruthy();
    expect(view.queryByTestId(`writing-journal-topic-badge-${draft.id}`)).toBeNull();

    await fireEvent.press(view.getByTestId(`writing-entry-${draft.id}`));

    expect(navigate).toHaveBeenCalledWith('WritingCompose', { entryId: draft.id });
  });

  test('an AI topic renders the same row with the AI badge and a delete-only menu', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, {
      title: 'A rainy evening walk',
      description: '',
      source: 'ai',
    });
    const draft = await createTopicDraftEntry(localDb, topic);

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    expect(view.getByTestId(`writing-journal-topic-badge-${draft.id}`)).toHaveTextContent(
      'AI generated',
    );

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));

    expect(view.getByTestId('writing-journal-row-menu-delete')).toBeTruthy();
    expect(view.queryByTestId('writing-journal-row-menu-edit')).toBeNull();
  });

  test('an AI topic keeps its badge after the entry is written', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, {
      title: 'A rainy evening walk',
      description: 'Describe the streets.',
      source: 'ai',
    });
    const entry = await createWritingEntry(localDb, {
      topic_id: topic.id,
      prompt_text: 'A rainy evening walk',
      prompt_source: 'topic',
      content: 'The rain fell all evening.',
      word_count: 5,
      status: 'submitted',
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${entry.id}`)).toBeTruthy();
    });

    expect(view.getByTestId(`writing-journal-topic-badge-${entry.id}`)).toHaveTextContent(
      'AI generated',
    );
    // Written entries show the entry prompt, not the topic details.
    expect(view.queryByTestId(`writing-entry-topic-description-${entry.id}`)).toBeNull();
    expect(view.getByTestId(`writing-entry-prompt-${entry.id}`)).toHaveTextContent(
      'A rainy evening walk',
    );
  });

  test('a learner topic row menu offers edit and delete, and edit opens the shared form', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, { title: 'Morning routines' });
    const draft = await createTopicDraftEntry(localDb, topic);
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));

    expect(view.getByTestId('writing-journal-row-menu-edit')).toBeTruthy();

    await fireEvent.press(view.getByTestId('writing-journal-row-menu-edit'));

    expect(navigate).toHaveBeenCalledWith('WritingTopicNew', { topicId: topic.id });
  });

  test('topic drafts are listed newest first among the entries', async () => {
    const { view, db: localDb } = await renderInMode();
    const first = await createWritingTopic(localDb, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });
    const firstDraft = await createTopicDraftEntry(localDb, first);
    const second = await createWritingTopic(localDb, { title: 'Weekend plans' });
    const secondDraft = await createTopicDraftEntry(localDb, second);

    await flushFocus();

    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${secondDraft.id}`)).toBeTruthy();
    });
    expect(rowTestIds(view)).toEqual([
      `writing-entry-${secondDraft.id}`,
      `writing-entry-${firstDraft.id}`,
    ]);
  });

  test('a topic written into keeps the ⋮ menu but shows the entry prompt', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });
    const draft = await createTopicDraftEntry(localDb, topic);
    await setWritingEntryStatus(localDb, draft.id, 'submitted');

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    // The topic menu stays available after writing, but the row is no longer
    // the topic's empty draft: it shows the entry prompt and status.
    expect(view.getByTestId(`writing-journal-entry-menu-${draft.id}`)).toBeTruthy();
    expect(view.queryByTestId(`writing-entry-topic-description-${draft.id}`)).toBeNull();
    expect(view.getByTestId(`writing-entry-status-${draft.id}`)).toHaveTextContent('Submitted');

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));
    expect(view.getByTestId('writing-journal-row-menu-edit')).toBeTruthy();
  });

  test('deleting a topic removes it together with its entries and their data', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, { title: 'Morning routines' });
    const draft = await createTopicDraftEntry(localDb, topic);
    const entry = await createWritingEntry(localDb, {
      topic_id: topic.id,
      prompt_text: 'Describe your morning.',
      content: 'I wake up early.',
    });
    await recordWritingAiCall(localDb, {
      entryId: entry.id,
      purpose: 'overall',
      requestSummary: 'overall review',
      rawResponse: '{}',
      model: 'test-model',
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));
    await fireEvent.press(view.getByTestId('writing-journal-row-menu-delete'));

    expect(view.getByTestId('writing-journal-topic-delete-modal')).toBeTruthy();
    expect(view.getByTestId('writing-journal-topic-delete-message')).toHaveTextContent(
      /every journal entry written from it will be removed/,
    );

    await fireEvent.press(view.getByTestId('writing-journal-topic-delete-confirm'));

    await waitFor(() => {
      expect(view.queryByTestId('writing-journal-topic-delete-modal')).toBeFalsy();
    });
    expect(await getWritingTopicById(localDb, topic.id)).toBeNull();
    expect(await getWritingEntryById(localDb, draft.id)).toBeNull();
    expect(await getWritingEntryById(localDb, entry.id)).toBeNull();
    const calls = await localDb.execute('SELECT COUNT(*) AS n FROM writing_ai_calls');
    expect(Number(calls.rows[0]?.n)).toBe(0);
    expect(view.queryByTestId(`writing-entry-${draft.id}`)).toBeNull();
  });

  test('cancelling the delete keeps the topic and its entries', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, { title: 'Morning routines' });
    const draft = await createTopicDraftEntry(localDb, topic);
    const entry = await createWritingEntry(localDb, {
      topic_id: topic.id,
      prompt_text: 'Describe your morning.',
      content: 'I wake up early.',
    });
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));
    await fireEvent.press(view.getByTestId('writing-journal-row-menu-delete'));
    await fireEvent.press(view.getByTestId('writing-journal-topic-delete-cancel'));

    await waitFor(() => {
      expect(view.queryByTestId('writing-journal-topic-delete-modal')).toBeFalsy();
    });
    expect(await getWritingTopicById(localDb, topic.id)).not.toBeNull();
    expect(await getWritingEntryById(localDb, draft.id)).not.toBeNull();
    expect(await getWritingEntryById(localDb, entry.id)).not.toBeNull();
  });

  test('a failed delete keeps the dialog open with the error', async () => {
    const { view, db: localDb } = await renderInMode();
    const topic = await createWritingTopic(localDb, { title: 'Morning routines' });
    const draft = await createTopicDraftEntry(localDb, topic);
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${draft.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-journal-entry-menu-${draft.id}`));
    await fireEvent.press(view.getByTestId('writing-journal-row-menu-delete'));
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(view.getByTestId('writing-journal-topic-delete-confirm'));

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-topic-delete-error')).toHaveTextContent('disk full');
    });
    expect(view.getByTestId('writing-journal-topic-delete-modal')).toBeTruthy();
    expect(await getWritingTopicById(localDb, topic.id)).not.toBeNull();
  });
});

describe('WritingJournalScreen — header actions menu', () => {
  test('the ⋮ menu offers a custom topic and an AI-chosen topic', async () => {
    const { view } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-journal-actions'));

    expect(view.getByTestId('writing-journal-actions-menu')).toBeTruthy();
    expect(view.getByTestId('writing-journal-actions-menu-custom')).toBeTruthy();
    expect(view.getByTestId('writing-journal-actions-menu-ai')).toBeTruthy();
  });

  test('Write about your own situation opens the situation form', async () => {
    const { view } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-journal-actions'));
    await fireEvent.press(view.getByTestId('writing-journal-actions-menu-custom'));

    expect(navigate).toHaveBeenCalledWith('WritingTopicNew');
  });

  test('Let AI choose a situation saves an audited AI situation with a draft and opens the composer', async () => {
    const { view, db: localDb } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-journal-actions'));
    await fireEvent.press(view.getByTestId('writing-journal-actions-menu-ai'));

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith(
        'WritingCompose',
        expect.objectContaining({ entryId: expect.any(Number) }),
      );
    });

    // One generation request with the learner's profile level and no past topics.
    expect(writingTopic.generateWritingTopic).toHaveBeenCalledTimes(1);
    expect(writingTopic.generateWritingTopic).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ level: 'A1' }),
    );
    expect(registry.createProviderClient).toHaveBeenCalledWith(CONFIG);

    // The topic is saved as an AI topic with its own empty draft entry.
    const topics = await listWritingTopics(localDb);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({
      title: 'A rainy evening walk',
      description: '',
      source: 'ai',
    });
    const [, params] = navigate.mock.calls[0];
    const draft = await getWritingEntryById(localDb, params.entryId);
    expect(draft).toMatchObject({
      topic_id: topics[0].id,
      prompt_source: 'topic',
      status: 'draft',
      content: '',
      prompt_text: 'A rainy evening walk',
    });

    // The raw response is audited as a prompt-purpose call with no entry.
    const calls = await localDb.execute(
      'SELECT purpose, request_summary, model, entry_id FROM writing_ai_calls',
    );
    expect(calls.rows).toHaveLength(1);
    expect(calls.rows[0]).toMatchObject({
      purpose: 'prompt',
      request_summary: 'AI-chosen writing topic',
      model: 'topic-model',
      entry_id: null,
    });
  });

  test('an unconfigured provider explains how to fix it and offers settings', async () => {
    const { view } = await renderInMode();
    settings.loadServerlessConfig.mockResolvedValue(null);

    await fireEvent.press(view.getByTestId('writing-journal-actions'));
    await fireEvent.press(view.getByTestId('writing-journal-actions-menu-ai'));

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-topic-error')).toHaveTextContent(
        /Set up your AI provider in Settings/,
      );
    });
    expect(view.getByTestId('writing-journal-open-settings')).toBeTruthy();
    expect(registry.createProviderClient).not.toHaveBeenCalled();
    expect(await listWritingTopics(db)).toEqual([]);

    await fireEvent.press(view.getByTestId('writing-journal-open-settings'));
    expect(navigate).toHaveBeenCalledWith('AIProviderSettings');
  });

  test('a generation failure shows the error without creating a topic', async () => {
    const { view, db: localDb } = await renderInMode();
    writingTopic.generateWritingTopic.mockRejectedValueOnce(new Error('rate limited'));

    await fireEvent.press(view.getByTestId('writing-journal-actions'));
    await fireEvent.press(view.getByTestId('writing-journal-actions-menu-ai'));

    await waitFor(() => {
      expect(view.getByTestId('writing-journal-topic-error')).toHaveTextContent(/rate limited/);
    });
    expect(await listWritingTopics(localDb)).toEqual([]);
    expect(view.queryByTestId('writing-journal-open-settings')).toBeNull();
  });

  test('uses the shared title bar with a back button', async () => {
    const { view } = await renderInMode();

    expect(view.getByTestId('writing-journal-title')).toHaveTextContent('Writing journal');
    expect(view.getByTestId('writing-journal-back')).toBeTruthy();
  });
});
