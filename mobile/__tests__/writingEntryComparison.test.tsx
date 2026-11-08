/**
 * Whole-entry comparison tests (TASK-WJ-019).
 *
 * Pins reconstruction from immutable sentence records, inline red/green mode,
 * side-by-side/stacked panels, toggle behaviour and selectable paragraphs.
 */
import { fireEvent, render } from '@testing-library/react-native';

import {
  reconstructWritingComparison,
  type WritingComparisonSentence,
  WritingEntryComparison,
} from '../src/components/WritingEntryComparison';
import type { WritingSentenceReview } from '../src/db/types';
import { ThemeProvider } from '../src/theme/ThemeContext';

function review(index: number, corrected: string, rewrite: string): WritingSentenceReview {
  return {
    index,
    corrected,
    rewrite,
    issues: [],
    vocabulary_upgrades: [],
    naturalness: { level: 'natural', note: '' },
    coherence: { note: '' },
    register: 'neutral',
    rewrite_reason: '',
    major_change: false,
  };
}

// Deliberately reversed: reconstruction must use sentence indices, not input order.
const SENTENCES: WritingComparisonSentence[] = [
  {
    originalText: 'She go home.',
    review: review(1, 'She went home.', ''),
  },
  {
    originalText: 'I was tired.',
    review: review(0, 'I was tired.', 'I felt exhausted.'),
  },
];

async function renderComparison() {
  return render(
    <ThemeProvider>
      <WritingEntryComparison sentences={SENTENCES} testID="comparison" />
    </ThemeProvider>,
  );
}

describe('reconstructWritingComparison', () => {
  test('rebuilds original and improved paragraphs in sentence order', () => {
    expect(reconstructWritingComparison(SENTENCES)).toEqual({
      original: 'I was tired. She go home.',
      improved: 'I felt exhausted. She went home.',
    });
  });

  test('falls back from rewrite to correction to immutable original', () => {
    const sentences: WritingComparisonSentence[] = [
      { originalText: 'One.', review: review(0, 'Corrected one.', '') },
      { originalText: 'Two.', review: review(1, '', '') },
    ];
    expect(reconstructWritingComparison(sentences).improved).toBe('Corrected one. Two.');
  });
});

describe('WritingEntryComparison', () => {
  test('starts in inline diff mode with an accessible, selectable diff', async () => {
    const view = await renderComparison();

    expect(view.getByTestId('comparison-inline')).toBeTruthy();
    expect(view.queryByTestId('comparison-side-by-side')).toBeNull();
    expect(view.getByTestId('comparison-mode-inline').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(view.getByTestId('comparison-inline-diff').props.selectable).toBe(true);
    expect(view.getByTestId('comparison-inline-diff').props.accessibilityLabel).toMatch(
      /Whole entry comparison.*Removed: was tired.*Added: felt exhausted/,
    );
  });

  test('toggles to original and improved panels with exact selectable paragraphs', async () => {
    const view = await renderComparison();

    await fireEvent.press(view.getByTestId('comparison-mode-side-by-side'));

    expect(view.queryByTestId('comparison-inline')).toBeNull();
    expect(view.getByTestId('comparison-side-by-side')).toBeTruthy();
    expect(view.getByTestId('comparison-original')).toHaveTextContent('I was tired. She go home.');
    expect(view.getByTestId('comparison-improved')).toHaveTextContent(
      'I felt exhausted. She went home.',
    );
    expect(view.getByTestId('comparison-original').props.selectable).toBe(true);
    expect(view.getByTestId('comparison-improved').props.selectable).toBe(true);
    expect(view.getByTestId('comparison-mode-side-by-side').props.accessibilityState).toEqual({
      selected: true,
    });

    await fireEvent.press(view.getByTestId('comparison-mode-inline'));
    expect(view.getByTestId('comparison-inline')).toBeTruthy();
    expect(view.queryByTestId('comparison-side-by-side')).toBeNull();
  });

  test('omits itself when no reviewed sentence has text', async () => {
    const view = await render(
      <ThemeProvider>
        <WritingEntryComparison sentences={[]} testID="comparison" />
      </ThemeProvider>,
    );
    expect(view.queryByTestId('comparison')).toBeNull();
  });

  test('every rendered comparison text block is selectable', async () => {
    const view = await renderComparison();
    const inlineText = view.container.queryAll(node => node.props.selectable !== undefined, {
      includeSelf: true,
    });
    expect(inlineText.length).toBeGreaterThan(5);
    expect(inlineText.every(node => node.props.selectable === true)).toBe(true);

    await fireEvent.press(view.getByTestId('comparison-mode-side-by-side'));
    const panelText = view.container.queryAll(node => node.props.selectable !== undefined, {
      includeSelf: true,
    });
    expect(panelText.every(node => node.props.selectable === true)).toBe(true);
  });
});
