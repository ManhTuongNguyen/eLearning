/**
 * Create a writing topic (WRITING_JOURNAL_V1 TASK-WJ-013).
 *
 * Route placeholder introduced with TASK-WJ-012 so every writing route is
 * registered and type-safe. TASK-WJ-013 replaces this body with the topic form.
 */
import { StyleSheet, View } from 'react-native';

import { SCREEN_GUTTER, Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import type { WritingTopicNewScreenProps } from '../navigation/types';
import { useTheme } from '../theme/ThemeContext';

export function WritingTopicNewScreen({ navigation }: WritingTopicNewScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen style={styles.container} testID="writing-topic-new-screen">
      <ScreenTitleBar
        title="New topic"
        onBack={() => navigation.goBack()}
        backTestID="writing-topic-new-back"
      />
      <View style={styles.body}>
        <SelectableText style={[styles.text, { color: colors.textSecondary }]}>
          The topic form is being prepared.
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
