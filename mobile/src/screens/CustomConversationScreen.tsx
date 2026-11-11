/** Temporary route surface; TASK-MC-008 replaces this with the manual builder. */
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import type { CustomConversationScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

export function CustomConversationScreen({ navigation }: CustomConversationScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Screen testID="custom-conversation-screen">
      <ScreenTitleBar
        title="Custom conversation"
        onBack={() => navigation.goBack()}
        backTestID="custom-conversation-back"
      />
      <View style={styles.body}>
        <Text style={styles.text}>The custom conversation editor is coming next.</Text>
      </View>
    </Screen>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
    text: { color: c.textSecondary, textAlign: 'center' },
  });
}
