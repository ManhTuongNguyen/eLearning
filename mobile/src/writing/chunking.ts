/**
 * Sentence segmentation and review-block planning for the Writing Journal
 * (WRITING_JOURNAL_V1 TASK-WJ-004).
 *
 * Pure module: no storage, no clock, no network. The learner's text is split
 * into sentences, those sentences are grouped into request-sized segments
 * (target {@link BLOCK_TARGET}, reduced only when the split would be unfair),
 * and each segment becomes one review block carrying up to
 * {@link BLOCK_OVERLAP} neighbour sentences as context. The model is later told
 * to review only the block's own range.
 */
import type { SentenceBlock, SentenceReview, SentenceSegment, WritingSentence } from './types';

/** Desired — and maximum — number of sentences reviewed in one request. */
export const BLOCK_TARGET = 5;
/** The smallest block size the planner may reduce to. */
export const BLOCK_MIN = 3;
/** Sentences of neighbour context sent before/after each own range. */
export const BLOCK_OVERLAP = 2;

/**
 * Common abbreviations whose trailing period never ends a sentence. Compared
 * case-insensitively; dotted forms (`e.g`, `i.e`, `a.m`, `u.s`) are also caught
 * generically by {@link isAbbreviation}.
 */
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'mt',
  'vs',
  'etc',
  'e.g',
  'i.e',
  'a.m',
  'p.m',
  'u.s',
  'u.k',
  'no',
  'fig',
  'approx',
  'dept',
  'est',
  'inc',
  'ltd',
  'co',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);

