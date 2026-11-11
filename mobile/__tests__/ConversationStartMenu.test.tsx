import { act, fireEvent, render, screen } from '@testing-library/react-native';

import {
  ConversationStartMenu,
  type ConversationStartOption,
} from '../src/components/ConversationStartMenu';
import { ThemeProvider } from '../src/theme/ThemeContext';

interface Overrides {
  visible?: boolean;
  serverless?: boolean;
  onClose?: () => void;
  onSelect?: (option: ConversationStartOption) => void;
}

async function renderMenu(overrides: Overrides = {}) {
  return render(
    <ThemeProvider>
      <ConversationStartMenu
        visible={overrides.visible ?? true}
        serverless={overrides.serverless ?? true}
        onClose={overrides.onClose ?? (() => undefined)}
        onSelect={overrides.onSelect ?? (() => undefined)}
      />
    </ThemeProvider>,
  );
}

describe('ConversationStartMenu', () => {
  it('renders nothing while closed', async () => {
    await renderMenu({ visible: false });
    expect(screen.queryByTestId('chat-menu-modal')).toBeNull();
  });

  it('shows all three labelled options in serverless mode', async () => {
    await renderMenu();

    const expected = [
      [
        'conversation-menu-new',
        'New conversation. Chat with the AI tutor about a topic or your questions.',
      ],
      [
        'conversation-menu-mock',
        'New mock conversation. Let the AI write a detailed dialogue from a situation.',
      ],
      [
        'conversation-menu-custom',
        'New custom conversation. Type both sides of a dialogue yourself.',
      ],
    ] as const;
    for (const [testID, label] of expected) {
      const row = screen.getByTestId(testID);
      expect(row.props.accessibilityRole).toBe('button');
      expect(row.props.accessibilityLabel).toBe(label);
    }
    expect(screen.getByTestId('conversation-menu-content').props.accessibilityViewIsModal).toBe(
      true,
    );
  });

  it('closes before reporting a selected option', async () => {
    const calls: string[] = [];
    await renderMenu({
      onClose: () => calls.push('close'),
      onSelect: option => calls.push(option),
    });

    await fireEvent.press(screen.getByTestId('conversation-menu-mock'));

    expect(calls).toEqual(['close', 'mock']);
  });

  it('closes from Close, the backdrop and Android back', async () => {
    const onClose = jest.fn();
    await renderMenu({ onClose });

    await fireEvent.press(screen.getByTestId('conversation-menu-close'));
    await fireEvent.press(screen.getByTestId('chat-menu-backdrop'));
    await act(async () => {
      screen.getByTestId('chat-menu-modal').props.onRequestClose();
    });

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('shows only the standard option and an explanation in server mode', async () => {
    await renderMenu({ serverless: false });

    expect(screen.getByTestId('conversation-menu-new')).toBeOnTheScreen();
    expect(screen.queryByTestId('conversation-menu-mock')).toBeNull();
    expect(screen.queryByTestId('conversation-menu-custom')).toBeNull();
    expect(screen.getByTestId('conversation-menu-server-note')).toHaveTextContent(
      /need serverless mode/i,
    );
  });
});
