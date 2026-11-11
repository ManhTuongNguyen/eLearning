/**
 * Message actions menu tests (SPEC TASK-060): role-driven action matrix
 * (Improve my English exists for user rows only; Suggest replies exists for
 * the latest assistant reply only, gated by `suggestRepliesAvailable`), the
 * TASK-AUDIT-016 mode gate that hides the server-only Select text entry,
 * dismissal through the Close control, backdrop tap and Android back, and
 * the accessibility surface (labeled buttons per action, accessibility modal
 * container).
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import type { MessageAction } from '../src/screens/MessageActionsMenu';
import { MessageActionsMenu } from '../src/screens/MessageActionsMenu';
import { ThemeProvider } from '../src/theme/ThemeContext';

interface MenuOverrides {
  visible?: boolean;
  role?: 'user' | 'assistant';
  vocabularyEnabled?: boolean;
  suggestRepliesAvailable?: boolean;
  aiActionsEnabled?: boolean;
  onClose?: () => void;
  onSelect?: (action: MessageAction) => void;
}

async function renderMenu(overrides: MenuOverrides = {}) {
  return render(
    <ThemeProvider>
      <MessageActionsMenu
        visible={overrides.visible ?? true}
        role={overrides.role ?? 'assistant'}
        vocabularyEnabled={overrides.vocabularyEnabled}
        suggestRepliesAvailable={overrides.suggestRepliesAvailable}
        aiActionsEnabled={overrides.aiActionsEnabled}
        onClose={overrides.onClose ?? (() => undefined)}
        onSelect={overrides.onSelect ?? (() => undefined)}
      />
    </ThemeProvider>,
  );
}

function visibleActionLabels(): string[] {
  return screen
    .getAllByTestId(/^chat-menu-/)
    .filter(element =>
      /^chat-menu-(suggest-replies|improve-english|select-text|copy|speak)$/.test(
        element.props.testID as string,
      ),
    )
    .map(element => element.props.accessibilityLabel as string);
}

describe('MessageActionsMenu', () => {
  it('renders nothing while closed', async () => {
    await renderMenu({ visible: false });

    expect(screen.queryByTestId('chat-menu-modal')).toBeNull();
    expect(screen.queryByTestId('chat-menu')).toBeNull();
  });

  it('shows assistant-message actions without the learner-only entries', async () => {
    await renderMenu({ role: 'assistant' });

    expect(visibleActionLabels()).toEqual(['Select text', 'Copy', 'Read aloud']);
    expect(screen.queryByTestId('chat-menu-suggest-replies')).toBeNull();
    expect(screen.queryByTestId('chat-menu-improve-english')).toBeNull();
  });

  it('offers Suggest replies on an assistant message only when it is the latest reply', async () => {
    await renderMenu({ role: 'assistant', suggestRepliesAvailable: true });

    expect(visibleActionLabels()).toEqual(['Suggest replies', 'Select text', 'Copy', 'Read aloud']);
  });

  it('never offers Suggest replies on a user message, even when flagged', async () => {
    await renderMenu({ role: 'user', suggestRepliesAvailable: true });

    expect(screen.queryByTestId('chat-menu-suggest-replies')).toBeNull();
  });

  it('shows user-message actions including Improve my English', async () => {
    await renderMenu({ role: 'user' });

    expect(visibleActionLabels()).toEqual([
      'Improve my English',
      'Select text',
      'Copy',
      'Read aloud',
    ]);
  });

  // TASK-AUDIT-016: serverless mode has no server vocabulary flow, so the
  // Select text entry disappears for both roles while the rest stay put.
  it('hides Select text when the vocabulary flow is unavailable (serverless)', async () => {
    await renderMenu({ role: 'user', vocabularyEnabled: false });
    expect(visibleActionLabels()).toEqual(['Improve my English', 'Copy', 'Read aloud']);
    expect(screen.queryByTestId('chat-menu-select-text')).toBeNull();

    await renderMenu({
      role: 'assistant',
      vocabularyEnabled: false,
      suggestRepliesAvailable: true,
    });
    expect(visibleActionLabels()).toEqual(['Suggest replies', 'Copy', 'Read aloud']);
    expect(screen.queryByTestId('chat-menu-select-text')).toBeNull();
  });

  it('hides provider-backed actions when AI actions are disabled', async () => {
    await renderMenu({
      role: 'assistant',
      suggestRepliesAvailable: true,
      aiActionsEnabled: false,
    });
    expect(visibleActionLabels()).toEqual(['Select text', 'Copy', 'Read aloud']);
    expect(screen.queryByTestId('chat-menu-suggest-replies')).toBeNull();

    await renderMenu({ role: 'user', aiActionsEnabled: false });
    expect(visibleActionLabels()).toEqual(['Select text', 'Copy', 'Read aloud']);
    expect(screen.queryByTestId('chat-menu-improve-english')).toBeNull();
  });

  it('exposes every action as a labeled button inside an accessibility modal', async () => {
    await renderMenu({ role: 'user' });

    for (const testId of [
      'chat-menu-improve-english',
      'chat-menu-select-text',
      'chat-menu-copy',
      'chat-menu-speak',
    ]) {
      const item = screen.getByTestId(testId);
      expect(item.props.accessibilityRole).toBe('button');
      expect(item.props.accessibilityLabel).toBeTruthy();
    }
    expect(screen.getByTestId('chat-menu-close').props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('chat-menu-content').props.accessibilityViewIsModal).toBe(true);
  });

  it('reports the selected action to the parent', async () => {
    const onSelect = jest.fn();
    await renderMenu({ role: 'user', onSelect });

    await fireEvent.press(screen.getByTestId('chat-menu-copy'));
    await fireEvent.press(screen.getByTestId('chat-menu-improve-english'));

    expect(onSelect).toHaveBeenNthCalledWith(1, 'copy');
    expect(onSelect).toHaveBeenNthCalledWith(2, 'improve-english');
  });

  it('dismisses through the Close control and the backdrop tap', async () => {
    const onClose = jest.fn();
    await renderMenu({ onClose });

    await fireEvent.press(screen.getByTestId('chat-menu-backdrop'));
    await fireEvent.press(screen.getByTestId('chat-menu-close'));

    // The sheet itself is not a dismissal surface; only its backdrop and
    // Close are. Two presses → exactly two close calls.
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('dismisses through the Android back button', async () => {
    const onClose = jest.fn();
    await renderMenu({ onClose });

    const modal = screen.getByTestId('chat-menu-modal');
    await act(async () => {
      modal.props.onRequestClose();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps every action inside the sheet when open', async () => {
    await renderMenu({ role: 'user' });

    const sheet = screen.getByTestId('chat-menu');
    expect(within(sheet).getByText('Improve my English')).toBeOnTheScreen();
    expect(within(sheet).getByText('Select text')).toBeOnTheScreen();
    expect(within(sheet).getByText('Copy')).toBeOnTheScreen();
    expect(within(sheet).getByText('Read aloud')).toBeOnTheScreen();
  });
});
