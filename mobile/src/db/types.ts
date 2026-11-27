/**
 * Row/entity types for the local serverless database (SPEC TASK-081).
 *
 * Shapes mirror the backend serializers (snake_case fields) so the same UI
 * models work against either storage backend (ROADMAP §15 data isolation:
 * local rows are separate data, but structurally compatible).
 */
import type { EnglishLevel } from '../api/profile';
import type { ImprovementSeverity } from '../api/sessions';

export type { ImprovementSeverity };

export type LocalMessageRole = 'user' | 'assistant';

export type LocalMessageStatus = 'pending' | 'complete' | 'failed';

/** Behaviour of a locally stored conversation. */
export type SessionKind = 'chat' | 'mock' | 'custom';

/** One conversation session stored on-device for serverless mode. */
export interface LocalSession {
  id: number;
  title: string;
  topic: string;
  topic_hint: string;
  learning_level: EnglishLevel;
  kind: SessionKind;
  /** Opaque mock-generation provenance; parsed only by the mock module. */
  mock_brief_json: string | null;
  created_at: string;
  updated_at: string;
}

/** Attributes accepted when creating a local session; omitted fields default. */
export interface NewLocalSession {
  title?: string;
  topic?: string;
  topic_hint?: string;
  learning_level?: EnglishLevel;
  kind?: SessionKind;
  /** Opaque mock-generation provenance; null for ordinary conversations. */
  mock_brief_json?: string | null;
}

/** One chat message belonging to a local session. */
export interface LocalMessageImprovement {
  /** The learner's original wording (the row's own `content`). */
  original: string;
  improved: string;
  explanation: string;
  severity: ImprovementSeverity;
}

/** One chat message belonging to a local session. */
export interface LocalMessage {
  id: number;
  session_id: number;
  role: LocalMessageRole;
  status: LocalMessageStatus;
  content: string;
  sequence: number;
  created_at: string;
  /**
   * Cached grammar improvement (migration v2); undefined while the message
   * has never been checked. Persisted so badges survive app restarts.
   */
  improvement?: LocalMessageImprovement;
}

/**
 * Rolling conversation summary for one local session (ROADMAP §5). The
 * boundary records how many messages are already folded into `content`.
 */
export interface LocalSummary {
  id: number;
  session_id: number;
  content: string;
  message_boundary: number;
  created_at: string;
  updated_at: string;
}

/** On-device learning profile; a single row exists at any time. */
export interface LocalLearningProfile {
  level: EnglishLevel;
  updated_at: string;
}

/**
 * A speaking practice history entry for a single practice session.
 */
export interface LocalPracticeHistoryRecord {
  id: number;
  user_id: number;
  title: string;
  description: string;
  raw_prompt: string;
  english_level: EnglishLevel;
  text: string;
  minutes: number;
  word_count: number;
  created_at: string;
  updated_at: string;
}

/**
 * FSRS card state of one sentence (migration v6, TASK-SENT-015).
 *
 * Mirrors `ts-fsrs`'s `State`: `new` has never been reviewed, `learning` is a
 * short-term step for a new card, `review` is the day-scale schedule, and
 * `relearning` is the short-term step after a lapse. Suspension is a separate
 * `suspended` flag (as in Anki), not a state.
 */
export type SentenceState = 'new' | 'learning' | 'review' | 'relearning';

/**
 * The four rating buttons of the review session, in Anki order. Each maps to
 * an FSRS `Rating` (1–4) that is also stored in the review log.
 */
export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

/** Which card shape produced a review: listen-and-type or situation recall. */
export type ReviewCardMode = 'dictation' | 'recall';

