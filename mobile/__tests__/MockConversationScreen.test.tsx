import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DeviceEventEmitter, StyleSheet } from 'react-native';

import {
  MOCK_DEFAULT_LENGTH,
  MOCK_LENGTH_STEP,
  MOCK_MAX_MESSAGES,
  MOCK_MAX_SITUATION_CHARS,
  MOCK_MIN_MESSAGES,
} from '../src/conversation/mockBrief';
import { LocalConversationRepository } from '../src/db/conversationRepository';
import { getLocalDatabase } from '../src/db/database';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { MockConversationScreenProps } from '../src/navigation/types';
import { MockConversationScreen } from '../src/screens/MockConversationScreen';
import { createProviderClient } from '../src/serverless/providerRegistry';
import { loadServerlessConfig } from '../src/serverless/settings';
import type { CompletionRequest, CompletionResult, LLMClientConfig } from '../src/serverless/types';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

jest.mock('../src/db/database', () => ({
  getLocalDatabase: jest.fn(),
}));
jest.mock('../src/serverless/providerRegistry', () => ({
  createProviderClient: jest.fn(),
}));
jest.mock('../src/serverless/settings', () => ({
  loadServerlessConfig: jest.fn(),
}));

const mockedGetDatabase = jest.mocked(getLocalDatabase);
const mockedCreateProviderClient = jest.mocked(createProviderClient);
const mockedLoadConfig = jest.mocked(loadServerlessConfig);

/**
 * Test seam from jest.setup.js: pretend the device reports different bar
 * geometry (the real insets reach the screen through useSafeAreaInsets).
 */
const safeArea = jest.requireMock('react-native-safe-area-context') as {
  __setSafeAreaInsets: (patch: { top?: number; bottom?: number }) => void;
  __resetSafeAreaInsets: () => void;
};

/** Current bottom padding of the keyboard-avoiding screen shell, read fresh. */
function shellPaddingBottom(): unknown {
  return StyleSheet.flatten(screen.getByTestId('mock-conversation-screen').props.style)
    .paddingBottom;
}

/** Push one keyboard event through the OS event seam, like a device would. */
async function emitKeyboard(
  name: 'keyboardWillShow' | 'keyboardWillHide',
  endCoordinates: { screenX: number; screenY: number; width: number; height: number },
) {
  await act(async () => {
    DeviceEventEmitter.emit(name, { duration: 0, easing: 'keyboard', endCoordinates });
    await Promise.resolve();
  });
}

const CONFIG: LLMClientConfig = {
  apiKey: 'secret-test-key',
  primaryModel: 'vendor/model-a',
  provider: 'openrouter',
};

const OUTLINE = {
  title: 'Frontend Interview',
  scene: 'A candidate interviews for a frontend role.',
  learner_role: 'candidate',
  ai_role: 'interviewer',
  goal: 'Explain experience clearly.',
  question_asker: 'assistant',
  beats: ['Introductions', 'Recent project'],
  questions_to_cover: ['What did you build?'],
};

function turns(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? 'assistant' : 'user',
    content: `Detailed spoken turn ${index + 1}.`,
  }));
}

function completion(text: string): CompletionResult {
  return {
    text,
    model: 'vendor/model-a',
    finishReason: 'stop',
    requestId: null,
  };
}

function conversation(count: number): CompletionResult {
  return completion(
    JSON.stringify({
      title: 'Interview practice',
      topic: 'A detailed practice interview.',
      turns: turns(count),
    }),
  );
}

