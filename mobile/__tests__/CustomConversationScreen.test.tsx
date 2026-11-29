import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DeviceEventEmitter, StyleSheet } from 'react-native';

import { LocalConversationRepository } from '../src/db/conversationRepository';
import { getLocalDatabase } from '../src/db/database';
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { CustomConversationScreenProps } from '../src/navigation/types';
import { CustomConversationScreen } from '../src/screens/CustomConversationScreen';
import { createProviderClient } from '../src/serverless/providerRegistry';
import { loadServerlessConfig } from '../src/serverless/settings';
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
const complete = jest.fn();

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
  return StyleSheet.flatten(screen.getByTestId('custom-conversation-screen').props.style)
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

function navigationDouble() {
  return {
    goBack: jest.fn(),
    replace: jest.fn(),
  } as unknown as CustomConversationScreenProps['navigation'];
}

async function renderScreen(sessionId?: number) {
  const navigation = navigationDouble();
  const view = await render(
    <ThemeProvider>
      <CustomConversationScreen
        navigation={navigation}
        route={{
          key: 'custom-test',
          name: 'CustomConversation',
          params: sessionId === undefined ? undefined : { sessionId },
        }}
      />
    </ThemeProvider>,
  );
  return { navigation, view };
}

describe('CustomConversationScreen', () => {
  let db: SqlDriver;
  let repository: LocalConversationRepository;

  beforeEach(async () => {
    jest.clearAllMocks();
    safeArea.__resetSafeAreaInsets();
    db = await openSqlJsDriver();
    await migrateDatabase(db);
    repository = new LocalConversationRepository(async () => db);
    mockedGetDatabase.mockResolvedValue(db);
    mockedCreateProviderClient.mockReturnValue({ complete } as never);
  });

  afterEach(async () => {
    safeArea.__resetSafeAreaInsets();
    await db.close();
  });

  it('uses ScreenTitleBar and starts with a clear empty/disabled state', async () => {
    await renderScreen();

    expect(screen.getByText('Custom conversation')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-conversation-back')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-empty')).toHaveTextContent(/Add the AI's first line/);
    expect(screen.getByTestId('custom-validation')).toHaveTextContent(/at least 2 messages/);
    expect(screen.getByTestId('custom-save').props.accessibilityState.disabled).toBe(true);
  });

  it('adds alternating roles on the correct sides and focuses the newest input', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByTestId('custom-add-assistant'));
    expect(screen.getByText('AI')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-message-input--1').props.autoFocus).toBe(true);
    expect(screen.getByTestId('custom-add-assistant').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('custom-add-user').props.accessibilityState.disabled).toBe(false);
    expect(
      StyleSheet.flatten(screen.getByTestId('custom-message-bubble--1').props.style).alignSelf,
    ).toBe('flex-start');

    await fireEvent.press(screen.getByTestId('custom-add-user'));
    expect(screen.getByText('You')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-message-input--2').props.autoFocus).toBe(true);
    expect(screen.getByTestId('custom-add-user').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('custom-add-assistant').props.accessibilityState.disabled).toBe(
      false,
    );
    expect(
      StyleSheet.flatten(screen.getByTestId('custom-message-bubble--2').props.style).alignSelf,
    ).toBe('flex-end');
  });

  it('deleting a turn removes it and re-enables the matching add path', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('custom-add-assistant'));
    await fireEvent.changeText(screen.getByTestId('custom-message-input--1'), 'Welcome.');
    await fireEvent.press(screen.getByTestId('custom-add-user'));
    await fireEvent.changeText(screen.getByTestId('custom-message-input--2'), 'Thank you.');

    await fireEvent.press(screen.getByTestId('custom-delete--2'));

    expect(screen.queryByTestId('custom-message--2')).toBeNull();
    expect(screen.getByTestId('custom-add-user').props.accessibilityState.disabled).toBe(false);
    expect(screen.getByTestId('custom-add-assistant').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('custom-save').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('custom-validation')).toHaveTextContent(/at least 2 messages/);
  });

  it('keeps Save disabled for blank messages and explains the validation failure', async () => {
    await renderScreen();
    await fireEvent.press(screen.getByTestId('custom-add-assistant'));
    await fireEvent.changeText(screen.getByTestId('custom-message-input--1'), 'How can I help?');
    await fireEvent.press(screen.getByTestId('custom-add-user'));

    expect(screen.getByTestId('custom-save').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('custom-validation')).toHaveTextContent(/Every message needs text/);

    await fireEvent.changeText(screen.getByTestId('custom-message-input--2'), 'I need directions.');
    expect(screen.getByTestId('custom-save').props.accessibilityState.disabled).toBe(false);
    expect(screen.queryByTestId('custom-validation')).toBeNull();
  });

  it('creates a custom session and all messages atomically without any AI seam', async () => {
    const { navigation } = await renderScreen();
    await fireEvent.changeText(
      screen.getByTestId('custom-situation-input'),
      'Ordering breakfast at a hotel',
    );
    await fireEvent.press(screen.getByTestId('custom-add-assistant'));
    await fireEvent.changeText(
      screen.getByTestId('custom-message-input--1'),
      'Good morning. What would you like for breakfast?',
    );
    await fireEvent.press(screen.getByTestId('custom-add-user'));
    await fireEvent.changeText(
      screen.getByTestId('custom-message-input--2'),
      'I would like eggs and toast, please.',
    );

    await fireEvent.press(screen.getByTestId('custom-save'));
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Chat', { sessionId: 1 }));

    const [session] = await repository.listSessions();
    expect(session).toMatchObject({
      kind: 'custom',
      title: 'Custom conversation',
      topic: 'Ordering breakfast at a hotel',
      topic_hint: '',
      mock_brief_json: null,
    });
    expect((await repository.listMessages(session.id)).map(message => message.content)).toEqual([
      'Good morning. What would you like for breakfast?',
      'I would like eggs and toast, please.',
    ]);
    expect(mockedLoadConfig).not.toHaveBeenCalled();
    expect(mockedCreateProviderClient).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('loads a custom session, persists edited text and keeps its row metadata', async () => {
    const created = await repository.createConversationWithMessages(
      {
        kind: 'custom',
        title: 'Hotel breakfast',
        topic: 'Ordering breakfast',
        learning_level: 'B1',
      },
      [
        { role: 'assistant', content: 'What would you like?' },
        { role: 'user', content: 'Eggs, please.' },
      ],
    );
    const metadataBefore = await repository.readSession(created.session.id);
    const { navigation } = await renderScreen(created.session.id);

    expect(await screen.findByText('Edit conversation')).toBeOnTheScreen();
    await screen.findByTestId(`custom-message-input-${created.messages[1].id}`);
    expect(screen.getByTestId('custom-title-input').props.value).toBe('Hotel breakfast');
    expect(screen.getByTestId('custom-title-input').props.editable).toBe(false);
    await fireEvent.changeText(
      screen.getByTestId(`custom-message-input-${created.messages[1].id}`),
      'Scrambled eggs and whole-wheat toast, please.',
    );

    await fireEvent.press(screen.getByTestId('custom-save'));
    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith('Chat', { sessionId: created.session.id }),
    );

    expect(await repository.readSession(created.session.id)).toEqual(metadataBefore);
    expect(
      (await repository.listMessages(created.session.id)).map(message => message.content),
    ).toEqual(['What would you like?', 'Scrambled eggs and whole-wheat toast, please.']);
    expect(mockedLoadConfig).not.toHaveBeenCalled();
    expect(mockedCreateProviderClient).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('rejects a non-custom session and offers a way back', async () => {
    const ordinary = await repository.createSession({ title: 'Normal chat', kind: 'chat' });
    const { navigation } = await renderScreen(ordinary.id);

    expect(await screen.findByTestId('custom-error')).toHaveTextContent(
      'Only custom conversations can be edited here.',
    );
    expect(screen.queryByTestId('custom-add-bar')).toBeNull();
    await fireEvent.press(screen.getByTestId('custom-error-back'));
    expect(navigation.goBack).toHaveBeenCalled();
  });

  it('lifts the whole builder above the keyboard and restores it on dismissal', async () => {
    // Edge-to-edge Android does not resize the window for the keyboard, so the
    // screen must lift its own shell by the overlap between its bottom edge and
    // the keyboard top, offset by the status-bar inset the app applies above it.
    safeArea.__setSafeAreaInsets({ top: 24, bottom: 12 });
    await renderScreen();

    expect(shellPaddingBottom()).toBe(0);

    await fireEvent(screen.getByTestId('custom-conversation-screen'), 'layout', {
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
    // The bubbles, the add controls and Save stay mounted while lifted.
    expect(screen.getByTestId('custom-add-bar')).toBeOnTheScreen();
    expect(screen.getByTestId('custom-save')).toBeOnTheScreen();

    await emitKeyboard('keyboardWillHide', {
      screenX: 0,
      screenY: 0,
      width: 400,
      height: 0,
    });
    await waitFor(() => expect(shellPaddingBottom()).toBe(0));
  });
});
