/**
 * One word topic's bank (WORD_BANK_V1 TASK-WB-009, §2.8).
 *
 * Shows the topic's learner-context description, a client-side search box over
 * the word list (normalized substring match, live count, "no words match"
 * state), and the words themselves with their primary part of speech, a
 * due/status hint, device-TTS playback and a confirmed delete. Tapping a row
 * opens Word detail.
 *
 * "+ Generate" asks the AI for a user-typed number of words (1–30, default 10)
 * and runs the generation pipeline (TASK-WB-004): the AI picks the words, the
 * Free Dictionary API fills the verified data, and the summary distinguishes
 * kept-with-data, kept-without-data (dictionary unavailable — fetch later from
 * Word detail) and not-found words.
 *
 * Practice unlocks at 5+ words through the shared `canPractice` rule; while
 * disabled the button explains how many more words are needed.
 *
 * Audio follows the `useSpeechPlayback` contract: one playback at a time,
 * silenced on blur and unmount.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ConfirmModal } from '../components/ConfirmModal';
import type { ContextMenuAnchor } from '../components/ContextMenu';
import { ContextMenu } from '../components/ContextMenu';
import { Icon } from '../components/Icon';
import { SCREEN_GUTTER, SCREEN_TOP_SPACING, Screen, ScreenList } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { getLocalDatabase } from '../db/database';
import type { WordRecord, WordTopicRecord } from '../db/types';
import {
  deleteWord,
  getWordByText,
  getWordTopicById,
  listWordsByTopic,
  updateWordTopic,
} from '../db/wordRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WordTopicScreenProps } from '../navigation/types';
import { lookupDictionaryWord } from '../serverless/dictionaryApi';
import { createProviderClient } from '../serverless/providerRegistry';
import { loadServerlessConfig } from '../serverless/settings';
import {
  addManualWords,
  generateCollectedWords,
  generateTopicWords,
  MAX_WORD_COUNT,
  MIN_WORD_COUNT,
  parseManualWordInput,
  type WordGenerationResult,
} from '../serverless/wordGeneration';
import { normalizeWordText } from '../srs/normalizeWord';
import { canPractice } from '../srs/session';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import type { TextToSpeechEngine } from '../tts/textToSpeech';
import { getSpeechEngine } from '../tts/textToSpeech';
import { useSpeechPlayback } from '../tts/useSpeechPlayback';
import { copyText } from '../utils/clipboard';
import { describeError } from '../utils/describeError';
import { notifyWordWidgetDataChanged } from '../widget/widgetEvents';
import { AddWordsModal } from './AddWordsModal';
import { GenerateWordsModal } from './GenerateWordsModal';
import {
  DEFAULT_TOPIC_PRACTICE_SETTINGS,
  PracticeSettingsModal,
  type TopicPracticeSettings,
} from './PracticeSettingsModal';
import { WordReviewModal } from './WordReviewModal';
import { WordRow } from './WordRow';

const MODE_NOTICE_TEXT = 'The word bank is saved on this device only.';
const PROVIDER_MISSING_MESSAGE = 'Add your provider API key in Settings to generate words.';
const DEFAULT_GENERATION_COUNT = 10;

/** Visible height of the scrollable description block (same as sentences). */
const DESCRIPTION_MAX_HEIGHT = 110;

