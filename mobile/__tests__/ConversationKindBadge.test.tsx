import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ConversationKindBadge } from '../src/components/ConversationKindBadge';
import { ThemeProvider } from '../src/theme/ThemeContext';

async function renderBadge(kind: 'chat' | 'mock' | 'custom') {
  return render(
    <ThemeProvider>
      <ConversationKindBadge kind={kind} />
    </ThemeProvider>,
  );
}

describe('ConversationKindBadge', () => {
  it('renders nothing for a normal chat', async () => {
    await renderBadge('chat');
    expect(screen.queryByTestId(/conversation-kind-badge-/)).toBeNull();
  });

  it.each([
    ['mock', 'Mock', 'Mock conversation'],
    ['custom', 'Custom', 'Custom conversation'],
  ] as const)(
    'renders a non-wrapping %s badge with an accessible label',
    async (kind, text, label) => {
      await renderBadge(kind);
      const badge = screen.getByTestId(`conversation-kind-badge-${kind}`);
      expect(badge).toHaveTextContent(text);
      expect(badge.props.accessibilityLabel).toBe(label);
      expect(StyleSheet.flatten(badge.props.style).flexShrink).toBe(0);
    },
  );
});
