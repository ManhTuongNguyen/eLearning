/**
 * One complete sentence-review card (WRITING_JOURNAL_V1 TASK-WJ-017).
 *
 * The collapsed card is only the learner's original sentence. Tapping it
 * expands corrected/improved diffs and every populated §2.4 feedback field.
 * A major rewrite (model flag or >=60% token change) switches the improved
 * version to an explicit whole-sentence replacement. Every learner-read text
 * block uses `SelectableText`.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { WritingSentenceReview } from '../db/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { changeRatio, diffWords, shouldPresentAsRewrite } from '../writing/writingDiff';
import { SelectableText } from './SelectableText';
import { WritingDiffText } from './WritingDiffText';

export interface WritingSentenceReviewCardProps {
  originalText: string;
  review: WritingSentenceReview;
  /** Defaults to `writing-sentence-review-<index>`. */
  testID?: string;
}

function humanize(value: string): string {
  return value
    .split('_')
    .filter(Boolean)
    .map(word => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');
}

function replacementLabel(from: string, to: string): string {
  if (from && to) {
    return `${from} → ${to}`;
  }
  return from || to;
}

/** Stable render keys for value lists that may legitimately contain duplicates. */
function withOccurrenceKeys<T>(
  items: readonly T[],
  identify: (item: T) => string,
): Array<{ item: T; key: string }> {
  const occurrences = new Map<string, number>();
  return items.map(item => {
    const identity = identify(item);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    return { item, key: `${identity}:${occurrence}` };
  });
}

export function createWritingSentenceReviewStyles(c: ThemeColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 14,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 44,
      borderRadius: 10,
    },
    headerPressed: {
      opacity: 0.82,
    },
    headerCopy: {
      flex: 1,
      gap: 3,
    },
    numberBadge: {
      minWidth: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      backgroundColor: c.accentSoft,
    },
    numberText: {
      color: c.primary,
      fontSize: 12,
      fontWeight: '800',
    },
    title: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 21,
      fontWeight: '600',
    },
    toggleLabel: {
      color: c.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    details: {
      gap: 14,
    },
    section: {
      gap: 5,
    },
    sectionLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.3,
      textTransform: 'uppercase',
    },
    body: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 22,
    },
    replacementBox: {
      gap: 8,
      borderLeftColor: c.borderStrong,
      borderLeftWidth: 3,
      paddingLeft: 10,
    },
    removedWhole: {
      color: c.danger,
      fontSize: 15,
      lineHeight: 22,
      textDecorationLine: 'line-through',
      textDecorationStyle: 'solid',
    },
    addedWhole: {
      color: c.success,
      fontSize: 15,
      lineHeight: 22,
      fontWeight: '700',
    },
    replacementHint: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    issueList: {
      gap: 8,
    },
    issue: {
      gap: 5,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 10,
      padding: 10,
    },
    issueBadge: {
      alignSelf: 'flex-start',
      borderColor: c.warning,
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    issueBadgeText: {
      color: c.warning,
      fontSize: 11,
      fontWeight: '700',
    },
    changeText: {
      color: c.textPrimary,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '700',
    },
    note: {
      color: c.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    rule: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    detailGrid: {
      gap: 8,
    },
    detail: {
      gap: 2,
    },
    detailTitle: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700',
    },
  });
}

