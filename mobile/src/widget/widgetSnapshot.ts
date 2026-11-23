/**
 * Pure snapshot builder for the home-screen word widget (TASK-WW-002).
 *
 * The widget snapshot is a **derived display deck**, never a second database:
 * it is rebuilt from the existing `words` / `word_topics` rows whenever data
 * changes. This module owns the selection and shaping rules only — it does no
 * storage, no network, no clock work (the caller supplies `generatedAt`) and
 * imports no React. Shuffling takes an injected RNG so every branch is
 * deterministic and testable.
 *
 * No schema migration is involved: the widget only reads the word-bank tables
 * that already exist.
 */

import type { WordRecord, WordSense, WordSenseDefinition, WordTopicRecord } from '../db/types';
import type { ApplicationMode } from '../mode/types';
import type { SpeechPreferences } from '../tts/types';
import { normalizeSpeechPreferences } from '../tts/types';
import type {
  WidgetScope,
  WidgetSettings,
  WidgetSnapshot,
  WidgetTopicRef,
  WidgetWord,
} from './types';
import {
  WIDGET_DEFINITION_MAX_CHARS,
  WIDGET_EXAMPLE_MAX_CHARS,
  WIDGET_EXTRA_DEFINITION_MAX,
  WIDGET_IPA_MAX_CHARS,
  WIDGET_MAX_WORDS,
  WIDGET_SNAPSHOT_VERSION,
  WIDGET_TOPIC_MAX_CHARS,
} from './types';

/** Word text is short; this only guards against a corrupted column. */
const WIDGET_WORD_MAX_CHARS = 80;

/** Part-of-speech labels are short; this only guards against corrupted data. */
const WIDGET_PART_OF_SPEECH_MAX_CHARS = 40;

/** A topic plus the words that belong to it, as `resolveWidgetScope` expects. */
export interface WidgetTopicGroup {
  topic: WordTopicRecord;
  words: readonly WordRecord[];
}

/** The outcome of resolving a settings scope against the current word bank. */
export interface WidgetScopeResolution {
  /** The scope actually used (may differ from the requested one after fallback). */
  scope: WidgetScope;
  /** Eligible words in that scope, unshuffled. */
  words: WordRecord[];
  /** Human label for the snapshot footer, already sanitized. */
  label: string;
  /** True when the requested scope no longer exists and a fallback was used. */
  fallback: boolean;
}

/** Input for {@link buildWidgetSnapshot}. */
export interface BuildWidgetSnapshotInput {
  /** Every word row loaded from the local word bank. */
  words: readonly WordRecord[];
  /** Every topic row (including the seeded Collected words topic). */
  topics: readonly WordTopicRecord[];
  settings: WidgetSettings;
  /** The seeded Collected words topic id, or null when the DB is corrupt. */
  systemTopicId: number | null;
  mode: ApplicationMode;
  speech: SpeechPreferences;
  /** Injected so the builder stays pure; ISO instant recorded in the snapshot. */
  generatedAt: string;
  /** Injected Fisher–Yates RNG; defaults to `Math.random` for production use. */
  random?: () => number;
  /** The word currently on screen, used to avoid an immediate repeat. */
  previousWordId?: number;
}

/**
 * Collapse whitespace/newlines, trim, then cap at `maxChars`. When the text is
 * longer than the cap it is shortened and ends with `…`, so the result is
 * never longer than `maxChars`. Missing or blank input returns `''`.
 */
export function sanitizeWidgetText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return '';
  }
  if (!Number.isFinite(maxChars)) {
    return collapsed;
  }
  if (maxChars <= 0) {
    return '';
  }
  if (collapsed.length <= maxChars) {
    return collapsed;
  }
  if (maxChars === 1) {
    return '…';
  }
  return `${collapsed.slice(0, maxChars - 1).trimEnd()}…`;
}

/** Non-empty definition text, sanitized to the widget's definition cap. */
function definitionText(definition: WordSenseDefinition | undefined): string {
  return sanitizeWidgetText(definition?.definition, WIDGET_DEFINITION_MAX_CHARS);
}

