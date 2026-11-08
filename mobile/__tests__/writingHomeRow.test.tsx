/**
 * Home Writing journal row tests (TASK-WJ-020).
 *
 * The row is serverless-only, navigates to journal history and shows “Write
 * today” until a non-draft entry exists for the current local day. Counts are
 * refreshed on focus; a local database failure never takes down Home.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import { createWritingEntry } from '../src/db/writingRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { HomeScreenProps } from '../src/navigation/types';
import { HomeScreen } from '../src/screens/HomeScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { localDayKey } from '../src/writing/dayKey';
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

const database = jest.mocked(require('../src/db/database'));
const asyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage> & {
  __resetAsyncStorageStore: () => void;
};

const navigate = jest.fn();
let listeners: Record<string, (() => void)[]> = {};

function homeProps(): HomeScreenProps {
  return {
    navigation: {
      navigate,
      addListener: (event: string, callback: () => void) => {
        listeners[event] = listeners[event] ?? [];
        listeners[event].push(callback);
        return () => {
          listeners[event] = listeners[event].filter(listener => listener !== callback);
        };
      },
    },
    route: { key: 'home-writing-test', name: 'Home' },
  } as unknown as HomeScreenProps;
}

function flushFocus(): Promise<void> {
  return act(async () => {
    (listeners.focus ?? []).forEach(callback => {
      callback();
    });
  });
}

async function renderHome(mode: 'server' | 'serverless') {
  await saveApplicationMode(mode);
  const props = homeProps();
  const view = await render(
    <ModeProvider>
      <ThemeProvider>
        <HomeScreen {...props} />
      </ThemeProvider>
    </ModeProvider>,
  );
  await waitFor(() => {
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('app.applicationMode');
  });
  await act(async () => {});
  return { view, props };
}

beforeEach(async () => {
  jest.clearAllMocks();
  navigate.mockReset();
  listeners = {};
  asyncStorage.__resetAsyncStorageStore();
  db = await openSqlJsDriver();
  database.__setDriver(db);
  await migrateDatabase(db);
});

afterEach(() => {
  db?.close?.();
});

describe('Home Writing journal row', () => {
  test('appears in serverless mode with the journal icon and opens history', async () => {
    const { view } = await renderHome('serverless');

    const row = await view.findByTestId('home-open-writing');
    expect(view.getByText('Writing journal')).toBeTruthy();
    expect(view.getByTestId('icon-journal', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(row);
    expect(navigate).toHaveBeenLastCalledWith('WritingJournal');
  });

  test('is absent in server mode and reads no local data', async () => {
    const { view } = await renderHome('server');

    expect(view.queryByTestId('home-open-writing')).toBeNull();
    expect(database.getLocalDatabase).not.toHaveBeenCalled();
  });

  test('shows Write today when there is no submitted entry for the local day', async () => {
    const { view } = await renderHome('serverless');

    const indicator = await view.findByTestId('home-open-writing-indicator');
    expect(indicator).toHaveTextContent('Write today');
    expect(indicator.props.accessibilityLabel).toBe('Write today');
  });

  test('refreshes the indicator after an entry is submitted and Home regains focus', async () => {
    const { view } = await renderHome('serverless');
    expect(await view.findByTestId('home-open-writing-indicator')).toBeTruthy();

    await createWritingEntry(db, {
      prompt_text: 'Describe your morning.',
      prompt_source: 'daily',
      prompt_day: localDayKey(new Date()),
      content: 'I woke up early and made coffee.',
      word_count: 7,
      status: 'submitted',
    });
    await flushFocus();

    await waitFor(() => {
      expect(view.queryByTestId('home-open-writing-indicator')).toBeNull();
    });
    expect(view.getByTestId('home-open-writing')).toBeTruthy();
  });

  test('drafts do not clear the Write today indicator', async () => {
    await createWritingEntry(db, {
      prompt_text: 'Describe your morning.',
      prompt_source: 'daily',
      prompt_day: localDayKey(new Date()),
      content: 'A draft.',
      word_count: 2,
      status: 'draft',
    });

    const { view } = await renderHome('serverless');
    expect(await view.findByTestId('home-open-writing-indicator')).toHaveTextContent('Write today');
  });

  test('a local database failure leaves the Home hub usable', async () => {
    database.getLocalDatabase.mockRejectedValueOnce(new Error('disk full'));

    const { view } = await renderHome('serverless');

    expect(await view.findByTestId('home-open-writing')).toBeTruthy();
    expect(view.getByTestId('home-open-chat')).toBeTruthy();
    expect(view.queryByTestId('home-open-writing-indicator')).toBeNull();
  });
});
