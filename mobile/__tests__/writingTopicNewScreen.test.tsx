/**
 * Writing situation form tests (TASK-WJ-013, updated by the situations-flow rework).
 *
 * One pushed form creates and edits situations from a single prompt-style field.
 * These pin the required situation, the create-then-write hand-off (the
 * situation gets an empty draft entry and the composer opens on it), the draft
 * prompt re-sync on edit, edit prefill, save failures and the serverless-only
 * gating. The database is the real in-memory sql.js driver.
 */
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import {
  createTopicDraftEntry,
  createWritingEntry,
  createWritingTopic,
  getWritingEntryById,
  getWritingTopicById,
  listWritingEntries,
  listWritingTopics,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingTopicNewScreenProps } from '../src/navigation/types';
import { WritingTopicNewScreen } from '../src/screens/WritingTopicNewScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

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

const database = jest.mocked(require('../src/db/database'));

const goBack = jest.fn();
const navigate = jest.fn();
const replace = jest.fn();

function screenProps(topicId?: number): WritingTopicNewScreenProps {
  return {
    navigation: {
      navigate,
      goBack,
      replace,
      popToTop: jest.fn(),
      addListener: jest.fn(() => () => {}),
    },
    route: {
      key: 'writing-topic-new-test',
      name: 'WritingTopicNew',
      params: topicId === undefined ? undefined : { topicId },
    },
  } as unknown as WritingTopicNewScreenProps;
}

async function openDatabase(): Promise<void> {
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await migrateDatabase(db);
}

async function renderForm(
  topicId?: number,
  mode: 'server' | 'serverless' = 'serverless',
): Promise<Awaited<ReturnType<typeof render>>> {
  await saveApplicationMode(mode);
  const view = await render(
    <ModeProvider>
      <ThemeProvider>
        <WritingTopicNewScreen {...screenProps(topicId)} />
      </ThemeProvider>
    </ModeProvider>,
  );
  if (mode === 'serverless') {
    await waitFor(() => {
      expect(view.queryByTestId('writing-topic-form-loading')).toBeFalsy();
    });
  }
  return view;
}

beforeEach(async () => {
  jest.clearAllMocks();
  goBack.mockReset();
  navigate.mockReset();
  replace.mockReset();
  await openDatabase();
});

afterEach(() => {
  db?.close?.();
});

describe('WritingTopicNewScreen — mode gating', () => {
  test('server mode explains the restriction without reading the database', async () => {
    const view = await renderForm(undefined, 'server');

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-form-mode-notice')).toBeTruthy();
    });
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
  });
});

describe('WritingTopicNewScreen — create', () => {
  test('requires a situation before saving', async () => {
    const view = await renderForm();

    expect(view.getByTestId('writing-topic-save')).toBeDisabled();

    await fireEvent.changeText(view.getByTestId('writing-topic-situation'), '   ');
    expect(view.getByTestId('writing-topic-save')).toBeDisabled();

    await fireEvent.changeText(
      view.getByTestId('writing-topic-situation'),
      'Describe a morning routine.',
    );
    expect(view.getByTestId('writing-topic-save')).not.toBeDisabled();
  });

  test('persists the situation, then opens its draft in the composer', async () => {
    const view = await renderForm();

    await fireEvent.changeText(
      view.getByTestId('writing-topic-situation'),
      '  Morning routines: Describe how your day starts.  ',
    );
    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledTimes(1);
    });

    const topics = await listWritingTopics(db);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({
      title: 'Morning routines: Describe how your day starts.',
      description: '',
      is_system: false,
      source: 'learner',
    });
    // The situation starts as an empty draft entry in the journal list.
    const entries = await listWritingEntries(db);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      topic_id: topics[0].id,
      prompt_source: 'topic',
      status: 'draft',
      content: '',
      prompt_text: 'Morning routines: Describe how your day starts.',
    });
    expect(replace).toHaveBeenCalledWith('WritingCompose', { entryId: entries[0].id });
    expect(goBack).not.toHaveBeenCalled();
  });

  test('a save failure keeps the form and shows the error', async () => {
    const view = await renderForm();
    await fireEvent.changeText(
      view.getByTestId('writing-topic-situation'),
      'Describe a morning routine.',
    );
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));

    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-save-error')).toHaveTextContent('disk full');
    });
    expect(goBack).not.toHaveBeenCalled();
    expect(await listWritingTopics(db)).toEqual([]);
    expect(view.getByTestId('writing-topic-situation').props.value).toBe(
      'Describe a morning routine.',
    );
  });
});

describe('WritingTopicNewScreen — edit', () => {
  test('prefills the existing situation, updates it and re-syncs untouched drafts', async () => {
    const topic = await createWritingTopic(db, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
      extra_prompt: 'Use the present simple.',
    });
    const draft = await createTopicDraftEntry(db, topic);
    // A draft the learner already wrote into keeps its original prompt text.
    const written = await createWritingEntry(db, {
      topic_id: topic.id,
      prompt_text: 'Morning routines: Describe how your day starts.',
      prompt_source: 'topic',
      content: 'I wake up at seven.',
      word_count: 5,
      status: 'submitted',
    });

    const view = await renderForm(topic.id);

    // A legacy title + description pair is merged into the single situation.
    await waitFor(() => {
      expect(view.getByTestId('writing-topic-situation').props.value).toBe(
        'Morning routines: Describe how your day starts.',
      );
    });
    expect(view.getByText('Edit situation')).toBeTruthy();

    await fireEvent.changeText(
      view.getByTestId('writing-topic-situation'),
      'Evening routines: Wind down.',
    );
    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(goBack).toHaveBeenCalledTimes(1);
    });
    // The situation is stored in title; description and the retired
    // extra-guidance field are cleared on save.
    expect(await getWritingTopicById(db, topic.id)).toMatchObject({
      title: 'Evening routines: Wind down.',
      description: '',
      extra_prompt: '',
    });
    // The untouched draft follows the situation's new wording…
    expect(await getWritingEntryById(db, draft.id)).toMatchObject({
      prompt_text: 'Evening routines: Wind down.',
    });
    // …while the written entry keeps the prompt it started from.
    expect(await getWritingEntryById(db, written.id)).toMatchObject({
      prompt_text: 'Morning routines: Describe how your day starts.',
    });
    expect(replace).not.toHaveBeenCalled();
  });

  test('a missing situation shows an error that can be retried', async () => {
    const view = await renderForm(9999);

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-form-error')).toHaveTextContent(
        /This situation no longer exists\./,
      );
    });

    await fireEvent.press(view.getByTestId('writing-topic-form-retry'));

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-form-error')).toBeTruthy();
    });
    expect(database.getLocalDatabase).toHaveBeenCalledTimes(2);
  });

  test('the cancel action returns without writing', async () => {
    const view = await renderForm();

    await fireEvent.press(view.getByTestId('writing-topic-cancel'));

    expect(goBack).toHaveBeenCalledTimes(1);
    expect(await listWritingTopics(db)).toEqual([]);
  });
});