/** The usable sense groups of a word (each with at least one definition). */
function sensesWithDefinitions(word: WordRecord): WordSense[] {
  if (!Array.isArray(word.senses_json)) {
    return [];
  }
  return word.senses_json.filter(
    sense =>
      Array.isArray(sense?.definitions) && sense.definitions.some(def => definitionText(def)),
  );
}

/** The first sense group/definition that can be shown, or null. */
interface SelectedDefinition {
  sense: WordSense;
  definitionIndex: number;
  definition: string;
}

function selectDefinition(senses: readonly WordSense[]): SelectedDefinition | null {
  for (const sense of senses) {
    for (let index = 0; index < sense.definitions.length; index += 1) {
      const definition = definitionText(sense.definitions[index]);
      if (definition) {
        return { sense, definitionIndex: index, definition };
      }
    }
  }
  return null;
}

/**
 * The first example in the selected definition, then the next definitions of
 * the same sense, then every other sense in order (first match wins).
 */
function selectExample(senses: readonly WordSense[], selected: SelectedDefinition): string | null {
  for (
    let index = selected.definitionIndex;
    index < selected.sense.definitions.length;
    index += 1
  ) {
    const example = sanitizeWidgetText(
      selected.sense.definitions[index]?.example,
      WIDGET_EXAMPLE_MAX_CHARS,
    );
    if (example) {
      return example;
    }
  }
  for (const sense of senses) {
    if (sense === selected.sense) {
      continue;
    }
    for (const definition of sense.definitions) {
      const example = sanitizeWidgetText(definition?.example, WIDGET_EXAMPLE_MAX_CHARS);
      if (example) {
        return example;
      }
    }
  }
  return null;
}

/** First non-empty IPA entry, sanitized to the widget's IPA cap. */
function selectIpa(word: WordRecord): string | null {
  if (!Array.isArray(word.phonetics_json)) {
    return null;
  }
  for (const phonetic of word.phonetics_json) {
    const ipa = sanitizeWidgetText(phonetic, WIDGET_IPA_MAX_CHARS);
    if (ipa) {
      return ipa;
    }
  }
  return null;
}

/**
 * Up to {@link WIDGET_EXTRA_DEFINITION_MAX} further definitions for the large
 * tier: the selected definition is skipped, blanks and exact duplicates are
 * dropped, and the order follows the senses (primary sense first). Returns an
 * empty array when the word has only the primary definition.
 */
function selectExtraDefinitions(
  senses: readonly WordSense[],
  selected: SelectedDefinition,
): string[] {
  const extras: string[] = [];
  for (const sense of senses) {
    for (let index = 0; index < sense.definitions.length; index += 1) {
      if (sense === selected.sense && index === selected.definitionIndex) {
        continue;
      }
      const definition = definitionText(sense.definitions[index]);
      if (definition && definition !== selected.definition && !extras.includes(definition)) {
        extras.push(definition);
        if (extras.length >= WIDGET_EXTRA_DEFINITION_MAX) {
          return extras;
        }
      }
    }
  }
  return extras;
}

/**
 * Build one renderable widget word from a stored row. Returns `null` when the
 * row has no usable definition (dataless words cannot be displayed).
 */
export function buildWidgetWord(word: WordRecord, topicTitle: string): WidgetWord | null {
  const text = sanitizeWidgetText(word.text, WIDGET_WORD_MAX_CHARS);
  if (!text) {
    return null;
  }
  const senses = sensesWithDefinitions(word);
  const selected = selectDefinition(senses);
  if (!selected) {
    return null;
  }
  const partOfSpeech = sanitizeWidgetText(
    selected.sense.partOfSpeech,
    WIDGET_PART_OF_SPEECH_MAX_CHARS,
  );
  return {
    id: word.id,
    text,
    ipa: selectIpa(word),
    partOfSpeech: partOfSpeech || null,
    definition: selected.definition,
    extraDefinitions: selectExtraDefinitions(senses, selected),
    example: selectExample(senses, selected),
    topicId: word.topic_id,
    topicTitle: sanitizeWidgetText(topicTitle, WIDGET_TOPIC_MAX_CHARS),
    senseCount: senses.length,
  };
}

/**
 * Keep only words the widget can show: complete data, not suspended, and at
 * least one usable definition. Order is preserved; the input is not mutated.
 */