/** A learner-created topic holding a bank of real-life sentences. */
export interface SentenceTopicRecord {
  id: number;
  title: string;
  description: string;
  /**
   * Optional advanced guidance for sentence generation. It is stored as
   * untrusted learner context and never injected into the prompt as commands.
   */
  generation_prompt: string;
  english_level: EnglishLevel;
  /**
   * Learn-ahead window in minutes (Anki deck option): a `learning`/`relearning`
   * card due within this many minutes may be shown early once nothing else is
   * due. `0` disables. Bounded 0–50; default `DEFAULT_LEARN_AHEAD_MINUTES`.
   */
  learn_ahead_minutes: number;
  /**
   * Anki's "New cards/day": at most this many `new`-state cards may enter
   * practice per study day (the rest wait for the next day). `0` disables new
   * cards. Bounded 0–50; default `DEFAULT_NEW_CARDS_PER_DAY`.
   */
  new_cards_per_day: number;
  /**
   * Anki's "Maximum reviews/day": at most this many `review`-state cards per
   * study day. `0` disables reviews. Bounded 0–200; default
   * `DEFAULT_MAX_REVIEWS_PER_DAY`.
   */
  max_reviews_per_day: number;
  /**
   * Per-sitting session cap (was the fixed `MAX_PRACTICE_SESSION_CARDS`).
   * Bounded 5–50; default `DEFAULT_MAX_SESSION_CARDS`.
   */
  max_session_cards: number;
  created_at: string;
  updated_at: string;
}

/**
 * One sentence plus its FSRS review schedule. `normalized_text` is the
 * duplicate key (unique per topic) and `due_at` is an ISO timestamp — a freshly
 * generated sentence is due immediately.
 *
 * `stability` (days; FSRS memory strength) and `difficulty` (1–10) are the
 * FSRS memory state; `elapsed_days`/`scheduled_days` and `learning_steps` are
 * the remaining `Card` fields the scheduler replays the next review with.
 */
export interface SentenceRecord {
  id: number;
  topic_id: number;
  text: string;
  normalized_text: string;
  /**
   * The primary meaning — the first entry of {@link SentenceRecord.meanings}.
   * Kept as its own field so the practice screen and older callers can keep
   * reading a single value while the full list lives in `meanings`.
   */
  meaning: string;
  /** The primary situation — the first entry of {@link SentenceRecord.situations}. */
  situation: string;
  /**
   * Every stored meaning of the sentence (the first is mirrored in `meaning`).
   * A sentence may carry more than one sense, so the detail/edit screens show
   * them as an editable list.
   */
  meanings?: string[];
  /** Every stored situation (the first is mirrored in `situation`). */
  situations?: string[];
  /** Other natural phrasings with the same meaning. */
  alternatives?: string[];
  /** Register/nuance notes (formal, casual, slang, who says it to whom). */
  registers?: string[];
  /** Grammar/structure notes for the sentence's pattern. */
  grammar_notes?: string[];
  state: SentenceState;
  suspended: boolean;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  due_at: string;
  last_grade: ReviewGrade | '';
  last_reviewed_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * One append-only review event. The columns mirror Anki's `revlog` row so the
 * history can be fed to the FSRS optimizer:
 *
 * - `rating` is the FSRS value 1–4 (`grade` is its readable name);
 * - `state` is the card state *before* the review;
 * - `elapsed_days` is the gap FSRS saw, `scheduled_days` the interval the
 *   review produced, and `due_at` the next due date;
 * - `stability`/`difficulty` are the memory state after the review.
 */
export interface SentenceReviewLogRecord {
  id: number;
  sentence_id: number;
  topic_id: number;
  grade: ReviewGrade;
  rating: number;
  state: SentenceState;
  mode: ReviewCardMode;
  due_at: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  last_elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  review_duration_ms: number;
  reviewed_at: string;
}

/** Attributes accepted when creating a topic; omitted fields default. */
export interface NewSentenceTopic {
  title: string;
  description?: string;
  /** Optional advanced guidance used only for sentence generation. */
  generation_prompt?: string;
  english_level?: EnglishLevel;
  /** Learn-ahead window in minutes; defaults to `DEFAULT_LEARN_AHEAD_MINUTES`. */
  learn_ahead_minutes?: number;
  /** Anki's "New cards/day"; defaults to `DEFAULT_NEW_CARDS_PER_DAY`. */
  new_cards_per_day?: number;
  /** Anki's "Maximum reviews/day"; defaults to `DEFAULT_MAX_REVIEWS_PER_DAY`. */
  max_reviews_per_day?: number;
  /** Per-sitting session cap; defaults to `DEFAULT_MAX_SESSION_CARDS`. */
  max_session_cards?: number;
}

/**
 * One generated (or hand-written) sentence before it has an id. `meaning` and
 * `situation` are the single-value shorthand older callers pass; `meanings` and
 * `situations` carry the full lists (preferred when present). The remaining
 * fields are optional learning extras.
 */
export interface NewSentence {
  text: string;
  /** Primary meaning; use `meanings` to store more than one. */
  meaning?: string;
  /** Primary situation; use `situations` to store more than one. */
  situation?: string;
  meanings?: string[];
  situations?: string[];
  /** Other natural phrasings with the same meaning. */
  alternatives?: string[];
  /** Register/nuance notes. */
  registers?: string[];
  /** Grammar/structure notes. */
  grammar_notes?: string[];
}

/**
 * Parse a stored JSON-array column (or an already-parsed array) into an ordered
 * list of non-empty, de-duplicated trimmed strings. Malformed input yields `[]`
 * instead of throwing, so a corrupted row never crashes the list or the detail
 * screen.
 */
export function parseSentenceContentList(raw: unknown): string[] {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const text = item.trim();
    if (!text || seen.has(text)) {
      continue;
    }
    seen.add(text);
    result.push(text);
  }
  return result;
}