const CLOSING_CHARS = new Set(['"', "'", '”', '’', ')', ']', '}']);
const SENTENCE_START = /[A-Z0-9"'“”‘’([{]/;

function isWhitespace(char: string): boolean {
  return char !== '' && /\s/.test(char);
}

function isDigit(char: string): boolean {
  return char !== '' && char >= '0' && char <= '9';
}

/** Whether the period at `index` sits between two digits (`3.14`). */
function isDecimalPoint(text: string, index: number): boolean {
  return isDigit(text.charAt(index - 1)) && isDigit(text.charAt(index + 1));
}

/** The word (letters and internal dots) immediately before a period. */
function wordBefore(text: string, dotIndex: number): string {
  let start = dotIndex;
  while (start > 0) {
    const char = text.charAt(start - 1);
    if (!/[A-Za-z.]/.test(char)) {
      break;
    }
    start -= 1;
  }
  return text.slice(start, dotIndex);
}

function isAbbreviation(token: string): boolean {
  if (!token) {
    return false;
  }
  const lower = token.toLowerCase();
  if (ABBREVIATIONS.has(lower)) {
    return true;
  }
  // Dotted forms such as `e.g`, `i.e`, `U.S`, `a.m` (each part 1–2 letters).
  if (lower.includes('.')) {
    return lower
      .split('.')
      .filter(part => part !== '')
      .every(part => part.length <= 2);
  }
  // Single-letter initials ("J. K. Rowling").
  return /^[A-Z]$/.test(token);
}

/**
 * Decide whether the punctuation run ending at `end` closes a sentence.
 * Returns the exclusive end offset (including any trailing closing quote) or
 * `-1` when the punctuation is internal. `strong` punctuation (`!`/`?`) splits
 * before any following word; a period or ellipsis only splits when the next
 * non-space character can start a sentence (uppercase/digit/quote) or the text
 * ends.
 */
function boundaryAfter(text: string, end: number, strong: boolean): number {
  let cursor = end;
  while (cursor < text.length && CLOSING_CHARS.has(text.charAt(cursor))) {
    cursor += 1;
  }
  if (cursor >= text.length) {
    return cursor;
  }
  if (!isWhitespace(text.charAt(cursor))) {
    return -1;
  }
  let next = cursor;
  while (next < text.length && isWhitespace(text.charAt(next))) {
    next += 1;
  }
  if (next >= text.length) {
    return cursor;
  }
  if (strong) {
    return cursor;
  }
  return SENTENCE_START.test(text.charAt(next)) ? cursor : -1;
}

/** Find the exclusive end of a sentence starting at `index`, or -1. */
function findSentenceEnd(text: string, index: number): number {
  const char = text.charAt(index);
  if (char === '!' || char === '?') {
    let end = index + 1;
    while (end < text.length) {
      const next = text.charAt(end);
      if (next !== '!' && next !== '?') {
        break;
      }
      end += 1;
    }
    return boundaryAfter(text, end, true);
  }
  if (char === '…') {
    return boundaryAfter(text, index + 1, false);
  }
  if (char !== '.') {
    return -1;
  }
  if (isDecimalPoint(text, index)) {
    return -1;
  }
  let end = index;
  while (end < text.length && text.charAt(end) === '.') {
    end += 1;
  }
  // A single period may be an abbreviation or an initial; a run (`...`) is an
  // ellipsis and is handled by the sentence-start rule.
  if (end - index === 1 && isAbbreviation(wordBefore(text, index))) {
    return -1;
  }
  return boundaryAfter(text, end, false);
}

/**
 * Split `text` into sentences while preserving the learner's exact wording.
 * Paragraph breaks are allowed (a sentence may contain `\n`); abbreviations,
 * decimals, ellipses and trailing quotes never split mid-token, and empty
 * sentences are never returned.
 */
export function segmentSentences(text: string): WritingSentence[] {
  const sentences: WritingSentence[] = [];
  if (!text?.trim()) {
    return sentences;
  }

  const push = (from: number, to: number): void => {
    let start = from;
    let end = to;
    while (start < end && isWhitespace(text.charAt(start))) {
      start += 1;
    }
    while (end > start && isWhitespace(text.charAt(end - 1))) {
      end -= 1;
    }
    if (end > start) {
      sentences.push({
        index: sentences.length,
        text: text.slice(start, end),
        start,
        end,
      });
    }
  };

  let sentenceStart = 0;
  let cursor = 0;
  while (cursor < text.length) {
    const boundary = findSentenceEnd(text, cursor);
    if (boundary === -1) {
      cursor += 1;
      continue;
    }
    push(sentenceStart, boundary);
    sentenceStart = boundary;
    cursor = boundary;
  }
  push(sentenceStart, text.length);
  return sentences;
}

function repeat(value: number, times: number): number[] {
  return Array.from({ length: times }, () => value);
}

/**
 * Choose the block sizes for `count` sentences. The largest target from
 * {@link BLOCK_TARGET} down to {@link BLOCK_MIN} whose sequential chunking is
 * fair wins (all blocks `s`, optionally a last block of `s - 1`). When no target
 * is fair, the minimum number of blocks spreads the sentences evenly.
 */
function chooseBlockSizes(count: number): number[] {
  for (let size = BLOCK_TARGET; size >= BLOCK_MIN; size -= 1) {
    const remainder = count % size;
    if (remainder === 0) {
      return repeat(size, count / size);
    }
    if (remainder === size - 1 && size - 1 >= BLOCK_MIN) {
      return [...repeat(size, Math.floor(count / size)), size - 1];
    }
  }
  const blockCount = Math.ceil(count / BLOCK_TARGET);
  const base = Math.floor(count / blockCount);
  const extra = count % blockCount;
  return Array.from({ length: blockCount }, (_, index) => base + (index < extra ? 1 : 0));
}

/**
 * Plan the segments reviewed in one request each. `count` is the number of
 * sentences in the entry; ranges are contiguous, inclusive and sum to `count`.
 * A target is never forced: short writings are spread evenly, a trailing 1- or
 * 2-sentence block is never produced, and every size stays within
 * [{@link BLOCK_MIN}, {@link BLOCK_TARGET}] once there are at least
 * {@link BLOCK_MIN} sentences.
 */
export function planSegments(count: number): SentenceSegment[] {
  const sentenceCount = Math.max(0, Math.trunc(count));
  if (sentenceCount === 0) {
    return [];
  }
  const sizes = chooseBlockSizes(sentenceCount);
  const segments: SentenceSegment[] = [];
  let startIndex = 0;
  sizes.forEach((size, segmentIndex) => {
    segments.push({
      segmentIndex,
      startIndex,
      endIndex: startIndex + size - 1,
    });
    startIndex += size;
  });
  return segments;
}

/**
 * Build one review request per segment. Each block reviews its own range and
 * carries up to `overlap` preceding and following sentences as context; the
 * first/last blocks are capped at the text bounds.
 */
export function buildSentenceBlocks(
  segments: readonly SentenceSegment[],
  overlap: number = BLOCK_OVERLAP,
): SentenceBlock[] {
  if (segments.length === 0) {
    return [];
  }
  const lastIndex = segments[segments.length - 1]?.endIndex ?? 0;
  const context = Math.max(0, Math.trunc(overlap));
  return segments.map((segment, blockIndex) => ({
    blockIndex,
    ownStartIndex: segment.startIndex,
    ownEndIndex: segment.endIndex,
    startIndex: Math.max(0, segment.startIndex - context),
    endIndex: Math.min(lastIndex, segment.endIndex + context),
  }));
}

function hasContent(review: SentenceReview): boolean {
  return review.corrected.trim() !== '' || review.rewrite.trim() !== '';
}

/**
 * Merge per-request reviews into exactly one review per global sentence index.
 * Duplicate indices (from adaptive sub-splits) are folded together, keeping
 * the first review that has content; an all-empty duplicate keeps the first.
 * Results are ordered by `index`.
 */
export function mergeBlockReviews(reviews: readonly SentenceReview[]): SentenceReview[] {
  const byIndex = new Map<number, SentenceReview>();
  for (const review of reviews) {
    const existing = byIndex.get(review.index);
    if (!existing) {
      byIndex.set(review.index, review);
      continue;
    }
    if (!hasContent(existing) && hasContent(review)) {
      byIndex.set(review.index, review);
    }
  }
  return [...byIndex.values()].sort((left, right) => left.index - right.index);
}
