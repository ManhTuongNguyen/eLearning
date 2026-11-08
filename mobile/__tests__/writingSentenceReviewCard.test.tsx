/**
 * Per-sentence writing feedback UI tests (TASK-WJ-017).
 *
 * These pin the token-driven red/green diff, colour-independent accessibility
 * labels, whole-sentence replacement mode, every populated §2.4 field and the
 * selectable-text rule.
 */
import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { createWritingDiffStyles, WritingDiffText } from '../src/components/WritingDiffText';
import { WritingSentenceReviewCard } from '../src/components/WritingSentenceReviewCard';
import type { WritingSentenceReview } from '../src/db/types';
import { lightColors } from '../src/theme/colors';
import { ThemeProvider } from '../src/theme/ThemeContext';

const FULL_REVIEW: WritingSentenceReview = {
  index: 0,
  corrected: 'I went to the market yesterday.',
  rewrite: 'I went to the busy market yesterday.',
  issues: [
    {
      type: 'tense',
      wrong: 'go',
      suggestion: 'went',
      explanation: 'Use the past simple for a finished event.',
      rule: 'Irregular verbs change form in the past simple.',
    },
  ],
  vocabulary_upgrades: [
    {
      from: 'nice',
      to: 'lively',
      reason: 'Lively gives the reader a more specific picture.',
    },
  ],
  naturalness: {
    level: 'slightly_unnatural',
    note: 'The time expression sounds more natural at the end.',
  },
  coherence: { note: 'This sentence connects clearly to the previous event.' },
  register: 'neutral',
  rewrite_reason: 'The adjective adds a concrete detail without changing the meaning.',
  major_change: false,
};

const ORIGINAL = 'I go to the market yesterday.';

async function renderWithTheme(node: React.ReactElement) {
  return render(<ThemeProvider>{node}</ThemeProvider>);
}

describe('WritingDiffText', () => {
  test('uses theme tokens for unchanged, removed and added words', async () => {
    const styles = createWritingDiffStyles(lightColors);
    expect(StyleSheet.flatten(styles.same)).toMatchObject({ color: lightColors.textPrimary });
    expect(StyleSheet.flatten(styles.removed)).toMatchObject({
      color: lightColors.danger,
      textDecorationLine: 'line-through',
    });
    expect(StyleSheet.flatten(styles.added)).toMatchObject({
      color: lightColors.success,
      fontWeight: '700',
    });

    const view = await renderWithTheme(
      <WritingDiffText
        segments={[
          { kind: 'same', text: 'I' },
          { kind: 'removed', text: 'go' },
          { kind: 'added', text: 'went' },
        ]}
        testID="diff"
      />,
    );

    expect(StyleSheet.flatten(view.getByTestId('diff-removed-1').props.style)).toMatchObject({
      textDecorationLine: 'line-through',
    });
    expect(view.getByTestId('diff-added-2')).toHaveTextContent('went');
  });

  test('provides a readable colour-independent accessibility label', async () => {
    const view = await renderWithTheme(
      <WritingDiffText
        segments={[
          { kind: 'same', text: 'I' },
          { kind: 'removed', text: 'go' },
          { kind: 'added', text: 'went' },
        ]}
        accessibilityLabelPrefix="Corrected sentence"
        testID="diff"
      />,
    );

    expect(view.getByTestId('diff').props.accessibilityLabel).toBe(
      'Corrected sentence. Unchanged: I. Removed: go. Added: went.',
    );
    expect(view.getByTestId('diff').props.selectable).toBe(true);
  });
});