/** Serialise a content list into the JSON text form stored on the row. */
export function serializeSentenceContentList(list: readonly string[] | undefined): string {
  return JSON.stringify(parseSentenceContentList(list ?? []));
}

/** A topic row plus the counts the topic list shows. */
export interface SentenceTopicSummary extends SentenceTopicRecord {
  /** Sentences in the topic, suspended ones included. */
  sentence_count: number;
  /** Sentences due at the reference time, suspended ones excluded. */
  due_count: number;
}

/**
 * The review-state half of a sentence row: exactly what the scheduler returns
 * and the repository persists. Kept separate from the content columns so a
 * review can never accidentally rewrite the sentence the learner studies.
 * `suspended` is deliberately absent: grading never changes it.
 */
export interface SentenceReviewState {
  state: SentenceState;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  due_at: string;
  last_grade: ReviewGrade;
  last_reviewed_at: string;
}

/**
 * The review-log half of one graded review. `state` and `elapsed_days` describe
 * the card *before* the grade (Anki's revlog semantics); the rest describe the
 * resulting schedule.
 */
export interface SentenceReviewLogInput {
  grade: ReviewGrade;
  rating: number;
  state: SentenceState;
  due_at: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  last_elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reviewed_at: string;
}

// --- Word bank (WORD_BANK_V1, migration v7) ---------------------------------

/**
 * One dictionary sense group: a part of speech with its definitions. This is
 * the shape the Free Dictionary API (freedictionaryapi.com) returns, extended
 * with the extra data the API carries — usage tags, additional examples and
 * synonyms/antonyms at sense and definition level — so the AI's enrichment
 * proposal can replace the stored JSON wholesale and the change-review modal
 * can diff old vs new structurally. All extra fields are optional: rows
 * stored before the API switch keep parsing.
 */
export interface WordSense {
  partOfSpeech: string;
  definitions: WordSenseDefinition[];
  /** Word-level synonyms of this sense group (from the API entry). */
  synonyms?: string[];
  /** Word-level antonyms of this sense group (from the API entry). */
  antonyms?: string[];
}

/** One definition inside a sense group, with its examples and metadata. */
export interface WordSenseDefinition {
  definition: string;
  example?: string;
  /** Further example sentences beyond the first (capped at 3). */
  extraExamples?: string[];
  /** Usage labels from the dictionary ("informal", "UK", "archaic", ...). */
  tags?: string[];
  /** Synonyms of this specific sense (capped at 8). */
  synonyms?: string[];
  /** Antonyms of this specific sense (capped at 8). */
  antonyms?: string[];
}

