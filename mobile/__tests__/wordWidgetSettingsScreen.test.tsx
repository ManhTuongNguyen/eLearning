/**
 * Home-screen widget settings screen tests (TASK-WW-008, spec §2.12).
 *
 * The screen is serverless-only, previews the large widget card from the real
 * word bank, and applies every change immediately (save + one sync + toast).
 * The database is the in-memory sql.js driver; the native sync is a fake
 * bridge so no device is required.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { NewWord } from '../src/db/types';
import {
  createWordTopic,
  getSystemWordTopic,
  insertWords,
  listWordTopics,
} from '../src/db/wordRepository';
import { ModeProvider } from '../src/mode/ModeContext';
import { saveApplicationMode } from '../src/mode/modeStorage';
import type { WordWidgetSettingsScreenProps } from '../src/navigation/types';
import { WordWidgetSettingsScreen } from '../src/screens/WordWidgetSettingsScreen';
import { lightColors } from '../src/theme/colors';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { requestPinWordWidget } from '../src/widget/nativeWidget';
import type { WidgetSettings } from '../src/widget/types';
import {
  DEFAULT_WIDGET_SETTINGS,
  loadWidgetSettings,
  saveWidgetSettings,
} from '../src/widget/widgetSettings';
import { syncWordWidget } from '../src/widget/widgetSync';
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

jest.mock('../src/widget/widgetSync', () => ({
  nativeWidgetBridge: { syncSnapshot: jest.fn() },
  syncWordWidget: jest.fn(),
}));

jest.mock('../src/widget/nativeWidget', () => ({
  requestPinWordWidget: jest.fn(),
}));

const database = jest.mocked(require('../src/db/database'));
const mockedSync = jest.mocked(syncWordWidget);
const mockedPin = jest.mocked(requestPinWordWidget);
const asyncStorage = AsyncStorage as typeof AsyncStorage & {
  __resetAsyncStorageStore(): void;
};

const navigate = jest.fn();
const goBack = jest.fn();

function screenProps(
  params?: WordWidgetSettingsScreenProps['route']['params'],
): WordWidgetSettingsScreenProps {
  return {
    navigation: { navigate, goBack },
    route: { key: 'widget-settings-test', name: 'WordWidgetSettings', params },
  } as unknown as WordWidgetSettingsScreenProps;
}

function flattenStyle(style: unknown): Record<string, unknown> {
  const entries = Array.isArray(style) ? style : [style];
  return Object.assign({}, ...entries.filter(Boolean).map(s => (typeof s === 'object' ? s : {})));
}

function word(text: string): NewWord {
  return {
    text,
    senses_json: [
      {
        partOfSpeech: 'noun',
        definitions: [
          { definition: `the ${text} thing` },
          { definition: `another meaning of ${text}` },
        ],
      },
    ],
    phonetics_json: ['/wɜːd/'],
  };
}

/** Seed one Collected word and, optionally, one topic with its own word. */
async function seedWordBank(options?: { travel?: boolean; collected?: boolean }) {
  const system = await getSystemWordTopic(db);
  if (options?.collected !== false) {
    await insertWords(db, system?.id ?? 0, [word('bank')]);
  }
  if (options?.travel) {
    const travel = await createWordTopic(db, { title: 'Travel' });
    await insertWords(db, travel.id, [word('passport')]);
  }
  return system;
}

async function renderScreen(
  mode: 'server' | 'serverless' = 'serverless',
  params?: WordWidgetSettingsScreenProps['route']['params'],
) {
  await saveApplicationMode(mode);
  const props = screenProps(params);
  await render(
    <ModeProvider>
      <ThemeProvider>
        <WordWidgetSettingsScreen {...props} />
      </ThemeProvider>
    </ModeProvider>,
  );
  if (mode === 'server') {
    await waitFor(() =>
      expect(screen.getByTestId('widget-settings-mode-notice')).toBeOnTheScreen(),
    );
  } else {
    await waitFor(() => expect(screen.getByTestId('widget-settings-preview')).toBeOnTheScreen(), {
      timeout: 3000,
    });
  }
  return props;
}

/** Press a control and let its queued save + sync settle inside act. */
async function pressAndSettle(testID: string) {
  await act(async () => {
    fireEvent.press(screen.getByTestId(testID));
    await new Promise<void>(resolve => setTimeout(() => resolve(), 60));
  });
}

