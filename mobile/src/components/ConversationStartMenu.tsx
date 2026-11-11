/** Bottom-sheet chooser for the three conversation creation paths. */
import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { Icon } from './Icon';

export type ConversationStartOption = 'new' | 'mock' | 'custom';

interface ConversationStartItem {
  option: ConversationStartOption;
  title: string;
  description: string;
  testID: string;
}

const ITEMS: readonly ConversationStartItem[] = [
  {
    option: 'new',
    title: 'New conversation',
    description: 'Chat with the AI tutor about a topic or your questions.',
    testID: 'conversation-menu-new',
  },
  {
    option: 'mock',
    title: 'New mock conversation',
    description: 'Let the AI write a detailed dialogue from a situation.',
    testID: 'conversation-menu-mock',
  },
  {
    option: 'custom',
    title: 'New custom conversation',
    description: 'Type both sides of a dialogue yourself.',
    testID: 'conversation-menu-custom',
  },
];

export interface ConversationStartMenuProps {
  visible: boolean;
  /** Mock/custom generation is local-only and hidden in server mode. */
  serverless: boolean;
  onClose: () => void;
  onSelect: (option: ConversationStartOption) => void;
}

export function ConversationStartMenu({
  visible,
  serverless,
  onClose,
  onSelect,
}: ConversationStartMenuProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const items = serverless ? ITEMS : ITEMS.slice(0, 1);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      testID="chat-menu-modal"
      transparent
      visible>
      <Pressable style={styles.backdrop} onPress={onClose} testID="chat-menu-backdrop">
        <Pressable accessible={false} style={styles.sheet} testID="conversation-menu-sheet">
          <View accessibilityViewIsModal testID="conversation-menu-content">
            <View style={styles.header}>
              <Text style={styles.title}>Start a conversation</Text>
              <Pressable
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}
                onPress={onClose}
                testID="conversation-menu-close"
                accessibilityRole="button"
                accessibilityLabel="Close conversation menu">
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>

            {items.map(item => (
              <Pressable
                key={item.option}
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                onPress={() => {
                  onClose();
                  onSelect(item.option);
                }}
                testID={item.testID}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}. ${item.description}`}>
                <View style={styles.itemCopy}>
                  <Text style={styles.itemTitle}>{item.title}</Text>
                  <Text style={styles.itemDescription}>{item.description}</Text>
                </View>
                <View accessible={false}>
                  <Icon name="arrowRight" size={20} color={colors.textMuted} />
                </View>
              </Pressable>
            ))}

            {!serverless ? (
              <Text style={styles.serverNote} testID="conversation-menu-server-note">
                Mock and custom conversations need serverless mode.
              </Text>
            ) : null}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    sheet: {
      backgroundColor: c.surface,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      paddingHorizontal: 8,
      paddingTop: 6,
      paddingBottom: 16,
    },
    header: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 12,
    },
    title: {
      flex: 1,
      fontSize: 17,
      fontWeight: '700',
      color: c.textPrimary,
    },
    close: {
      minHeight: 48,
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    closeText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.accent,
    },
    item: {
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    itemCopy: {
      flex: 1,
      gap: 3,
    },
    itemTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    itemDescription: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textSecondary,
    },
    serverNote: {
      marginHorizontal: 14,
      marginTop: 4,
      marginBottom: 8,
      fontSize: 13,
      lineHeight: 18,
      color: c.textMuted,
    },
    pressed: {
      opacity: 0.65,
    },
  });
}
