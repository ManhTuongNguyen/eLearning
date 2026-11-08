/**
 * Word-level writing diff tests (TASK-WJ-005).
 *
 * Pure module: these pin tokenization, the LCS segments the red/green view
 * renders, the change ratio and the whole-sentence-rewrite threshold.
 */
import {
  changeRatio,
  diffSummary,
  diffWords,
  shouldPresentAsRewrite,
  tokenizeWords,
} from '../src/writing/writingDiff';

describe('tokenizeWords (TASK-WJ-005)', () => {
  test('splits on whitespace and keeps punctuation attached', () => {
    expect(tokenizeWords('Hello, world! How are you?')).toEqual([
      'Hello,',
      'world!',
      'How',
      'are',
      'you?',
    ]);
    expect(tokenizeWords('  spaced   out  ')).toEqual(['spaced', 'out']);
  });

  test('empty text yields no tokens', () => {
    expect(tokenizeWords('')).toEqual([]);
    expect(tokenizeWords('   ')).toEqual([]);
  });
});

describe('diffWords (TASK-WJ-005)', () => {
  test('identical text is one same segment', () => {
    expect(diffWords('The cat sat.', 'The cat sat.')).toEqual([
      { kind: 'same', text: 'The cat sat.' },
    ]);
  });

  test('a single inserted word is an added segment', () => {
    expect(diffWords('The cat sat.', 'The small cat sat.')).toEqual([
      { kind: 'same', text: 'The' },
      { kind: 'added', text: 'small' },
      { kind: 'same', text: 'cat sat.' },
    ]);
  });

  test('a single removed word is a removed segment', () => {
    expect(diffWords('The small cat sat.', 'The cat sat.')).toEqual([
      { kind: 'same', text: 'The' },
      { kind: 'removed', text: 'small' },
      { kind: 'same', text: 'cat sat.' },
    ]);
  });

  test('a replaced word produces a removed + added pair', () => {
    const segments = diffWords('The cat sat.', 'The dog sat.');
    expect(segments).toContainEqual({ kind: 'removed', text: 'cat' });
    expect(segments).toContainEqual({ kind: 'added', text: 'dog' });
    expect(segments).toContainEqual({ kind: 'same', text: 'The' });
    expect(segments).toContainEqual({ kind: 'same', text: 'sat.' });
  });

  test('multiple changes keep the surrounding same text', () => {
    expect(diffWords('one two three four', 'one X three Y')).toEqual([
      { kind: 'same', text: 'one' },
      { kind: 'removed', text: 'two' },
      { kind: 'added', text: 'X' },
      { kind: 'same', text: 'three' },
      { kind: 'removed', text: 'four' },
      { kind: 'added', text: 'Y' },
    ]);
  });

  test('punctuation stays attached to its word', () => {
    expect(diffWords('Hello, world!', 'Hello, there!')).toEqual([
      { kind: 'same', text: 'Hello,' },
      { kind: 'removed', text: 'world!' },
      { kind: 'added', text: 'there!' },
    ]);
  });
});

describe('changeRatio (TASK-WJ-005)', () => {
  test('is 0 for identical text and 1 for fully different text', () => {
    expect(changeRatio('The cat sat.', 'The cat sat.')).toBe(0);
    expect(changeRatio('alpha beta', 'gamma delta')).toBe(1);
    expect(changeRatio('', '')).toBe(0);
    expect(changeRatio('', 'one two')).toBe(1);
  });

  test('reports the fraction of changed tokens', () => {
    // 1 removed + 1 added out of 4 aligned tokens.
    expect(changeRatio('The cat sat.', 'The dog sat.')).toBeCloseTo(0.5);
  });
});

describe('shouldPresentAsRewrite (TASK-WJ-005)', () => {
  test('is false below the threshold and true above it', () => {
    expect(shouldPresentAsRewrite(0.3)).toBe(false);
    expect(shouldPresentAsRewrite(0.59)).toBe(false);
    expect(shouldPresentAsRewrite(0.61)).toBe(true);
    expect(shouldPresentAsRewrite(0.9)).toBe(true);
  });

  test('honours a custom threshold', () => {
    expect(shouldPresentAsRewrite(0.5, 0.4)).toBe(true);
    expect(shouldPresentAsRewrite(0.5, 0.8)).toBe(false);
  });
});

describe('diffSummary (TASK-WJ-005)', () => {
  test('counts changed tokens for the caption', () => {
    expect(diffSummary(diffWords('The cat sat.', 'The dog sat.'))).toBe('2 changed');
    expect(diffSummary(diffWords('The cat sat.', 'The cat sat.'))).toBe('0 changed');
  });
});
