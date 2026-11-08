/**
 * Writing topic form tests (TASK-WJ-013).
 *
 * One pushed form creates and edits topics. These pin the required title, the
 * persisted description/extra prompt, edit prefill, save failures and the
 * serverless-only gating. The database is the real in-memory sql.js driver.
 */
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import {
  createWritingTopic,
  getWritingTopicById,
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

function screenProps(topicId?: number): WritingTopicNewScreenProps {
  return {
    navigation: {
      navigate,
      goBack,
      replace: jest.fn(),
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
  test('requires a title before saving', async () => {
    const view = await renderForm();

    expect(view.getByTestId('writing-topic-save')).toBeDisabled();

    await fireEvent.changeText(view.getByTestId('writing-topic-title'), '   ');
    expect(view.getByTestId('writing-topic-save')).toBeDisabled();

    await fireEvent.changeText(view.getByTestId('writing-topic-title'), 'Morning routines');
    expect(view.getByTestId('writing-topic-save')).not.toBeDisabled();
  });

  test('persists title, description and extra prompt, then returns to the list', async () => {
    const view = await renderForm();

    await fireEvent.changeText(view.getByTestId('writing-topic-title'), '  Morning routines  ');
    await fireEvent.changeText(
      view.getByTestId('writing-topic-description'),
      'Describe how your day starts.',
    );
    await fireEvent.changeText(
      view.getByTestId('writing-topic-extra-prompt'),
      'Use the present simple.',
    );
    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(goBack).toHaveBeenCalledTimes(1);
    });

    const topics = await listWritingTopics(db);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({
      title: 'Morning routines',
      description: 'Describe how your day starts.',
      extra_prompt: 'Use the present simple.',
      is_system: false,
    });
  });

  test('a save failure keeps the form and shows the error', async () => {
    const view = await renderForm();
    await fireEvent.changeText(view.getByTestId('writing-topic-title'), 'Morning routines');
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));

    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-save-error')).toHaveTextContent('disk full');
    });
    expect(goBack).not.toHaveBeenCalled();
    expect(await listWritingTopics(db)).toEqual([]);
    expect(view.getByTestId('writing-topic-title').props.value).toBe('Morning routines');
  });
});

describe('WritingTopicNewScreen — edit', () => {
  test('prefills the existing topic and updates every field', async () => {
    const topic = await createWritingTopic(db, {
      title: 'Morning routines',
      description: 'Describe how your day starts.',
      extra_prompt: 'Use the present simple.',
    });

    const view = await renderForm(topic.id);

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-title').props.value).toBe('Morning routines');
    });
    expect(view.getByText('Edit topic')).toBeTruthy();
    expect(view.getByTestId('writing-topic-description').props.value).toBe(
      'Describe how your day starts.',
    );
    expect(view.getByTestId('writing-topic-extra-prompt').props.value).toBe(
      'Use the present simple.',
    );

    await fireEvent.changeText(view.getByTestId('writing-topic-title'), 'Evening routines');
    await fireEvent.changeText(view.getByTestId('writing-topic-description'), 'Wind down.');
    await fireEvent.changeText(view.getByTestId('writing-topic-extra-prompt'), 'Use past tense.');
    await fireEvent.press(view.getByTestId('writing-topic-save'));

    await waitFor(() => {
      expect(goBack).toHaveBeenCalledTimes(1);
    });
    expect(await getWritingTopicById(db, topic.id)).toMatchObject({
      title: 'Evening routines',
      description: 'Wind down.',
      extra_prompt: 'Use past tense.',
    });
  });

  test('a missing topic shows an error that can be retried', async () => {
    const view = await renderForm(9999);

    await waitFor(() => {
      expect(view.getByTestId('writing-topic-form-error')).toHaveTextContent(
        /This topic no longer exists\./,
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