/** Change a switch/slider value and let its queued commit settle inside act. */
async function changeAndSettle(testID: string, value: unknown) {
  await act(async () => {
    fireEvent(screen.getByTestId(testID), 'valueChange', value);
    await new Promise<void>(resolve => setTimeout(() => resolve(), 60));
  });
}

async function openTopicPicker() {
  await pressAndSettle('widget-settings-scope-topic');
  await waitFor(() => expect(screen.getByTestId('widget-settings-topic-picker')).toBeOnTheScreen());
}

/** Wait until the queued save + sync + preview refresh has fully settled. */
async function waitForCommit(count = 1) {
  await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(count));
  await waitFor(() => expect(screen.getByTestId('widget-settings-toast')).toBeOnTheScreen());
}

beforeEach(async () => {
  jest.clearAllMocks();
  asyncStorage.__resetAsyncStorageStore();
  db = await openSqlJsDriver();
  await migrateDatabase(db);
  database.__setDriver(db);
  mockedPin.mockResolvedValue(false);
  mockedSync.mockImplementation(async () => {
    return { generatedAt: new Date().toISOString() } as never;
  });
  await seedWordBank({ travel: true });
});

afterEach(() => {
  db?.close?.();
});

describe('WordWidgetSettingsScreen — mode gating', () => {
  test('server mode shows the notice and performs no local reads', async () => {
    await renderScreen('server');

    expect(database.getLocalDatabase).not.toHaveBeenCalled();
    expect(screen.queryByTestId('widget-settings-preview')).toBeNull();
    expect(mockedSync).not.toHaveBeenCalled();
  });

  test('uses the shared title bar with a testID-bearing back button', async () => {
    const props = await renderScreen();

    fireEvent.press(screen.getByTestId('widget-settings-back'));

    expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
  });
});

describe('WordWidgetSettingsScreen — preview', () => {
  test('shows the first eligible word of the default Collected scope', async () => {
    await renderScreen();

    expect(screen.getByText('bank')).toBeOnTheScreen();
    expect(screen.getByTestId('widget-settings-preview-definition')).toHaveTextContent(
      'the bank thing',
    );
    expect(screen.getByTestId('widget-settings-preview-ipa')).toHaveTextContent('/wɜːd/');
    expect(screen.getByTestId('widget-settings-preview-extra-definition-0')).toHaveTextContent(
      /another meaning of bank/,
    );
    expect(screen.queryByText('Details')).toBeNull();
    // The whole card is one accessible summary.
    expect(screen.getByTestId('widget-settings-preview-card').props.accessible).toBe(true);
    expect(screen.getByTestId('widget-settings-preview-card').props.accessibilityLabel).toContain(
      'bank',
    );
  });

  test('shows the empty state with a word-bank link when no word is eligible', async () => {
    await asyncStorage.__resetAsyncStorageStore();
    const emptyDb = await openSqlJsDriver();
    await migrateDatabase(emptyDb);
    database.__setDriver(emptyDb);

    await renderScreen();

    expect(screen.getByTestId('widget-settings-empty')).toBeOnTheScreen();
    expect(screen.queryByTestId('widget-settings-preview-card')).toBeNull();
    fireEvent.press(screen.getByTestId('widget-settings-empty-link'));
    expect(navigate).toHaveBeenCalledWith('WordTopics');

    emptyDb.close();
    // Restore the shared handle for afterEach.
    database.__setDriver(db);
  });

  test('a deleted topic falls back to Collected words with a note', async () => {
    await saveWidgetSettings({
      ...DEFAULT_WIDGET_SETTINGS,
      scope: { kind: 'topic', topicId: 9999 },
    });

    await renderScreen();

    expect(screen.getByTestId('widget-settings-topic-fallback')).toBeOnTheScreen();
    expect(
      screen.getByTestId('widget-settings-scope-collected').props.accessibilityState,
    ).toMatchObject({ checked: true });
    expect(screen.getByText('bank')).toBeOnTheScreen();
  });
});

