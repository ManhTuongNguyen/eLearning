/**
 * Writing journal history (WRITING_JOURNAL_V1 TASK-WJ-012).
 *
 * The feature's landing screen: the learner's entries newest first, each with
 * the prompt excerpt, date, word count and a lifecycle chip (draft / submitted
 * / reviewing / reviewed / failed) plus the informational CEFR badge once a
 * review exists. A prominent primary action starts today's writing, and the
 * header action opens the learner's topics.
 *
 * The list is paginated with a page size of {@link WRITING_JOURNAL_PAGE_SIZE};
 * scrolling to the end fetches the next page. Every learner-read prompt block
 * renders through `SelectableText` (Rule 2c), and reviewed rows use the accent
 * wash so finished work reads differently from drafts at a glance.
 *
 * Serverless-only: until the persisted mode is restored the screen shows its
 * spinner, and server mode replaces the list with an explicit notice instead of
 * touching the local database.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../components/Icon';
import {
  SCREEN_GUTTER,
  SCREEN_TOP_SPACING,
  Screen,
  ScreenContent,
  ScreenList,
} from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import { getLocalDatabase } from '../db/database';
import type { WritingEntryRecord, WritingEntryStatus } from '../db/types';
import { listWritingEntries } from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingJournalScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';

/** Entries fetched per list page. */
export const WRITING_JOURNAL_PAGE_SIZE = 20;

const MODE_NOTICE_TEXT =
  'The writing journal is saved on this device only. Switch to server mode to ' +
  'use your server account — your local entries are never sent there.';

const STATUS_LABELS: Record<WritingEntryStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  reviewing: 'Reviewing',
  reviewed: 'Reviewed',
  failed: 'Failed',
};

function statusColor(status: WritingEntryStatus, colors: ThemeColors): string {
  switch (status) {
    case 'reviewed':
      return colors.success;
    case 'reviewing':
      return colors.warning;
    case 'failed':
      return colors.errorText;
    case 'submitted':
      return colors.primary;
    default:
      return colors.textMuted;
  }
}

/** Short English date label; an unparseable timestamp is shown verbatim. */
function formatEntryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function promptExcerpt(entry: WritingEntryRecord): string {
  const prompt = entry.prompt_text.trim();
  return prompt || 'No prompt';
}

function wordCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'word' : 'words'}`;
}

/** Append a page without duplicating an entry that shifted between pages. */
function appendEntries(
  current: readonly WritingEntryRecord[],
  incoming: readonly WritingEntryRecord[],
): WritingEntryRecord[] {
  const seen = new Set(current.map(entry => entry.id));
  const merged = [...current];
  for (const entry of incoming) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      merged.push(entry);
    }
  }
  return merged;
}

export function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    headerAction: {
      color: c.accent,
      fontSize: 15,
      fontWeight: '600',
      paddingHorizontal: 4,
      paddingVertical: 10,
    },
    actionBar: {
      paddingTop: 4,
      paddingBottom: 12,
    },
    primaryButton: {
      minHeight: 48,
      borderRadius: 14,
      backgroundColor: c.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 18,
    },
    primaryButtonPressed: {
      opacity: 0.88,
    },
    primaryButtonText: {
      color: c.onPrimary,
      fontSize: 16,
      fontWeight: '700',
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingHorizontal: SCREEN_GUTTER,
    },
    emptyTitle: {
      color: c.textPrimary,
      fontSize: 16,
      fontWeight: '600',
      textAlign: 'center',
    },
    emptyHint: {
      color: c.textSecondary,
      fontSize: 14,
      textAlign: 'center',
      paddingHorizontal: 24,
    },
    error: {
      color: c.errorText,
      fontSize: 14,
      textAlign: 'center',
    },
    retryButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    retryText: {
      color: c.primary,
      fontSize: 14,
      fontWeight: '600',
      textAlign: 'center',
    },
    notice: {
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      paddingTop: 16,
    },
    listContent: {
      gap: 10,
      paddingBottom: 32,
    },
    row: {
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      gap: 7,
    },
    rowReviewed: {
      backgroundColor: c.accentSoft,
      borderColor: c.primary,
    },
    rowPressed: {
      opacity: 0.88,
    },
    rowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    date: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    statusChip: {
      borderWidth: 1,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    statusText: {
      fontSize: 11,
      fontWeight: '700',
    },
    prompt: {
      color: c.textPrimary,
      fontSize: 15,
      lineHeight: 21,
    },
    rowMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    metaText: {
      color: c.textMuted,
      fontSize: 12,
    },
    cefrBadge: {
      backgroundColor: c.primary,
      borderRadius: 6,
      paddingHorizontal: 7,
      paddingVertical: 1,
    },
    cefrText: {
      color: c.onPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
    footerLoading: {
      paddingVertical: 16,
    },
  });
}

interface EntryRowProps {
  entry: WritingEntryRecord;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: (entry: WritingEntryRecord) => void;
}

function EntryRow({ entry, colors, styles, onPress }: EntryRowProps) {
  const reviewed = entry.status === 'reviewed';
  const date = formatEntryDate(entry.created_at);
  const color = statusColor(entry.status, colors);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open writing entry from ${date}`}
      testID={`writing-entry-${entry.id}`}
      onPress={() => onPress(entry)}
      style={({ pressed }) => [
        styles.row,
        reviewed && styles.rowReviewed,
        pressed && styles.rowPressed,
      ]}>
      <View style={styles.rowTop}>
        <SelectableText style={styles.date} testID={`writing-entry-date-${entry.id}`}>
          {date}
        </SelectableText>
        <View style={[styles.statusChip, { borderColor: color }]}>
          <SelectableText
            style={[styles.statusText, { color }]}
            testID={`writing-entry-status-${entry.id}`}>
            {STATUS_LABELS[entry.status]}
          </SelectableText>
        </View>
      </View>

      <SelectableText
        numberOfLines={2}
        style={styles.prompt}
        testID={`writing-entry-prompt-${entry.id}`}>
        {promptExcerpt(entry)}
      </SelectableText>

      <View style={styles.rowMeta}>
        <SelectableText style={styles.metaText} testID={`writing-entry-words-${entry.id}`}>
          {wordCountLabel(entry.word_count)}
        </SelectableText>
        {reviewed && entry.cefr_estimate !== null ? (
          <View style={styles.cefrBadge} testID={`writing-entry-cefr-${entry.id}`}>
            <SelectableText style={styles.cefrText}>{entry.cefr_estimate}</SelectableText>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export function WritingJournalScreen({ navigation }: WritingJournalScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [entries, setEntries] = useState<WritingEntryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';

  const loadPage = useCallback(
    async (offset: number): Promise<{ page: WritingEntryRecord[]; hasMore: boolean }> => {
      const db = await getLocalDatabase();
      const rows = await listWritingEntries(db, {
        limit: WRITING_JOURNAL_PAGE_SIZE + 1,
        offset,
      });
      return {
        page: rows.slice(0, WRITING_JOURNAL_PAGE_SIZE),
        hasMore: rows.length > WRITING_JOURNAL_PAGE_SIZE,
      };
    },
    [],
  );

  const loadFirstPage = useCallback(async () => {
    if (!serverlessMode) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { page, hasMore: more } = await loadPage(0);
      setEntries(page);
      setHasMore(more);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [loadPage, serverlessMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional reload trigger
  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage, reloadKey]);

  // Re-list when the screen regains focus so entries created while it was
  // backgrounded appear without a manual refresh.
  useEffect(() => {
    const unsubscribe = navigation.addListener?.('focus', () => {
      if (serverlessMode) {
        setReloadKey(key => key + 1);
      }
    });
    return () => {
      unsubscribe?.();
    };
  }, [navigation, serverlessMode]);

  const loadMore = useCallback(async () => {
    if (!serverlessMode || loading || loadingMore || !hasMore) {
      return;
    }
    setLoadingMore(true);
    setError(null);
    try {
      const { page, hasMore: more } = await loadPage(entries.length);
      setEntries(current => appendEntries(current, page));
      setHasMore(more);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoadingMore(false);
    }
  }, [entries.length, hasMore, loadPage, loading, loadingMore, serverlessMode]);

  const handleEntryPress = useCallback(
    (entry: WritingEntryRecord) => {
      navigation.navigate('WritingEntry', { entryId: entry.id });
    },
    [navigation],
  );

  const handleWriteToday = useCallback(() => {
    navigation.navigate('WritingCompose', {});
  }, [navigation]);

  const waitingForMode = modeStatus !== 'ready';
  const firstLoad = loading && entries.length === 0 && error === null;

  return (
    <Screen style={styles.container} testID="writing-journal-screen">
      <ScreenTitleBar
        title="Writing journal"
        onBack={() => navigation.goBack()}
        backTestID="writing-journal-back"
        titleTestID="writing-journal-title"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Writing topics"
            testID="writing-journal-topics"
            hitSlop={8}
            onPress={() => navigation.navigate('WritingTopics')}
            style={({ pressed }) => pressed && styles.rowPressed}>
            <SelectableText style={styles.headerAction}>Topics</SelectableText>
          </Pressable>
        }
      />

      {serverMode ? (
        <ScreenContent>
          <Text style={styles.notice} testID="writing-journal-mode-notice">
            {MODE_NOTICE_TEXT}
          </Text>
        </ScreenContent>
      ) : waitingForMode || firstLoad ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} testID="writing-journal-loading" />
        </View>
      ) : (
        <>
          <ScreenContent style={styles.actionBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Write today"
              testID="writing-journal-write-today"
              onPress={handleWriteToday}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}>
              <Icon name="journal" size={20} color={colors.onPrimary} />
              <Text style={styles.primaryButtonText}>Write today</Text>
            </Pressable>
          </ScreenContent>

          {error !== null ? (
            <ScreenContent>
              <SelectableText role="alert" style={styles.error} testID="writing-journal-error">
                {error}
              </SelectableText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Try again"
                testID="writing-journal-retry"
                onPress={() => setReloadKey(key => key + 1)}
                style={({ pressed }) => [styles.retryButton, pressed && styles.rowPressed]}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </ScreenContent>
          ) : null}

          {entries.length === 0 ? (
            error === null ? (
              <View style={styles.centered} testID="writing-journal-empty">
                <SelectableText style={styles.emptyTitle}>No entries yet</SelectableText>
                <SelectableText style={styles.emptyHint}>
                  Tap Write today to start your first journal entry.
                </SelectableText>
              </View>
            ) : null
          ) : (
            <ScreenList
              data={entries}
              keyExtractor={item => String(item.id)}
              renderItem={({ item }) => (
                <EntryRow entry={item} colors={colors} styles={styles} onPress={handleEntryPress} />
              )}
              onEndReached={() => {
                loadMore();
              }}
              onEndReachedThreshold={0.4}
              initialNumToRender={WRITING_JOURNAL_PAGE_SIZE}
              ListFooterComponent={
                loadingMore ? (
                  <View style={styles.footerLoading}>
                    <ActivityIndicator
                      color={colors.primary}
                      testID="writing-journal-loading-more"
                    />
                  </View>
                ) : null
              }
              contentContainerStyle={styles.listContent}
              testID="writing-journal-list"
            />
          )}
        </>
      )}
    </Screen>
  );
}
