import { act, fireEvent, render, screen } from '@testing-library/react-native';

import {
  ConversationStartMenu,
  type ConversationStartOption,
} from '../src/components/ConversationStartMenu';
import { ThemeProvider } from '../src/theme/ThemeContext';

interface Overrides {
  visible?: boolean;
  serverless?: boolean;
  editEnabled?: boolean;
  onClose?: () => void;
  onSelect?: (option: ConversationStartOption) => void;
  onEdit?: () => void;
}

async function renderMenu(overrides: Overrides = {}) {
  return render(
    <ThemeProvider>
      <ConversationStartMenu
        visible={overrides.visible ?? true}
        anchor={{ x: 320, y: 80 }}
        serverless={overrides.serverless ?? true}
        editEnabled={overrides.editEnabled}
        onClose={overrides.onClose ?? (() => undefined)}
        onSelect={overrides.onSelect ?? (() => undefined)}
        onEdit={overrides.onEdit}
      />
    </ThemeProvider>,
  );
}

describe('ConversationStartMenu', () => {
  it('renders nothing while closed', async () => {
    await renderMenu({ visible: false });
    expect(screen.queryByTestId('conversation-menu')).toBeNull();
  });

  it('shows all three labelled options in serverless mode', async () => {
    await renderMenu();

    const expected = [
      ['conversation-menu-new', 'New conversation'],
      ['conversation-menu-mock', 'New mock conversation'],
      ['conversation-menu-custom', 'New custom conversation'],
    ] as const;
    expect(screen.getAllByRole('menuitem').map(item => item.props.testID)).toEqual(
      expected.map(([testID]) => testID),
    );
    for (const [testID, label] of expected) {
      const row = screen.getByTestId(testID);
      expect(row.props.accessibilityRole).toBe('menuitem');
      expect(row.props.accessibilityLabel).toBe(label);
      expect(row).toHaveTextContent(label);
    }
    expect(screen.getByTestId('conversation-menu-sheet').props.accessibilityViewIsModal).toBe(true);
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

  it('closes from the backdrop and Android back', async () => {
    const onClose = jest.fn();
    await renderMenu({ onClose });

    await fireEvent.press(screen.getByTestId('conversation-menu-backdrop'));
    await act(async () => {
      screen.getByTestId('conversation-menu').props.onRequestClose();
    });

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('shows only the standard creation option in server mode', async () => {
    await renderMenu({ serverless: false });

    expect(screen.getByTestId('conversation-menu-new')).toBeOnTheScreen();
    expect(screen.queryByTestId('conversation-menu-mock')).toBeNull();
    expect(screen.queryByTestId('conversation-menu-custom')).toBeNull();
  });

  it('puts Edit after New conversation for an open custom conversation', async () => {
    const calls: string[] = [];
    await renderMenu({
      editEnabled: true,
      onClose: () => calls.push('close'),
      onEdit: () => calls.push('edit'),
    });

    const items = screen.getAllByRole('menuitem');
    expect(items.map(item => item.props.testID)).toEqual([
      'conversation-menu-new',
      'conversation-menu-edit',
      'conversation-menu-mock',
      'conversation-menu-custom',
    ]);
    expect(screen.getByTestId('conversation-menu-edit').props.accessibilityLabel).toBe(
      'Edit conversation',
    );
    expect(screen.getByTestId('conversation-menu-edit')).toHaveTextContent(/Edit conversation/);
    await fireEvent.press(screen.getByTestId('conversation-menu-edit'));
    expect(calls).toEqual(['close', 'edit']);
  });
});
