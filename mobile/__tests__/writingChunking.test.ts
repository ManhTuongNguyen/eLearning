/**
 * Sentence segmentation and block-planning tests (TASK-WJ-004).
 *
 * The module is pure, so these check the exact text boundaries the learner
 * sees, the fairness of the 3–5 sentence block split, neighbour context and the
 * duplicate-folding merge.
 */
import {
  BLOCK_MIN,
  BLOCK_OVERLAP,
  BLOCK_TARGET,
  buildSentenceBlocks,
  mergeBlockReviews,
  planSegments,
  segmentSentences,
} from '../src/writing/chunking';
import type { SentenceReview } from '../src/writing/types';

function sizes(count: number): number[] {
  return planSegments(count).map(segment => segment.endIndex - segment.startIndex + 1);
}

function review(index: number, corrected: string, rewrite = ''): SentenceReview {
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

describe('segmentSentences (TASK-WJ-004)', () => {
  test('a single sentence keeps its exact text and offsets', () => {
    const text = 'I went to school.';
    expect(segmentSentences(text)).toEqual([
      { index: 0, text: 'I went to school.', start: 0, end: text.length },
    ]);
  });

  test('multiple sentences split at their terminal punctuation', () => {
    const sentences = segmentSentences('I went home. She stayed out. It rained!');
    expect(sentences.map(sentence => sentence.text)).toEqual([
      'I went home.',
      'She stayed out.',
      'It rained!',
    ]);
    expect(sentences.map(sentence => sentence.index)).toEqual([0, 1, 2]);
  });

  test('common abbreviations do not end a sentence', () => {
    const sentences = segmentSentences('Mr. Smith went to the U.S. last year. He enjoyed it.');
    expect(sentences.map(sentence => sentence.text)).toEqual([
      'Mr. Smith went to the U.S. last year.',
      'He enjoyed it.',
    ]);
  });

  test('e.g., i.e. and etc. are not sentence boundaries', () => {
    const sentences = segmentSentences(
      'Use fruit, e.g. apples, etc. in the recipe. Then serve it.',
    );
    expect(sentences.map(sentence => sentence.text)).toEqual([
      'Use fruit, e.g. apples, etc. in the recipe.',
      'Then serve it.',
    ]);
  });

  test('decimals are not split', () => {
    const sentences = segmentSentences('Pi is 3.14 and it is useful.');
    expect(sentences.map(sentence => sentence.text)).toEqual(['Pi is 3.14 and it is useful.']);
  });

  test('an ellipsis never splits mid-token', () => {
    const sentences = segmentSentences('I was thinking... maybe I should go. She agreed.');
    expect(sentences.map(sentence => sentence.text)).toEqual([
      'I was thinking... maybe I should go.',
      'She agreed.',
    ]);
  });

  test('a trailing quoted sentence keeps its closing quote', () => {
    const sentences = segmentSentences('He said, "I am tired." She left.');
    expect(sentences.map(sentence => sentence.text)).toEqual([
      'He said, "I am tired."',
      'She left.',
    ]);
  });

  test('text with no terminal punctuation is one sentence', () => {
    expect(segmentSentences('Just a phrase without an ending')).toHaveLength(1);
  });

  test('extra whitespace is trimmed from sentence text but preserved offsets stay valid', () => {
    const text = '  Hello.   World.  ';
    const sentences = segmentSentences(text);
    expect(sentences.map(sentence => sentence.text)).toEqual(['Hello.', 'World.']);
    for (const sentence of sentences) {
      expect(text.slice(sentence.start, sentence.end)).toBe(sentence.text);
    }
  });

  test('empty and whitespace-only text yields no sentences', () => {
    expect(segmentSentences('')).toEqual([]);
    expect(segmentSentences('   \n  ')).toEqual([]);
  });
});

describe('planSegments (TASK-WJ-004)', () => {
  test('uses the documented block sizes', () => {
    expect(sizes(5)).toEqual([5]);
    expect(sizes(6)).toEqual([3, 3]);
    expect(sizes(7)).toEqual([4, 3]);
    expect(sizes(8)).toEqual([4, 4]);
    expect(sizes(9)).toEqual([5, 4]);
    expect(sizes(11)).toEqual([4, 4, 3]);
    expect(sizes(12)).toEqual([4, 4, 4]);
    expect(sizes(13)).toEqual([5, 4, 4]);
    expect(sizes(20)).toEqual([5, 5, 5, 5]);
    expect(sizes(21)).toEqual([3, 3, 3, 3, 3, 3, 3]);
    expect(sizes(22)).toEqual([5, 5, 4, 4, 4]);
  });

  test('is a ceiling: N up to 5 is one segment', () => {
    for (let count = 1; count <= 5; count += 1) {
      expect(planSegments(count)).toHaveLength(1);
    }
    expect(planSegments(0)).toEqual([]);
  });

  test('every segment is 3–5 sentences, contiguous and sums to N', () => {
    for (let count = 3; count <= 60; count += 1) {
      const segments = planSegments(count);
      const blockSizes = segments.map(segment => segment.endIndex - segment.startIndex + 1);

      expect(Math.min(...blockSizes)).toBeGreaterThanOrEqual(BLOCK_MIN);
      expect(Math.max(...blockSizes)).toBeLessThanOrEqual(BLOCK_TARGET);
      expect(Math.max(...blockSizes) - Math.min(...blockSizes)).toBeLessThanOrEqual(1);
      expect(segments[0]?.startIndex).toBe(0);
      expect(segments[segments.length - 1]?.endIndex).toBe(count - 1);
      for (let index = 1; index < segments.length; index += 1) {
        expect(segments[index]?.startIndex).toBe((segments[index - 1]?.endIndex ?? 0) + 1);
      }
      expect(
        segments.reduce((total, segment) => total + segment.endIndex - segment.startIndex + 1, 0),
      ).toBe(count);
    }
  });

  test('the fallback (no fair target) still produces a balanced split', () => {
    // 17 has no fair target in 3..5, so the minimum block count is used.
    expect(sizes(17)).toEqual([5, 4, 4, 4]);
  });
});

describe('buildSentenceBlocks (TASK-WJ-004)', () => {
  test('one block per segment with up to two sentences of neighbour context', () => {
    const segments = planSegments(20);
    const blocks = buildSentenceBlocks(segments);

    expect(blocks).toHaveLength(segments.length);
    expect(BLOCK_OVERLAP).toBe(2);
    expect(blocks.map(block => [block.ownStartIndex, block.ownEndIndex])).toEqual(
      segments.map(segment => [segment.startIndex, segment.endIndex]),
    );
    expect(blocks[0]).toMatchObject({ startIndex: 0, endIndex: 6 });
    expect(blocks[1]).toMatchObject({ startIndex: 3, endIndex: 11 });
    expect(blocks[3]).toMatchObject({ startIndex: 13, endIndex: 19 });
  });

  test('the first block has no preceding context and the last none following', () => {
    const blocks = buildSentenceBlocks(planSegments(12));
    expect(blocks[0]?.startIndex).toBe(0);
    expect(blocks[blocks.length - 1]?.endIndex).toBe(11);
    // Middle block carries both sides.
    expect(blocks[1]).toMatchObject({ startIndex: 2, endIndex: 9 });
  });

  test('the overlap is configurable', () => {
    const blocks = buildSentenceBlocks(planSegments(12), 1);
    expect(blocks[0]).toMatchObject({ startIndex: 0, endIndex: 4 });
    expect(blocks[1]).toMatchObject({ startIndex: 3, endIndex: 8 });
    expect(blocks[2]).toMatchObject({ startIndex: 7, endIndex: 11 });
  });

  test('no segments yields no blocks', () => {
    expect(buildSentenceBlocks([])).toEqual([]);
  });
});

describe('mergeBlockReviews (TASK-WJ-004)', () => {
  test('returns one review per sentence index, ordered', () => {
    const merged = mergeBlockReviews([review(2, 'third'), review(0, 'first'), review(1, 'second')]);
    expect(merged.map(item => item.index)).toEqual([0, 1, 2]);
  });

  test('the first non-empty duplicate wins', () => {
    const merged = mergeBlockReviews([
      review(0, ''),
      review(0, 'first real'),
      review(0, 'second real'),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.corrected).toBe('first real');
  });

  test('a later non-empty duplicate replaces an empty first one', () => {
    const merged = mergeBlockReviews([review(0, ''), review(0, 'recovered')]);
    expect(merged[0]?.corrected).toBe('recovered');
  });
});