export function eligibleWidgetWords(words: readonly WordRecord[]): WordRecord[] {
  return words.filter(
    word =>
      word.data_status === 'complete' &&
      word.suspended !== true &&
      buildWidgetWord(word, '') !== null,
  );
}

/** All eligible words across every supplied topic group. */
function allEligibleWords(groups: readonly WidgetTopicGroup[]): WordRecord[] {
  return groups.flatMap(group => eligibleWidgetWords(group.words));
}

/** The Collected words fallback, used when the requested topic disappeared. */
function resolveCollected(
  groups: readonly WidgetTopicGroup[],
  systemTopicId: number | null,
  fallback: boolean,
): WidgetScopeResolution {
  const systemGroup = groups.find(group => group.topic.id === systemTopicId);
  if (systemGroup) {
    return {
      scope: { kind: 'collected' },
      words: eligibleWidgetWords(systemGroup.words),
      label: sanitizeWidgetText(systemGroup.topic.title, WIDGET_TOPIC_MAX_CHARS),
      fallback,
    };
  }
  // A corrupt DB may have lost the seeded topic: fall back to every word.
  return {
    scope: { kind: 'all' },
    words: allEligibleWords(groups),
    label: 'All words',
    fallback: true,
  };
}

/**
 * Resolve the learner's scope against the current topics. A deleted topic
 * falls back to Collected words, and a missing Collected words topic falls
 * back to all eligible words — the widget never points at a dead id.
 */
export function resolveWidgetScope(
  scope: WidgetScope,
  groups: readonly WidgetTopicGroup[],
  systemTopicId: number | null,
): WidgetScopeResolution {
  if (scope.kind === 'all') {
    return {
      scope: { kind: 'all' },
      words: allEligibleWords(groups),
      label: 'All topics',
      fallback: false,
    };
  }
  if (scope.kind === 'topic') {
    const topicGroup = groups.find(group => group.topic.id === scope.topicId);
    if (topicGroup) {
      return {
        scope: { kind: 'topic', topicId: topicGroup.topic.id },
        words: eligibleWidgetWords(topicGroup.words),
        label: sanitizeWidgetText(topicGroup.topic.title, WIDGET_TOPIC_MAX_CHARS),
        fallback: false,
      };
    }
    return resolveCollected(groups, systemTopicId, true);
  }
  return resolveCollected(groups, systemTopicId, false);
}

/**
 * Fisher–Yates shuffle with an injected RNG. Returns a new array (the input is
 * untouched). When more than one word exists and the shuffled deck would start
 * with `previousWordId`, the first two entries are swapped so a sync never
 * immediately repeats the word currently on screen.
 */
export function shuffleWidgetDeck(
  words: readonly WordRecord[],
  random: () => number,
  previousWordId?: number,
): WordRecord[] {
  const deck = words.slice();
  for (let index = deck.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    const bounded = Math.min(index, Math.max(0, swapIndex));
    const current = deck[index];
    deck[index] = deck[bounded];
    deck[bounded] = current;
  }
  if (deck.length > 1 && previousWordId !== undefined && deck[0].id === previousWordId) {
    const first = deck[0];
    deck[0] = deck[1];
    deck[1] = first;
  }
  return deck;
}

/** Build the topic references (counts are eligible words per topic). */
function buildTopicRefs(
  topics: readonly WordTopicRecord[],
  groups: readonly WidgetTopicGroup[],
): WidgetTopicRef[] {
  return topics.map(topic => {
    const group = groups.find(candidate => candidate.topic.id === topic.id);
    return {
      id: topic.id,
      title: sanitizeWidgetText(topic.title, WIDGET_TOPIC_MAX_CHARS),
      isSystem: topic.is_system,
      wordCount: group ? eligibleWidgetWords(group.words).length : 0,
    };
  });
}

/** Describe the configured scope without touching the word database. */
function describeConfiguredScope(
  scope: WidgetScope,
  topics: readonly WordTopicRecord[],
  systemTopicId: number | null,
): WidgetSnapshot['scope'] {
  if (scope.kind === 'all') {
    return { kind: 'all', topicId: null, label: 'All topics' };
  }
  if (scope.kind === 'topic') {
    const topic = topics.find(candidate => candidate.id === scope.topicId);
    return {
      kind: 'topic',
      topicId: scope.topicId,
      label: sanitizeWidgetText(topic?.title ?? 'Collected words', WIDGET_TOPIC_MAX_CHARS),
    };
  }
  const systemTopic = topics.find(candidate => candidate.id === systemTopicId);
  return {
    kind: 'collected',
    topicId: systemTopicId ?? null,
    label: sanitizeWidgetText(systemTopic?.title ?? 'Collected words', WIDGET_TOPIC_MAX_CHARS),
  };
}