/**
 * A learner-created vocabulary topic. `description` is free-form learner
 * context (domain, habits, self-described level) passed verbatim to the
 * generation and enrichment prompts; `extra_prompt` is an optional additional
 * AI instruction, `''` when absent. `is_system` marks the one seeded
 * "Collected words" topic words captured from Android text selection land in:
 * its title, description and extra prompt are locked and it cannot be deleted
 * (only its practice limits are editable). App code never creates system
 * topics — migration v10 seeds the single row.
 */
export interface WordTopicRecord {
  id: number;
  title: string;
  description: string;
  extra_prompt: string;
  /** Whether this is the seeded, undeletable collected-words topic. */
  is_system: boolean;
  /**
   * Learn-ahead window in minutes (Anki deck option): a `learning`/`relearning`
   * word due within this many minutes may be shown early once nothing else is
   * due. `0` disables. Bounded 0–50; default `DEFAULT_LEARN_AHEAD_MINUTES`.
   */
  learn_ahead_minutes: number;
  /** Anki's "New cards/day" for this topic; see {@link SentenceTopicRecord}. */
  new_cards_per_day: number;
  /** Anki's "Maximum reviews/day" for this topic. */
  max_reviews_per_day: number;
  /** Per-sitting session cap for this topic. */
  max_session_cards: number;
  created_at: string;
  updated_at: string;
}

/**
 * Where a word's learning data came from: the Free Dictionary API at creation
 * or fetch time, or an approved AI enrichment. Stored IPA always wins: an
 * enrichment may propose phonetics only to fill a word that has none, never to
 * replace the dictionary's pronunciation.
 */
export type WordDataSource = 'dictionary' | 'enriched';

/**
 * Whether the word has dictionary data. `'missing'` words (kept after a
 * transient API error) have empty `senses_json`/`phonetics_json` and are
 * excluded from sessions and due counts until a fetch fills them.
 */
export type WordDataStatus = 'complete' | 'missing';

/**
 * One English word plus its FSRS review schedule. `senses_json` and
 * `phonetics_json` are the parsed stored JSON: every dictionary sense (all
 * parts of speech) and the IPA strings. `enriched_at` is the ISO instant of
 * the last approved enrichment, null when the word was never enriched.
 */
export interface WordRecord {
  id: number;
  topic_id: number;
  text: string;
  normalized_text: string;
  senses_json: WordSense[];
  phonetics_json: string[];
  data_source: WordDataSource;
  data_status: WordDataStatus;
  enriched_at: string | null;
  state: SentenceState;
  suspended: boolean;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  due_at: string;
  last_grade: ReviewGrade | '';
  last_reviewed_at: string;
  created_at: string;
  updated_at: string;
}

/**
 * One append-only word review event. Same Anki `revlog` shape as the sentence
 * log so per-feature history can train the FSRS optimizer.
 */
export interface WordReviewLogRecord {
  id: number;
  word_id: number;
  topic_id: number;
  grade: ReviewGrade;
  rating: number;
  state: SentenceState;
  mode: ReviewCardMode;
  due_at: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  last_elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  review_duration_ms: number;
  reviewed_at: string;
}

/**
 * Parse the stored `senses_json` column into `WordSense[]`. Accepts already
 * parsed values too (the sql.js driver returns strings, but callers may hold
 * parsed data). Every entry is validated: sense groups without a usable part
 * of speech and empty/whitespace definitions are dropped; anything malformed
 * yields `[]` instead of throwing — a corrupted column must never crash the
 * word list or the practice screen.
 */