/** Human message for any error the screen surfaces. */
export function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    header: {
      marginBottom: 14,
      gap: 8,
    },
    menuButton: {
      // Kept text-row height so the back link and title sit at exactly the
      // same height as the sentence topic screen (a bordered 40x40 button
      // would center them ~6pt lower).
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    descriptionBox: {
      maxHeight: DESCRIPTION_MAX_HEIGHT,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      backgroundColor: c.surface,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 12,
    },
    descriptionScroll: {
      maxHeight: DESCRIPTION_MAX_HEIGHT - 22,
    },
    description: {
      fontSize: 14,
      lineHeight: 20,
      color: c.textSecondary,
    },
    actionRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 12,
    },
    actionButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: 10,
      paddingVertical: 9,
      paddingHorizontal: 14,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.borderStrong,
    },
    primaryActionButton: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    actionButtonText: {
      fontSize: 14,
      fontWeight: '600',
      color: c.textPrimary,
    },
    actionButtonTextLight: {
      fontSize: 14,
      fontWeight: '600',
      color: c.onPrimary,
    },
    actionButtonDisabled: {
      opacity: 0.5,
    },
    practiceHint: {
      fontSize: 12,
      color: c.textMuted,
      // No top margin: the action row above already carries marginBottom.
      // Bottom spacing separates the hint from the search box below.
      marginBottom: 12,
    },
    searchInput: {
      backgroundColor: c.surface,
      borderColor: c.borderStrong,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 15,
      color: c.textPrimary,
      marginBottom: 10,
    },
    searchCount: {
      fontSize: 12,
      color: c.textMuted,
      marginBottom: 8,
    },
    rowGroup: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      overflow: 'hidden',
    },
    rowDivider: {
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingHorizontal: SCREEN_GUTTER,
    },
    stateText: {
      fontSize: 14,
      color: c.textSecondary,
      textAlign: 'center',
      paddingHorizontal: 24,
    },
    errorText: {
      color: c.errorText,
      fontSize: 13,
      textAlign: 'center',
      paddingHorizontal: 24,
    },
    successText: {
      color: c.primary,
      fontSize: 13,
      textAlign: 'center',
      paddingHorizontal: 24,
      marginBottom: 8,
    },
    actionText: {
      color: c.primary,
      fontSize: 14,
      fontWeight: '600',
    },
    pressedFade: {
      opacity: 0.9,
    },
  });
}

/** Parse the typed count defensively; invalid input keeps the default. */
export function parseGenerationCount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < MIN_WORD_COUNT || parsed > MAX_WORD_COUNT) {
    return null;
  }
  return parsed;
}

interface WordTopicScreenInternalProps extends WordTopicScreenProps {
  /** TTS seam; defaults to the active engine from the registry. */
  speech?: TextToSpeechEngine;
}

