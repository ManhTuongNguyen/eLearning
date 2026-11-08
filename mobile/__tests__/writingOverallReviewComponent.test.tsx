/**
 * Overall writing feedback component tests (TASK-WJ-018).
 *
 * Covers every §2.5 section, omission of empty optional fields, the
 * informational-only CEFR badge, stretch paragraph separation, suggested
 * prompts and selectable text throughout.
 */
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import {
  createWritingOverallReviewStyles,
  WritingOverallReview,
} from '../src/components/WritingOverallReview';
import type { WritingOverallReview as WritingOverallReviewData } from '../src/db/types';
import { lightColors } from '../src/theme/colors';
import { ThemeProvider } from '../src/theme/ThemeContext';

const FULL_REVIEW: WritingOverallReviewData = {
  estimated_level: 'B1',
  level_confidence: 'high',
  level_rationale: 'The writing links events clearly and uses varied past forms.',
  summary: 'A clear account with a logical beginning, middle and end.',
  strengths: ['Clear structure', 'Specific examples'],
  weaknesses: ['Some article errors'],
  recurring_errors: [
    {
      type: 'articles',
      note: 'Articles are sometimes missing before singular nouns.',
      example: 'I visited market → I visited the market',
    },
  ],
  grammar_notes: ['Review the past simple forms of irregular verbs.'],
  vocabulary_notes: ['Use more precise adjectives for places.'],
  coherence_notes: ['Add a connector before the final event.'],
  next_steps: ['Write another short story in the past tense.'],
  encouragement: 'Your story is easy to follow — keep building on that strength.',
  level_plus_paragraph:
    'Although the market was crowded, I enjoyed discovering stalls I had never seen before.',
  level_plus_explanation: 'This stretch version adds a contrast clause and a past-perfect form.',
  suggested_prompts: ['Describe a surprising journey.', 'Write about a meal you remember.'],
};

const MINIMAL_REVIEW: WritingOverallReviewData = {
  estimated_level: 'A2',
  level_confidence: 'low',
  level_rationale: '',
  summary: '',
  strengths: [],
  weaknesses: [],
  recurring_errors: [],
  grammar_notes: [],
  vocabulary_notes: [],
  coherence_notes: [],
  next_steps: [],
  encouragement: '',
  level_plus_paragraph: '',
  level_plus_explanation: '',
  suggested_prompts: [],
};

async function renderReview(review: WritingOverallReviewData) {
  return render(
    <ThemeProvider>
      <WritingOverallReview review={review} testID="overall" />
    </ThemeProvider>,
  );
}

describe('WritingOverallReview', () => {
  test('renders every populated overall-review field', async () => {
    const view = await renderReview(FULL_REVIEW);

    expect(view.getByTestId('overall-level')).toHaveTextContent('B1');
    expect(view.getByTestId('overall-confidence')).toHaveTextContent('High confidence');
    expect(view.getByTestId('overall-level-rationale')).toHaveTextContent(/varied past forms/);
    expect(view.getByTestId('overall-summary')).toHaveTextContent(/logical beginning/);
    expect(view.getByTestId('overall-strength-0')).toHaveTextContent('• Clear structure');
    expect(view.getByTestId('overall-strength-1')).toHaveTextContent('• Specific examples');
    expect(view.getByTestId('overall-weakness-0')).toHaveTextContent(/article errors/);
    expect(view.getByTestId('overall-recurring-0-type')).toHaveTextContent('Articles');
    expect(view.getByTestId('overall-recurring-0-note')).toHaveTextContent(/singular nouns/);
    expect(view.getByTestId('overall-recurring-0-example')).toHaveTextContent(/visited market/);
    expect(view.getByTestId('overall-grammar-note-0')).toHaveTextContent(/irregular verbs/);
    expect(view.getByTestId('overall-vocabulary-note-0')).toHaveTextContent(/precise adjectives/);
    expect(view.getByTestId('overall-coherence-note-0')).toHaveTextContent(/connector/);
    expect(view.getByTestId('overall-next-step-0')).toHaveTextContent(/past tense/);
    expect(view.getByTestId('overall-encouragement')).toHaveTextContent(/easy to follow/);
    expect(view.getByTestId('overall-stretch-paragraph')).toHaveTextContent(/Although/);
    expect(view.getByTestId('overall-stretch-explanation')).toHaveTextContent(/past-perfect/);
  });

  test('omits empty optional sections cleanly', async () => {
    const view = await renderReview(MINIMAL_REVIEW);

    expect(view.getByTestId('overall-level')).toHaveTextContent('A2');
    expect(view.getByTestId('overall-confidence')).toHaveTextContent('Low confidence');
    expect(view.queryByTestId('overall-level-rationale')).toBeNull();
    expect(view.queryByTestId('overall-summary-section')).toBeNull();
    expect(view.queryByTestId('overall-analysis')).toBeNull();
    expect(view.queryByTestId('overall-encouragement-section')).toBeNull();
    expect(view.queryByTestId('overall-stretch')).toBeNull();
    expect(view.queryByTestId('overall-suggested-prompts')).toBeNull();
  });

  test('the CEFR badge is informational and has no profile-changing action', async () => {
    const view = await renderReview(FULL_REVIEW);
    const level = view.getByTestId('overall-level');
    const badge = view.getByTestId('overall-level-badge');

    expect(level.props.accessibilityRole).toBe('text');
    expect(level.props.accessibilityLabel).toMatch(/Informational only/);
    expect(level.props.onPress).toBeUndefined();
    expect(badge.props.onPress).toBeUndefined();

    // Pressing a noninteractive informational view performs no action.
    await fireEvent.press(badge);
    expect(view.getByTestId('overall-level')).toHaveTextContent('B1');
  });

  test('labels and visually separates the stretch paragraph', async () => {
    const styles = createWritingOverallReviewStyles(lightColors);
    expect(StyleSheet.flatten(styles.stretchCard)).toMatchObject({
      backgroundColor: lightColors.accentSoft,
      borderColor: lightColors.primary,
      borderWidth: 1,
    });

    const view = await renderReview(FULL_REVIEW);
    expect(view.getByText('Stretch paragraph (level+)')).toBeTruthy();
    expect(view.getByTestId('overall-stretch')).toBeTruthy();
  });

  test('renders suggested prompts as selectable, noninteractive text', async () => {
    const view = await renderReview(FULL_REVIEW);

    expect(view.getByTestId('overall-suggested-prompt-0')).toHaveTextContent(
      'Describe a surprising journey.',
    );
    expect(view.getByTestId('overall-suggested-prompt-1')).toHaveTextContent(
      'Write about a meal you remember.',
    );
    expect(view.getByTestId('overall-suggested-prompt-0').props.selectable).toBe(true);
    expect(view.getByTestId('overall-suggested-prompt-0').props.onPress).toBeUndefined();
  });

  test('every overall-review text block is selectable', async () => {
    const view = await renderReview(FULL_REVIEW);
    const selectableTextNodes = view.container.queryAll(
      node => node.props.selectable !== undefined,
      { includeSelf: true },
    );

    expect(selectableTextNodes.length).toBeGreaterThan(25);
    expect(selectableTextNodes.every(node => node.props.selectable === true)).toBe(true);
  });
});
