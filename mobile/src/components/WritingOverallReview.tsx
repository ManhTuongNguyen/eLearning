/**
 * Complete overall writing feedback (WRITING_JOURNAL_V1 TASK-WJ-018).
 *
 * Renders every populated §2.5 field in a calm, scan-friendly hierarchy. The
 * CEFR estimate is explicitly informational — a text badge, never a button —
 * and cannot change the learner's profile. The level+ paragraph is separated
 * as a stretch example. Every learner-read value and label is selectable.
 */
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { WritingOverallReview as WritingOverallReviewData } from '../db/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { SelectableText } from './SelectableText';

export interface WritingOverallReviewProps {
  review: WritingOverallReviewData;
  testID?: string;
}

interface KeyedValue<T> {
  key: string;
  value: T;
}

/** Stable keys for ordered model output, including legitimate duplicates. */
function withOccurrenceKeys<T>(
  values: readonly T[],
  identify: (value: T) => string,
): KeyedValue<T>[] {
  const occurrences = new Map<string, number>();
  return values.map(value => {
    const identity = identify(value);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return { key: `${identity}:${occurrence}`, value };
  });
}

function humanize(value: string): string {
  return value
    .split('_')
    .filter(Boolean)
    .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

export function createWritingOverallReviewStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: 12,
    },
    title: {
      color: c.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    card: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 10,
    },
    levelHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    levelBadge: {
      minWidth: 48,
      minHeight: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: c.primary,
      paddingHorizontal: 10,
    },
    levelText: {
      color: c.onPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    confidence: {
      color: c.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    informational: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    rationale: {
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 21,
    },
    section: {
      gap: 6,
    },
    sectionTitle: {
      color: c.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    body: {
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 21,
    },
    bullet: {
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 21,
      paddingLeft: 2,
    },
    recurringError: {
      gap: 4,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 10,
      padding: 10,
    },
    errorBadge: {
      alignSelf: 'flex-start',
      borderColor: c.warning,
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    errorBadgeText: {
      color: c.warning,
      fontSize: 11,
      fontWeight: '700',
    },
    example: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    encouragement: {
      color: c.success,
      fontSize: 15,
      lineHeight: 22,
      fontWeight: '700',
    },
    stretchCard: {
      backgroundColor: c.accentSoft,
      borderColor: c.primary,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 8,
    },
    stretchLabel: {
      color: c.primary,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.4,
      textTransform: 'uppercase',
    },
    stretchText: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 23,
      fontWeight: '600',
    },
    promptList: {
      gap: 7,
    },
    promptChip: {
      borderColor: c.borderStrong,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    promptText: {
      color: c.textPrimary,
      fontSize: 13,
      lineHeight: 19,
    },
  });
}

interface StringListProps {
  title: string;
  values: readonly string[];
  styles: ReturnType<typeof createWritingOverallReviewStyles>;
  testID: string;
  itemPrefix: string;
}

function StringList({ title, values, styles, testID, itemPrefix }: StringListProps) {
  if (values.length === 0) {
    return null;
  }
  const keyed = withOccurrenceKeys(values, value => value);
  return (
    <View style={styles.section} testID={testID}>
      <SelectableText style={styles.sectionTitle}>{title}</SelectableText>
      {keyed.map(({ key, value }, position) => (
        <SelectableText key={key} style={styles.bullet} testID={`${itemPrefix}-${position}`}>
          {`• ${value}`}
        </SelectableText>
      ))}
    </View>
  );
}

export function WritingOverallReview({
  review,
  testID = 'writing-overall-review',
}: WritingOverallReviewProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingOverallReviewStyles(colors), [colors]);
  const recurringErrors = withOccurrenceKeys(
    review.recurring_errors,
    error => `${error.type}|${error.note}|${error.example}`,
  );

  const hasStretch =
    review.level_plus_paragraph.trim() !== '' || review.level_plus_explanation.trim() !== '';
  const hasAnalysis =
    review.strengths.length > 0 ||
    review.weaknesses.length > 0 ||
    recurringErrors.length > 0 ||
    review.grammar_notes.length > 0 ||
    review.vocabulary_notes.length > 0 ||
    review.coherence_notes.length > 0 ||
    review.next_steps.length > 0;

  return (
    <View style={styles.container} testID={testID}>
      <SelectableText style={styles.title}>Overall review</SelectableText>

      <View style={styles.card} testID={`${testID}-level-section`}>
        <View style={styles.levelHeader}>
          <View style={styles.levelBadge} testID={`${testID}-level-badge`}>
            <SelectableText
              accessibilityLabel={`Estimated CEFR level ${review.estimated_level}. Informational only.`}
              accessibilityRole="text"
              style={styles.levelText}
              testID={`${testID}-level`}>
              {review.estimated_level}
            </SelectableText>
          </View>
          <SelectableText style={styles.confidence} testID={`${testID}-confidence`}>
            {`${humanize(review.level_confidence)} confidence`}
          </SelectableText>
        </View>
        <SelectableText style={styles.informational}>
          This estimate is feedback only and does not change your learning profile.
        </SelectableText>
        {review.level_rationale.trim() ? (
          <SelectableText style={styles.rationale} testID={`${testID}-level-rationale`}>
            {review.level_rationale}
          </SelectableText>
        ) : null}
      </View>

      {review.summary.trim() ? (
        <View style={styles.card} testID={`${testID}-summary-section`}>
          <SelectableText style={styles.sectionTitle}>Summary</SelectableText>
          <SelectableText style={styles.body} testID={`${testID}-summary`}>
            {review.summary}
          </SelectableText>
        </View>
      ) : null}

      {hasAnalysis ? (
        <View style={styles.card} testID={`${testID}-analysis`}>
          <StringList
            title="Strengths"
            values={review.strengths}
            styles={styles}
            testID={`${testID}-strengths`}
            itemPrefix={`${testID}-strength`}
          />
          <StringList
            title="What to improve"
            values={review.weaknesses}
            styles={styles}
            testID={`${testID}-weaknesses`}
            itemPrefix={`${testID}-weakness`}
          />
          {recurringErrors.length > 0 ? (
            <View style={styles.section} testID={`${testID}-recurring-errors`}>
              <SelectableText style={styles.sectionTitle}>Recurring errors</SelectableText>
              {recurringErrors.map(({ key, value: error }, position) => (
                <View key={key} style={styles.recurringError}>
                  <View style={styles.errorBadge}>
                    <SelectableText
                      style={styles.errorBadgeText}
                      testID={`${testID}-recurring-${position}-type`}>
                      {humanize(error.type)}
                    </SelectableText>
                  </View>
                  {error.note.trim() ? (
                    <SelectableText
                      style={styles.body}
                      testID={`${testID}-recurring-${position}-note`}>
                      {error.note}
                    </SelectableText>
                  ) : null}
                  {error.example.trim() ? (
                    <SelectableText
                      style={styles.example}
                      testID={`${testID}-recurring-${position}-example`}>
                      {`Example: ${error.example}`}
                    </SelectableText>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
          <StringList
            title="Grammar notes"
            values={review.grammar_notes}
            styles={styles}
            testID={`${testID}-grammar-notes`}
            itemPrefix={`${testID}-grammar-note`}
          />
          <StringList
            title="Vocabulary notes"
            values={review.vocabulary_notes}
            styles={styles}
            testID={`${testID}-vocabulary-notes`}
            itemPrefix={`${testID}-vocabulary-note`}
          />
          <StringList
            title="Coherence notes"
            values={review.coherence_notes}
            styles={styles}
            testID={`${testID}-coherence-notes`}
            itemPrefix={`${testID}-coherence-note`}
          />
          <StringList
            title="Next steps"
            values={review.next_steps}
            styles={styles}
            testID={`${testID}-next-steps`}
            itemPrefix={`${testID}-next-step`}
          />
        </View>
      ) : null}

      {review.encouragement.trim() ? (
        <View style={styles.card} testID={`${testID}-encouragement-section`}>
          <SelectableText style={styles.sectionTitle}>Keep going</SelectableText>
          <SelectableText style={styles.encouragement} testID={`${testID}-encouragement`}>
            {review.encouragement}
          </SelectableText>
        </View>
      ) : null}

      {hasStretch ? (
        <View style={styles.stretchCard} testID={`${testID}-stretch`}>
          <SelectableText style={styles.stretchLabel}>Stretch paragraph (level+)</SelectableText>
          {review.level_plus_paragraph.trim() ? (
            <SelectableText style={styles.stretchText} testID={`${testID}-stretch-paragraph`}>
              {review.level_plus_paragraph}
            </SelectableText>
          ) : null}
          {review.level_plus_explanation.trim() ? (
            <SelectableText style={styles.body} testID={`${testID}-stretch-explanation`}>
              {review.level_plus_explanation}
            </SelectableText>
          ) : null}
        </View>
      ) : null}

      {review.suggested_prompts.length > 0 ? (
        <View style={styles.card} testID={`${testID}-suggested-prompts`}>
          <SelectableText style={styles.sectionTitle}>Try writing next</SelectableText>
          <View style={styles.promptList}>
            {withOccurrenceKeys(review.suggested_prompts, prompt => prompt).map(
              ({ key, value: prompt }, position) => (
                <View key={key} style={styles.promptChip}>
                  <SelectableText
                    style={styles.promptText}
                    testID={`${testID}-suggested-prompt-${position}`}>
                    {prompt}
                  </SelectableText>
                </View>
              ),
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}
