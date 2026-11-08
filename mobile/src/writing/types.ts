/**
 * Shared types for the Writing Journal pure modules (WRITING_JOURNAL_V1).
 *
 * The persisted review shapes live with the other database row types in
 * `db/types.ts`; the segmentation/chunking types below only describe positions
 * inside the learner's text, so they stay here and can be used without touching
 * storage.
 */
import type { WritingSentenceReview } from '../db/types';

export type {
  CefrLevel,
  WritingAiCallPurpose,
  WritingAiCallStatus,
  WritingCoherence,
  WritingEntryStatus,
  WritingFeedbackJobStatus,
  WritingIssue,
  WritingIssueType,
  WritingNaturalness,
  WritingNaturalnessLevel,
  WritingOverallReview,
  WritingPromptSource,
  WritingRecurringError,
  WritingRegister,
  WritingSentenceReview,
  WritingVocabularyUpgrade,
} from '../db/types';

/** One sentence located inside the learner's exact text. */
export interface WritingSentence {
  /** 0-based global sentence index. */
  index: number;
  /** The exact sentence text (surrounding whitespace trimmed). */
  text: string;
  /** Inclusive start offset in the original text. */
  start: number;
  /** Exclusive end offset in the original text. */
  end: number;
}

/**
 * One request-sized group of sentences. Ranges are inclusive and partition the
 * text: segment 0 starts at index 0 and the last segment ends at `count - 1`.
 */
export interface SentenceSegment {
  /** 0-based position among the segments. */
  segmentIndex: number;
  /** First own sentence index (inclusive). */
  startIndex: number;
  /** Last own sentence index (inclusive). */
  endIndex: number;
}

/**
 * One review request: the own range the model must review plus the neighbour
 * context it may read. `[ownStartIndex, ownEndIndex]` is a subset of
 * `[startIndex, endIndex]`.
 */
export interface SentenceBlock {
  blockIndex: number;
  ownStartIndex: number;
  ownEndIndex: number;
  startIndex: number;
  endIndex: number;
}

/** Alias used by the pure chunking/parsing modules. */
export type SentenceReview = WritingSentenceReview;

/** Optional learner topic/situation attached to a writing entry or prompt. */
export interface WritingTopicContext {
  title?: string;
  description?: string;
  extra_prompt?: string;
}

/** The three kinds of a word-level diff segment. */
export type DiffKind = 'same' | 'removed' | 'added';

/** One run of equal, removed or added words in a word-level diff. */
export interface DiffSegment {
  kind: DiffKind;
  text: string;
}
