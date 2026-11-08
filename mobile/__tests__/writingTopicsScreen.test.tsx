/**
 * Writing topics screen tests (TASK-WJ-013).
 *
 * Serverless-only: server mode shows a notice without touching the database.
 * The list renders topics newest first, opens the shared create/edit form, and
 * confirms deletion; deleting a topic keeps its journal entries with
 * `topic_id = NULL`. The database is the real in-memory sql.js driver.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SqlDriver } from '../src/db/driver';
import {
  createWritingEntry,
  createWritingTopic,
  getWritingEntryById,
  getWritingTopicById,
  listWritingTopics,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingTopicsScreenProps } from '../src/navigation/types';
import { WritingTopicsScreen } from '../src/screens/WritingTopicsScreen';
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

const navigate = jest.fn();
let listeners: Record<string, (() => void)[]> = {};

function flushFocus(): Promise<void> {
  return act(async () => {
    (listeners.focus ?? []).forEach(callback => {
      callback();
    });
  });
}

function screenProps(): WritingTopicsScreenProps {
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
    route: { key: 'writing-topics-test', name: 'WritingTopics' },
  } as unknown as WritingTopicsScreenProps;
}

async function renderInMode(mode: 'server' | 'serverless' = 'serverless') {
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await saveApplicationMode(mode);
  const view = await render(
    <ModeProvider>
      <ThemeProvider>
        <WritingTopicsScreen {...screenProps()} />
      </ThemeProvider>
    </ModeProvider>,
  );
  if (mode === 'serverless') {
    await waitFor(() => {
      expect(view.queryByTestId('writing-topics-loading')).toBeFalsy();
    });
  }
  return { view };
}

beforeEach(() => {
  jest.clearAllMocks();
  navigate.mockReset();
  listeners = {};
});

afterEach(() => {
  db?.close?.();
});

describe('WritingTopicsScreen — mode gating and states', () => {
  test('server mode shows the notice and reads no database', async () => {
    const { view } = await renderInMode('server');

    await waitFor(() => {
      expect(view.getByTestId('writing-topics-mode-notice')).toBeTruthy();
    });
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
  });

  test('shows the empty state when no topics exist', async () => {
    const { view } = await renderInMode();

    expect(view.getByTestId('writing-topics-empty')).toBeTruthy();
    expect(view.getByText('No topics yet. Tap + above to create one.')).toBeTruthy();
  });

  test('surfaces a load failure and recovers through Try again', async () => {
    db = await openSqlJsDriver();
    database.__setDriver(db);
    await saveApplicationMode('serverless');
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));

    const view = await render(
      <ModeProvider>
        <ThemeProvider>
          <WritingTopicsScreen {...screenProps()} />
        </ThemeProvider>
      </ModeProvider>,
    );

    await waitFor(() => {
      expect(view.getByTestId('writing-topics-error')).toHaveTextContent(/disk full/);
    });

    await fireEvent.press(view.getByTestId('writing-topics-retry'));

    await waitFor(() => {
      expect(view.getByTestId('writing-topics-empty')).toBeTruthy();
    });
    expect(database.getLocalDatabase).toHaveBeenCalledTimes(2);
  });
});

describe('WritingTopicsScreen — topic list', () => {
  test('lists topics newest first with their description', async () => {
    const { view } = await renderInMode();
    const first = await createWritingTopic(db, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
    });
    const second = await createWritingTopic(db, {
      title: 'A difficult conversation',
      description: '',
      extra_prompt: 'Use the past simple.',
    });

    await flushFocus();

    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${second.id}`)).toBeTruthy();
    });
    expect(
      view.getAllByTestId(/^writing-topic-\d+$/).map(node => String(node.props.testID)),
    ).toEqual([`writing-topic-${second.id}`, `writing-topic-${first.id}`]);
    expect(view.getByText('Morning routines')).toBeTruthy();
    expect(view.getByText('Describe how your day starts.')).toBeTruthy();
    expect(view.getByText('Extra guidance included')).toBeTruthy();
  });

  test('the header + opens the create form', async () => {
    const { view } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-topics-new'));

    expect(navigate).toHaveBeenCalledWith('WritingTopicNew');
  });

  test('tapping a row opens the edit form with its id', async () => {
    const { view } = await renderInMode();
    const topic = await createWritingTopic(db, { title: 'Morning routines' });
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-topic-${topic.id}`));

    expect(navigate).toHaveBeenCalledWith('WritingTopicNew', { topicId: topic.id });
  });

  test('the row menu edits the topic', async () => {
    const { view } = await renderInMode();
    const topic = await createWritingTopic(db, { title: 'Morning routines' });
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-topic-menu-${topic.id}`));
    await fireEvent.press(view.getByTestId('writing-topic-row-menu-edit'));

    expect(navigate).toHaveBeenCalledWith('WritingTopicNew', { topicId: topic.id });
  });
});

describe('WritingTopicsScreen — deletion', () => {
  test('confirms deletion, removes the topic and keeps its entries', async () => {
    const { view } = await renderInMode();
    const topic = await createWritingTopic(db, { title: 'Morning routines' });
    const entry = await createWritingEntry(db, {
      topic_id: topic.id,
      prompt_text: 'Describe your morning.',
      content: 'I wake up early.',
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-topic-menu-${topic.id}`));
    await fireEvent.press(view.getByTestId('writing-topic-row-menu-delete'));

    expect(view.getByTestId('writing-topic-delete-modal')).toBeTruthy();
    expect(view.getByTestId('writing-topic-delete-message')).toHaveTextContent(
      /journal entries stay in your history/,
    );

    await fireEvent.press(view.getByTestId('writing-topic-delete-confirm'));

    await waitFor(() => {
      expect(view.queryByTestId('writing-topic-delete-modal')).toBeFalsy();
    });
    expect(await getWritingTopicById(db, topic.id)).toBeNull();
    expect(await listWritingTopics(db)).toEqual([]);
    expect(await getWritingEntryById(db, entry.id)).toMatchObject({ topic_id: null });

    // The empty state replaces the last row.
    expect(view.getByTestId('writing-topics-empty')).toBeTruthy();
  });

  test('cancel keeps the topic', async () => {
    const { view } = await renderInMode();
    const topic = await createWritingTopic(db, { title: 'Morning routines' });
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-topic-menu-${topic.id}`));
    await fireEvent.press(view.getByTestId('writing-topic-row-menu-delete'));
    await fireEvent.press(view.getByTestId('writing-topic-delete-cancel'));

    await waitFor(() => {
      expect(view.queryByTestId('writing-topic-delete-modal')).toBeFalsy();
    });
    expect(await getWritingTopicById(db, topic.id)).not.toBeNull();
  });

  test('a failed delete keeps the dialog open with the error', async () => {
    const { view } = await renderInMode();
    const topic = await createWritingTopic(db, { title: 'Morning routines' });
    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-topic-menu-${topic.id}`));
    await fireEvent.press(view.getByTestId('writing-topic-row-menu-delete'));
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));
    await fireEvent.press(view.getByTestId('writing-topic-delete-confirm'));

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-delete-error')).toHaveTextContent('disk full');
    });
    expect(view.getByTestId('writing-topic-delete-modal')).toBeTruthy();
    expect(view.getByTestId(`writing-topic-${topic.id}`)).toBeTruthy();
    expect(await getWritingTopicById(db, topic.id)).not.toBeNull();
  });
});