describe('WritingSentenceReviewCard', () => {
  test('renders inline corrected and better-version diffs', async () => {
    const view = await renderWithTheme(
      <WritingSentenceReviewCard originalText={ORIGINAL} review={FULL_REVIEW} testID="card" />,
    );

    expect(view.getByTestId('card-original')).toHaveTextContent(ORIGINAL);
    expect(view.getByTestId('card-corrected-diff')).toBeTruthy();
    expect(view.getByTestId('card-rewrite-diff')).toBeTruthy();
    expect(view.queryByTestId('card-replacement')).toBeNull();
    expect(view.getByTestId('card-corrected-diff').props.accessibilityLabel).toMatch(
      /Removed: go.*Added: went/,
    );
  });

  test('shows a whole-sentence replacement for a large rewrite', async () => {
    const review: WritingSentenceReview = {
      ...FULL_REVIEW,
      rewrite: 'The bustling stalls made yesterday’s visit memorable.',
      major_change: false,
    };
    const view = await renderWithTheme(
      <WritingSentenceReviewCard originalText={ORIGINAL} review={review} testID="card" />,
    );

    expect(view.getByTestId('card-replacement')).toBeTruthy();
    expect(view.getByTestId('card-rewrite-removed')).toHaveTextContent(ORIGINAL);
    expect(view.getByTestId('card-rewrite-added')).toHaveTextContent(review.rewrite);
    expect(StyleSheet.flatten(view.getByTestId('card-rewrite-removed').props.style)).toMatchObject({
      color: lightColors.danger,
      textDecorationLine: 'line-through',
    });
    expect(StyleSheet.flatten(view.getByTestId('card-rewrite-added').props.style)).toMatchObject({
      color: lightColors.success,
    });
    expect(view.getByTestId('card-rewrite-removed').props.accessibilityLabel).toMatch(
      /Original sentence removed/,
    );
    expect(view.getByTestId('card-rewrite-added').props.accessibilityLabel).toMatch(
      /Better sentence added/,
    );
  });

  test('the explicit major-change flag also forces replacement mode', async () => {
    const review: WritingSentenceReview = {
      ...FULL_REVIEW,
      rewrite: 'I went to the market yesterday.',
      major_change: true,
    };
    const view = await renderWithTheme(
      <WritingSentenceReviewCard originalText={ORIGINAL} review={review} testID="card" />,
    );

    expect(view.getByTestId('card-replacement')).toBeTruthy();
    expect(view.queryByTestId('card-rewrite-diff')).toBeNull();
  });

  test('renders issues, vocabulary upgrades and all populated notes', async () => {
    const view = await renderWithTheme(
      <WritingSentenceReviewCard originalText={ORIGINAL} review={FULL_REVIEW} testID="card" />,
    );

    expect(view.getByTestId('card-issue-0-type')).toHaveTextContent('Tense');
    expect(view.getByTestId('card-issue-0-change')).toHaveTextContent('go → went');
    expect(view.getByTestId('card-issue-0-explanation')).toHaveTextContent(
      'Use the past simple for a finished event.',
    );
    expect(view.getByTestId('card-issue-0-rule')).toHaveTextContent(/Irregular verbs/);
    expect(view.getByTestId('card-vocabulary-0-change')).toHaveTextContent('nice → lively');
    expect(view.getByTestId('card-vocabulary-0-reason')).toHaveTextContent(/more specific/);
    expect(view.getByTestId('card-naturalness')).toHaveTextContent(
      /Slightly Unnatural.*time expression/,
    );
    expect(view.getByTestId('card-coherence')).toHaveTextContent(/connects clearly/);
    expect(view.getByTestId('card-register')).toHaveTextContent('Neutral');
    expect(view.getByTestId('card-rewrite-reason')).toHaveTextContent(/concrete detail/);
  });

  test('omits empty optional sections cleanly', async () => {
    const review: WritingSentenceReview = {
      index: 2,
      corrected: '',
      rewrite: '',
      issues: [],
      vocabulary_upgrades: [],
      naturalness: { level: 'natural', note: '' },
      coherence: { note: '' },
      register: 'neutral',
      rewrite_reason: '',
      major_change: false,
    };
    const view = await renderWithTheme(
      <WritingSentenceReviewCard
        originalText="Everything is clear."
        review={review}
        testID="card"
      />,
    );

    expect(view.queryByTestId('card-corrected')).toBeNull();
    expect(view.queryByTestId('card-rewrite')).toBeNull();
    expect(view.queryByTestId('card-issues')).toBeNull();
    expect(view.queryByTestId('card-vocabulary')).toBeNull();
    expect(view.queryByTestId('card-coherence')).toBeNull();
    expect(view.queryByTestId('card-rewrite-reason')).toBeNull();
    expect(view.getByTestId('card-naturalness')).toHaveTextContent('Natural');
    expect(view.getByTestId('card-register')).toHaveTextContent('Neutral');
  });

  test('every rendered card text block is selectable', async () => {
    const view = await renderWithTheme(
      <WritingSentenceReviewCard originalText={ORIGINAL} review={FULL_REVIEW} testID="card" />,
    );

    const selectableTextNodes = view.container.queryAll(
      node => node.props.selectable !== undefined,
      { includeSelf: true },
    );
    expect(selectableTextNodes.length).toBeGreaterThan(20);
    expect(selectableTextNodes.every(node => node.props.selectable === true)).toBe(true);
  });
});
