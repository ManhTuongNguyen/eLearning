/**
 * Widget snapshot builder tests (TASK-WW-002).
 *
 * The builder is the only place word selection happens, so every branch is
 * covered here: primary-sense selection, example fallback order, eligibility,
 * scope resolution (including both fallbacks), deterministic shuffling, the
 * server/unavailable states, settings mirroring and the display cap.
 */
import type { WordRecord, WordSense, WordTopicRecord } from '../src/db/types';
import type { SpeechPreferences } from '../src/tts/types';
import { DEFAULT_SPEECH_PREFERENCES } from '../src/tts/types';
import type { WidgetSettings } from '../src/widget/types';
import {
  WIDGET_DEFINITION_MAX_CHARS,
  WIDGET_EXAMPLE_MAX_CHARS,
  WIDGET_IPA_MAX_CHARS,
  WIDGET_MAX_WORDS,
  WIDGET_TOPIC_MAX_CHARS,
} from '../src/widget/types';
import { DEFAULT_WIDGET_SETTINGS } from '../src/widget/widgetSettings';
import {
  buildWidgetSnapshot,
  buildWidgetWord,
  eligibleWidgetWords,
  resolveWidgetScope,
  sanitizeWidgetText,
  shuffleWidgetDeck,
  type WidgetTopicGroup,
} from '../src/widget/widgetSnapshot';

const NOW = '2026-11-22T10:00:00.000Z';

function topic(overrides: Partial<WordTopicRecord> & { id: number }): WordTopicRecord {
  const { id, ...rest } = overrides;
  return {
    id,
    title: `Topic ${id}`,
    description: '',
    extra_prompt: '',
    is_system: false,
    learn_ahead_minutes: 0,
    new_cards_per_day: 20,
    max_reviews_per_day: 200,
    max_session_cards: 20,
    created_at: NOW,
    updated_at: NOW,
    ...rest,
  };
}

function word(overrides: Partial<WordRecord> & { id: number }): WordRecord {
  const { id, ...rest } = overrides;
  return {
    id,
    topic_id: 1,
    text: `word${id}`,
    normalized_text: `word${id}`,
    senses_json: [
      {
        partOfSpeech: 'noun',
        definitions: [{ definition: `definition ${id}`, example: `example ${id}` }],
      },
    ],
    phonetics_json: ['/wɜːd/'],
    data_source: 'dictionary',
    data_status: 'complete',
    enriched_at: null,
    state: 'new',
    suspended: false,
    reps: 0,
    lapses: 0,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    due_at: NOW,
    last_grade: '',
    last_reviewed_at: '',
    created_at: NOW,
    updated_at: NOW,
    ...rest,
  };
}

function sense(partOfSpeech: string, definitions: WordSense['definitions']): WordSense {
  return { partOfSpeech, definitions };
}

function speech(overrides: Partial<SpeechPreferences> = {}): SpeechPreferences {
  return { ...DEFAULT_SPEECH_PREFERENCES, ...overrides };
}

