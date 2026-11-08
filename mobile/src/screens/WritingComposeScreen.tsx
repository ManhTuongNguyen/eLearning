/**
 * Writing composer (WRITING_JOURNAL_V1 TASK-WJ-014).
 *
 * Resolves the entry's prompt — a saved draft keeps its own prompt, a new entry
 * uses today's cached/generated daily prompt or a learner topic — then offers a
 * multi-line writer with a live 50–200 word guide. The prompt is immutable once
 * writing starts. Drafts auto-save every 5 seconds while dirty, on screen blur
 * and when the app backgrounds; auto-save is a local write only and never calls
 * the AI. Finishing marks the entry submitted without an AI request.
 *
 * Serverless-only: prompt generation uses the learner's own provider key, and
 * every generated prompt is recorded in `writing_ai_calls` (entry id null until
 * the draft is created). No key is ever logged.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  SCREEN_GUTTER,
  SCREEN_TOP_SPACING,
  Screen,
  ScreenScrollView,
} from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import { getLocalDatabase } from '../db/database';
import { getLearningProfile } from '../db/profileStore';
import type { WritingEntryStatus, WritingPromptSource, WritingTopicRecord } from '../db/types';
import {
  createWritingEntry,
  getDailyPrompt,
  getWritingEntryById,
  getWritingTopicById,
  listWritingEntries,
  listWritingTopics,
  markWritingEntrySubmitted,
  updateWritingEntryDraft,
  upsertDailyPrompt,
} from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingComposeScreenProps } from '../navigation/types';
import { countWords } from '../practice/karaokeScroll';
import { createProviderClient } from '../serverless/providerRegistry';
import { loadServerlessConfig } from '../serverless/settings';
import { generateDailyPrompt } from '../serverless/writingPrompt';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';
import { buildSentenceBlocks, planSegments, segmentSentences } from '../writing/chunking';
import { recordWritingAiCall } from '../writing/feedbackStore';
import { requestWritingReview } from '../writing/reviewSession';
import type { WritingTopicContext } from '../writing/types';

/** Soft target range for one entry. */
export const WRITING_MIN_WORDS = 50;
export const WRITING_MAX_WORDS = 200;
/** Local-write cadence while the composer has unsaved changes. */
export const WRITING_AUTOSAVE_INTERVAL_MS = 5000;

const MODE_NOTICE_TEXT =
  'The writing journal is saved on this device only. Switch to server mode to ' +
  'use your server account — your local entries are never sent there.';
const PROVIDER_MISSING_TEXT = 'Set up your AI provider in Settings to generate a writing prompt.';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface ComposerPrompt {
  text: string;
  source: WritingPromptSource;
  topicId: number | null;
  topicTitle: string | null;
  promptDay: string | null;
}

/** Local calendar day key (`YYYY-MM-DD`), matching the daily-prompt cache. */
export function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function topicContext(topic: WritingTopicRecord): WritingTopicContext {
  return {
    title: topic.title,
    description: topic.description,
    extra_prompt: topic.extra_prompt,
  };
}