export function parseWordSenses(raw: unknown): WordSense[] {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const senses: WordSense[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const partOfSpeech = typeof record.partOfSpeech === 'string' ? record.partOfSpeech.trim() : '';
    const rawDefinitions = Array.isArray(record.definitions) ? record.definitions : [];
    const definitions: WordSenseDefinition[] = [];
    for (const rawDefinition of rawDefinitions) {
      if (typeof rawDefinition !== 'object' || rawDefinition === null) {
        continue;
      }
      const definitionRecord = rawDefinition as Record<string, unknown>;
      if (typeof definitionRecord.definition !== 'string') {
        continue;
      }
      const definition = definitionRecord.definition.trim();
      if (!definition) {
        continue;
      }
      const example =
        typeof definitionRecord.example === 'string' && definitionRecord.example.trim()
          ? definitionRecord.example.trim()
          : undefined;
      const parsed: WordSenseDefinition =
        example === undefined ? { definition } : { definition, example };
      const extraExamples = stringList(definitionRecord.extraExamples);
      if (extraExamples.length > 0) {
        parsed.extraExamples = extraExamples;
      }
      const tags = stringList(definitionRecord.tags);
      if (tags.length > 0) {
        parsed.tags = tags;
      }
      const synonyms = stringList(definitionRecord.synonyms);
      if (synonyms.length > 0) {
        parsed.synonyms = synonyms;
      }
      const antonyms = stringList(definitionRecord.antonyms);
      if (antonyms.length > 0) {
        parsed.antonyms = antonyms;
      }
      definitions.push(parsed);
    }
    if (partOfSpeech && definitions.length > 0) {
      const sense: WordSense = { partOfSpeech, definitions };
      const senseSynonyms = stringList(record.synonyms);
      if (senseSynonyms.length > 0) {
        sense.synonyms = senseSynonyms;
      }
      const senseAntonyms = stringList(record.antonyms);
      if (senseAntonyms.length > 0) {
        sense.antonyms = senseAntonyms;
      }
      senses.push(sense);
    }
  }
  return senses;
}

/** Non-empty trimmed strings from an optional array (safe defaults). */
function stringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

/**
 * Parse the stored `phonetics_json` column into the IPA strings. Malformed
 * JSON and non-string/empty entries yield safe defaults (`[]`) instead of
 * throwing.
 */
