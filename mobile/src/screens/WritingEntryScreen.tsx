/**
 * One writing entry's feedback detail (WRITING_JOURNAL_V1 TASK-WJ-015/016).
 *
 * The screen shows the entry's fixed prompt and text, then starts the feedback
 * run only after the learner confirms the estimated request count. A confirmed
 * run that is still `reviewing` or previously `failed` resumes on mount without
 * asking again; a `submitted` entry (never confirmed) shows the Review with AI
 * action and its confirmation modal. Progress, sentence reviews and the overall
 * review appear from the runner's events as they arrive.
 *
 * Serverless-only: the run uses the learner's configured provider key. No key
 * is ever rendered, logged or persisted by this screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ConfirmModal } from '../components/ConfirmModal';
import {
  SCREEN_GUTTER,
  SCREEN_TOP_SPACING,
  Screen,
  ScreenScrollView,
} from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import {
  type WritingComparisonSentence,
  WritingEntryComparison,
} from '../components/WritingEntryComparison';
import { WritingOverallReview } from '../components/WritingOverallReview';
import { WritingSentenceReviewCard } from '../components/WritingSentenceReviewCard';
import { getLocalDatabase } from '../db/database';
import type {
  WritingEntryRecord,
  WritingEntryStatus,
  WritingOverallReview as WritingOverallReviewData,
} from '../db/types';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingEntryScreenProps } from '../navigation/types';
import { createProviderClient } from '../serverless/providerRegistry';
import { loadServerlessConfig } from '../serverless/settings';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';
import { buildSentenceBlocks, planSegments, segmentSentences } from '../writing/chunking';
import { runWritingFeedback, type WritingFeedbackHandle } from '../writing/feedbackRunner';
import { loadWritingReviewSnapshot } from '../writing/feedbackStore';
import {
  beginWritingReview,
  consumeWritingReviewRequest,
  endWritingReview,
  isWritingReviewActive,
} from '../writing/reviewSession';

const MODE_NOTICE_TEXT =
  'Writing entries are saved on this device only. Switch to server mode to use ' +
  'your server account — your local entries are never sent there.';
const PROVIDER_MISSING_TEXT = 'Set up your AI provider in Settings before starting the review.';

const STATUS_LABELS: Record<WritingEntryStatus, string> = {
  draft: 'Draft',
  submitted: 'Ready to review',
  reviewing: 'Reviewing',
  reviewed: 'Reviewed',
  failed: 'Review failed',
};

/** Merge an incoming block while retaining each immutable original sentence. */
function mergeReviews(
  current: readonly WritingComparisonSentence[],
  incoming: readonly WritingComparisonSentence[],
): WritingComparisonSentence[] {
  const byIndex = new Map<number, WritingComparisonSentence>();
  for (const sentence of current) {
    byIndex.set(sentence.review.index, sentence);
  }
  for (const sentence of incoming) {
    byIndex.set(sentence.review.index, sentence);
  }
  return [...byIndex.values()].sort((left, right) => left.review.index - right.review.index);
}

export function createWritingEntryStyles(c: ThemeColors) {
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
    card: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 14,
      gap: 6,
    },
    label: {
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
    bodyText: {
      fontSize: 16,
      lineHeight: 24,
      color: c.textPrimary,
    },
    // Long entries scroll inside the card instead of pushing the review down.
    bodyScroll: {
      maxHeight: 160,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    statusChip: {
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 3,
    },
    statusText: {
      fontSize: 12,
      fontWeight: '700',
    },
    metaText: {
      fontSize: 12,
      color: c.textMuted,
    },
    progressTrack: {
      height: 6,
      borderRadius: 999,
      backgroundColor: c.accentSoft,
      overflow: 'hidden',
    },
    progressFill: {
      height: 6,
      borderRadius: 999,
      backgroundColor: c.primary,
    },
    progressHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    progressLabel: {
      fontSize: 15,
      fontWeight: '700',
      color: c.textPrimary,
    },
    progressPercent: {
      fontSize: 12,
      fontWeight: '600',
      color: c.textMuted,
    },
    reviewList: {
      gap: 10,
    },
    reviewListTitle: {
      color: c.textPrimary,
      fontSize: 17,
      fontWeight: '700',
    },
    guidance: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textMuted,
    },
    errorText: {
      color: c.errorText,
      fontSize: 13,
      lineHeight: 19,
    },
    actionButton: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      paddingHorizontal: 16,
    },
    primaryButton: {
      backgroundColor: c.primary,
    },
    secondaryButton: {
      borderWidth: 1,
      borderColor: c.borderStrong,
      backgroundColor: c.surface,
    },
    buttonDisabled: {
      opacity: 0.45,
    },
    primaryButtonText: {
      fontSize: 15,
      fontWeight: '700',
      color: c.onPrimary,
    },
    secondaryButtonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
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