/** Deterministic LCG so shuffling is reproducible without touching Math.random. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const collected = topic({ id: 1, title: 'Collected words', is_system: true });
const travel = topic({ id: 2, title: 'Travel' });
const food = topic({ id: 3, title: 'Food' });

function settings(overrides: Partial<WidgetSettings> = {}): WidgetSettings {
  return { ...DEFAULT_WIDGET_SETTINGS, ...overrides };
}

function buildInput(overrides: Partial<Parameters<typeof buildWidgetSnapshot>[0]> = {}) {
  return {
    words: [
      word({ id: 10, topic_id: collected.id }),
      word({ id: 11, topic_id: travel.id }),
      word({ id: 12, topic_id: food.id }),
    ],
    topics: [collected, travel, food],
    settings: settings(),
    systemTopicId: collected.id,
    mode: 'serverless' as const,
    speech: speech(),
    generatedAt: NOW,
    random: seededRandom(7),
    ...overrides,
  };
}

describe('sanitizeWidgetText', () => {
  it('collapses whitespace and newlines and trims', () => {
    expect(sanitizeWidgetText('  hello \n\n  world\t!  ', 100)).toBe('hello world !');
  });

  it('returns an empty string for missing or blank input', () => {
    expect(sanitizeWidgetText(null, 10)).toBe('');
    expect(sanitizeWidgetText(undefined, 10)).toBe('');
    expect(sanitizeWidgetText(42, 10)).toBe('');
    expect(sanitizeWidgetText('   \n  ', 10)).toBe('');
  });

  it('caps long text at the documented length with an ellipsis', () => {
    const capped = sanitizeWidgetText('a'.repeat(200), WIDGET_DEFINITION_MAX_CHARS);
    expect(capped).toHaveLength(WIDGET_DEFINITION_MAX_CHARS);
    expect(capped.endsWith('…')).toBe(true);
  });

  it('leaves text at or below the cap untouched', () => {
    expect(sanitizeWidgetText('exact', 5)).toBe('exact');
  });
});

describe('buildWidgetWord', () => {
  it('selects the first sense group with a definition and its first definition', () => {
    const result = buildWidgetWord(
      word({
        id: 1,
        text: 'run',
        phonetics_json: ['/rʌn/'],
        senses_json: [
          sense('noun', []),
          sense('verb', [
            { definition: 'move quickly', example: 'She runs daily.' },
            { definition: 'operate', example: 'He runs a shop.' },
          ]),
        ],
      }),
      'Travel',
    );
    expect(result).not.toBeNull();
    expect(result?.text).toBe('run');
    expect(result?.partOfSpeech).toBe('verb');
    expect(result?.definition).toBe('move quickly');
    expect(result?.example).toBe('She runs daily.');
    expect(result?.ipa).toBe('/rʌn/');
    expect(result?.topicTitle).toBe('Travel');
    expect(result?.senseCount).toBe(1);
  });

  it('falls back to the next definition of the same sense for the example', () => {
    const result = buildWidgetWord(
      word({
        id: 2,
        senses_json: [
          sense('noun', [
            { definition: 'first definition' },
            { definition: 'second definition', example: 'from the next definition' },
          ]),
        ],
      }),
      '',
    );
    expect(result?.definition).toBe('first definition');
    expect(result?.example).toBe('from the next definition');
  });

  it('falls back to other senses for the example, first match wins', () => {
    const result = buildWidgetWord(
      word({
        id: 3,
        senses_json: [
          sense('noun', [{ definition: 'chosen' }]),
          sense('verb', [
            { definition: 'other', example: 'example from another sense' },
            { definition: 'later', example: 'not used' },
          ]),
        ],
      }),
      '',
    );
    expect(result?.definition).toBe('chosen');
    expect(result?.example).toBe('example from another sense');
    expect(result?.senseCount).toBe(2);
  });

  it('collects further definitions for the large tier, skipping the primary', () => {
    const result = buildWidgetWord(
      word({
        id: 30,
        senses_json: [
          sense('noun', [
            { definition: 'primary' },
            { definition: 'second' },
            { definition: 'third' },
          ]),
          sense('verb', [{ definition: 'from another sense' }]),
        ],
      }),
      '',
    );
    expect(result?.definition).toBe('primary');
    expect(result?.extraDefinitions).toEqual(['second', 'third']);
  });

  it('drops blank and duplicate extra definitions', () => {
    const result = buildWidgetWord(
      word({
        id: 31,
        senses_json: [
          sense('noun', [
            { definition: 'primary' },
            { definition: '  ' },
            { definition: 'primary' },
            { definition: 'second' },
          ]),
          sense('verb', [{ definition: 'second' }, { definition: 'third' }]),
        ],
      }),
      '',
    );
    expect(result?.extraDefinitions).toEqual(['second', 'third']);
  });

  it('has no extra definitions when only the primary exists', () => {
    const result = buildWidgetWord(
      word({ id: 32, senses_json: [sense('noun', [{ definition: 'only' }])] }),
      '',
    );
    expect(result?.extraDefinitions).toEqual([]);
  });

  it('counts only sense groups that carry a definition', () => {
    const result = buildWidgetWord(
      word({
        id: 4,
        senses_json: [
          sense('noun', [{ definition: 'one' }]),
          sense('verb', []),
          sense('adjective', [{ definition: 'two' }]),
        ],
      }),
      '',
    );
    expect(result?.senseCount).toBe(2);
  });

  it('returns null for a word without definitions or only blank ones', () => {
    expect(buildWidgetWord(word({ id: 5, senses_json: [] }), '')).toBeNull();
    expect(
      buildWidgetWord(
        word({
          id: 6,
          senses_json: [sense('noun', [{ definition: '   ' }, { definition: '\n' }])],
        }),
        '',
      ),
    ).toBeNull();
  });

  it('returns null for a blank word text', () => {
    expect(buildWidgetWord(word({ id: 7, text: '   ' }), '')).toBeNull();
  });

  it('has a null IPA when phonetics are absent', () => {
    const result = buildWidgetWord(word({ id: 8, phonetics_json: [] }), '');
    expect(result?.ipa).toBeNull();
  });

  it('picks the first non-empty IPA and caps every stored field', () => {
    const result = buildWidgetWord(
      word({
        id: 9,
        text: '  word \n text ',
        phonetics_json: ['', '  /a/', '/b/'],
        senses_json: [
          sense('noun', [
            {
              definition: 'd'.repeat(WIDGET_DEFINITION_MAX_CHARS + 50),
              example: 'e'.repeat(WIDGET_EXAMPLE_MAX_CHARS + 50),
            },
          ]),
        ],
      }),
      't'.repeat(WIDGET_TOPIC_MAX_CHARS + 20),
    );
    expect(result?.text).toBe('word text');
    expect(result?.ipa).toBe('/a/');
    expect(result?.ipa?.length).toBeLessThanOrEqual(WIDGET_IPA_MAX_CHARS);
    expect(result?.definition.length).toBeLessThanOrEqual(WIDGET_DEFINITION_MAX_CHARS);
    expect(result?.example?.length).toBeLessThanOrEqual(WIDGET_EXAMPLE_MAX_CHARS);
    expect(result?.topicTitle.length).toBeLessThanOrEqual(WIDGET_TOPIC_MAX_CHARS);
  });
});

describe('eligibleWidgetWords', () => {
  it('keeps only complete, non-suspended words with a usable definition', () => {
    const eligible = eligibleWidgetWords([
      word({ id: 1 }),
      word({ id: 2, data_status: 'missing' }),
      word({ id: 3, suspended: true }),
      word({ id: 4, senses_json: [] }),
    ]);
    expect(eligible.map(entry => entry.id)).toEqual([1]);
  });

  it('does not mutate the input order', () => {
    const input = [word({ id: 2 }), word({ id: 1 })];
    eligibleWidgetWords(input);
    expect(input.map(entry => entry.id)).toEqual([2, 1]);
  });
});

describe('resolveWidgetScope', () => {
  const groups: WidgetTopicGroup[] = [
    {
      topic: collected,
      words: [word({ id: 1, topic_id: 1 }), word({ id: 2, topic_id: 1 })],
    },
    { topic: travel, words: [word({ id: 3, topic_id: 2 })] },
    { topic: food, words: [] },
  ];

  it('uses only the system topic for Collected words', () => {
    const result = resolveWidgetScope({ kind: 'collected' }, groups, 1);
    expect(result.scope).toEqual({ kind: 'collected' });
    expect(result.words.map(entry => entry.id)).toEqual([1, 2]);
    expect(result.label).toBe('Collected words');
    expect(result.fallback).toBe(false);
  });

  it('uses only the selected topic for a topic scope', () => {
    const result = resolveWidgetScope({ kind: 'topic', topicId: 2 }, groups, 1);
    expect(result.scope).toEqual({ kind: 'topic', topicId: 2 });
    expect(result.words.map(entry => entry.id)).toEqual([3]);
    expect(result.label).toBe('Travel');
    expect(result.fallback).toBe(false);
  });

  it('mixes every eligible word for the all scope', () => {
    const result = resolveWidgetScope({ kind: 'all' }, groups, 1);
    expect(result.scope).toEqual({ kind: 'all' });
    expect(result.words.map(entry => entry.id)).toEqual([1, 2, 3]);
    expect(result.label).toBe('All topics');
  });

  it('keeps a topic that exists but has zero words (no fallback)', () => {
    const result = resolveWidgetScope({ kind: 'topic', topicId: 3 }, groups, 1);
    expect(result.words).toEqual([]);
    expect(result.fallback).toBe(false);
    expect(result.label).toBe('Food');
  });

  it('falls back to Collected words when the topic was deleted', () => {
    const result = resolveWidgetScope({ kind: 'topic', topicId: 99 }, groups, 1);
    expect(result.scope).toEqual({ kind: 'collected' });
    expect(result.words.map(entry => entry.id)).toEqual([1, 2]);
    expect(result.label).toBe('Collected words');
    expect(result.fallback).toBe(true);
  });

  it('falls back to all words when the system topic is missing', () => {
    const result = resolveWidgetScope({ kind: 'collected' }, groups, null);
    expect(result.scope).toEqual({ kind: 'all' });
    expect(result.words.map(entry => entry.id)).toEqual([1, 2, 3]);
    expect(result.label).toBe('All words');
    expect(result.fallback).toBe(true);
  });

  it('does not mutate the input groups', () => {
    const before = groups.map(group => group.words.map(entry => entry.id));
    resolveWidgetScope({ kind: 'all' }, groups, 1);
    expect(groups.map(group => group.words.map(entry => entry.id))).toEqual(before);
  });
});

describe('shuffleWidgetDeck', () => {
  const deck = [1, 2, 3, 4, 5].map(id => word({ id }));

  it('is deterministic for a seeded RNG', () => {
    const first = shuffleWidgetDeck(deck, seededRandom(42)).map(entry => entry.id);
    const second = shuffleWidgetDeck(deck, seededRandom(42)).map(entry => entry.id);
    expect(first).toEqual(second);
  });

  it('preserves every id and does not mutate the input', () => {
    const original = deck.map(entry => entry.id);
    const shuffled = shuffleWidgetDeck(deck, seededRandom(3)).map(entry => entry.id);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual(original);
    expect(deck.map(entry => entry.id)).toEqual(original);
  });

  it('does not put previousWordId first when alternatives exist', () => {
    const first = shuffleWidgetDeck(deck, seededRandom(9));
    const previous = first[0].id;
    const next = shuffleWidgetDeck(deck, seededRandom(9), previous);
    expect(next[0].id).not.toBe(previous);
    expect(next.map(entry => entry.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('allows a single-word deck to repeat', () => {
    const single = [word({ id: 1 })];
    expect(shuffleWidgetDeck(single, seededRandom(1), 1).map(entry => entry.id)).toEqual([1]);
  });
});

describe('buildWidgetSnapshot', () => {
  it('builds an available snapshot with a shuffled deck and topic refs', () => {
    const snapshot = buildWidgetSnapshot(buildInput());
    expect(snapshot.version).toBe(1);
    expect(snapshot.generatedAt).toBe(NOW);
    expect(snapshot.available).toBe(true);
    expect(snapshot.unavailableReason).toBeNull();
    expect(snapshot.eligibleWordCount).toBe(1);
    expect(snapshot.words.map(entry => entry.id)).toEqual([10]);
    expect(snapshot.scope).toEqual({
      kind: 'collected',
      topicId: 1,
      label: 'Collected words',
    });
    expect(snapshot.topics).toEqual([
      { id: 1, title: 'Collected words', isSystem: true, wordCount: 1 },
      { id: 2, title: 'Travel', isSystem: false, wordCount: 1 },
      { id: 3, title: 'Food', isSystem: false, wordCount: 1 },
    ]);
  });

  it('mirrors the three content switches into display', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({
        settings: settings({ showDefinition: false, showExample: false, showPartOfSpeech: true }),
      }),
    );
    expect(snapshot.display).toEqual({
      showDefinition: false,
      showExample: false,
      showPartOfSpeech: true,
    });
  });

  it('mirrors the interval and unlock flag into refresh exactly', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({ settings: settings({ refreshMinutes: 0, refreshOnUnlock: false }) }),
    );
    expect(snapshot.refresh).toEqual({ minutes: 0, onUnlock: false });
  });

  it('mirrors speech preferences (rate, pitch and voice id)', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({
        speech: speech({ rate: 1.25, pitch: 0.9, systemVoiceId: 'voice-en-us' }),
      }),
    );
    expect(snapshot.speech).toEqual({ rate: 1.25, pitch: 0.9, voiceId: 'voice-en-us' });
  });

  it('produces the server-mode unavailable state with a populated topic list', () => {
    const snapshot = buildWidgetSnapshot(buildInput({ mode: 'server' }));
    expect(snapshot.available).toBe(false);
    expect(snapshot.unavailableReason).toBe('server-mode');
    expect(snapshot.words).toEqual([]);
    expect(snapshot.eligibleWordCount).toBe(0);
    expect(snapshot.topics).toHaveLength(3);
  });

  it('produces no-words for an empty bank', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({ words: [], topics: [collected], systemTopicId: collected.id }),
    );
    expect(snapshot.available).toBe(false);
    expect(snapshot.unavailableReason).toBe('no-words');
    expect(snapshot.words).toEqual([]);
    expect(snapshot.topics).toHaveLength(1);
  });

  it('reports no-words when a selected topic exists but has no words', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({
        words: [word({ id: 10, topic_id: collected.id })],
        settings: settings({ scope: { kind: 'topic', topicId: food.id } }),
      }),
    );
    expect(snapshot.available).toBe(false);
    expect(snapshot.unavailableReason).toBe('no-words');
    expect(snapshot.scope).toEqual({ kind: 'topic', topicId: food.id, label: 'Food' });
  });

  it('falls back to Collected words when the selected topic was deleted', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({ settings: settings({ scope: { kind: 'topic', topicId: 99 } }) }),
    );
    expect(snapshot.available).toBe(true);
    expect(snapshot.scope).toEqual({
      kind: 'collected',
      topicId: 1,
      label: 'Collected words',
    });
    expect(snapshot.words.every(entry => entry.topicId === 1)).toBe(true);
  });

  it('uses every eligible word for the all scope and labels it All topics', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({ settings: settings({ scope: { kind: 'all' } }) }),
    );
    expect(snapshot.scope).toEqual({ kind: 'all', topicId: null, label: 'All topics' });
    expect(snapshot.eligibleWordCount).toBe(3);
  });

  it('applies the display cap after shuffling while keeping the true eligible count', () => {
    const many = Array.from({ length: WIDGET_MAX_WORDS + 5 }, (_, index) =>
      word({ id: index + 1, topic_id: 1 }),
    );
    const snapshot = buildWidgetSnapshot(
      buildInput({ words: many, topics: [collected], systemTopicId: collected.id }),
    );
    expect(snapshot.words).toHaveLength(WIDGET_MAX_WORDS);
    expect(snapshot.eligibleWordCount).toBe(WIDGET_MAX_WORDS + 5);
  });

  it('avoids showing previousWordId first when alternatives exist', () => {
    const allScope = settings({ scope: { kind: 'all' } });
    const first = buildWidgetSnapshot(buildInput({ settings: allScope, random: seededRandom(11) }));
    const previous = first.words[0].id;
    const next = buildWidgetSnapshot(
      buildInput({ settings: allScope, random: seededRandom(11), previousWordId: previous }),
    );
    expect(next.words[0].id).not.toBe(previous);
  });

  it('does not mutate the input words, topics or settings', () => {
    const input = buildInput();
    const wordsBefore = JSON.stringify(input.words);
    const topicsBefore = JSON.stringify(input.topics);
    const settingsBefore = JSON.stringify(input.settings);
    buildWidgetSnapshot(input);
    expect(JSON.stringify(input.words)).toBe(wordsBefore);
    expect(JSON.stringify(input.topics)).toBe(topicsBefore);
    expect(JSON.stringify(input.settings)).toBe(settingsBefore);
  });

  it('excludes missing and suspended words from the deck and counts', () => {
    const snapshot = buildWidgetSnapshot(
      buildInput({
        words: [
          word({ id: 1, topic_id: 1 }),
          word({ id: 2, topic_id: 1, data_status: 'missing' }),
          word({ id: 3, topic_id: 1, suspended: true }),
        ],
        topics: [collected],
        systemTopicId: collected.id,
      }),
    );
    expect(snapshot.words.map(entry => entry.id)).toEqual([1]);
    expect(snapshot.eligibleWordCount).toBe(1);
    expect(snapshot.topics[0].wordCount).toBe(1);
  });
});