/** The snapshot scope for a resolved (serverless) selection. */
function describeResolvedScope(
  resolution: WidgetScopeResolution,
  systemTopicId: number | null,
): WidgetSnapshot['scope'] {
  if (resolution.scope.kind === 'topic') {
    return {
      kind: 'topic',
      topicId: resolution.scope.topicId,
      label: resolution.label,
    };
  }
  if (resolution.scope.kind === 'all') {
    return { kind: 'all', topicId: null, label: resolution.label };
  }
  return { kind: 'collected', topicId: systemTopicId ?? null, label: resolution.label };
}

/**
 * Build the complete snapshot pushed to native storage.
 *
 * - Server mode produces an unavailable snapshot (`server-mode`) with no words
 *   but a populated topic list, without reading the word database.
 * - An empty eligible deck produces `no-words`.
 * - The content switches and rotation settings are copied into `display` and
 *   `refresh` so native needs no second settings channel.
 * - `WIDGET_MAX_WORDS` is applied **after** shuffling; `eligibleWordCount`
 *   stays the truthful pre-cap total.
 */
export function buildWidgetSnapshot(input: BuildWidgetSnapshotInput): WidgetSnapshot {
  const {
    words,
    topics,
    settings,
    systemTopicId,
    mode,
    generatedAt,
    previousWordId,
    random = Math.random,
  } = input;

  const groups: WidgetTopicGroup[] = topics.map(topic => ({
    topic,
    words: words.filter(word => word.topic_id === topic.id),
  }));
  const topicRefs = buildTopicRefs(topics, groups);
  const speech = normalizeSpeechPreferences(input.speech);
  const base: Omit<
    WidgetSnapshot,
    'available' | 'unavailableReason' | 'scope' | 'words' | 'eligibleWordCount'
  > = {
    version: WIDGET_SNAPSHOT_VERSION,
    generatedAt,
    topics: topicRefs,
    display: {
      showDefinition: settings.showDefinition,
      showExample: settings.showExample,
      showPartOfSpeech: settings.showPartOfSpeech,
    },
    refresh: {
      minutes: settings.refreshMinutes,
      onUnlock: settings.refreshOnUnlock,
    },
    speech: {
      rate: speech.rate,
      pitch: speech.pitch,
      voiceId: speech.systemVoiceId,
    },
  };

  if (mode !== 'serverless') {
    return {
      ...base,
      available: false,
      unavailableReason: 'server-mode',
      scope: describeConfiguredScope(settings.scope, topics, systemTopicId),
      words: [],
      eligibleWordCount: 0,
    };
  }

  const resolution = resolveWidgetScope(settings.scope, groups, systemTopicId);
  const eligibleWordCount = resolution.words.length;
  if (eligibleWordCount === 0) {
    return {
      ...base,
      available: false,
      unavailableReason: 'no-words',
      scope: describeResolvedScope(resolution, systemTopicId),
      words: [],
      eligibleWordCount: 0,
    };
  }

  const shuffled = shuffleWidgetDeck(resolution.words, random, previousWordId);
  const capped = shuffled.slice(0, WIDGET_MAX_WORDS);
  const topicTitles = new Map(topics.map(topic => [topic.id, topic.title] as const));
  const deck = capped
    .map(word => buildWidgetWord(word, topicTitles.get(word.topic_id) ?? ''))
    .filter((word): word is WidgetWord => word !== null);

  if (deck.length === 0) {
    return {
      ...base,
      available: false,
      unavailableReason: 'no-words',
      scope: describeResolvedScope(resolution, systemTopicId),
      words: [],
      eligibleWordCount: 0,
    };
  }

  return {
    ...base,
    available: true,
    unavailableReason: null,
    scope: describeResolvedScope(resolution, systemTopicId),
    words: deck,
    eligibleWordCount,
  };
}
