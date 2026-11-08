/**
 * Whole-entry original/improved comparison (WRITING_JOURNAL_V1 TASK-WJ-019).
 *
 * Sentence records are sorted and reconstructed into immutable original and
 * improved paragraphs. The learner can switch between an accessible inline
 * word diff and two labelled panels. Panels stack by default on narrow screens
 * and sit side by side on wider layouts. All paragraphs and diff text remain
 * selectable.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { WritingSentenceReview } from '../db/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { diffWords } from '../writing/writingDiff';
import { SelectableText } from './SelectableText';
import { WritingDiffText } from './WritingDiffText';

/** At this content width, comparison panels can remain readable side by side. */
export const WRITING_COMPARISON_WIDE_WIDTH = 700;

export interface WritingComparisonSentence {
  /** Persisted `writing_sentence_reviews.original_text`. */
  originalText: string;
  review: WritingSentenceReview;
}

export interface ReconstructedWritingComparison {
  original: string;
  improved: string;
}

/**
 * Rebuild both complete entries in sentence order. The improved version uses
 * the better rewrite when available, then the correction, then the immutable
 * original as a final fallback.
 */
export function reconstructWritingComparison(
  sentences: readonly WritingComparisonSentence[],
): ReconstructedWritingComparison {
  const ordered = [...sentences].sort((left, right) => left.review.index - right.review.index);
  return {
    original: ordered
      .map(sentence => sentence.originalText)
      .filter(sentence => sentence.trim() !== '')
      .join(' '),
    improved: ordered
      .map(sentence => {
        const rewrite = sentence.review.rewrite.trim();
        const corrected = sentence.review.corrected.trim();
        return rewrite || corrected || sentence.originalText;
      })
      .filter(sentence => sentence.trim() !== '')
      .join(' '),
  };
}

export interface WritingEntryComparisonProps {
  sentences: readonly WritingComparisonSentence[];
  testID?: string;
}

export function createWritingEntryComparisonStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: 10,
    },
    title: {
      color: c.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    toggle: {
      flexDirection: 'row',
      alignSelf: 'stretch',
      borderColor: c.borderStrong,
      borderWidth: 1,
      borderRadius: 12,
      backgroundColor: c.surface,
      padding: 3,
      gap: 3,
    },
    toggleButton: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 9,
      paddingHorizontal: 10,
    },
    toggleSelected: {
      backgroundColor: c.accentSoft,
    },
    toggleText: {
      color: c.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    toggleTextSelected: {
      color: c.primary,
      fontWeight: '800',
    },
    card: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 7,
    },
    legend: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    paragraph: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 23,
    },
    panels: {
      flexDirection: 'row',
      alignItems: 'stretch',
      gap: 10,
    },
    panelsStacked: {
      flexDirection: 'column',
    },
    panel: {
      flex: 1,
      minWidth: 0,
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 6,
    },
    panelLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.3,
      textTransform: 'uppercase',
    },
    improvedPanel: {
      borderColor: c.success,
    },
    pressedFade: {
      opacity: 0.88,
    },
  });
}

type ComparisonMode = 'inline' | 'side-by-side';

export function WritingEntryComparison({
  sentences,
  testID = 'writing-entry-comparison',
}: WritingEntryComparisonProps) {
  const { width } = useWindowDimensions();
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingEntryComparisonStyles(colors), [colors]);
  const [mode, setMode] = useState<ComparisonMode>('inline');
  const comparison = useMemo(() => reconstructWritingComparison(sentences), [sentences]);

  if (!comparison.original && !comparison.improved) {
    return null;
  }

  return (
    <View style={styles.container} testID={testID}>
      <SelectableText style={styles.title}>Original vs improved</SelectableText>

      <View accessibilityRole="tablist" style={styles.toggle}>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Show inline writing diff"
          accessibilityState={{ selected: mode === 'inline' }}
          testID={`${testID}-mode-inline`}
          onPress={() => setMode('inline')}
          style={({ pressed }) => [
            styles.toggleButton,
            mode === 'inline' && styles.toggleSelected,
            pressed && styles.pressedFade,
          ]}>
          <SelectableText
            style={[styles.toggleText, mode === 'inline' && styles.toggleTextSelected]}>
            Inline diff
          </SelectableText>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel="Show original and improved panels"
          accessibilityState={{ selected: mode === 'side-by-side' }}
          testID={`${testID}-mode-side-by-side`}
          onPress={() => setMode('side-by-side')}
          style={({ pressed }) => [
            styles.toggleButton,
            mode === 'side-by-side' && styles.toggleSelected,
            pressed && styles.pressedFade,
          ]}>
          <SelectableText
            style={[styles.toggleText, mode === 'side-by-side' && styles.toggleTextSelected]}>
            Side by side
          </SelectableText>
        </Pressable>
      </View>

      {mode === 'inline' ? (
        <View style={styles.card} testID={`${testID}-inline`}>
          <SelectableText style={styles.legend}>
            Removed words are red and struck through; added words are green and bold.
          </SelectableText>
          <WritingDiffText
            segments={diffWords(comparison.original, comparison.improved)}
            accessibilityLabelPrefix="Whole entry comparison"
            style={styles.paragraph}
            testID={`${testID}-inline-diff`}
          />
        </View>
      ) : (
        <View
          style={[styles.panels, width < WRITING_COMPARISON_WIDE_WIDTH && styles.panelsStacked]}
          testID={`${testID}-side-by-side`}>
          <View style={styles.panel} testID={`${testID}-original-panel`}>
            <SelectableText style={styles.panelLabel}>Original</SelectableText>
            <SelectableText style={styles.paragraph} testID={`${testID}-original`}>
              {comparison.original}
            </SelectableText>
          </View>
          <View style={[styles.panel, styles.improvedPanel]} testID={`${testID}-improved-panel`}>
            <SelectableText style={styles.panelLabel}>Improved</SelectableText>
            <SelectableText style={styles.paragraph} testID={`${testID}-improved`}>
              {comparison.improved}
            </SelectableText>
          </View>
        </View>
      )}
    </View>
  );
}