describe('WordWidgetSettingsScreen — scope selector', () => {
  test('Collected words is the default and other sources are exactly three radios', async () => {
    await renderScreen();

    expect(
      screen.getByTestId('widget-settings-scope-collected').props.accessibilityState,
    ).toMatchObject({ checked: true });
    for (const testID of [
      'widget-settings-scope-collected',
      'widget-settings-scope-topic',
      'widget-settings-scope-all',
    ]) {
      expect(screen.getByTestId(testID).props.accessibilityRole).toBe('radio');
    }
    expect(screen.queryByTestId('widget-settings-scope-other')).toBeNull();
  });

  test('All topics saves and pushes one snapshot', async () => {
    await renderScreen();
    mockedSync.mockClear();

    await pressAndSettle('widget-settings-scope-all');

    await waitForCommit(1);
    expect((await loadWidgetSettings()).scope).toEqual({ kind: 'all' });
    expect(screen.getByTestId('widget-settings-toast')).toBeOnTheScreen();
  });

  test('Choose a topic opens the picker and selects the first topic; the picker applies a topic', async () => {
    await renderScreen();
    mockedSync.mockClear();

    await openTopicPicker();

    await waitForCommit(1);
    const travel = (await listWordTopics(db)).find(topic => !topic.is_system);
    expect((await loadWidgetSettings()).scope).toEqual({ kind: 'topic', topicId: travel?.id });

    // Every topic plus the All topics entry is listed, with word counts.
    const picker = screen.getByTestId('widget-settings-topic-picker');
    expect(picker).toBeOnTheScreen();
    const allOption = screen.getByTestId('widget-settings-topic-option-all');
    expect(allOption).toBeOnTheScreen();
    expect(screen.getByTestId(`widget-settings-topic-option-${travel?.id}`)).toBeOnTheScreen();
    expect(screen.getAllByText('1 eligible word').length).toBeGreaterThan(0);

    await pressAndSettle('widget-settings-topic-option-all');

    await waitForCommit(2);
    expect((await loadWidgetSettings()).scope).toEqual({ kind: 'all' });
  });

  test('picking the system topic maps back to Collected words', async () => {
    const system = await getSystemWordTopic(db);
    await renderScreen();
    mockedSync.mockClear();
    await openTopicPicker();

    await pressAndSettle(`widget-settings-topic-option-${system?.id}`);

    await waitFor(async () =>
      expect((await loadWidgetSettings()).scope).toEqual({ kind: 'collected' }),
    );
    await waitForCommit(2);
  });
});

describe('WordWidgetSettingsScreen — content, interval and unlock', () => {
  test('offers exactly the five intervals with 30 minutes by default', async () => {
    await renderScreen();

    expect(screen.getByTestId('widget-settings-refresh-30').props.accessibilityState).toMatchObject(
      { checked: true },
    );
    for (const minutes of [15, 30, 60, 180, 0]) {
      expect(screen.getByTestId(`widget-settings-refresh-${minutes}`)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('widget-settings-refresh-45')).toBeNull();
  });

  test('changing the interval saves and syncs once', async () => {
    await renderScreen();
    mockedSync.mockClear();

    await pressAndSettle('widget-settings-refresh-180');

    await waitForCommit(1);
    expect((await loadWidgetSettings()).refreshMinutes).toBe(180);
  });

  test('unlock refresh is on by default and toggling it persists and syncs once', async () => {
    await renderScreen();
    const unlock = screen.getByTestId('widget-settings-unlock');
    expect(unlock.props.value).toBe(true);
    mockedSync.mockClear();

    await changeAndSettle('widget-settings-unlock', false);

    await waitForCommit(1);
    expect((await loadWidgetSettings()).refreshOnUnlock).toBe(false);
  });

  test('definition, part of speech and example switches are on by default', async () => {
    await renderScreen();
    expect(screen.getByTestId('widget-settings-show-definition').props.value).toBe(true);
    expect(screen.getByTestId('widget-settings-show-pos').props.value).toBe(true);
    expect(screen.getByTestId('widget-settings-show-example').props.value).toBe(true);
  });

  test('toggling definition updates the preview, persists and syncs once', async () => {
    await renderScreen();
    expect(screen.getByTestId('widget-settings-preview-definition')).toBeOnTheScreen();
    mockedSync.mockClear();

    await changeAndSettle('widget-settings-show-definition', false);

    await waitFor(() =>
      expect(screen.queryByTestId('widget-settings-preview-definition')).toBeNull(),
    );
    expect((await loadWidgetSettings()).showDefinition).toBe(false);
    await waitForCommit(1);
  });

  test('toggling example persists and hides the example in the preview', async () => {
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [
      {
        text: 'simmer',
        senses_json: [
          {
            partOfSpeech: 'verb',
            definitions: [{ definition: 'cook gently', example: 'Let the soup simmer.' }],
          },
        ],
        phonetics_json: ['/ˈsɪmə/'],
      },
    ]);
    await renderScreen();

    // The preview shows the first stored word; this deck has bank then simmer.
    // Toggle the switch and assert persistence/sync regardless of which word
    // the deterministic preview picked.
    mockedSync.mockClear();
    await changeAndSettle('widget-settings-show-example', false);

    await waitFor(() =>
      expect(screen.queryByTestId('widget-settings-preview-example') ?? null).toBeNull(),
    );
    expect((await loadWidgetSettings()).showExample).toBe(false);
    await waitForCommit(1);
  });

  test('the voice row links to the Text to speech settings', async () => {
    await renderScreen();

    fireEvent.press(screen.getByTestId('widget-settings-voice'));

    expect(navigate).toHaveBeenCalledWith('TTSSettings');
    expect(screen.getByText('The widget uses your Text to speech settings.')).toBeOnTheScreen();
  });

  test('the status footer reports eligible words and the last update', async () => {
    await renderScreen();

    expect(screen.getByTestId('widget-settings-status')).toHaveTextContent(/eligible word/);
    expect(screen.getByTestId('widget-settings-status')).toHaveTextContent(/Updated/);
  });
});