export function createWritingComposeStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    scrollContent: {
      gap: 14,
      paddingTop: 10,
      paddingBottom: 36,
    },
    pickerLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: c.textMuted,
    },
    chipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      minHeight: 44,
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: 999,
      paddingHorizontal: 14,
      backgroundColor: c.surface,
    },
    chipSelected: {
      borderColor: c.primary,
      backgroundColor: c.accentSoft,
    },
    chipDisabled: {
      opacity: 0.55,
    },
    chipText: {
      fontSize: 13,
      fontWeight: '600',
      color: c.textPrimary,
    },
    chipTextSelected: {
      color: c.primary,
    },
    promptCard: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 6,
    },
    promptLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: c.textMuted,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    promptText: {
      fontSize: 17,
      lineHeight: 24,
      fontWeight: '600',
      color: c.textPrimary,
    },
    promptSource: {
      fontSize: 12,
      color: c.textMuted,
    },
    composer: {
      minHeight: 220,
      maxHeight: 420,
      backgroundColor: c.surface,
      borderColor: c.borderStrong,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 16,
      lineHeight: 23,
      color: c.textPrimary,
      textAlignVertical: 'top',
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    wordCount: {
      fontSize: 14,
      fontWeight: '700',
      color: c.textSecondary,
    },
    saveStatus: {
      fontSize: 12,
      fontWeight: '600',
      color: c.textMuted,
    },
    saveStatusError: {
      color: c.errorText,
    },
    guidance: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textMuted,
    },
    guidanceWarn: {
      color: c.warning,
      fontWeight: '600',
    },
    errorText: {
      color: c.errorText,
      fontSize: 13,
      lineHeight: 19,
    },
    actionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    actionButton: {
      minHeight: 48,
      minWidth: 120,
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      paddingHorizontal: 14,
    },
    secondaryButton: {
      borderWidth: 1,
      borderColor: c.borderStrong,
      backgroundColor: c.surface,
    },
    primaryButton: {
      backgroundColor: c.primary,
    },
    buttonDisabled: {
      opacity: 0.45,
    },
    secondaryButtonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    primaryButtonText: {
      fontSize: 15,
      fontWeight: '700',
      color: c.onPrimary,
    },
    reviewCost: {
      fontSize: 12,
      lineHeight: 17,
      color: c.textMuted,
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
    retryButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    actionText: {
      color: c.primary,
      fontSize: 14,
      fontWeight: '600',
      textAlign: 'center',
    },
    pressedFade: {
      opacity: 0.88,
    },
  });
}