export function parseWordPhonetics(raw: unknown): string[] {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

/** Attributes accepted when creating a word topic; omitted fields default. */
export interface NewWordTopic {
  title: string;
  description?: string;
  /** Optional additional AI instruction appended to every prompt. */
  extra_prompt?: string;
  /** Learn-ahead window in minutes; defaults to `DEFAULT_LEARN_AHEAD_MINUTES`. */
  learn_ahead_minutes?: number;
  /** Anki's "New cards/day"; defaults to `DEFAULT_NEW_CARDS_PER_DAY`. */
  new_cards_per_day?: number;
  /** Anki's "Maximum reviews/day"; defaults to `DEFAULT_MAX_REVIEWS_PER_DAY`. */
  max_reviews_per_day?: number;
  /** Per-sitting session cap; defaults to `DEFAULT_MAX_SESSION_CARDS`. */
  max_session_cards?: number;
}

/**
 * One word candidate before it has an id. Senses/phonetics arrive already
 * parsed; a candidate with `data_status: 'missing'` (kept after a transient
 * dictionary error) has empty arrays.
 */
export interface NewWord {
  text: string;
  senses_json?: WordSense[];
  phonetics_json?: string[];
  data_source?: WordDataSource;
  data_status?: WordDataStatus;
}

/** A topic row plus the counts the topic list shows. */
export interface WordTopicSummary extends WordTopicRecord {
  /** Words in the topic, suspended ones included. */
  word_count: number;
  /** Complete words due at the reference time, suspended ones excluded. */
  due_count: number;
}

/**
 * The review-log half of one graded word review — the same Anki `revlog`
 * semantics the sentence log uses, so both histories train the FSRS optimizer.
 */
export type WordReviewLogInput = SentenceReviewLogInput;

// --- Writing Journal (WRITING_JOURNAL_V1, migration v13) --------------------

/**
 * The six CEFR levels a writing review may estimate. Deliberately narrower
 * than {@link EnglishLevel}: an estimate is informational and never `AUTO`.
 */
export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

/** Every valid CEFR estimate, lowest first. */
export const CEFR_LEVELS: readonly CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** How a writing entry's prompt was chosen. */
export type WritingPromptSource = 'daily' | 'topic' | 'custom';

/** Lifecycle of one writing entry. */
export type WritingEntryStatus = 'draft' | 'submitted' | 'reviewing' | 'reviewed' | 'failed';

/** Lifecycle of the resumable feedback job for one entry. */
export type WritingFeedbackJobStatus = 'queued' | 'running' | 'done' | 'failed';

/** Which model request produced an AI-call audit row. */
export type WritingAiCallPurpose = 'prompt' | 'sentence_block' | 'overall';

/** Whether the recorded AI call succeeded or failed. */
export type WritingAiCallStatus = 'ok' | 'error';

/** The §2.4 issue categories; unknown model values normalize to `other`. */
export type WritingIssueType =
  | 'grammar'
  | 'spelling'
  | 'punctuation'
  | 'tense'
  | 'articles'
  | 'preposition'
  | 'word_order'
  | 'word_choice'
  | 'agreement'
  | 'unclear'
  | 'other';

/** Every valid issue type, used to normalize model output. */
export const WRITING_ISSUE_TYPES: readonly WritingIssueType[] = [
  'grammar',
  'spelling',
  'punctuation',
  'tense',
  'articles',
  'preposition',
  'word_order',
  'word_choice',
  'agreement',
  'unclear',
  'other',
];

/** `naturalness.level` from the §2.4 contract. */
export type WritingNaturalnessLevel = 'natural' | 'slightly_unnatural' | 'unnatural';

/** `register` from the §2.4 contract. */
export type WritingRegister = 'neutral' | 'formal' | 'informal';

/** `level_confidence` from the §2.5 contract. */
export type WritingLevelConfidence = 'low' | 'medium' | 'high';

/** One concrete issue in a learner's sentence. */
export interface WritingIssue {
  type: WritingIssueType;
  wrong: string;
  suggestion: string;
  explanation: string;
  rule: string;
}

/** One vocabulary upgrade suggested for a sentence. */
export interface WritingVocabularyUpgrade {
  from: string;
  to: string;
  reason: string;
}

/** How natural one sentence reads. */
export interface WritingNaturalness {
  level: WritingNaturalnessLevel;
  note: string;
}

/** How one sentence connects to its neighbours. */
export interface WritingCoherence {
  note: string;
}

/** The parsed per-sentence review stored in `writing_sentence_reviews`. */
export interface WritingSentenceReview {
  index: number;
  corrected: string;
  rewrite: string;
  issues: WritingIssue[];
  vocabulary_upgrades: WritingVocabularyUpgrade[];
  naturalness: WritingNaturalness;
  coherence: WritingCoherence;
  register: WritingRegister;
  rewrite_reason: string;
  major_change: boolean;
}

/** One recurring error pattern in the overall review. */
export interface WritingRecurringError {
  type: WritingIssueType;
  note: string;
  example: string;
}

/** The parsed overall review stored in `writing_overall_reviews` (§2.5). */
export interface WritingOverallReview {
  estimated_level: CefrLevel;
  level_confidence: WritingLevelConfidence;
  level_rationale: string;
  summary: string;
  strengths: string[];
  weaknesses: string[];
  recurring_errors: WritingRecurringError[];
  grammar_notes: string[];
  vocabulary_notes: string[];
  coherence_notes: string[];
  next_steps: string[];
  encouragement: string;
  level_plus_paragraph: string;
  level_plus_explanation: string;
  suggested_prompts: string[];
}

/** Where a writing topic came from: the learner's form or an AI generation. */
export type WritingTopicSource = 'learner' | 'ai';

/** A learner-created or AI-chosen writing topic/situation. */
export interface WritingTopicRecord {
  id: number;
  title: string;
  description: string;
  extra_prompt: string;
  /** Reserved for a future seeded topic; never true for learner topics. */
  is_system: boolean;
  /** `ai` topics show a badge in the journal and cannot be edited, only deleted. */
  source: WritingTopicSource;
  created_at: string;
  updated_at: string;
}

/** One journal entry plus its lifecycle metadata. */
export interface WritingEntryRecord {
  id: number;
  topic_id: number | null;
  prompt_text: string;
  prompt_source: WritingPromptSource;
  /** `YYYY-MM-DD` for a daily prompt, otherwise null. */
  prompt_day: string | null;
  content: string;
  word_count: number;
  status: WritingEntryStatus;
  cefr_estimate: CefrLevel | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
}

/** The cached daily prompt for one local day. */
export interface WritingDailyPromptRecord {
  id: number;
  day_key: string;
  topic_id: number | null;
  prompt_text: string;
  created_at: string;
}

/** The resumable feedback job for one entry. */
export interface WritingFeedbackJobRecord {
  id: number;
  entry_id: number;
  status: WritingFeedbackJobStatus;
  total_blocks: number;
  completed_blocks: number;
  overall_done: boolean;
  attempts: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

/** One merged per-sentence review row (`review_json` parsed). */
export interface WritingSentenceReviewRecord {
  id: number;
  entry_id: number;
  sentence_index: number;
  original_text: string;
  review_json: WritingSentenceReview;
  created_at: string;
}

/** One overall review attempt (`review_json` parsed). */
export interface WritingOverallReviewRecord {
  id: number;
  entry_id: number;
  review_json: WritingOverallReview;
  raw_text: string;
  model: string;
  created_at: string;
}

/** One AI request/response audit row; never stores the API key. */
export interface WritingAiCallRecord {
  id: number;
  entry_id: number | null;
  purpose: WritingAiCallPurpose;
  block_index: number | null;
  request_summary: string;
  raw_response: string;
  model: string;
  status: WritingAiCallStatus;
  error_message: string | null;
  created_at: string;
}

/** Attributes accepted when creating a writing topic; omitted fields default. */
export interface NewWritingTopic {
  title: string;
  description?: string;
  extra_prompt?: string;
  /** `learner` (form) by default; `ai` marks AI-chosen topics. */
  source?: WritingTopicSource;
}

/** Attributes accepted when creating a writing entry; omitted fields default. */
export interface NewWritingEntry {
  topic_id?: number | null;
  prompt_text?: string;
  prompt_source?: WritingPromptSource;
  prompt_day?: string | null;
  content?: string;
  word_count?: number;
  status?: WritingEntryStatus;
}

/** Decode a stored JSON column without ever throwing. */
function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Non-empty trimmed strings from an optional array. */
function writingStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

function normalizeIssue(raw: unknown): WritingIssue | null {
  if (!isRecord(raw)) {
    return null;
  }
  const wrong = textOf(raw.wrong);
  const suggestion = textOf(raw.suggestion);
  const explanation = textOf(raw.explanation);
  const rule = textOf(raw.rule);
  if (!wrong && !suggestion && !explanation && !rule) {
    return null;
  }
  const type =
    typeof raw.type === 'string' && (WRITING_ISSUE_TYPES as readonly string[]).includes(raw.type)
      ? (raw.type as WritingIssueType)
      : 'other';
  return { type, wrong, suggestion, explanation, rule };
}

function normalizeVocabulary(raw: unknown): WritingVocabularyUpgrade | null {
  if (!isRecord(raw)) {
    return null;
  }
  const from = textOf(raw.from);
  const to = textOf(raw.to);
  if (!from && !to) {
    return null;
  }
  return { from, to, reason: textOf(raw.reason) };
}

function normalizeNaturalnessLevel(raw: unknown): WritingNaturalnessLevel {
  if (raw === 'slightly_unnatural' || raw === 'unnatural') {
    return raw;
  }
  return 'natural';
}

function normalizeRegister(raw: unknown): WritingRegister {
  if (raw === 'formal' || raw === 'informal') {
    return raw;
  }
  return 'neutral';
}

/**
 * Normalize one decoded sentence-review object into the §2.4 shape. Missing
 * optional fields get safe defaults; malformed entries are dropped rather than
 * throwing. The caller decides whether `corrected`/`rewrite` are required.
 */
export function normalizeWritingSentenceReview(value: unknown): WritingSentenceReview | null {
  if (!isRecord(value)) {
    return null;
  }
  const index =
    typeof value.index === 'number' && Number.isFinite(value.index) ? Math.trunc(value.index) : 0;
  const naturalnessRaw = isRecord(value.naturalness) ? value.naturalness : {};
  const coherenceRaw = isRecord(value.coherence) ? value.coherence : {};
  return {
    index,
    corrected: textOf(value.corrected),
    rewrite: textOf(value.rewrite),
    issues: Array.isArray(value.issues)
      ? value.issues.map(normalizeIssue).filter((issue): issue is WritingIssue => issue !== null)
      : [],
    vocabulary_upgrades: Array.isArray(value.vocabulary_upgrades)
      ? value.vocabulary_upgrades
          .map(normalizeVocabulary)
          .filter((upgrade): upgrade is WritingVocabularyUpgrade => upgrade !== null)
      : [],
    naturalness: {
      level: normalizeNaturalnessLevel(naturalnessRaw.level),
      note: textOf(naturalnessRaw.note),
    },
    coherence: { note: textOf(coherenceRaw.note) },
    register: normalizeRegister(value.register),
    rewrite_reason: textOf(value.rewrite_reason),
    major_change: value.major_change === true,
  };
}

/**
 * Parse a stored `writing_sentence_reviews.review_json` value. Malformed JSON
 * or a non-object payload yields `null` instead of throwing, so one corrupt
 * row never crashes the entry screen.
 */
export function parseWritingSentenceReview(raw: unknown): WritingSentenceReview | null {
  return normalizeWritingSentenceReview(parseJsonValue(raw));
}

/** Serialize a sentence review into the `review_json` text form. */
export function serializeWritingSentenceReview(review: WritingSentenceReview): string {
  return JSON.stringify(review);
}

function normalizeRecurringError(raw: unknown): WritingRecurringError | null {
  if (!isRecord(raw)) {
    return null;
  }
  const note = textOf(raw.note);
  const example = textOf(raw.example);
  if (!note && !example) {
    return null;
  }
  const type =
    typeof raw.type === 'string' && (WRITING_ISSUE_TYPES as readonly string[]).includes(raw.type)
      ? (raw.type as WritingIssueType)
      : 'other';
  return { type, note, example };
}

function normalizeConfidence(raw: unknown): WritingLevelConfidence {
  if (raw === 'low' || raw === 'high') {
    return raw;
  }
  return 'medium';
}

function normalizeCefrLevel(raw: unknown): CefrLevel | null {
  return typeof raw === 'string' && (CEFR_LEVELS as readonly string[]).includes(raw)
    ? (raw as CefrLevel)
    : null;
}

/**
 * Normalize one decoded overall-review object into the §2.5 shape. An invalid
 * or missing `estimated_level` makes the payload unusable and yields `null`;
 * every other optional field gets a safe default.
 */
export function normalizeWritingOverallReview(value: unknown): WritingOverallReview | null {
  if (!isRecord(value)) {
    return null;
  }
  const estimatedLevel = normalizeCefrLevel(value.estimated_level);
  if (!estimatedLevel) {
    return null;
  }
  return {
    estimated_level: estimatedLevel,
    level_confidence: normalizeConfidence(value.level_confidence),
    level_rationale: textOf(value.level_rationale),
    summary: textOf(value.summary),
    strengths: writingStringList(value.strengths),
    weaknesses: writingStringList(value.weaknesses),
    recurring_errors: Array.isArray(value.recurring_errors)
      ? value.recurring_errors
          .map(normalizeRecurringError)
          .filter((error): error is WritingRecurringError => error !== null)
      : [],
    grammar_notes: writingStringList(value.grammar_notes),
    vocabulary_notes: writingStringList(value.vocabulary_notes),
    coherence_notes: writingStringList(value.coherence_notes),
    next_steps: writingStringList(value.next_steps),
    encouragement: textOf(value.encouragement),
    level_plus_paragraph: textOf(value.level_plus_paragraph),
    level_plus_explanation: textOf(value.level_plus_explanation),
    suggested_prompts: writingStringList(value.suggested_prompts),
  };
}

/**
 * Parse a stored `writing_overall_reviews.review_json` value. Malformed JSON,
 * a non-object payload or a missing/invalid CEFR estimate yields `null`
 * instead of throwing.
 */
export function parseWritingOverallReview(raw: unknown): WritingOverallReview | null {
  return normalizeWritingOverallReview(parseJsonValue(raw));
}

/** Serialize an overall review into the `review_json` text form. */
export function serializeWritingOverallReview(review: WritingOverallReview): string {
  return JSON.stringify(review);
}