function deferredCompletion() {
  let resolve: (value: CompletionResult) => void = () => undefined;
  const promise = new Promise<CompletionResult>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

function providerWith(complete: (request: CompletionRequest) => Promise<CompletionResult>) {
  mockedCreateProviderClient.mockReturnValue({ complete } as never);
}

function navigationDouble() {
  const listeners = new Map<string, Set<() => void>>();
  const navigation = {
    goBack: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    addListener: jest.fn((event: string, listener: () => void) => {
      const eventListeners = listeners.get(event) ?? new Set<() => void>();
      eventListeners.add(listener);
      listeners.set(event, eventListeners);
      return () => eventListeners.delete(listener);
    }),
  } as unknown as MockConversationScreenProps['navigation'];
  return {
    navigation,
    emit(event: string) {
      for (const listener of listeners.get(event) ?? []) {
        listener();
      }
    },
  };
}

async function renderScreen() {
  const nav = navigationDouble();
  const view = await render(
    <ThemeProvider>
      <MockConversationScreen
        navigation={nav.navigation}
        route={{ key: 'mock-test', name: 'MockConversation', params: undefined }}
      />
    </ThemeProvider>,
  );
  return { ...nav, view };
}

describe('MockConversationScreen', () => {
  let db: SqlDriver;
  let repository: LocalConversationRepository;

  beforeEach(async () => {
    jest.clearAllMocks();
    safeArea.__resetSafeAreaInsets();
    db = await openSqlJsDriver();
    await migrateDatabase(db);
    repository = new LocalConversationRepository(async () => db);
    mockedGetDatabase.mockResolvedValue(db);
    mockedLoadConfig.mockResolvedValue(CONFIG);
  });

  afterEach(async () => {
    safeArea.__resetSafeAreaInsets();
    await db.close();
  });

  it('uses ScreenTitleBar and starts with an approximate 12-message slider', async () => {
    await renderScreen();
    await waitFor(() => expect(mockedLoadConfig).toHaveBeenCalled());

    expect(screen.getByText('New mock conversation')).toBeOnTheScreen();
    expect(screen.getByTestId('mock-conversation-back')).toBeOnTheScreen();
    expect(screen.getByTestId('mock-length-value')).toHaveTextContent('About 12 messages');
    expect(screen.getByTestId('mock-request-hint')).toHaveTextContent('1 AI request');
    const slider = screen.getByTestId('mock-length-slider');
    expect(slider.props.value).toBe(MOCK_DEFAULT_LENGTH);
    expect(slider.props.minimumValue).toBe(MOCK_MIN_MESSAGES);
    expect(slider.props.maximumValue).toBe(MOCK_MAX_MESSAGES);
    expect(slider.props.step).toBe(MOCK_LENGTH_STEP);
    expect(slider.props.accessibilityLabel).toContain('Approximate');
    expect(screen.getByTestId('mock-situation-input').props.maxLength).toBe(
      MOCK_MAX_SITUATION_CHARS,
    );
    expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(true);
  });

  it('snaps live slider values and switches the visible request budget at 14', async () => {
    await renderScreen();
    const slider = screen.getByTestId('mock-length-slider');

    await act(async () => {
      slider.props.onValueChange(13);
    });
    expect(screen.getByTestId('mock-length-value')).toHaveTextContent('About 14 messages');
    expect(screen.getByTestId('mock-request-hint')).toHaveTextContent(/2 AI requests/i);
    expect(screen.getByTestId('mock-length-slider').props.value % 2).toBe(0);

    await act(async () => {
      screen.getByTestId('mock-length-slider').props.onValueChange(12);
    });
    expect(screen.getByTestId('mock-length-value')).toHaveTextContent('About 12 messages');
    expect(screen.getByTestId('mock-request-hint')).toHaveTextContent('1 AI request');
  });

  it('keeps Generate disabled without a situation and enables it for valid input', async () => {
    await renderScreen();
    await waitFor(() => expect(mockedLoadConfig).toHaveBeenCalled());

    await fireEvent.changeText(screen.getByTestId('mock-situation-input'), '   ');
    expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(
      screen.getByTestId('mock-situation-input'),
      'I am preparing for an interview.',
    );
    await waitFor(() =>
      expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(false),
    );
  });

  it('shows an unconfigured notice, disables generation and opens provider settings', async () => {
    mockedLoadConfig.mockResolvedValue(null);
    const { navigation } = await renderScreen();
    await screen.findByTestId('mock-provider-notice');
    await fireEvent.changeText(
      screen.getByTestId('mock-situation-input'),
      'A customer support call',
    );

    expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('mock-provider-settings'));
    expect(navigation.navigate).toHaveBeenCalledWith('AIProviderSettings');
  });

  it('runs one request at length 8, shows progress, blocks double-start and persists', async () => {
    const pending = deferredCompletion();
    const complete = jest.fn(() => pending.promise);
    providerWith(complete);
    const { navigation } = await renderScreen();
    await fireEvent.changeText(
      screen.getByTestId('mock-situation-input'),
      'I am interviewing for a frontend role.',
    );
    await fireEvent.changeText(
      screen.getByTestId('mock-extra-input'),
      'Ask about my recent React project.',
    );
    await act(async () => {
      screen.getByTestId('mock-length-slider').props.onValueChange(8);
    });
    await waitFor(() =>
      expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(false),
    );

    await fireEvent.press(screen.getByTestId('mock-generate'));
    expect(screen.getByTestId('mock-progress')).toHaveTextContent('Writing the conversation…');
    expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('mock-generate'));
    expect(complete).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve(conversation(8));
    });
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Chat', { sessionId: 1 }));

    expect(complete).toHaveBeenCalledTimes(1);
    const [session] = await repository.listSessions();
    expect(session).toMatchObject({
      kind: 'mock',
      title: 'Interview practice',
      topic: 'A detailed practice interview.',
      topic_hint: 'Ask about my recent React project.',
    });
    expect(await repository.listMessages(session.id)).toHaveLength(8);
  });

  it('runs outline then conversation at length 20 and reports both progress steps', async () => {
    const outlinePending = deferredCompletion();
    const conversationPending = deferredCompletion();
    const complete = jest
      .fn<Promise<CompletionResult>, [CompletionRequest]>()
      .mockReturnValueOnce(outlinePending.promise)
      .mockReturnValueOnce(conversationPending.promise);
    providerWith(complete);
    const { navigation } = await renderScreen();
    await fireEvent.changeText(
      screen.getByTestId('mock-situation-input'),
      'I have a detailed job interview.',
    );
    await act(async () => {
      screen.getByTestId('mock-length-slider').props.onValueChange(20);
    });
    await waitFor(() =>
      expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(false),
    );

    await fireEvent.press(screen.getByTestId('mock-generate'));
    expect(screen.getByTestId('mock-progress')).toHaveTextContent('Writing an outline…');
    await act(async () => {
      outlinePending.resolve(completion(JSON.stringify(OUTLINE)));
    });
    await waitFor(() =>
      expect(screen.getByTestId('mock-progress')).toHaveTextContent('Writing the conversation…'),
    );
    expect(complete).toHaveBeenCalledTimes(2);

    await act(async () => {
      conversationPending.resolve(conversation(20));
    });
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Chat', { sessionId: 1 }));
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('shows a generation error, preserves input, writes nothing and retries fresh', async () => {
    const complete = jest
      .fn<Promise<CompletionResult>, [CompletionRequest]>()
      .mockResolvedValueOnce(completion('not json'))
      .mockResolvedValueOnce(completion('{"turns":[]}'))
      .mockResolvedValueOnce(conversation(8));
    providerWith(complete);
    const { navigation } = await renderScreen();
    const situation = 'I need to talk to my doctor about recurring headaches.';
    const extra = 'Ask what symptoms I should track.';
    await fireEvent.changeText(screen.getByTestId('mock-situation-input'), situation);
    await fireEvent.changeText(screen.getByTestId('mock-extra-input'), extra);
    await act(async () => {
      screen.getByTestId('mock-length-slider').props.onValueChange(8);
    });
    await waitFor(() =>
      expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(false),
    );

    await fireEvent.press(screen.getByTestId('mock-generate'));
    expect(await screen.findByTestId('mock-error')).toHaveTextContent(/Please try again/i);
    expect(screen.getByTestId('mock-situation-input').props.value).toBe(situation);
    expect(screen.getByTestId('mock-extra-input').props.value).toBe(extra);
    expect(await repository.listSessions()).toEqual([]);

    await fireEvent.press(screen.getByTestId('mock-retry'));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Chat', { sessionId: 1 }));
    expect(complete).toHaveBeenCalledTimes(3);
    expect(await repository.listSessions()).toHaveLength(1);
  });

  it('ignores a late result after leaving and does not persist it', async () => {
    const pending = deferredCompletion();
    providerWith(jest.fn(() => pending.promise));
    const { emit, view } = await renderScreen();
    await fireEvent.changeText(
      screen.getByTestId('mock-situation-input'),
      'A late conversation result',
    );
    await waitFor(() =>
      expect(screen.getByTestId('mock-generate').props.accessibilityState.disabled).toBe(false),
    );
    await fireEvent.press(screen.getByTestId('mock-generate'));

    await act(async () => {
      emit('blur');
      await view.unmount();
      pending.resolve(conversation(12));
      await Promise.resolve();
    });

    await waitFor(async () => expect(await repository.listSessions()).toEqual([]));
  });

  it('lifts the whole form above the keyboard and restores it on dismissal', async () => {
    // Edge-to-edge Android does not resize the window for the keyboard, so the
    // screen must lift its own shell by the overlap between its bottom edge and
    // the keyboard top, offset by the status-bar inset the app applies above it.
    safeArea.__setSafeAreaInsets({ top: 24, bottom: 12 });
    await renderScreen();
    await waitFor(() => expect(mockedLoadConfig).toHaveBeenCalled());

    expect(shellPaddingBottom()).toBe(0);

    await fireEvent(screen.getByTestId('mock-conversation-screen'), 'layout', {
      persist: () => {},
      nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 700 } },
    });
    await emitKeyboard('keyboardWillShow', {
      screenX: 0,
      screenY: 500,
      width: 400,
      height: 300,
    });

    await waitFor(() => expect(shellPaddingBottom()).toBe(700 - (500 - 24)));
    // The situation field and Generate action stay mounted while lifted.
    expect(screen.getByTestId('mock-situation-input')).toBeOnTheScreen();
    expect(screen.getByTestId('mock-generate')).toBeOnTheScreen();

    await emitKeyboard('keyboardWillHide', {
      screenX: 0,
      screenY: 0,
      width: 400,
      height: 0,
    });
    await waitFor(() => expect(shellPaddingBottom()).toBe(0));
  });
});