export function WritingComposeScreen({ navigation, route }: WritingComposeScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingComposeStyles(colors), [colors]);

  const routeEntryId = route.params?.entryId ?? null;
  const dayKey = useMemo(() => localDayKey(new Date()), []);

  const [prompt, setPrompt] = useState<ComposerPrompt | null>(null);
  const [topics, setTopics] = useState<WritingTopicRecord[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(null);
  const [content, setContent] = useState('');
  const [entryStatus, setEntryStatus] = useState<WritingEntryStatus>('draft');
  const [resolvingPrompt, setResolvingPrompt] = useState(routeEntryId === null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [providerMissing, setProviderMissing] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(routeEntryId !== null);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'finish' | 'review' | null>(null);
  const [showReviewConfirm, setShowReviewConfirm] = useState(false);

  const entryIdRef = useRef<number | null>(routeEntryId);
  const promptRef = useRef<ComposerPrompt | null>(null);
  const contentRef = useRef('');
  const savedContentRef = useRef('');
  const inFlightRef = useRef<Promise<number | null> | null>(null);
  const bootstrappedRef = useRef(false);
  const topicsLoadedRef = useRef(false);

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';
  const wordCount = countWords(content);
  const isDraft = entryStatus === 'draft';
  const canAct = isDraft && content.trim() !== '' && !busyAction && saveStatus !== 'saving';
  const promptLocked =
    routeEntryId !== null || entryIdRef.current !== null || content.trim() !== '';

  useEffect(() => {
    promptRef.current = prompt;
  }, [prompt]);

  const loadTopics = useCallback(async () => {
    if (!serverlessMode || topicsLoadedRef.current) {
      return;
    }
    topicsLoadedRef.current = true;
    try {
      const db = await getLocalDatabase();
      setTopics(await listWritingTopics(db));
    } catch {
      // The daily prompt still works without the optional topic picker.
      setTopics([]);
    }
  }, [serverlessMode]);

  const loadEntry = useCallback(async () => {
    if (routeEntryId === null) {
      return;
    }
    setLoadingEntry(true);
    setEntryError(null);
    try {
      const db = await getLocalDatabase();
      const entry = await getWritingEntryById(db, routeEntryId);
      if (!entry) {
        setEntryError('This entry no longer exists.');
        return;
      }
      const topic = entry.topic_id === null ? null : await getWritingTopicById(db, entry.topic_id);
      const restored: ComposerPrompt = {
        text: entry.prompt_text,
        source: entry.prompt_source,
        topicId: entry.topic_id,
        topicTitle: topic?.title ?? null,
        promptDay: entry.prompt_day,
      };
      entryIdRef.current = entry.id;
      promptRef.current = restored;
      contentRef.current = entry.content;
      savedContentRef.current = entry.content;
      setPrompt(restored);
      setSelectedTopicId(entry.topic_id);
      setContent(entry.content);
      setEntryStatus(entry.status);
      setSaveStatus(entry.content ? 'saved' : 'idle');
    } catch (err) {
      setEntryError(describeError(err));
    } finally {
      setLoadingEntry(false);
    }
  }, [routeEntryId]);

  /**
   * Resolve the prompt for a new entry: today's cached daily prompt (no topic),
   * or a freshly generated prompt scoped to the chosen learner topic. The AI
   * call is audited; the API key is never part of the row.
   */
  const resolvePrompt = useCallback(
    async (topicId: number | null) => {
      setResolvingPrompt(true);
      setPromptError(null);
      setProviderMissing(false);
      setPrompt(null);
      promptRef.current = null;
      try {
        const db = await getLocalDatabase();

        if (topicId === null) {
          const cached = await getDailyPrompt(db, dayKey);
          if (cached) {
            const restored: ComposerPrompt = {
              text: cached.prompt_text,
              source: 'daily',
              topicId: null,
              topicTitle: null,
              promptDay: dayKey,
            };
            promptRef.current = restored;
            setPrompt(restored);
            return;
          }
        }

        const config = await loadServerlessConfig();
        if (!config) {
          setProviderMissing(true);
          setPromptError(PROVIDER_MISSING_TEXT);
          return;
        }

        const topic = topicId === null ? null : await getWritingTopicById(db, topicId);
        if (topicId !== null && !topic) {
          setPromptError('This topic no longer exists.');
          return;
        }

        const [profile, recentEntries] = await Promise.all([
          getLearningProfile(db),
          listWritingEntries(db, { limit: 10 }),
        ]);
        const recentPrompts = recentEntries.map(entry => entry.prompt_text.trim()).filter(Boolean);
        const client = createProviderClient(config);
        const generated = await generateDailyPrompt(client, {
          level: profile.level,
          recentPrompts,
          topic: topic ? topicContext(topic) : null,
        });

        await recordWritingAiCall(db, {
          entryId: null,
          purpose: 'prompt',
          requestSummary:
            topic === null ? 'daily writing prompt' : `topic writing prompt #${topic.id}`,
          rawResponse: generated.rawText,
          model: generated.model,
        });

        const resolved: ComposerPrompt = {
          text: generated.prompt,
          source: topic === null ? 'daily' : 'topic',
          topicId: topic?.id ?? null,
          topicTitle: topic?.title ?? null,
          promptDay: topic === null ? dayKey : null,
        };
        if (topic === null) {
          await upsertDailyPrompt(db, {
            day_key: dayKey,
            prompt_text: generated.prompt,
            topic_id: null,
          });
        }
        promptRef.current = resolved;
        setPrompt(resolved);
      } catch (err) {
        setPromptError(describeError(err));
      } finally {
        setResolvingPrompt(false);
      }
    },
    [dayKey],
  );

  // One-time bootstrap: restore the edited entry or resolve a fresh prompt.
  useEffect(() => {
    if (!serverlessMode || bootstrappedRef.current) {
      return;
    }
    bootstrappedRef.current = true;
    loadTopics();
    if (routeEntryId !== null) {
      loadEntry();
    } else {
      resolvePrompt(null);
    }
  }, [serverlessMode, routeEntryId, loadTopics, loadEntry, resolvePrompt]);

  /** Persist the current text locally; create the draft row on first save. */
  const flushDraft = useCallback(async (): Promise<number | null> => {
    const running = inFlightRef.current;
    if (running) {
      await running.catch(() => {});
    }

    const currentContent = contentRef.current;
    const existingId = entryIdRef.current;
    if (existingId !== null && currentContent === savedContentRef.current) {
      return existingId;
    }
    if (existingId === null && currentContent === savedContentRef.current) {
      return null;
    }
    const currentPrompt = promptRef.current;
    if (!currentPrompt) {
      return null;
    }

    setSaveStatus('saving');
    setActionError(null);

    const operation = (async (): Promise<number> => {
      const db = await getLocalDatabase();
      const words = countWords(currentContent);
      let id = entryIdRef.current;
      if (id === null) {
        const created = await createWritingEntry(db, {
          topic_id: currentPrompt.topicId,
          prompt_text: currentPrompt.text,
          prompt_source: currentPrompt.source,
          prompt_day: currentPrompt.promptDay,
          content: currentContent,
          word_count: words,
          status: 'draft',
        });
        id = created.id;
        entryIdRef.current = id;
      } else {
        await updateWritingEntryDraft(db, id, {
          content: currentContent,
          word_count: words,
        });
      }
      savedContentRef.current = currentContent;
      setSaveStatus(contentRef.current === currentContent ? 'saved' : 'idle');
      return id;
    })();

    inFlightRef.current = operation;
    try {
      return await operation;
    } catch (err) {
      setActionError(describeError(err));
      setSaveStatus('error');
      return null;
    } finally {
      inFlightRef.current = null;
    }
  }, []);

  // Auto-save cadence: a local write only, never an AI request.
  useEffect(() => {
    if (!serverlessMode || !isDraft || prompt === null) {
      return;
    }
    const timer = setInterval(() => {
      void flushDraft();
    }, WRITING_AUTOSAVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [flushDraft, isDraft, prompt, serverlessMode]);

  // Save immediately when the screen loses focus.
  useEffect(() => {
    const unsubscribe = navigation.addListener?.('blur', () => {
      void flushDraft();
    });
    return () => {
      unsubscribe?.();
    };
  }, [flushDraft, navigation]);

  // Save immediately when the app is backgrounded or inactive.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'background' || next === 'inactive') {
        void flushDraft();
      }
    });
    return () => subscription.remove();
  }, [flushDraft]);

  const handleContentChange = useCallback((text: string) => {
    contentRef.current = text;
    setContent(text);
    setSaveStatus(current =>
      current === 'saving' ? current : text === savedContentRef.current ? 'saved' : 'idle',
    );
  }, []);

  const handleSelectDaily = useCallback(() => {
    if (promptLocked || resolvingPrompt) {
      return;
    }
    setSelectedTopicId(null);
    void resolvePrompt(null);
  }, [promptLocked, resolvePrompt, resolvingPrompt]);

  const handleSelectTopic = useCallback(
    (topicId: number) => {
      if (promptLocked || resolvingPrompt) {
        return;
      }
      setSelectedTopicId(topicId);
      void resolvePrompt(topicId);
    },
    [promptLocked, resolvePrompt, resolvingPrompt],
  );

  const handleSaveDraft = useCallback(async () => {
    const id = await flushDraft();
    if (id !== null) {
      setSaveStatus('saved');
    }
  }, [flushDraft]);

  const handleFinish = useCallback(async () => {
    if (!canAct) {
      return;
    }
    setBusyAction('finish');
    try {
      const id = await flushDraft();
      if (id === null) {
        return;
      }
      const db = await getLocalDatabase();
      await markWritingEntrySubmitted(db, id);
      setEntryStatus('submitted');
      navigation.goBack();
    } catch (err) {
      setActionError(describeError(err));
    } finally {
      setBusyAction(null);
    }
  }, [canAct, flushDraft, navigation]);

  const handleReview = useCallback(() => {
    if (!canAct) {
      return;
    }
    setActionError(null);
    setShowReviewConfirm(true);
  }, [canAct]);

  /**
   * The learner confirmed the estimated request count: persist the draft, mark
   * it submitted, hand the confirmation to the entry screen (which starts the
   * runner) and navigate there. No AI request is made here.
   */
  const confirmReview = useCallback(async () => {
    if (busyAction !== null) {
      return;
    }
    setBusyAction('review');
    setActionError(null);
    try {
      const id = await flushDraft();
      if (id === null) {
        return;
      }
      const db = await getLocalDatabase();
      await markWritingEntrySubmitted(db, id);
      requestWritingReview(id);
      setShowReviewConfirm(false);
      navigation.navigate('WritingEntry', { entryId: id });
    } catch (err) {
      setActionError(describeError(err));
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, flushDraft, navigation]);

  const guidance =
    wordCount === 0
      ? `Target: ${WRITING_MIN_WORDS}–${WRITING_MAX_WORDS} words.`
      : wordCount < WRITING_MIN_WORDS
        ? `A little short — aim for at least ${WRITING_MIN_WORDS} words.`
        : wordCount > WRITING_MAX_WORDS
          ? `Longer than ${WRITING_MAX_WORDS} words — that is okay, you can still review it.`
          : `Within the ${WRITING_MIN_WORDS}–${WRITING_MAX_WORDS} word target.`;
  const guidanceWarns =
    wordCount > 0 && (wordCount < WRITING_MIN_WORDS || wordCount > WRITING_MAX_WORDS);
  const reviewRequestCount =
    buildSentenceBlocks(planSegments(segmentSentences(content).length)).length + 1;

  const loadingInitial =
    modeStatus !== 'ready' ||
    loadingEntry ||
    (prompt === null && resolvingPrompt) ||
    (prompt === null && entryError === null && promptError === null);

  const loadError = entryError ?? promptError;

  return (
    <Screen style={styles.container} testID="writing-compose-screen">
      <ScreenTitleBar
        title={routeEntryId === null ? 'New entry' : 'Edit draft'}
        onBack={() => navigation.goBack()}
        backTestID="writing-compose-back"
      />

      {serverMode ? (
        <View style={styles.centered} testID="writing-compose-mode-notice">
          <SelectableText style={styles.stateText}>{MODE_NOTICE_TEXT}</SelectableText>
        </View>
      ) : loadingInitial ? (
        <View style={styles.centered} testID="writing-compose-loading">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : loadError !== null ? (
        <View style={styles.centered} testID="writing-compose-error">
          <SelectableText role="alert" style={styles.errorText}>
            {loadError}
          </SelectableText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            testID="writing-compose-retry"
            onPress={() => {
              if (entryError !== null) {
                void loadEntry();
              } else {
                void resolvePrompt(selectedTopicId);
              }
            }}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
            <SelectableText style={styles.actionText}>Try again</SelectableText>
          </Pressable>
          {providerMissing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open AI provider settings"
              testID="writing-compose-open-settings"
              onPress={() => navigation.navigate('AIProviderSettings')}
              style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
              <SelectableText style={styles.actionText}>Open AI settings</SelectableText>
            </Pressable>
          ) : null}
        </View>
      ) : prompt === null ? null : (
        <ScreenScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}>
          {routeEntryId === null ? (
            <View style={{ gap: 6 }}>
              <SelectableText style={styles.pickerLabel}>Write about</SelectableText>
              <View style={styles.chipRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedTopicId === null }}
                  accessibilityLabel="Daily prompt (AI)"
                  testID="writing-topic-choice-daily"
                  disabled={promptLocked || resolvingPrompt}
                  onPress={handleSelectDaily}
                  style={({ pressed }) => [
                    styles.chip,
                    selectedTopicId === null && styles.chipSelected,
                    (promptLocked || resolvingPrompt) && styles.chipDisabled,
                    pressed && styles.pressedFade,
                  ]}>
                  <SelectableText
                    style={[styles.chipText, selectedTopicId === null && styles.chipTextSelected]}>
                    Daily prompt (AI)
                  </SelectableText>
                </Pressable>
                {topics.map(topic => {
                  const selected = selectedTopicId === topic.id;
                  return (
                    <Pressable
                      key={topic.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Writing topic ${topic.title}`}
                      testID={`writing-topic-choice-${topic.id}`}
                      disabled={promptLocked || resolvingPrompt}
                      onPress={() => handleSelectTopic(topic.id)}
                      style={({ pressed }) => [
                        styles.chip,
                        selected && styles.chipSelected,
                        (promptLocked || resolvingPrompt) && styles.chipDisabled,
                        pressed && styles.pressedFade,
                      ]}>
                      <SelectableText
                        numberOfLines={1}
                        style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {topic.title}
                      </SelectableText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={styles.promptCard}>
            <SelectableText style={styles.promptLabel}>Prompt</SelectableText>
            <SelectableText style={styles.promptText} testID="writing-prompt-text">
              {prompt.text}
            </SelectableText>
            <SelectableText style={styles.promptSource}>
              {prompt.topicTitle
                ? `Topic: ${prompt.topicTitle}`
                : prompt.source === 'daily'
                  ? "Today's AI prompt"
                  : 'Your prompt'}
            </SelectableText>
          </View>

          {promptLocked && routeEntryId === null ? (
            <SelectableText style={styles.guidance}>
              The prompt is fixed once you start writing.
            </SelectableText>
          ) : null}

          <TextInput
            accessibilityLabel="Your writing"
            value={content}
            onChangeText={handleContentChange}
            style={styles.composer}
            testID="writing-content"
            multiline
            scrollEnabled
            editable={isDraft}
            placeholder="Write your entry here…"
            textAlignVertical="top"
          />

          <View style={styles.metaRow}>
            <SelectableText style={styles.wordCount} testID="writing-word-count">
              {`${wordCount} / ${WRITING_MIN_WORDS}–${WRITING_MAX_WORDS} words`}
            </SelectableText>
            {saveStatus === 'saving' ? (
              <SelectableText style={styles.saveStatus} testID="writing-save-status">
                Saving…
              </SelectableText>
            ) : saveStatus === 'saved' ? (
              <SelectableText style={styles.saveStatus} testID="writing-save-status">
                Saved
              </SelectableText>
            ) : saveStatus === 'error' ? (
              <SelectableText
                style={[styles.saveStatus, styles.saveStatusError]}
                testID="writing-save-status">
                Not saved
              </SelectableText>
            ) : null}
          </View>

          <SelectableText
            style={[styles.guidance, guidanceWarns && styles.guidanceWarn]}
            testID="writing-word-guidance">
            {guidance}
          </SelectableText>

          {actionError !== null ? (
            <SelectableText role="alert" style={styles.errorText} testID="writing-action-error">
              {actionError}
            </SelectableText>
          ) : null}

          {isDraft ? (
            <>
              <View style={styles.actionRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save draft"
                  testID="writing-save-draft"
                  onPress={() => {
                    // handleSaveDraft owns its errors, so it never rejects.
                    handleSaveDraft();
                  }}
                  disabled={busyAction !== null || saveStatus === 'saving'}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.secondaryButton,
                    (busyAction !== null || saveStatus === 'saving') && styles.buttonDisabled,
                    pressed && styles.pressedFade,
                  ]}>
                  <SelectableText style={styles.secondaryButtonText}>Save draft</SelectableText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Finish writing"
                  accessibilityState={{ disabled: !canAct, busy: busyAction === 'finish' }}
                  testID="writing-finish"
                  onPress={() => {
                    // handleFinish owns its errors, so it never rejects.
                    handleFinish();
                  }}
                  disabled={!canAct}
                  style={({ pressed }) => [
                    styles.actionButton,
                    styles.secondaryButton,
                    !canAct && styles.buttonDisabled,
                    pressed && styles.pressedFade,
                  ]}>
                  <SelectableText style={styles.secondaryButtonText}>Finish</SelectableText>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Review with AI"
                accessibilityState={{ disabled: !canAct, busy: busyAction === 'review' }}
                testID="writing-review-ai"
                onPress={() => {
                  // handleReview owns its errors, so it never rejects.
                  handleReview();
                }}
                disabled={!canAct}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.primaryButton,
                  !canAct && styles.buttonDisabled,
                  pressed && styles.pressedFade,
                ]}>
                <SelectableText style={styles.primaryButtonText}>Review with AI</SelectableText>
              </Pressable>

              <SelectableText style={styles.reviewCost} testID="writing-review-cost">
                Review uses several AI requests. You will see the estimated count and confirm before
                it starts.
              </SelectableText>
            </>
          ) : (
            <SelectableText style={styles.guidance} testID="writing-compose-readonly-notice">
              This entry has been submitted. Open it from the journal to see its feedback.
            </SelectableText>
          )}
        </ScreenScrollView>
      )}

      <ConfirmModal
        visible={showReviewConfirm}
        title="Review with AI?"
        message={`About ${reviewRequestCount} AI request${
          reviewRequestCount === 1 ? '' : 's'
        }: this entry is split into short sections plus one overall review. Requests use your model failover chain and can be retried if they fail.`}
        busy={busyAction === 'review'}
        error={showReviewConfirm ? actionError : null}
        confirmLabel="Start review"
        onCancel={() => {
          if (busyAction === null) {
            setShowReviewConfirm(false);
          }
        }}
        onConfirm={() => {
          // confirmReview owns its errors, so it never rejects.
          confirmReview();
        }}
        testID="writing-review-confirm"
      />
    </Screen>
  );
}
