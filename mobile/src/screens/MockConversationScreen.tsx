/** Temporary route surface; TASK-MC-007 replaces this with the generation form. */
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import type { MockConversationScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

export function MockConversationScreen({ navigation }: MockConversationScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Screen testID="mock-conversation-screen">
      <ScreenTitleBar
        title="New mock conversation"
        onBack={() => navigation.goBack()}
        backTestID="mock-conversation-back"
      />
      <View style={styles.body}>
        <Text style={styles.text}>Mock conversation setup is coming next.</Text>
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
