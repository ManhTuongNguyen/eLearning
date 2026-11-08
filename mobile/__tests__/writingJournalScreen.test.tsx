/**
 * Writing journal history screen tests (TASK-WJ-012).
 *
 * The screen is serverless-only: server mode shows a notice without reading the
 * local database, while serverless mode renders the paginated entry list with
 * status chips, a CEFR badge and selectable prompt text. The database is the
 * real in-memory sql.js driver; rows are asserted against real persistence.
 */
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { SqlDriver } from '../src/db/driver';
import {
  createWritingEntry,
  setWritingEntryCefrEstimate,
  setWritingEntryStatus,
} from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WritingJournalScreenProps } from '../src/navigation/types';
import { WritingJournalScreen } from '../src/screens/WritingJournalScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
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
      view.getByTestId(`writing-entry-${reviewed.id}`).props.style,
    );
    const draftStyle = StyleSheet.flatten(
      view.getByTestId(`writing-entry-${draft.id}`).props.style,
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

  test('tapping an entry opens it with its id', async () => {
    const { view, db: localDb } = await renderInMode();
    const entry = await createWritingEntry(localDb, {
      prompt_text: 'Describe a trip.',
      content: 'We went away.',
      word_count: 3,
    });

    await flushFocus();
    await waitFor(() => {
      expect(view.getByTestId(`writing-entry-${entry.id}`)).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId(`writing-entry-${entry.id}`));

    expect(navigate).toHaveBeenCalledWith('WritingEntry', { entryId: entry.id });
  });
});

describe('WritingJournalScreen — actions', () => {
  test('Write today opens the composer without an entry id', async () => {
    const { view } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-journal-write-today'));

    expect(navigate).toHaveBeenCalledWith('WritingCompose', {});
  });

  test('the header action opens the topics list', async () => {
    const { view } = await renderInMode();

    await fireEvent.press(view.getByTestId('writing-journal-topics'));

    expect(navigate).toHaveBeenCalledWith('WritingTopics');
  });

  test('uses the shared title bar with a back button', async () => {
    const { view } = await renderInMode();

    expect(view.getByTestId('writing-journal-title')).toHaveTextContent('Writing journal');
    expect(view.getByTestId('writing-journal-back')).toBeTruthy();
  });
});
