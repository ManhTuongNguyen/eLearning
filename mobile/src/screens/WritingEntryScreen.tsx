/**
 * One writing entry's feedback detail (WRITING_JOURNAL_V1 TASK-WJ-016).
 *
 * Route placeholder introduced with TASK-WJ-012 so every writing route is
 * registered and type-safe. TASK-WJ-016 replaces this body with the review UI.
 */
import { StyleSheet, View } from 'react-native';

import { SCREEN_GUTTER, Screen } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import type { WritingEntryScreenProps } from '../navigation/types';
import { useTheme } from '../theme/ThemeContext';

export function WritingEntryScreen({ navigation }: WritingEntryScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen style={styles.container} testID="writing-entry-screen">
      <ScreenTitleBar
        title="Writing entry"
        onBack={() => navigation.goBack()}
        backTestID="writing-entry-back"
      />
      <View style={styles.body}>
        <SelectableText style={[styles.text, { color: colors.textSecondary }]}>
          The entry review is being prepared.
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
