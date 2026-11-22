/**
 * Widget launch-handler tests (TASK-WW-009, spec §2.11).
 *
 * Native hands over a one-shot request; the handler validates a word against
 * the local word bank and navigates through the shared container ref. The
 * native module and the navigation ref are faked, and the word bank is the
 * real in-memory sql.js driver.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import { getSystemWordTopic, insertWords } from '../src/db/wordRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import { navigationRef } from '../src/navigation/navigationRef';
import { ThemeProvider } from '../src/theme/ThemeContext';
import type { WidgetLaunchRequest } from '../src/widget/nativeWidget';
import { consumeWidgetLaunchRequest } from '../src/widget/nativeWidget';
import {
  WIDGET_WORD_MISSING_MESSAGE,
  WidgetLaunchHandler,
} from '../src/widget/WidgetLaunchHandler';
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

jest.mock('../src/widget/nativeWidget', () => ({
  consumeWidgetLaunchRequest: jest.fn(),
}));

jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: jest.fn(),
    navigate: jest.fn(),
    addListener: jest.fn(),
  },
}));

const database = jest.mocked(require('../src/db/database'));
const mockedConsume = jest.mocked(consumeWidgetLaunchRequest);
const mockedRef = navigationRef as unknown as {
  isReady: jest.Mock;
  navigate: jest.Mock;
  addListener: jest.Mock;
};
const addEventListener = AppState.addEventListener as unknown as jest.Mock;
const asyncStorage = AsyncStorage as typeof AsyncStorage & {
  __resetAsyncStorageStore(): void;
};

function word(text: string) {
  return {
    text,
    senses_json: [{ partOfSpeech: 'noun', definitions: [{ definition: `the ${text} thing` }] }],
    phonetics_json: ['/wɜːd/'],
  };
}

function appStateHandler(): (state: string) => void {
  const call = addEventListener.mock.calls.find(entry => entry[0] === 'change');
  return call?.[1] as (state: string) => void;
}

async function renderHandler() {
  return render(
    <ModeProvider>
      <ThemeProvider>
        <WidgetLaunchHandler />
      </ThemeProvider>
    </ModeProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  asyncStorage.__resetAsyncStorageStore();
  await saveApplicationMode('serverless');
  mockedRef.isReady.mockReturnValue(true);
  mockedRef.addListener.mockReturnValue(jest.fn());
  mockedConsume.mockResolvedValue(null);
  db = await openSqlJsDriver();
  await migrateDatabase(db);
  database.__setDriver(db);
});

afterEach(() => {
  db?.close?.();
});

describe('WidgetLaunchHandler', () => {
  test('opens Word detail for the exact word id from the widget', async () => {
    const system = await getSystemWordTopic(db);
    const [inserted] = await insertWords(db, system?.id ?? 0, [word('bank')]);
    mockedConsume.mockResolvedValue({ kind: 'word', wordId: inserted.id });
    const view = await renderHandler();

    await waitFor(() =>
      expect(mockedRef.navigate).toHaveBeenCalledWith('WordDetail', { wordId: inserted.id }),
    );
    expect(screen.queryByTestId('widget-launch-toast')).toBeNull();
    view.unmount();
  });

  test('a deleted word lands on the topic list with a readable toast', async () => {
    mockedConsume.mockResolvedValue({ kind: 'word', wordId: 9999 });
    const view = await renderHandler();

    await waitFor(() => expect(mockedRef.navigate).toHaveBeenCalledWith('WordTopics'));
    await waitFor(() =>
      expect(screen.getByTestId('widget-launch-toast')).toHaveTextContent(
        /no longer in your word bank/,
      ),
    );
    expect(mockedRef.navigate).not.toHaveBeenCalledWith('WordDetail', expect.anything());
    view.unmount();
  });

  test('opens the widget settings screen for a settings request', async () => {
    mockedConsume.mockResolvedValue({ kind: 'settings' });
    const view = await renderHandler();

    await waitFor(() => expect(mockedRef.navigate).toHaveBeenCalledWith('WordWidgetSettings'));
    view.unmount();
  });

  test('opens the settings screen focused on the scope for a change-topic request', async () => {
    mockedConsume.mockResolvedValue({ kind: 'settings', focus: 'scope' });
    const view = await renderHandler();

    await waitFor(() =>
      expect(mockedRef.navigate).toHaveBeenCalledWith('WordWidgetSettings', { focus: 'scope' }),
    );
    view.unmount();
  });

  test('opens the word bank for an empty-state request', async () => {
    mockedConsume.mockResolvedValue({ kind: 'word-bank' });
    const view = await renderHandler();

    await waitFor(() => expect(mockedRef.navigate).toHaveBeenCalledWith('WordTopics'));
    view.unmount();
  });

  test('waits for the navigation container to become ready', async () => {
    const system = await getSystemWordTopic(db);
    const [inserted] = await insertWords(db, system?.id ?? 0, [word('bank')]);
    mockedConsume.mockResolvedValue({ kind: 'word', wordId: inserted.id });
    let ready: (() => void) | undefined;
    mockedRef.isReady.mockReturnValue(false);
    mockedRef.addListener.mockImplementation((_event: string, callback: () => void) => {
      ready = callback;
      return jest.fn();
    });
    const view = await renderHandler();

    await waitFor(() => expect(ready).toBeDefined());
    expect(mockedRef.navigate).not.toHaveBeenCalled();

    await act(async () => {
      ready?.();
    });

    expect(mockedRef.navigate).toHaveBeenCalledWith('WordDetail', { wordId: inserted.id });
    view.unmount();
  });

  test('consumes the request once; a later foreground does not replay it', async () => {
    const request: WidgetLaunchRequest = { kind: 'settings' };
    mockedConsume.mockResolvedValueOnce(request).mockResolvedValue(null);
    const view = await renderHandler();
    await waitFor(() => expect(mockedRef.navigate).toHaveBeenCalledTimes(1));

    await act(async () => {
      appStateHandler()('active');
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(mockedConsume).toHaveBeenCalledTimes(2));
    expect(mockedRef.navigate).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('ignores background/foreground noise without a pending request', async () => {
    const view = await renderHandler();
    await waitFor(() => expect(mockedConsume).toHaveBeenCalledTimes(1));

    await act(async () => {
      appStateHandler()('background');
      await Promise.resolve();
    });

    expect(mockedConsume).toHaveBeenCalledTimes(1);
    expect(mockedRef.navigate).not.toHaveBeenCalled();
    view.unmount();
  });

  test('leaves the request pending while server mode owns the navigation tree', async () => {
    asyncStorage.__resetAsyncStorageStore();
    await saveApplicationMode('server');
    mockedConsume.mockResolvedValue({ kind: 'settings' });
    const view = await renderHandler();

    await act(async () => {
      await new Promise<void>(resolve => setTimeout(() => resolve(), 30));
    });

    expect(mockedConsume).not.toHaveBeenCalled();
    expect(mockedRef.navigate).not.toHaveBeenCalled();
    view.unmount();
  });

  test('keeps the user message in a single place for the deleted-word case', () => {
    expect(WIDGET_WORD_MISSING_MESSAGE).toBe('That word is no longer in your word bank.');
  });
});
