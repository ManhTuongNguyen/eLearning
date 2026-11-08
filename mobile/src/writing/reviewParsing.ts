/**
 * Sentence-block review contract and parser (WRITING_JOURNAL_V1 TASK-WJ-006).
 *
 * Pure module: no HTTP client, no storage, no clock. The service layer sends the
 * prompt below and hands the provider's raw text to
 * {@link parseSentenceBlockReview}; the feedback runner uses
 * {@link isBlockReviewComplete} to decide whether a block needs the adaptive
 * split-and-retry described in §2.6.
 */
import { normalizeWritingSentenceReview, type WritingSentenceReview } from '../db/types';
import { OpenRouterResponseError } from '../serverless/errors';

/**
 * System prompt for one sentence-block request. It states the §2.4 JSON shape,
 * demands JSON only, and pins the review to the block's own sentences so the
 * neighbour context is never reviewed again (and never double-counted).
 */
export const SENTENCE_REVIEW_SYSTEM_PROMPT = [
  'You review English writing by a learner in an English-learning application.',
  'You receive a numbered list of sentences. Some sentences are marked REVIEW and',
  'the rest are CONTEXT. Review ONLY the sentences marked REVIEW; never review or',
  'return a result for a CONTEXT sentence. The learner text is quoted verbatim.',
  'Respond with ONLY one JSON object and nothing else, using exactly this shape:',
  '{"sentences": [{"index": 0, "corrected": "<minimal grammar/typo correction>",',
  '"rewrite": "<better version of the same idea>", "issues": [{"type":',
  '"<grammar|spelling|punctuation|tense|articles|preposition|word_order|',
  'word_choice|agreement|unclear|other>", "wrong": "<original words>",',
  '"suggestion": "<replacement>", "explanation": "<one or two plain sentences>",',
  '"rule": "<short rule name>"}], "vocabulary_upgrades": [{"from": "<word>",',
  '"to": "<better word>", "reason": "<why>"}], "naturalness": {"level":',
  '"<natural|slightly_unnatural|unnatural>", "note": "<why>"}, "coherence":',
  '{"note": "<how the sentence connects to its neighbours>"}, "register":',
  '"<neutral|formal|informal>", "rewrite_reason": "<why the rewrite is better>",',
  '"major_change": <true|false>}]}',
  'Include exactly one entry per REVIEW sentence, using its given index.',
  '"corrected" must fix grammar, spelling and punctuation while preserving the',
  'learner\'s wording and meaning. "rewrite" improves the same idea at a level',
  'slightly above the learner\'s stated CEFR level. "major_change" is true only',
  'when the rewrite differs so much that the whole sentence should be shown.',
  "Keep every explanation short and understandable for the learner's level.",
  'Do not add commentary before or after the JSON object.',
].join('\n');

/** Inclusive range of the sentences a block must review (never its context). */
export interface BlockOwnRange {
  ownStartIndex: number;
  ownEndIndex: number;
}

/**
 * Decode the provider text into a JSON value. Mirrors the tolerant
 * `extractJsonObject` technique from `serverless/improvement.ts`: the direct
 * parse handles bare JSON, and the outermost brace span recovers JSON wrapped
 * in code fences or prose.
 */
export function extractJsonObject(text: string): unknown {
  try {
    return JSON.parse(text.trim());
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) {
      return null;
    }
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse one sentence-block completion into per-sentence reviews.
 *
 * Each listed sentence must carry an integer `index` inside the block's own
 * inclusive range; entries outside it (including echoed CONTEXT sentences) are
 * dropped. Unknown issue `type` values normalize to `other`, every optional
 * field defaults safely, and a duplicate index keeps its first occurrence.
 * A non-object payload, a missing `sentences` array, or JSON that cannot be
 * recovered is a contract violation and raises {@link OpenRouterResponseError};
 * an incomplete sentence is returned as-is so {@link isBlockReviewComplete}
 * can trigger the adaptive retry instead of losing the whole block.
 */
export function parseSentenceBlockReview(
  raw: string,
  range: BlockOwnRange,
): WritingSentenceReview[] {
  const payload = extractJsonObject(raw);
  if (!isRecord(payload)) {
    throw new OpenRouterResponseError('Sentence review response was not a JSON object.', null);
  }

  const listed = payload.sentences;
  if (!Array.isArray(listed)) {
    throw new OpenRouterResponseError(
      "Sentence review response is missing a 'sentences' array.",
      null,
    );
  }

  const seen = new Set<number>();
  const reviews: WritingSentenceReview[] = [];
  for (const item of listed) {
    if (!isRecord(item)) {
      continue;
    }
    const index = item.index;
    if (
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < range.ownStartIndex ||
      index > range.ownEndIndex ||
      seen.has(index)
    ) {
      continue;
    }
    const review = normalizeWritingSentenceReview(item);
    if (!review) {
      continue;
    }
    seen.add(index);
    reviews.push(review);
  }

  return reviews.sort((left, right) => left.index - right.index);
}

/**
 * Whether every expected sentence has a usable review. A sentence is complete
 * only when its review exists and both `corrected` and `rewrite` are non-empty;
 * anything else asks the caller to retry (or split) the block.
 */
export function isBlockReviewComplete(
  reviews: readonly WritingSentenceReview[],
  expectedIndices: readonly number[],
): boolean {
  if (expectedIndices.length === 0) {
    return true;
  }
  const byIndex = new Map<number, WritingSentenceReview>();
  for (const review of reviews) {
    byIndex.set(review.index, review);
  }
  return expectedIndices.every(index => {
    const review = byIndex.get(index);
    return review !== undefined && review.corrected.trim() !== '' && review.rewrite.trim() !== '';
  });
}
