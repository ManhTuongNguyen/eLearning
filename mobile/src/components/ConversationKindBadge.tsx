/** Compact, non-interactive label for local mock/custom conversations. */
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { SessionKind } from '../db/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

export function ConversationKindBadge({ kind }: { kind: SessionKind | undefined }) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (kind === undefined || kind === 'chat') {
    return null;
  }
  const mock = kind === 'mock';
  const text = mock ? 'Mock' : 'Custom';
  return (
    <View
      accessible
      accessibilityLabel={`${text} conversation`}
      style={[styles.badge, mock ? styles.mockBadge : styles.customBadge]}
      testID={`conversation-kind-badge-${kind}`}>
      <Text
        numberOfLines={1}
        style={[styles.text, mock ? styles.mockText : styles.customText]}>
        {text}
      </Text>
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    badge: {
      flexShrink: 0,
      alignSelf: 'center',
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 7,
      // Keep the pill no taller than the existing 16pt title line, so adding
      // a kind never changes the row/topic-bar height.
      paddingVertical: 1,
    },
    mockBadge: { backgroundColor: c.accentSoft, borderColor: c.primary },
    customBadge: { backgroundColor: c.surface, borderColor: c.borderStrong },
    text: { fontSize: 11, lineHeight: 14, fontWeight: '700' },
    mockText: { color: c.primary },
    customText: { color: c.textSecondary },
  });
}
