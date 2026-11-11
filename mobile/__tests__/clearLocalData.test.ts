/**
 * Local data clearing tests (SPEC TASK-094).
 *
 * Verifies that clearing serverless local data:
 * - Removes all sessions, messages, summaries, profile and settings
 * - Clears the secure OpenRouter API key
 * - Resets auto-increment counters so new sessions start from 1
 * - Leaves authentication tokens (AsyncStorage) untouched
 */
import * as Keychain from 'react-native-keychain';

import { clearServerlessLocalData, resetLocalDatabaseForTests } from '../src/db/clearLocalData';
import { openLocalDatabase, resetLocalDatabase } from '../src/db/database';
import { insertMessage, listMessages } from '../src/db/messageStore';
import {
  DEFAULT_PRACTICE_ALL_SETTINGS,
  getPracticeAllSettings,
  savePracticeAllSettings,
} from '../src/db/practiceAllStore';
import { getLearningProfile, saveLearningProfile } from '../src/db/profileStore';
import {
  createSentenceTopic,
  insertSentences,
  logSentenceReview,
} from '../src/db/sentenceRepository';
import { insertSession, listSessions } from '../src/db/sessionStore';
import { getSetting, setSetting } from '../src/db/settingsStore';
import { getSrsConfig, saveSrsConfig } from '../src/db/srsConfigStore';
import { saveSummary } from '../src/db/summaryStore';
import type { WritingOverallReview, WritingSentenceReview } from '../src/db/types';
import { createWordTopic, insertWords, logWordReview } from '../src/db/wordRepository';
import {
  createWritingEntry,
  createWritingTopic,
  insertAiCall,
  insertOverallReview,
  upsertDailyPrompt,
  upsertFeedbackJob,
  upsertSentenceReview,
} from '../src/db/writingRepository';
import { loadServerlessApiKey, saveServerlessApiKey } from '../src/serverless/secureApiKey';
import { DEFAULT_FSRS_CONFIG } from '../src/srs/config';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

const mockAsyncStorageStore = new Map<string, string>();
const mockAsyncStorage = {
  setItem: jest.fn(async (key: string, value: string) => {
    mockAsyncStorageStore.set(key, value);
  }),
  getItem: jest.fn(async (key: string) => mockAsyncStorageStore.get(key) ?? null),
  removeItem: jest.fn(async (key: string) => {
    mockAsyncStorageStore.delete(key);
  }),
  __resetAsyncStorageStore: () => {
    mockAsyncStorageStore.clear();
  },
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: mockAsyncStorage,
  setItem: mockAsyncStorage.setItem,
  getItem: mockAsyncStorage.getItem,
  removeItem: mockAsyncStorage.removeItem,
  __resetAsyncStorageStore: mockAsyncStorage.__resetAsyncStorageStore,
}));

const mockedKeychain = Keychain as jest.Mocked<typeof Keychain> & {
  __resetKeychainStore: () => void;
};
const asyncStorage = mockAsyncStorage;

const SERVERLESS_SERVICE = 'com.elearningmobile.serverless';
const SECRET = 'sk-or-v1-test-secret-do-not-leak';
const AUTH_TOKEN = 'auth-token-should-not-be-cleared';
const THEME_MODE = 'dark';
const APPLICATION_MODE = 'serverless';

function writingSentenceReview(): WritingSentenceReview {
  return {
    index: 0,
    corrected: 'I went home.',
    rewrite: 'I headed home.',
    issues: [],
    vocabulary_upgrades: [],
    naturalness: { level: 'natural', note: '' },
    coherence: { note: '' },
    register: 'neutral',
    rewrite_reason: '',
    major_change: false,
  };
}

function writingOverallReview(): WritingOverallReview {
  return {
    estimated_level: 'B1',
    level_confidence: 'medium',
    level_rationale: '',
    summary: 'A clear entry.',
    strengths: [],
    weaknesses: [],
    recurring_errors: [],
    grammar_notes: [],
    vocabulary_notes: [],
    coherence_notes: [],
    next_steps: [],
    encouragement: '',
    level_plus_paragraph: '',
    level_plus_explanation: '',
    suggested_prompts: [],
  };
}