export function WordTopicScreen({
  route,
  navigation,
  speech = getSpeechEngine(),
}: WordTopicScreenInternalProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const topicId = route.params.topicId;

  const [topic, setTopic] = useState<WordTopicRecord | null>(null);
  const [words, setWords] = useState<WordRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');

  // Context menu anchored to the header ⋮: Generate, Add words, Copy words
  // and the learn-ahead setting live behind it so the header stays uncluttered.
  const [menuAnchor, setMenuAnchor] = useState<ContextMenuAnchor | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateCountText, setGenerateCountText] = useState(String(DEFAULT_GENERATION_COUNT));
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [summary, setSummary] = useState<WordGenerationResult | null>(null);
  // Synchronous guard: a double tap in the same tick must not start two AI requests.
  const generatingRef = useRef(false);

  // Per-topic practice settings (the same modal the topics list opens).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Manual input modal (TASK-WB-011): comma-separated words through the same
  // dictionary pipeline as generation.
  const [manualOpen, setManualOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WordRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Feedback for "Copy words": the list is clipboard text, not a file.
  const [copyMessage, setCopyMessage] = useState<string | null>(null);

  // Review modal for the current generation run (TASK-WB-010). The pipeline
  // has already persisted the candidates; the modal reconciles the learner's
  // selection against those rows.
  const [reviewCandidates, setReviewCandidates] = useState<WordRecord[]>([]);
  const [duplicateTopicTitles, setDuplicateTopicTitles] = useState<Record<number, string>>({});
  const [reviewVisible, setReviewVisible] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const { speakingId, speak, stop } = useSpeechPlayback(speech);

  const serverMode = modeStatus === 'ready' && mode === 'server';

  /**
   * `showSpinner` is false for the focus re-read: flipping `loading` would
   * unmount the list while the screen is already visible and throw away the
   * learner's scroll position when they come back from Word detail. Only the
   * first load and an explicit pull-to-refresh show the spinner.
   */
  const loadTopic = useCallback(
    async (showSpinner: boolean) => {
      if (serverMode) {
        return;
      }
      if (showSpinner) {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const db = await getLocalDatabase();
        const [record, list] = await Promise.all([
          getWordTopicById(db, topicId),
          listWordsByTopic(db, topicId),
        ]);
        if (!record) {
          throw new Error('This topic no longer exists.');
        }
        setTopic(record);
        setWords(list);
      } catch (err) {
        setLoadError(describeError(err));
      } finally {
        setLoading(false);
      }
    },
    [serverMode, topicId],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional reload trigger
  useEffect(() => {
    loadTopic(true);
  }, [loadTopic, reloadKey]);

  // Returning from practice or detail changes schedules and counts; re-read
  // on focus so due hints and the practice unlock state stay truthful. This
  // refresh must not swap the list for the spinner (see `loadTopic`).
  useEffect(() => {
    const unsubscribe = navigation.addListener?.('focus', () => {
      if (!serverMode) {
        loadTopic(false);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, [navigation, loadTopic, serverMode]);

  // TTS must never continue after the screen loses focus. Unmount silencing
  // lives inside useSpeechPlayback.
  useEffect(() => {
    const unsubscribe = navigation.addListener?.('blur', () => {
      stop();
    });
    return () => {
      unsubscribe?.();
    };
  }, [navigation, stop]);

  const handleSpeak = useCallback(
    (word: WordRecord) => {
      if (speakingId === word.id) {
        stop();
        return;
      }
      speak(word.id, word.text);
    },
    [speakingId, speak, stop],
  );

  /**
   * Persist the settings drafted in the modal. The local topic record is
   * patched in place so the header menu reflects the new limits without a
   * reload; failures keep the dialog open with the message.
   */
  const handleSaveSettings = useCallback(
    async (settings: TopicPracticeSettings) => {
      if (topic === null || settingsSaving) {
        return;
      }
      setSettingsSaving(true);
      setSettingsError(null);
      try {
        const db = await getLocalDatabase();
        await updateWordTopic(db, topic.id, settings);
        setTopic({ ...topic, ...settings });
        setSettingsOpen(false);
      } catch (err) {
        setSettingsError(describeError(err));
      } finally {
        setSettingsSaving(false);
      }
    },
    [topic, settingsSaving],
  );

  const handleOpenWord = useCallback(
    (word: WordRecord) => {
      stop();
      navigation.navigate('WordDetail', { wordId: word.id });
    },
    [navigation, stop],
  );

  // --- Search ---------------------------------------------------------------
  const filteredWords = useMemo(() => {
    const query = normalizeWordText(search);
    if (!query) {
      return words;
    }
    return words.filter(word => word.normalized_text.includes(query));
  }, [words, search]);

  // --- Generate ---------------------------------------------------------------
  const parsedCount = parseGenerationCount(generateCountText);
  const countInvalid = generateCountText.trim() !== '' && parsedCount === null;
  // The collected-words topic generates from its own words; an empty
  // collection has nothing to grow from.
  const collectedEmpty = (topic?.is_system ?? false) && words.length === 0;

  const handleGenerate = useCallback(async () => {
    if (generatingRef.current || parsedCount === null) {
      return;
    }
    generatingRef.current = true;
    setGenerating(true);
    setGenerateError(null);
    setActionError(null);
    setSummary(null);
    try {
      const config = await loadServerlessConfig();
      if (!config) {
        setGenerateError(PROVIDER_MISSING_MESSAGE);
        return;
      }
      const client = createProviderClient(config);
      const db = await getLocalDatabase();
      const record = await getWordTopicById(db, topicId);
      if (!record) {
        throw new Error('This topic no longer exists.');
      }
      const existing = await listWordsByTopic(db, topicId);
      // The collected-words topic has no description to prompt from — its own
      // words are the prompt (WORD_CAPTURE_V1 TASK-WC-005).
      const result = record.is_system
        ? await generateCollectedWords(
            db,
            request => client.complete(request),
            word => lookupDictionaryWord(word, fetch),
            {
              topicId,
              count: parsedCount,
              existingWords: existing.map(word => word.text),
            },
          )
        : await generateTopicWords(
            db,
            request => client.complete(request),
            word => lookupDictionaryWord(word, fetch),
            {
              topic: record,
              count: parsedCount,
              existingWords: existing.map(word => word.text),
            },
          );
      setSummary(result);
      setGenerateOpen(false);
      // The pipeline already persisted the candidates; refresh the widget.
      notifyWordWidgetDataChanged();
      // Open the review modal over this run's candidates, with the
      // cross-topic duplicate hints the rows may show.
      setReviewCandidates(result.words);
      const hints: Record<number, string> = {};
      for (const word of result.words) {
        const hint = await getWordByText(db, word.text, { excludeTopicId: topicId });
        if (hint) {
          hints[word.id] = hint.topic_title;
        }
      }
      setDuplicateTopicTitles(hints);
      setReviewVisible(true);
      await loadTopic(false);
    } catch (err) {
      setGenerateError(`Could not generate words: ${describeError(err)}`);
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  }, [parsedCount, topicId, loadTopic]);

  // --- Manual input (TASK-WB-011) ---------------------------------------------
  /** Live counter over the parsed (deduplicated) candidates. */
  const manualParsed = useMemo(
    () =>
      parseManualWordInput(
        manualText,
        words.map(word => word.normalized_text),
      ),
    [manualText, words],
  );
  const manualEmpty = manualParsed.words.length === 0;
  const manualTooMany = manualParsed.total > MAX_WORD_COUNT;
  const manualCountLabel = `${manualParsed.total} word${manualParsed.total === 1 ? '' : 's'}`;

  const handleManualSubmit = useCallback(async () => {
    if (manualBusy || manualEmpty || manualTooMany) {
      return;
    }
    setManualBusy(true);
    setGenerateError(null);
    setActionError(null);
    setSummary(null);
    try {
      const db = await getLocalDatabase();
      const record = await getWordTopicById(db, topicId);
      if (!record) {
        throw new Error('This topic no longer exists.');
      }
      const existing = await listWordsByTopic(db, topicId);
      const result = await addManualWords(db, word => lookupDictionaryWord(word, fetch), {
        topic: record,
        raw: manualText,
        existingWords: existing.map(word => word.text),
      });
      setSummary(result);
      setManualOpen(false);
      setManualText('');
      // addManualWords persists the words immediately; refresh the widget.
      notifyWordWidgetDataChanged();
      setReviewCandidates(result.words);
      const hints: Record<number, string> = {};
      for (const word of result.words) {
        const hint = await getWordByText(db, word.text, { excludeTopicId: topicId });
        if (hint) {
          hints[word.id] = hint.topic_title;
        }
      }
      setDuplicateTopicTitles(hints);
      setReviewVisible(true);
      await loadTopic(false);
    } catch (err) {
      setGenerateError(`Could not add the words: ${describeError(err)}`);
    } finally {
      setManualBusy(false);
    }
  }, [manualBusy, manualEmpty, manualTooMany, manualText, topicId, loadTopic]);

  // --- Export -----------------------------------------------------------------
  /**
   * Copy every word in the topic as one comma-separated line, ready to paste
   * back into "Add words" on this or another topic. The whole topic is
   * exported, not just the rows matching the search box.
   */
  const handleCopyWords = useCallback(() => {
    if (words.length === 0) {
      setCopyMessage(null);
      setActionError('No words to copy yet.');
      return;
    }
    setActionError(null);
    copyText(words.map(word => word.text).join(', '));
    setCopyMessage(
      `Copied ${words.length} word${words.length === 1 ? '' : 's'} as comma-separated text.`,
    );
  }, [words]);

  // --- Delete -----------------------------------------------------------------
  const handleDeleteRequest = useCallback(
    (word: WordRecord) => {
      if (deletingId !== null) {
        return;
      }
      setDeleteError(null);
      setDeleteTarget(word);
    },
    [deletingId],
  );

  const cancelDelete = useCallback(() => {
    if (deletingId !== null) {
      return;
    }
    setDeleteTarget(null);
    setDeleteError(null);
  }, [deletingId]);

  const confirmDelete = useCallback(async () => {
    if (deletingId !== null || deleteTarget === null) {
      return;
    }
    const target = deleteTarget;
    setDeletingId(target.id);
    setDeleteError(null);
    try {
      const db = await getLocalDatabase();
      await deleteWord(db, target.id);
      // Remove from the underlying list, not just the filtered view.
      setWords(previous => previous.filter(word => word.id !== target.id));
      setDeleteTarget(null);
      notifyWordWidgetDataChanged();
    } catch (err) {
      setDeleteError(`Could not delete the word: ${describeError(err)}`);
    } finally {
      setDeletingId(null);
    }
  }, [deletingId, deleteTarget]);

  // --- Review modal -----------------------------------------------------------
  /** Keep everything: the pipeline already persisted every candidate. */
  const handleReviewKeepAll = useCallback(() => {
    setReviewVisible(false);
    setReviewCandidates([]);
    setReviewError(null);
  }, []);

  /**
   * Keep exactly the given candidates: the rows the learner toggled off are
   * removed in one transaction, so the topic never holds a word the learner
   * rejected. Duplicates within the topic are skipped silently by design.
   */
  const handleReviewKeepSelected = useCallback(
    async (keptIds: number[]) => {
      const kept = new Set(keptIds);
      const removed = reviewCandidates.filter(candidate => !kept.has(candidate.id));
      if (removed.length === 0) {
        handleReviewKeepAll();
        return;
      }
      setReviewBusy(true);
      setReviewError(null);
      try {
        const db = await getLocalDatabase();
        await db.transaction(async tx => {
          for (const candidate of removed) {
            await deleteWord(tx, candidate.id);
          }
        });
        // Rejected candidates are gone; refresh the widget deck.
        notifyWordWidgetDataChanged();
        setSummary(previous =>
          previous
            ? {
                ...previous,
                words: previous.words.filter(word => kept.has(word.id)),
                keptWithData: previous.words.filter(
                  word => kept.has(word.id) && word.data_status === 'complete',
                ).length,
                keptWithoutData: previous.words.filter(
                  word => kept.has(word.id) && word.data_status === 'missing',
                ).length,
              }
            : previous,
        );
        setReviewVisible(false);
        setReviewCandidates([]);
        await loadTopic(false);
      } catch (err) {
        setReviewError(describeError(err));
      } finally {
        setReviewBusy(false);
      }
    },
    [reviewCandidates, handleReviewKeepAll, loadTopic],
  );

  /** The escape: close without writing anything. */
  const handleReviewDiscard = useCallback(() => {
    if (reviewBusy) {
      return;
    }
    setReviewVisible(false);
    setReviewCandidates([]);
    setReviewError(null);
  }, [reviewBusy]);

  // --- Render -----------------------------------------------------------------
  const practiceUnlocked = canPractice(words.length);
  const wordsStillNeeded = Math.max(0, 5 - words.length);
  const description = topic?.description ?? '';
  const searchActive = normalizeWordText(search) !== '';

  const rowContent = ({ item, index }: { item: WordRecord; index: number }) => (
    <>
      {index > 0 ? <View style={styles.rowDivider} /> : null}
      <WordRow
        item={item}
        onPress={handleOpenWord}
        onSpeak={handleSpeak}
        onDelete={handleDeleteRequest}
        speaking={speakingId === item.id}
        deleting={deletingId === item.id}
      />
    </>
  );

  /** Actions, feedback, the search box and its count — above the word list. */
  const listHeader = (
    <>
      <View style={styles.actionRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            practiceUnlocked
              ? 'Practice this topic'
              : `Add ${wordsStillNeeded} more words to practice`
          }
          accessibilityState={{ disabled: !practiceUnlocked }}
          testID="word-topic-practice"
          onPress={() => navigation.navigate('WordPractice', { topicId })}
          disabled={!practiceUnlocked}
          style={({ pressed }) => [
            styles.actionButton,
            styles.primaryActionButton,
            !practiceUnlocked && styles.actionButtonDisabled,
            pressed && styles.pressedFade,
          ]}>
          <Icon name="target" size={16} color={colors.onPrimary} />
          <Text style={styles.actionButtonTextLight}>Practice</Text>
        </Pressable>
      </View>
      {!practiceUnlocked ? (
        <Text style={styles.practiceHint} testID="word-topic-practice-hint">
          Practice unlocks at 5 words — add {wordsStillNeeded} more.
        </Text>
      ) : null}

      {summary ? (
        <Text style={styles.successText} testID="word-topic-summary">
          {`Kept ${summary.keptWithData} word${summary.keptWithData === 1 ? '' : 's'} with dictionary` +
            ` data, ${summary.keptWithoutData} without data (fetch it later from Word detail), ` +
            `${summary.notFoundCount} not found in the dictionary.`}
        </Text>
      ) : null}
      {generateError ? (
        <Text role="alert" style={styles.errorText} testID="word-topic-generate-error">
          {generateError}
        </Text>
      ) : null}
      {actionError ? (
        <Text role="alert" style={styles.errorText} testID="word-topic-action-error">
          {actionError}
        </Text>
      ) : null}
      {copyMessage ? (
        <Text
          accessibilityLiveRegion="polite"
          style={styles.successText}
          testID="word-topic-copy-message">
          {copyMessage}
        </Text>
      ) : null}

      <TextInput
        placeholder="Search words"
        value={search}
        onChangeText={setSearch}
        style={styles.searchInput}
        testID="word-topic-search"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {searchActive ? (
        <Text style={styles.searchCount} testID="word-topic-search-count">
          {filteredWords.length} match{filteredWords.length === 1 ? '' : 'es'}
        </Text>
      ) : null}
    </>
  );

  return (
    <Screen style={styles.container} testID="word-topic-screen">
      <ScreenTitleBar
        title={topic?.title ?? 'Topic'}
        titleTestID="word-topic-title"
        onBack={() => navigation.goBack()}
        backTestID="word-topic-back"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Word actions"
            accessibilityState={{ expanded: menuAnchor !== null }}
            testID="word-topic-more"
            onPress={event =>
              setMenuAnchor({
                x: event.nativeEvent.pageX,
                y: event.nativeEvent.pageY - 25,
              })
            }
            style={({ pressed }) => [styles.menuButton, pressed && styles.pressedFade]}>
            <Icon name="more" size={20} color={colors.textPrimary} />
          </Pressable>
        }
        below={
          description ? (
            <View style={styles.descriptionBox}>
              <ScrollView
                style={styles.descriptionScroll}
                nestedScrollEnabled
                showsVerticalScrollIndicator
                testID="word-topic-description-scroll">
                <Text style={styles.description} testID="word-topic-description">
                  {description}
                </Text>
              </ScrollView>
            </View>
          ) : null
        }
      />

      {serverMode ? (
        <View style={styles.centered} testID="word-topic-mode-notice">
          <Text style={styles.stateText}>{MODE_NOTICE_TEXT}</Text>
        </View>
      ) : modeStatus !== 'ready' || loading ? (
        <View style={styles.centered} testID="word-topic-loading">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : loadError ? (
        <View style={styles.centered} testID="word-topic-error">
          <Text role="alert" style={styles.errorText}>
            {loadError}
          </Text>
          <Pressable testID="word-topic-retry" onPress={() => setReloadKey(key => key + 1)}>
            <Text style={styles.actionText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <ScreenList
          data={filteredWords}
          keyExtractor={item => String(item.id)}
          renderItem={rowContent}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            words.length === 0 ? (
              <View style={styles.centered} testID="word-topic-empty">
                <Text style={styles.stateText}>
                  No words yet. Tap Generate to let the AI pick words for this topic.
                </Text>
              </View>
            ) : (
              <View style={styles.centered} testID="word-topic-no-match">
                <Text style={styles.stateText}>No words match your search.</Text>
              </View>
            )
          }
          onRefresh={() => setReloadKey(key => key + 1)}
          refreshing={loading}
        />
      )}

      {/* Context menu anchored to the header ⋮: Generate / Add words /
          Copy words / Learn ahead. */}
      <ContextMenu
        visible={menuAnchor !== null}
        anchor={menuAnchor}
        items={[
          {
            key: 'generate',
            label: topic?.is_system ? 'Generate similar words' : 'Generate',
            icon: 'generate',
            onPress: () => {
              setMenuAnchor(null);
              setGenerateOpen(true);
            },
          },
          {
            key: 'add-words',
            label: 'Add words',
            icon: 'plus',
            onPress: () => {
              setMenuAnchor(null);
              setManualOpen(true);
            },
          },
          {
            key: 'copy-words',
            label: 'Copy words',
            icon: 'copy',
            onPress: () => {
              setMenuAnchor(null);
              handleCopyWords();
            },
          },
          {
            key: 'practice-settings',
            label: 'Practice settings',
            icon: 'settings',
            onPress: () => {
              setMenuAnchor(null);
              setSettingsError(null);
              setSettingsOpen(true);
            },
          },
        ]}
        onCancel={() => setMenuAnchor(null)}
        testID="word-topic-menu"
      />

      {/* Per-topic practice settings. */}
      <PracticeSettingsModal
        visible={settingsOpen}
        topicTitle={topic?.title ?? ''}
        settings={topic ?? DEFAULT_TOPIC_PRACTICE_SETTINGS}
        saving={settingsSaving}
        error={settingsError}
        onCancel={() => {
          if (!settingsSaving) {
            setSettingsOpen(false);
            setSettingsError(null);
          }
        }}
        onSave={settings => {
          // handleSaveSettings handles its own errors, so it never rejects.
          handleSaveSettings(settings);
        }}
      />

      {/* Generate form. */}
      <GenerateWordsModal
        visible={generateOpen}
        isSystemTopic={topic?.is_system ?? false}
        countText={generateCountText}
        onCountChange={setGenerateCountText}
        countInvalid={countInvalid}
        collectedEmpty={collectedEmpty}
        generating={generating}
        onCancel={() => setGenerateOpen(false)}
        onSubmit={() => {
          // handleGenerate handles its own errors, so it never rejects.
          handleGenerate();
        }}
      />

      {/* Manual input modal (TASK-WB-011). */}
      <AddWordsModal
        visible={manualOpen}
        text={manualText}
        onTextChange={setManualText}
        countLabel={manualCountLabel}
        busy={manualBusy}
        invalid={manualEmpty}
        tooMany={manualTooMany}
        onCancel={() => setManualOpen(false)}
        onSubmit={() => {
          // handleManualSubmit handles its own errors, so it never rejects.
          handleManualSubmit();
        }}
      />

      {/* Review modal for the latest generation run. */}
      <WordReviewModal
        visible={reviewVisible}
        candidates={reviewCandidates}
        duplicateTopicTitles={duplicateTopicTitles}
        busy={reviewBusy}
        error={reviewError}
        onKeepAll={handleReviewKeepAll}
        onKeepSelected={keptIds => {
          // handleReviewKeepSelected handles its own errors, so it never rejects.
          handleReviewKeepSelected(keptIds);
        }}
        onDiscard={handleReviewDiscard}
      />

      {/* Delete confirmation. */}
      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete word?"
        message={`"${deleteTarget?.text ?? ''}" and its practice history will be permanently deleted.`}
        busy={deletingId !== null}
        error={deleteError}
        onCancel={cancelDelete}
        onConfirm={() => {
          // confirmDelete handles its own errors, so it never rejects.
          confirmDelete();
        }}
        testID="word-delete"
      />
    </Screen>
  );
}
