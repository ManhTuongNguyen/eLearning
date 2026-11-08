/**
 * Sentence-block review contract/parser tests (TASK-WJ-006).
 *
 * Pure module: these pin the tolerant JSON extraction, the own-range filter,
 * the §2.4 field normalization and the completeness check that drives the
 * adaptive split-and-retry.
 */
import { OpenRouterResponseError } from '../src/serverless/errors';
import {
  isBlockReviewComplete,
  parseSentenceBlockReview,
  SENTENCE_REVIEW_SYSTEM_PROMPT,
} from '../src/writing/reviewParsing';
import type { WritingSentenceReview } from '../src/writing/types';

const RANGE = { ownStartIndex: 2, ownEndIndex: 4 };

function sentence(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index: 2,
    corrected: 'I went home yesterday.',
    rewrite: 'Yesterday, I headed home.',
    issues: [],
    vocabulary_upgrades: [],
    naturalness: { level: 'natural', note: '' },
    coherence: { note: '' },
    register: 'neutral',
    rewrite_reason: '',
    major_change: false,
    ...overrides,
  };
}

function payload(...sentences: Record<string, unknown>[]): string {
  return JSON.stringify({ sentences });
}

function review(
  index: number,
  corrected = 'I went home.',
  rewrite = 'I headed home.',
): WritingSentenceReview {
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

describe('SENTENCE_REVIEW_SYSTEM_PROMPT (TASK-WJ-006)', () => {
  test('demands JSON only and limits the review to the marked sentences', () => {
    expect(SENTENCE_REVIEW_SYSTEM_PROMPT).toContain('ONLY one JSON object');
    expect(SENTENCE_REVIEW_SYSTEM_PROMPT).toContain('Review ONLY the sentences marked REVIEW');
    expect(SENTENCE_REVIEW_SYSTEM_PROMPT).toContain('"sentences"');
    for (const field of [
      'corrected',
      'rewrite',
      'issues',
      'vocabulary_upgrades',
      'naturalness',
      'coherence',
      'register',
      'rewrite_reason',
      'major_change',
    ]) {
      expect(SENTENCE_REVIEW_SYSTEM_PROMPT).toContain(`"${field}"`);
    }
  });
});

describe('parseSentenceBlockReview (TASK-WJ-006)', () => {
  test('parses a valid payload into fully normalized reviews', () => {
    const raw = payload(
      sentence({
        index: 3,
        issues: [
          {
            type: 'tense',
            wrong: 'go',
            suggestion: 'went',
            explanation: 'The action happened yesterday.',
            rule: 'past simple for finished actions',
          },
        ],
        vocabulary_upgrades: [{ from: 'go', to: 'head to', reason: 'more precise' }],
        naturalness: { level: 'slightly_unnatural', note: 'Wrong tense.' },
        coherence: { note: 'Good link with the previous sentence.' },
        register: 'informal',
        rewrite_reason: 'Keeps the meaning in a natural order.',
        major_change: true,
      }),
    );

    const reviews = parseSentenceBlockReview(raw, RANGE);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({
      index: 3,
      corrected: 'I went home yesterday.',
      rewrite: 'Yesterday, I headed home.',
      issues: [
        {
          type: 'tense',
          wrong: 'go',
          suggestion: 'went',
          explanation: 'The action happened yesterday.',
          rule: 'past simple for finished actions',
        },
      ],
      vocabulary_upgrades: [{ from: 'go', to: 'head to', reason: 'more precise' }],
      naturalness: { level: 'slightly_unnatural', note: 'Wrong tense.' },
      coherence: { note: 'Good link with the previous sentence.' },
      register: 'informal',
      rewrite_reason: 'Keeps the meaning in a natural order.',
      major_change: true,
    });
  });

  test('tolerates JSON inside a markdown code fence', () => {
    const raw = `\`\`\`json\n${payload(sentence())}\n\`\`\``;
    expect(parseSentenceBlockReview(raw, RANGE).map(item => item.index)).toEqual([2]);
  });

  test('tolerates JSON surrounded by prose', () => {
    const raw = `Here is the review you asked for:\n${payload(sentence())}\nI hope it helps!`;
    expect(parseSentenceBlockReview(raw, RANGE).map(item => item.index)).toEqual([2]);
  });

  test('normalizes an unknown issue type to other', () => {
    const raw = payload(
      sentence({
        issues: [{ type: 'made_up', wrong: 'go', suggestion: 'went', explanation: 'x', rule: 'y' }],
      }),
    );
    expect(parseSentenceBlockReview(raw, RANGE)[0]?.issues[0]?.type).toBe('other');
  });

  test('drops sentences outside the own range, including context', () => {
    const raw = payload(sentence({ index: 1 }), sentence({ index: 2 }), sentence({ index: 5 }));
    expect(parseSentenceBlockReview(raw, RANGE).map(item => item.index)).toEqual([2]);
    expect(parseSentenceBlockReview(raw, { ownStartIndex: 2, ownEndIndex: 2 })).toHaveLength(1);
  });

  test('drops entries without an integer index and folds duplicate indices', () => {
    const raw = payload(
      sentence({ index: undefined }),
      sentence({ index: 2, corrected: 'first' }),
      sentence({ index: 2, corrected: 'second' }),
    );
    const reviews = parseSentenceBlockReview(raw, RANGE);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.corrected).toBe('first');
  });

  test('defaults every missing optional field safely', () => {
    const raw = JSON.stringify({
      sentences: [
        {
          index: 2,
          corrected: 'He is here.',
          rewrite: 'He is here now.',
        },
      ],
    });

    expect(parseSentenceBlockReview(raw, RANGE)[0]).toEqual({
      index: 2,
      corrected: 'He is here.',
      rewrite: 'He is here now.',
      issues: [],
      vocabulary_upgrades: [],
      naturalness: { level: 'natural', note: '' },
      coherence: { note: '' },
      register: 'neutral',
      rewrite_reason: '',
      major_change: false,
    });
  });

  test('returns an empty list when every sentence is out of range', () => {
    expect(parseSentenceBlockReview(payload(sentence({ index: 9 })), RANGE)).toEqual([]);
  });

  test('a non-object payload raises a response error', () => {
    expect(() => parseSentenceBlockReview('[1, 2, 3]', RANGE)).toThrow(OpenRouterResponseError);
    expect(() => parseSentenceBlockReview('not json at all', RANGE)).toThrow(
      OpenRouterResponseError,
    );
  });

  test('a payload without a sentences array raises a response error', () => {
    expect(() => parseSentenceBlockReview('{"review": []}', RANGE)).toThrow(
      OpenRouterResponseError,
    );
  });
});

describe('isBlockReviewComplete (TASK-WJ-006)', () => {
  test('is true when every expected index has a corrected and a rewrite', () => {
    expect(isBlockReviewComplete([review(2), review(3), review(4)], [2, 3, 4])).toBe(true);
  });

  test('is true for an empty work set', () => {
    expect(isBlockReviewComplete([], [])).toBe(true);
  });

  test('is false when an expected index is missing', () => {
    expect(isBlockReviewComplete([review(2), review(4)], [2, 3, 4])).toBe(false);
  });

  test('is false when a listed sentence has an empty corrected or rewrite', () => {
    expect(isBlockReviewComplete([review(2, '', 'I headed home.')], [2])).toBe(false);
    expect(isBlockReviewComplete([review(2, 'I went home.', '   ')], [2])).toBe(false);
    expect(isBlockReviewComplete([review(2, '', '')], [2])).toBe(false);
  });
});
