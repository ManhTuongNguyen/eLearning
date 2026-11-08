/**
 * Word-level comparison diff for the Writing Journal (WRITING_JOURNAL_V1
 * TASK-WJ-005).
 *
 * Pure module: the comparison view and the per-sentence cards use it to show
 * what changed between the learner's original sentence and a corrected or
 * improved version. Punctuation stays attached to the word it follows, so the
 * red/green rendering does not detach commas and full stops.
 */
import type { DiffSegment } from './types';

/**
 * Split text into whitespace-separated words. Punctuation stays attached to the
 * word it follows (`Hello, world!` → `['Hello,', 'world!']`).
 */
export function tokenizeWords(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

/** Read one LCS cell, treating a missing row as a zero row. */
function cell(row: Uint32Array | undefined, index: number): number {
  return row?.[index] ?? 0;
}

/** Longest-common-subsequence table over two token arrays (suffix DP). */
function lcsTable(original: readonly string[], improved: readonly string[]): Uint32Array[] {
  const table: Uint32Array[] = Array.from(
    { length: original.length + 1 },
    () => new Uint32Array(improved.length + 1),
  );
  for (let left = original.length - 1; left >= 0; left -= 1) {
    const row = table[left] ?? new Uint32Array(improved.length + 1);
    for (let right = improved.length - 1; right >= 0; right -= 1) {
      row[right] =
        original[left] === improved[right]
          ? cell(table[left + 1], right + 1) + 1
          : Math.max(cell(table[left + 1], right), cell(row, right + 1));
    }
  }
  return table;
}

function appendSegment(segments: DiffSegment[], kind: DiffSegment['kind'], token: string): void {
  const previous = segments[segments.length - 1];
  if (previous && previous.kind === kind) {
    previous.text = `${previous.text} ${token}`;
    return;
  }
  segments.push({ kind, text: token });
}

/**
 * Compute a word-level diff with a standard LCS over tokens. Consecutive tokens
 * of the same kind are folded into one segment, so identical text yields a
 * single `same` segment and a replaced word yields a `removed` + `added` pair.
 */
export function diffWords(original: string, improved: string): DiffSegment[] {
  const originalTokens = tokenizeWords(original);
  const improvedTokens = tokenizeWords(improved);
  const table = lcsTable(originalTokens, improvedTokens);
  const segments: DiffSegment[] = [];

  let left = 0;
  let right = 0;
  while (left < originalTokens.length && right < improvedTokens.length) {
    const originalToken = originalTokens[left];
    const improvedToken = improvedTokens[right];
    if (originalToken === undefined || improvedToken === undefined) {
      break;
    }
    if (originalToken === improvedToken) {
      appendSegment(segments, 'same', originalToken);
      left += 1;
      right += 1;
    } else if (cell(table[left + 1], right) >= cell(table[left], right + 1)) {
      appendSegment(segments, 'removed', originalToken);
      left += 1;
    } else {
      appendSegment(segments, 'added', improvedToken);
      right += 1;
    }
  }
  for (const token of originalTokens.slice(left)) {
    appendSegment(segments, 'removed', token);
  }
  for (const token of improvedTokens.slice(right)) {
    appendSegment(segments, 'added', token);
  }
  return segments;
}

function tokenCount(segments: readonly DiffSegment[]): {
  same: number;
  removed: number;
  added: number;
} {
  const counts = { same: 0, removed: 0, added: 0 };
  for (const segment of segments) {
    counts[segment.kind] += segment.text ? segment.text.split(/\s+/).filter(Boolean).length : 0;
  }
  return counts;
}

/**
 * Fraction of tokens that changed (removed or added) out of every token in the
 * alignment, in the range 0–1. Identical text is 0 and completely different
 * text is 1.
 */
export function changeRatio(original: string, improved: string): number {
  const segments = diffWords(original, improved);
  const counts = tokenCount(segments);
  const total = counts.same + counts.removed + counts.added;
  if (total === 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, (counts.removed + counts.added) / total));
}

/**
 * Above this change ratio the UI shows the whole original sentence struck
 * through followed by the rewrite, instead of an inline word diff.
 */
export function shouldPresentAsRewrite(ratio: number, threshold = 0.6): boolean {
  return ratio >= threshold;
}

/** One-line caption for the diff, counting changed tokens. */
export function diffSummary(segments: readonly DiffSegment[]): string {
  const counts = tokenCount(segments);
  return `${counts.removed + counts.added} changed`;
}