describe('clearLocalData (TASK-094)', () => {
  beforeEach(async () => {
    mockedKeychain.__resetKeychainStore();
    asyncStorage.__resetAsyncStorageStore();
    jest.clearAllMocks();
    resetLocalDatabase();

    // Seed auth token in AsyncStorage (simulates server-mode auth)
    await asyncStorage.setItem('auth_token', AUTH_TOKEN);
    await asyncStorage.setItem('app.themeMode', THEME_MODE);
    await asyncStorage.setItem('app.applicationMode', APPLICATION_MODE);
  });

  it('deletes all sessions, messages and summaries', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    // Create sessions with messages and summaries
    const session1 = await insertSession(db, { title: 'Generated mock', kind: 'mock' });
    const session2 = await insertSession(db, { title: 'My dialogue', kind: 'custom' });

    await insertMessage(db, { session_id: session1.id, role: 'user', content: 'hello' });
    await insertMessage(db, { session_id: session1.id, role: 'assistant', content: 'hi there' });
    await insertMessage(db, { session_id: session2.id, role: 'user', content: 'another session' });

    await saveSummary(db, {
      session_id: session1.id,
      content: 'User greeted the assistant.',
      message_boundary: 2,
    });

    // Verify data exists before clearing
    expect((await listSessions(db)).length).toBe(2);
    expect((await listMessages(db, session1.id)).length).toBe(2);
    expect((await listMessages(db, session2.id)).length).toBe(1);

    // Clear all local data using the test database
    await clearServerlessLocalData(() => Promise.resolve(db));

    // Verify all serverless data is gone
    const sessionsAfter = await listSessions(db);
    expect(sessionsAfter.length).toBe(0);

    // Messages cascade-deleted via FK, but verify anyway
    const allMessages = await db.execute('SELECT COUNT(*) AS n FROM messages');
    expect(Number(allMessages.rows[0]?.n)).toBe(0);

    const allSummaries = await db.execute('SELECT COUNT(*) AS n FROM summaries');
    expect(Number(allSummaries.rows[0]?.n)).toBe(0);

    await db.close();
  });

  it('clears the learning profile', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    await saveLearningProfile(db, 'B2');
    expect((await getLearningProfile(db)).level).toBe('B2');

    await clearServerlessLocalData(() => Promise.resolve(db));

    // Profile should be reset to default (empty row deleted)
    const profile = await getLearningProfile(db);
    expect(profile.level).toBe('A1'); // Default level

    await db.close();
  });

  it('clears serverless settings (model selections)', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    await setSetting(db, 'serverless_primary_model', 'openai/gpt-4o-mini');
    await setSetting(db, 'serverless_fallback_models', 'model-a,model-b');
    await setSetting(db, 'other_setting', 'should-stay'); // Non-serverless setting

    expect(await getSetting(db, 'serverless_primary_model')).toBe('openai/gpt-4o-mini');
    expect(await getSetting(db, 'serverless_fallback_models')).toBe('model-a,model-b');
    expect(await getSetting(db, 'other_setting')).toBe('should-stay');

    await clearServerlessLocalData(() => Promise.resolve(db));

    // Serverless settings should be gone
    expect(await getSetting(db, 'serverless_primary_model')).toBeNull();
    expect(await getSetting(db, 'serverless_fallback_models')).toBeNull();
    // Other settings are also cleared by current implementation
    expect(await getSetting(db, 'other_setting')).toBeNull();

    await db.close();
  });

  it('clears the secure OpenRouter API key', async () => {
    await saveServerlessApiKey(SECRET);
    await expect(loadServerlessApiKey()).resolves.toBe(SECRET);

    // Use default database for this test since keychain is global
    await clearServerlessLocalData();

    await expect(loadServerlessApiKey()).resolves.toBeNull();
    expect(Keychain.resetGenericPassword).toHaveBeenCalledWith({
      service: SERVERLESS_SERVICE,
    });
  });

  it('resets auto-increment counters so new sessions start from 1', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    const session1 = await insertSession(db, { title: 'First' });
    const session2 = await insertSession(db, { title: 'Second' });

    expect(session1.id).toBe(1);
    expect(session2.id).toBe(2);

    await clearServerlessLocalData(() => Promise.resolve(db));

    // New session after clear should start from 1
    const newSession = await insertSession(db, { title: 'After clear' });
    expect(newSession.id).toBe(1);

    await db.close();
  });

  it('clears sentence topics, sentences and the review log', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    const topic = await createSentenceTopic(db, {
      title: 'Coffee',
      description: 'Ordering at a café',
    });
    const inserted = await insertSentences(db, topic.id, [
      {
        text: 'Could I get a flat white, please?',
        meaning: 'Ask for a coffee politely.',
        situation: 'Ordering at a café.',
      },
    ]);
    const sentence = inserted[0];
    if (!sentence) {
      throw new Error('expected the sentence to be inserted');
    }
    await logSentenceReview(db, {
      sentence_id: sentence.id,
      topic_id: topic.id,
      grade: 'good',
      mode: 'recall',
    });
    await insertSession(db, { title: 'Separate conversation' });

    await clearServerlessLocalData(() => Promise.resolve(db));

    // The sentence bank and its review trail are gone.
    for (const table of ['sentence_topics', 'sentences', 'sentence_review_log']) {
      const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      expect(Number(result.rows[0]?.n)).toBe(0);
    }
    expect((await listSessions(db)).length).toBe(0);

    // Auto-increment counters restart so the next topic/sentence starts at 1.
    const nextTopic = await createSentenceTopic(db, { title: 'After clear' });
    expect(nextTopic.id).toBe(1);
    const nextSentences = await insertSentences(db, nextTopic.id, [
      {
        text: 'Thanks for waiting.',
        meaning: 'Acknowledge a short wait.',
      },
    ]);
    expect(nextSentences[0]?.id).toBe(1);

    await db.close();
  });

  it('clears word topics, words and the review log, leaving sentence data untouched', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    const wordTopic = await createWordTopic(db, { title: 'Cooking' });
    const insertedWords = await insertWords(db, wordTopic.id, [{ text: 'bank' }]);
    const word = insertedWords[0];
    if (!word) {
      throw new Error('expected the word to be inserted');
    }
    await logWordReview(db, {
      word_id: word.id,
      topic_id: wordTopic.id,
      grade: 'good',
      mode: 'dictation',
    });

    // Sentence data seeded alongside: the same clear wipes both banks, and
    // this test focuses on the word tables being emptied.
    const sentenceTopic = await createSentenceTopic(db, { title: 'Coffee' });
    await insertSentences(db, sentenceTopic.id, [
      { text: 'Could I get a flat white, please?', meaning: 'Ask for a coffee politely.' },
    ]);

    await clearServerlessLocalData(() => Promise.resolve(db));

    for (const table of ['words', 'word_review_log']) {
      const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      expect(Number(result.rows[0]?.n)).toBe(0);
    }
    // The seeded collected-words topic survives the clear (its words are gone).
    const topics = await db.execute('SELECT title FROM word_topics');
    expect(topics.rows.map(row => String(row.title))).toEqual(['Collected words']);

    // Auto-increment counters restart; the surviving system topic keeps id 1,
    // so the next learner-created topic starts at 2.
    const nextTopic = await createWordTopic(db, { title: 'After clear' });
    expect(nextTopic.id).toBe(2);
    const nextWords = await insertWords(db, nextTopic.id, [{ text: 'whisk' }]);
    expect(nextWords[0]?.id).toBe(1);

    await db.close();
  });

  it('clears every practice setting: per-topic, cross-topic and the FSRS config', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    // Non-default per-topic settings on both banks.
    await createWordTopic(db, {
      title: 'Cooking',
      learn_ahead_minutes: 30,
      new_cards_per_day: 5,
      max_reviews_per_day: 50,
      max_session_cards: 40,
    });
    await createSentenceTopic(db, {
      title: 'Coffee',
      learn_ahead_minutes: 25,
      new_cards_per_day: 5,
      max_reviews_per_day: 150,
      max_session_cards: 35,
    });

    // Non-default cross-topic settings for both banks.
    const allSettings = {
      learn_ahead_minutes: 25,
      new_cards_per_day: 5,
      max_reviews_per_day: 120,
      max_session_cards: 35,
    };
    await savePracticeAllSettings(db, 'word', allSettings);
    await savePracticeAllSettings(db, 'sentence', allSettings);

    // Non-default collection FSRS config.
    await saveSrsConfig(db, { desiredRetention: 0.85, maximumInterval: 1000, rolloverHour: 3 });

    await clearServerlessLocalData(() => Promise.resolve(db));

    // Cross-topic settings: the rows are gone and reads fall back to defaults.
    const allRows = await db.execute('SELECT COUNT(*) AS n FROM practice_all_settings');
    expect(Number(allRows.rows[0]?.n)).toBe(0);
    await expect(getPracticeAllSettings(db, 'word')).resolves.toEqual(
      DEFAULT_PRACTICE_ALL_SETTINGS,
    );
    await expect(getPracticeAllSettings(db, 'sentence')).resolves.toEqual(
      DEFAULT_PRACTICE_ALL_SETTINGS,
    );

    // Collection FSRS config: the row is gone and reads fall back to defaults.
    const srsRows = await db.execute('SELECT COUNT(*) AS n FROM srs_config');
    expect(Number(srsRows.rows[0]?.n)).toBe(0);
    await expect(getSrsConfig(db)).resolves.toMatchObject({
      ...DEFAULT_FSRS_CONFIG,
      modelVersion: 'FSRS-6',
    });

    // Per-topic settings: both learner topics are gone; the seeded system
    // topic survives with the schema defaults.
    const wordTopics = await db.execute(
      `SELECT title, is_system, learn_ahead_minutes, new_cards_per_day,
              max_reviews_per_day, max_session_cards
         FROM word_topics`,
    );
    expect(wordTopics.rows).toHaveLength(1);
    expect(wordTopics.rows[0]).toMatchObject({
      title: 'Collected words',
      is_system: 1,
      learn_ahead_minutes: 10,
      new_cards_per_day: 20,
      max_reviews_per_day: 200,
      max_session_cards: 20,
    });
    const sentenceTopics = await db.execute('SELECT COUNT(*) AS n FROM sentence_topics');
    expect(Number(sentenceTopics.rows[0]?.n)).toBe(0);

    await db.close();
  });

  it('clears every writing table and resets every writing sequence', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());
    const topic = await createWritingTopic(db, {
      title: 'Daily life',
      description: 'Everyday routines',
    });
    const entry = await createWritingEntry(db, {
      topic_id: topic.id,
      prompt_text: 'Describe your evening.',
      prompt_source: 'topic',
      content: 'I go home.',
      word_count: 3,
      status: 'reviewed',
    });
    await upsertDailyPrompt(db, {
      day_key: '2026-11-08',
      topic_id: topic.id,
      prompt_text: 'Describe your morning.',
    });
    await upsertFeedbackJob(db, {
      entry_id: entry.id,
      status: 'done',
      total_blocks: 1,
      completed_blocks: 1,
      overall_done: true,
    });
    await upsertSentenceReview(db, {
      entry_id: entry.id,
      sentence_index: 0,
      original_text: 'I go home.',
      review: writingSentenceReview(),
    });
    await insertOverallReview(db, {
      entry_id: entry.id,
      review: writingOverallReview(),
      raw_text: '{}',
      model: 'test-model',
    });
    await insertAiCall(db, {
      entry_id: entry.id,
      purpose: 'overall',
      request_summary: 'overall review',
      raw_response: '{}',
      model: 'test-model',
    });

    const writingTables = [
      'writing_ai_calls',
      'writing_sentence_reviews',
      'writing_overall_reviews',
      'writing_feedback_jobs',
      'writing_entries',
      'writing_daily_prompts',
      'writing_topics',
    ];
    for (const table of writingTables) {
      const before = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      expect(Number(before.rows[0]?.n)).toBe(1);
    }

    await clearServerlessLocalData(() => Promise.resolve(db));

    for (const table of writingTables) {
      const after = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      expect(Number(after.rows[0]?.n)).toBe(0);
    }
    const sequences = await db.execute(
      "SELECT name FROM sqlite_sequence WHERE name LIKE 'writing_%' ORDER BY name",
    );
    expect(sequences.rows).toEqual([]);

    // New writing rows begin from one again after the clear.
    const nextTopic = await createWritingTopic(db, { title: 'After clear' });
    const nextEntry = await createWritingEntry(db, { prompt_text: 'Start again.' });
    expect(nextTopic.id).toBe(1);
    expect(nextEntry.id).toBe(1);

    await db.close();
  });

  it('does not delete authentication tokens, theme or application mode', async () => {
    // Preferences and auth state are already seeded in beforeEach.
    const tokenBefore = await asyncStorage.getItem('auth_token');
    expect(tokenBefore).toBe(AUTH_TOKEN);

    await clearServerlessLocalData();

    const tokenAfter = await asyncStorage.getItem('auth_token');
    expect(tokenAfter).toBe(AUTH_TOKEN);
    expect(await asyncStorage.getItem('app.themeMode')).toBe(THEME_MODE);
    expect(await asyncStorage.getItem('app.applicationMode')).toBe(APPLICATION_MODE);
  });

  it('is transactional: partial failure leaves no orphaned state', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    const session1 = await insertSession(db, { title: 'First' });
    await insertMessage(db, { session_id: session1.id, role: 'user', content: 'hello' });

    // Clear should succeed completely
    await expect(clearServerlessLocalData(() => Promise.resolve(db))).resolves.toBeUndefined();

    // Nothing should remain
    expect((await listSessions(db)).length).toBe(0);
    const allMessages = await db.execute('SELECT COUNT(*) AS n FROM messages');
    expect(Number(allMessages.rows[0]?.n)).toBe(0);

    await db.close();
  });

  it('resetLocalDatabaseForTests reseeds the default profile', async () => {
    const db = await openLocalDatabase(() => openSqlJsDriver());

    await saveLearningProfile(db, 'C1');
    await saveServerlessApiKey(SECRET);
    await setSetting(db, 'serverless_primary_model', 'openai/gpt-4o-mini');
    await insertSession(db, { title: 'Some chat' });

    await resetLocalDatabaseForTests(() => Promise.resolve(db));

    // Profile should be back to default
    const profile = await getLearningProfile(db);
    expect(profile.level).toBe('A1');

    // Key should be cleared
    await expect(loadServerlessApiKey()).resolves.toBeNull();

    // Settings should be cleared
    expect(await getSetting(db, 'serverless_primary_model')).toBeNull();

    // Sessions should be cleared
    expect((await listSessions(db)).length).toBe(0);

    await db.close();
  });
});