export function WritingSentenceReviewCard({
  originalText,
  review,
  testID = `writing-sentence-review-${review.index}`,
}: WritingSentenceReviewCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingSentenceReviewStyles(colors), [colors]);
  const [expanded, setExpanded] = useState(false);

  const corrected = review.corrected.trim();
  const rewrite = review.rewrite.trim();
  const rewriteAsReplacement =
    rewrite !== '' &&
    (review.major_change || shouldPresentAsRewrite(changeRatio(originalText, rewrite)));
  const keyedIssues = withOccurrenceKeys(
    review.issues,
    issue => `${issue.type}|${issue.wrong}|${issue.suggestion}|${issue.explanation}|${issue.rule}`,
  );
  const keyedVocabulary = withOccurrenceKeys(
    review.vocabulary_upgrades,
    upgrade => `${upgrade.from}|${upgrade.to}|${upgrade.reason}`,
  );

  return (
    <View style={styles.card} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} feedback for sentence ${
          review.index + 1
        }: ${originalText}`}
        accessibilityState={{ expanded }}
        testID={`${testID}-toggle`}
        onPress={() => setExpanded(current => !current)}
        style={({ pressed }) => [styles.header, pressed && styles.headerPressed]}>
        <View style={styles.numberBadge}>
          <SelectableText style={styles.numberText}>{review.index + 1}</SelectableText>
        </View>
        <View style={styles.headerCopy}>
          <SelectableText style={styles.title} testID={`${testID}-original`}>
            {originalText}
          </SelectableText>
          <SelectableText style={styles.toggleLabel}>
            {expanded ? 'Hide feedback' : 'Show feedback'}
          </SelectableText>
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.details} testID={`${testID}-details`}>
          {corrected ? (
            <View style={styles.section} testID={`${testID}-corrected`}>
              <SelectableText style={styles.sectionLabel}>Corrected</SelectableText>
              <WritingDiffText
                segments={diffWords(originalText, corrected)}
                accessibilityLabelPrefix="Corrected sentence"
                testID={`${testID}-corrected-diff`}
              />
            </View>
          ) : null}

          {rewrite ? (
            <View style={styles.section} testID={`${testID}-rewrite`}>
              <SelectableText style={styles.sectionLabel}>Better version</SelectableText>
              {rewriteAsReplacement ? (
                <View style={styles.replacementBox} testID={`${testID}-replacement`}>
                  <SelectableText style={styles.replacementHint}>
                    This is a substantial rewrite rather than a small correction.
                  </SelectableText>
                  <SelectableText
                    accessibilityLabel={`Original sentence removed: ${originalText}`}
                    style={styles.removedWhole}
                    testID={`${testID}-rewrite-removed`}>
                    {originalText}
                  </SelectableText>
                  <SelectableText
                    accessibilityLabel={`Better sentence added: ${rewrite}`}
                    style={styles.addedWhole}
                    testID={`${testID}-rewrite-added`}>
                    {rewrite}
                  </SelectableText>
                </View>
              ) : (
                <WritingDiffText
                  segments={diffWords(originalText, rewrite)}
                  accessibilityLabelPrefix="Better sentence"
                  testID={`${testID}-rewrite-diff`}
                />
              )}
            </View>
          ) : null}

          {review.rewrite_reason.trim() ? (
            <View style={styles.detail}>
              <SelectableText style={styles.detailTitle}>Why this version is better</SelectableText>
              <SelectableText style={styles.note} testID={`${testID}-rewrite-reason`}>
                {review.rewrite_reason}
              </SelectableText>
            </View>
          ) : null}

          {review.issues.length > 0 ? (
            <View style={styles.section} testID={`${testID}-issues`}>
              <SelectableText style={styles.sectionLabel}>Issues</SelectableText>
              <View style={styles.issueList}>
                {keyedIssues.map(({ item: issue, key }, index) => (
                  <View key={key} style={styles.issue}>
                    <View style={styles.issueBadge}>
                      <SelectableText
                        style={styles.issueBadgeText}
                        testID={`${testID}-issue-${index}-type`}>
                        {humanize(issue.type)}
                      </SelectableText>
                    </View>
                    {issue.wrong || issue.suggestion ? (
                      <SelectableText
                        style={styles.changeText}
                        testID={`${testID}-issue-${index}-change`}>
                        {replacementLabel(issue.wrong, issue.suggestion)}
                      </SelectableText>
                    ) : null}
                    {issue.explanation ? (
                      <SelectableText
                        style={styles.note}
                        testID={`${testID}-issue-${index}-explanation`}>
                        {issue.explanation}
                      </SelectableText>
                    ) : null}
                    {issue.rule ? (
                      <SelectableText style={styles.rule} testID={`${testID}-issue-${index}-rule`}>
                        {`Rule: ${issue.rule}`}
                      </SelectableText>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {review.vocabulary_upgrades.length > 0 ? (
            <View style={styles.section} testID={`${testID}-vocabulary`}>
              <SelectableText style={styles.sectionLabel}>Vocabulary upgrades</SelectableText>
              {keyedVocabulary.map(({ item: upgrade, key }, index) => (
                <View key={key} style={styles.detail}>
                  <SelectableText
                    style={styles.changeText}
                    testID={`${testID}-vocabulary-${index}-change`}>
                    {replacementLabel(upgrade.from, upgrade.to)}
                  </SelectableText>
                  {upgrade.reason ? (
                    <SelectableText
                      style={styles.note}
                      testID={`${testID}-vocabulary-${index}-reason`}>
                      {upgrade.reason}
                    </SelectableText>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.detailGrid} testID={`${testID}-notes`}>
            <View style={styles.detail}>
              <SelectableText style={styles.detailTitle}>Naturalness</SelectableText>
              <SelectableText style={styles.note} testID={`${testID}-naturalness`}>
                {`${humanize(review.naturalness.level)}${
                  review.naturalness.note.trim() ? ` — ${review.naturalness.note}` : ''
                }`}
              </SelectableText>
            </View>
            {review.coherence.note.trim() ? (
              <View style={styles.detail}>
                <SelectableText style={styles.detailTitle}>Coherence</SelectableText>
                <SelectableText style={styles.note} testID={`${testID}-coherence`}>
                  {review.coherence.note}
                </SelectableText>
              </View>
            ) : null}
            <View style={styles.detail}>
              <SelectableText style={styles.detailTitle}>Register</SelectableText>
              <SelectableText style={styles.note} testID={`${testID}-register`}>
                {humanize(review.register)}
              </SelectableText>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
