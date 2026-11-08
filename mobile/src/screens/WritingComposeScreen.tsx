/**
 * Prompt + writing composer (WRITING_JOURNAL_V1 TASK-WJ-014).
 *
 * Route placeholder introduced with TASK-WJ-012 so every writing route is
 * registered and type-safe. TASK-WJ-014 replaces this body with the composer.
 */
import { StyleSheet, View } from 'react-native';

import { SCREEN_GUTTER, Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import type { WritingComposeScreenProps } from '../navigation/types';
import { useTheme } from '../theme/ThemeContext';

export function WritingComposeScreen({ navigation }: WritingComposeScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen style={styles.container} testID="writing-compose-screen">
      <ScreenTitleBar
        title="New entry"
        onBack={() => navigation.goBack()}
        backTestID="writing-compose-back"
      />
      <View style={styles.body}>
        <SelectableText style={[styles.text, { color: colors.textSecondary }]}>
          The writing composer is being prepared.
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