export function WritingEntryScreen({ navigation, route }: WritingEntryScreenProps) {
  const { entryId } = route.params;
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingEntryStyles(colors), [colors]);

  const [entry, setEntry] = useState<WritingEntryRecord | null>(null);
  const [reviewSentences, setReviewSentences] = useState<WritingComparisonSentence[]>([]);
  const [overall, setOverall] = useState<WritingOverallReviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [providerMissing, setProviderMissing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  const handleRef = useRef<WritingFeedbackHandle | null>(null);
  const autoStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const entryContentRef = useRef('');

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';

  const requestCount =
    entry === null
      ? 1
      : buildSentenceBlocks(planSegments(segmentSentences(entry.content).length)).length + 1;

  const loadEntry = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const db = await getLocalDatabase();
      const snapshot = await loadWritingReviewSnapshot(db, entryId);
      if (!snapshot) {
        setLoadError('This entry no longer exists.');
        return;
      }
      setEntry(snapshot.entry);
      entryContentRef.current = snapshot.entry.content;
      setReviewSentences(
        snapshot.sentenceReviews.map(record => ({
          originalText: record.original_text,
          review: record.review_json,
        })),
      );
      setOverall(snapshot.overallReview?.review_json ?? null);
      setRunError(snapshot.entry.status === 'failed' ? snapshot.entry.error_message : null);
    } catch (err) {
      setLoadError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [entryId]);

  /**
   * Re-read persisted results without the loading spinner. Called when a run
   * finishes so the screen always ends up matching the database, even if a
   * live event was missed while other state updates were in flight.
   */
  const syncPersistedResults = useCallback(async () => {
    try {
      const db = await getLocalDatabase();
      const snapshot = await loadWritingReviewSnapshot(db, entryId);
      if (!snapshot || !mountedRef.current) {
        return;
      }
      setEntry(snapshot.entry);
      entryContentRef.current = snapshot.entry.content;
      setReviewSentences(
        snapshot.sentenceReviews.map(record => ({
          originalText: record.original_text,
          review: record.review_json,
        })),
      );
      setOverall(snapshot.overallReview?.review_json ?? null);
    } catch {
      // Live events already painted the state; a sync failure is non-fatal.
    }
  }, [entryId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional reload trigger
  useEffect(() => {
    if (!serverlessMode) {
      return;
    }
    void loadEntry();
  }, [loadEntry, reloadKey, serverlessMode]);

  /** Start the runner exactly once per entry; failures arrive as events. */
  const startReviewRun = useCallback(async () => {
    if (starting || running || isWritingReviewActive(entryId)) {
      return;
    }
    setStarting(true);
    setRunError(null);
    setProviderMissing(false);
    try {
      const config = await loadServerlessConfig();
      if (!config) {
        setProviderMissing(true);
        setRunError(PROVIDER_MISSING_TEXT);
        return;
      }
      if (!beginWritingReview(entryId)) {
        return;
      }
      setConfirmOpen(false);
      setRunning(true);
      setProgress(current => current ?? { completed: 0, total: requestCount });

      const db = await getLocalDatabase();
      const client = createProviderClient(config);
      const handle = runWritingFeedback(
        { entryId },
        { db, complete: request => client.complete(request) },
        event => {
          if (!mountedRef.current) {
            return;
          }
          switch (event.type) {
            case 'progress':
              setProgress({ completed: event.completed, total: event.total });
              break;
            case 'block':
              setReviewSentences(current => {
                const originals = segmentSentences(entryContentRef.current);
                const incoming = event.reviews.map(review => ({
                  originalText:
                    originals.find(sentence => sentence.index === review.index)?.text ?? '',
                  review,
                }));
                return mergeReviews(current, incoming);
              });
              break;
            case 'overall':
              setOverall(event.review);
              break;
            case 'done':
              setRunError(null);
              setEntry(current =>
                current ? { ...current, status: 'reviewed', error_message: null } : current,
              );
              // Persisted state is authoritative: re-read it so the overall
              // review and every stored section show up immediately.
              void syncPersistedResults();
              break;
            case 'failed':
              setRunError(event.message);
              setProviderMissing(false);
              setEntry(current =>
                current ? { ...current, status: 'failed', error_message: event.message } : current,
              );
              break;
          }
        },
      );
      handleRef.current = handle;
      const result = await handle.done;
      if (mountedRef.current && result.status === 'failed') {
        setRunError(result.message ?? 'The review could not be completed.');
      }
    } catch (err) {
      if (mountedRef.current) {
        setRunError(describeError(err));
      }
    } finally {
      endWritingReview(entryId);
      if (mountedRef.current) {
        setRunning(false);
        setStarting(false);
      }
    }
  }, [entryId, requestCount, running, starting, syncPersistedResults]);

  // Resume / start-on-confirmation rule once the entry is loaded. A confirmed
  // entry is `reviewing` (or `failed` after a failed run); a never-confirmed
  // one stays `submitted` and waits for the learner.
  useEffect(() => {
    if (!serverlessMode || loading || entry === null || autoStartedRef.current) {
      return;
    }
    const requested = consumeWritingReviewRequest(entry.id);
    if (requested || entry.status === 'reviewing' || entry.status === 'failed') {
      autoStartedRef.current = true;
      void startReviewRun();
    }
  }, [entry, loading, serverlessMode, startReviewRun]);

  // Abort the in-flight run when leaving; persisted blocks make the job
  // resumable when the learner comes back.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      handleRef.current?.abort();
      endWritingReview(entryId);
    };
  }, [entryId]);

  const handleRetry = useCallback(() => {
    autoStartedRef.current = true;
    void startReviewRun();
  }, [startReviewRun]);

  if (serverMode) {
    return (
      <Screen style={styles.container} testID="writing-entry-screen">
        <ScreenTitleBar
          title="Writing entry"
          onBack={() => navigation.goBack()}
          backTestID="writing-entry-back"
        />
        <View style={styles.centered} testID="writing-entry-mode-notice">
          <SelectableText style={styles.stateText}>{MODE_NOTICE_TEXT}</SelectableText>
        </View>
      </Screen>
    );
  }

  if (modeStatus !== 'ready' || loading) {
    return (
      <Screen style={styles.container} testID="writing-entry-screen">
        <ScreenTitleBar
          title="Writing entry"
          onBack={() => navigation.goBack()}
          backTestID="writing-entry-back"
        />
        <View style={styles.centered} testID="writing-entry-loading">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </Screen>
    );
  }

  if (loadError !== null || entry === null) {
    return (
      <Screen style={styles.container} testID="writing-entry-screen">
        <ScreenTitleBar
          title="Writing entry"
          onBack={() => navigation.goBack()}
          backTestID="writing-entry-back"
        />
        <View style={styles.centered} testID="writing-entry-error">
          <SelectableText role="alert" style={styles.errorText}>
            {loadError ?? 'This entry no longer exists.'}
          </SelectableText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            testID="writing-entry-reload"
            onPress={() => setReloadKey(key => key + 1)}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
            <SelectableText style={styles.actionText}>Try again</SelectableText>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const total = progress?.total ?? requestCount;
  const completed = progress?.completed ?? 0;
  const showProgress = running || entry.status === 'reviewing';
  const canReview = entry.status === 'submitted' && !running && !starting;
  const canRetry = entry.status === 'failed' && !running && !starting;
  const sectionsComplete = progress !== null && progress.completed >= progress.total;
  return (
    <Screen style={styles.container} testID="writing-entry-screen">
      <ScreenTitleBar
        title="Writing entry"
        onBack={() => navigation.goBack()}
        backTestID="writing-entry-back"
      />

      <ScreenScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.card}>
          <SelectableText style={styles.label}>Situation</SelectableText>
          <SelectableText style={styles.promptText} testID="writing-entry-prompt">
            {entry.prompt_text || 'No prompt'}
          </SelectableText>
        </View>

        <View style={styles.metaRow}>
          <View style={[styles.statusChip, { borderColor: colors.primary }]}>
            <SelectableText
              style={[styles.statusText, { color: colors.primary }]}
              testID="writing-entry-status">
              {STATUS_LABELS[entry.status]}
            </SelectableText>
          </View>
          <SelectableText style={styles.metaText} testID="writing-entry-word-count">
            {`${entry.word_count} ${entry.word_count === 1 ? 'word' : 'words'}`}
          </SelectableText>
        </View>

        <View style={styles.card}>
          <SelectableText style={styles.label}>Your writing</SelectableText>
          <ScrollView
            nestedScrollEnabled
            style={styles.bodyScroll}
            testID="writing-entry-content-scroll">
            <SelectableText style={styles.bodyText} testID="writing-entry-content">
              {entry.content}
            </SelectableText>
          </ScrollView>
        </View>

        {showProgress ? (
          <View
            style={styles.card}
            testID="writing-entry-progress"
            accessibilityLiveRegion="polite">
            <View style={styles.progressHeader}>
              <SelectableText style={styles.progressLabel} testID="writing-entry-progress-label">
                {`Reviewing ${Math.min(completed, total)} of ${total} sections`}
              </SelectableText>
              <SelectableText style={styles.progressPercent}>
                {`${total === 0 ? 0 : Math.round((completed / total) * 100)}%`}
              </SelectableText>
            </View>
            <View
              testID="writing-entry-progress-bar"
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: total, now: Math.min(completed, total) }}
              style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${total === 0 ? 0 : Math.round((completed / total) * 100)}%` },
                ]}
              />
            </View>
            {completed === 0 && reviewSentences.length === 0 ? (
              <SelectableText style={styles.guidance} testID="writing-entry-progress-guidance">
                Each section is reviewed in its own request. Results appear here as soon as they
                arrive.
              </SelectableText>
            ) : null}
          </View>
        ) : null}

        {runError !== null ? (
          <View style={styles.card} testID="writing-entry-run-error">
            <SelectableText role="alert" style={styles.errorText}>
              {runError}
            </SelectableText>
            {providerMissing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open AI provider settings"
                testID="writing-entry-open-settings"
                onPress={() => navigation.navigate('AIProviderSettings')}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
                <SelectableText style={styles.actionText}>Open AI settings</SelectableText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {canReview ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Review with AI"
              accessibilityState={{ disabled: starting }}
              testID="writing-entry-review"
              onPress={() => setConfirmOpen(true)}
              disabled={starting}
              style={({ pressed }) => [
                styles.actionButton,
                styles.primaryButton,
                starting && styles.buttonDisabled,
                pressed && styles.pressedFade,
              ]}>
              <SelectableText style={styles.primaryButtonText}>Review with AI</SelectableText>
            </Pressable>
            <SelectableText style={styles.guidance} testID="writing-entry-review-cost">
              {`About ${requestCount} AI request${
                requestCount === 1 ? '' : 's'
              } — you will confirm the estimate before anything starts.`}
            </SelectableText>
          </>
        ) : null}

        {canRetry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry review"
            accessibilityState={{ disabled: starting }}
            testID="writing-entry-retry-review"
            onPress={handleRetry}
            disabled={starting}
            style={({ pressed }) => [
              styles.actionButton,
              styles.secondaryButton,
              starting && styles.buttonDisabled,
              pressed && styles.pressedFade,
            ]}>
            <SelectableText style={styles.secondaryButtonText}>Retry review</SelectableText>
          </Pressable>
        ) : null}

        {overall === null && (showProgress || entry.status === 'failed') ? (
          <View style={styles.card} testID="writing-entry-overall-placeholder">
            <SelectableText style={styles.label}>Overall review</SelectableText>
            <SelectableText style={styles.guidance} testID="writing-entry-overall-placeholder-text">
              {sectionsComplete
                ? 'Every section is reviewed. Writing the overall review…'
                : 'The overall review will appear here once every section has been reviewed.'}
            </SelectableText>
          </View>
        ) : null}

        {overall !== null ? (
          <WritingOverallReview review={overall} testID="writing-entry-overall" />
        ) : null}

        {reviewSentences.length > 0 ? <WritingEntryComparison sentences={reviewSentences} /> : null}

        {reviewSentences.length > 0 ? (
          <View style={styles.reviewList} testID="writing-entry-reviews">
            <SelectableText style={styles.reviewListTitle}>Sentence reviews</SelectableText>
            {reviewSentences.map(sentence => (
              <WritingSentenceReviewCard
                key={sentence.review.index}
                originalText={sentence.originalText}
                review={sentence.review}
                testID={`writing-entry-review-${sentence.review.index}`}
              />
            ))}
          </View>
        ) : null}
      </ScreenScrollView>

      <ConfirmModal
        visible={confirmOpen}
        title="Review with AI?"
        message={`About ${requestCount} AI request${
          requestCount === 1 ? '' : 's'
        }: this entry is split into short sections plus one overall review. Requests use your model failover chain and can be retried if they fail.`}
        busy={starting}
        error={confirmOpen ? (providerMissing ? runError : null) : null}
        confirmLabel="Start review"
        onCancel={() => {
          if (!starting) {
            setConfirmOpen(false);
          }
        }}
        onConfirm={() => {
          // startReviewRun owns its errors, so it never rejects.
          void startReviewRun();
        }}
        testID="writing-entry-review-confirm"
      />
    </Screen>
  );
}