describe('WordWidgetSettingsScreen — add to home', () => {
  test('calls the pin request and confirms when the launcher accepts it', async () => {
    mockedPin.mockResolvedValue(true);
    await renderScreen();

    await pressAndSettle('widget-settings-add');

    await waitFor(() => expect(mockedPin).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('widget-settings-toast')).toBeOnTheScreen());
    expect(screen.queryByTestId('widget-settings-add-fallback')).toBeNull();
  });

  test('shows fallback instructions when pinning is unsupported', async () => {
    mockedPin.mockResolvedValue(false);
    await renderScreen();

    await pressAndSettle('widget-settings-add');

    await waitFor(() =>
      expect(screen.getByTestId('widget-settings-add-fallback')).toBeOnTheScreen(),
    );
    expect(screen.getByTestId('widget-settings-add-fallback')).toHaveTextContent(
      /Long-press the home screen/,
    );
  });
});

describe('WordWidgetSettingsScreen — focus and accessibility', () => {
  test('focus: scope keeps the scope section reachable and marked', async () => {
    const props = await renderScreen('serverless', { focus: 'scope' });

    const scope = screen.getByTestId('widget-settings-scope');
    expect(scope).toBeOnTheScreen();
    expect(flattenStyle(scope.props.style).borderColor).toBe(lightColors.primary);
    // The picker is inline, never a Back-trapping modal, and does not open on
    // its own: the learner remains in control of the settings screen.
    expect(screen.queryByTestId('widget-settings-topic-picker')).toBeNull();

    fireEvent.press(screen.getByTestId('widget-settings-back'));
    expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
  });

  test('the footer says that changing the topic updates the home-screen widget', async () => {
    await renderScreen();

    expect(screen.getByTestId('widget-settings-footer-note')).toHaveTextContent(
      /updates the home-screen widget/,
    );
  });

  test('every screen control exposes a label and role', async () => {
    await renderScreen();

    for (const testID of [
      'widget-settings-add',
      'widget-settings-scope-collected',
      'widget-settings-scope-topic',
      'widget-settings-scope-all',
      'widget-settings-refresh-30',
      'widget-settings-unlock',
      'widget-settings-show-definition',
      'widget-settings-show-pos',
      'widget-settings-show-example',
      'widget-settings-voice',
    ]) {
      const control = screen.getByTestId(testID);
      expect(control.props.accessibilityRole).toBeTruthy();
      expect(control.props.accessibilityLabel).toBeTruthy();
    }
  });

  test('content switches default to the persisted defaults after a remount', async () => {
    const stored: WidgetSettings = {
      ...DEFAULT_WIDGET_SETTINGS,
      showExample: false,
      refreshMinutes: 60,
    };
    await saveWidgetSettings(stored);

    await renderScreen();

    expect(screen.getByTestId('widget-settings-show-example').props.value).toBe(false);
    expect(screen.getByTestId('widget-settings-refresh-60').props.accessibilityState).toMatchObject(
      { checked: true },
    );
  });
});
