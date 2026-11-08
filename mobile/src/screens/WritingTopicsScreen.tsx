/**
 * Learner writing topics list (WRITING_JOURNAL_V1 TASK-WJ-013).
 *
 * Route placeholder introduced with TASK-WJ-012 so every writing route is
 * registered and type-safe. TASK-WJ-013 replaces this body with the topic
 * management UI.
 */
import { StyleSheet, View } from 'react-native';

import { SCREEN_GUTTER, Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import type { WritingTopicsScreenProps } from '../navigation/types';
import { useTheme } from '../theme/ThemeContext';

export function WritingTopicsScreen({ navigation }: WritingTopicsScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen style={styles.container} testID="writing-topics-screen">
      <ScreenTitleBar
        title="Writing topics"
        onBack={() => navigation.goBack()}
        backTestID="writing-topics-back"
      />
      <View style={styles.body}>
        <SelectableText style={[styles.text, { color: colors.textSecondary }]}>
          Writing topics are being prepared.
        </SelectableText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SCREEN_GUTTER,
  },
  text: { fontSize: 14, textAlign: 'center' },
});
