/**
 * Writing journal history (WRITING_JOURNAL_V1 TASK-WJ-012).
 *
 * The feature's landing screen: the learner's entries newest first, each with
 * the prompt excerpt, date, word count and a lifecycle chip (draft / submitted
 * / reviewing / reviewed / failed) plus the informational CEFR badge once a
 * review exists. A prominent primary action starts today's daily situation, and
 * the header ⋮ menu offers the two other ways to pick a focus: writing from the
 * learner's own situation (the local form, no AI) or letting the AI choose a
 * brand-new situation (one request, never based on past topics).
 *
 * Topics live in the journal as their empty draft entries, so they render in
 * the same list as everything else through the single {@link EntryRow}: the row
 * shows the entry's date, status, prompt and word count; a topic's untouched
 * draft adds the topic's title and situation, and every entry linked to an
 * AI-chosen topic carries an "AI generated" badge next to its date. Tapping a
 * row opens the composer (drafts) or the
 * entry screen. Every row keeps the ⋮ menu: an entry that belongs to a topic
 * edits (learner topics only) or deletes the topic — even after the learner
 * writes and submits — while an entry without a topic (a daily prompt or an
 * older unlinked entry) deletes just that entry. Deleting always asks for
 * confirmation first because it also removes the related feedback.
 *
 * The entry list is paginated with a page size of
 * {@link WRITING_JOURNAL_PAGE_SIZE}; scrolling to the end fetches the next
 * page. Every learner-read text block renders through `SelectableText`
 * (Rule 2c), and reviewed rows use the accent wash so finished work reads
 * differently from drafts at a glance.
 *
 * Serverless-only: until the persisted mode is restored the screen shows its
 * spinner, and server mode replaces the list with an explicit notice instead of
 * touching the local database.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ConfirmModal } from '../components/ConfirmModal';
import type { ContextMenuAnchor, ContextMenuItem } from '../components/ContextMenu';
import { ContextMenu } from '../components/ContextMenu';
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
import type { SqlDriver } from '../db/driver';
import { getLearningProfile } from '../db/profileStore';
import type { WritingEntryRecord, WritingEntryStatus, WritingTopicRecord } from '../db/types';
import {
  createTopicDraftEntry,
  createWritingTopic,
  deleteWritingEntry,
  deleteWritingTopicWithEntries,
  listWritingEntries,
  listWritingTopics,
} from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingJournalScreenProps } from '../navigation/types';
import { createProviderClient } from '../serverless/providerRegistry';
import { loadServerlessConfig } from '../serverless/settings';
import { generateWritingTopic } from '../serverless/writingTopic';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';
import { recordWritingAiCall } from '../writing/feedbackStore';

/** Entries fetched per list page. */
export const WRITING_JOURNAL_PAGE_SIZE = 20;

const MODE_NOTICE_TEXT =
  'The writing journal is saved on this device only. Switch to server mode to ' +
  'use your server account — your local entries are never sent there.';
const TOPIC_PROVIDER_MISSING_TEXT =
  'Set up your AI provider in Settings to let AI choose a writing situation.';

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

/**
 * A topic lives in the journal as its empty draft entry: bound to the topic,
 * created from it, still a draft and not written into yet. Once the learner
 * types, the row becomes a normal draft entry.
 */
function isTopicDraft(entry: WritingEntryRecord): boolean {
  return (
    entry.prompt_source === 'topic' &&
    entry.topic_id !== null &&
    entry.status === 'draft' &&
    entry.content === ''
  );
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
    statusBlock: {
      gap: 8,
      paddingBottom: 12,
    },
    topicTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    topicDescription: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textSecondary,
    },
    aiBadge: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.accentSoft,
      borderRadius: 999,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    aiBadgeText: {
      color: c.textSecondary,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.3,
    },
    // Floats in the first line, to the right of the status chip; the rowTop
    // padding keeps the chip clear of it without reserving space on every line.
    topicMenuButton: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    topicStateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    topicStateText: {
      flex: 1,
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    topicErrorText: {
      flex: 1,
      color: c.errorText,
      fontSize: 13,
      lineHeight: 19,
    },
    topicActionText: {
      color: c.primary,
      fontSize: 14,
      fontWeight: '600',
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
      position: 'relative',
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
    },
    rowMain: {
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
      // Only the first line makes room for the inline ⋮ button.
      paddingRight: 26,
    },
    rowTopLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 1,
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
  /** The topic this entry belongs to, or null when it has none. */
  topic: WritingTopicRecord | null;
  /** True only for a topic's untouched empty draft (shows the topic details). */
  topicDraft: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: (entry: WritingEntryRecord) => void;
  onMenu: (entry: WritingEntryRecord, anchor: ContextMenuAnchor) => void;
}

/**
 * The one row used for every journal entry. A topic's untouched draft renders
 * through the same row, adding the topic's title and situation. Any entry
 * linked to an AI-chosen topic keeps the "AI generated" badge, written or not.
 * Every row keeps the ⋮ menu on the status line, which targets the entry itself
 * when it has no topic.
 */
function EntryRow({ entry, topic, topicDraft, colors, styles, onPress, onMenu }: EntryRowProps) {
  const reviewed = entry.status === 'reviewed';
  const date = formatEntryDate(entry.created_at);
  const color = statusColor(entry.status, colors);

  return (
    <View
      style={[styles.row, reviewed && styles.rowReviewed]}
      testID={`writing-entry-row-${entry.id}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          topicDraft && topic
            ? `Continue writing about ${topic.title}`
            : `Open writing entry from ${date}`
        }
        testID={`writing-entry-${entry.id}`}
        onPress={() => onPress(entry)}
        style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}>
        <View style={styles.rowTop}>
          <View style={styles.rowTopLeft}>
            <SelectableText
              numberOfLines={1}
              style={styles.date}
              testID={`writing-entry-date-${entry.id}`}>
              {date}
            </SelectableText>
            {topic !== null && topic.source === 'ai' ? (
              <View style={styles.aiBadge} testID={`writing-journal-topic-badge-${entry.id}`}>
                <SelectableText style={styles.aiBadgeText}>AI generated</SelectableText>
              </View>
            ) : null}
          </View>
          <View style={[styles.statusChip, { borderColor: color }]}>
            <SelectableText
              style={[styles.statusText, { color }]}
              testID={`writing-entry-status-${entry.id}`}>
              {STATUS_LABELS[entry.status]}
            </SelectableText>
          </View>
        </View>

        {topicDraft && topic ? (
          <>
            <SelectableText
              numberOfLines={2}
              style={styles.topicTitle}
              testID={`writing-entry-prompt-${entry.id}`}>
              {topic.title}
            </SelectableText>
            {topic.description ? (
              <SelectableText
                numberOfLines={2}
                style={styles.topicDescription}
                testID={`writing-entry-topic-description-${entry.id}`}>
                {topic.description}
              </SelectableText>
            ) : null}
          </>
        ) : (
          <SelectableText
            numberOfLines={2}
            style={styles.prompt}
            testID={`writing-entry-prompt-${entry.id}`}>
            {promptExcerpt(entry)}
          </SelectableText>
        )}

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

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          topic ? `Situation actions for ${topic.title}` : `Entry actions from ${date}`
        }
        testID={`writing-journal-entry-menu-${entry.id}`}
        hitSlop={8}
        onPress={event =>
          onMenu(entry, {
            x: event.nativeEvent.pageX,
            y: event.nativeEvent.pageY - 25,
          })
        }
        style={({ pressed }) => [styles.topicMenuButton, pressed && styles.rowPressed]}>
        <Icon name="more" size={16} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

export function WritingJournalScreen({ navigation }: WritingJournalScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [entries, setEntries] = useState<WritingEntryRecord[]>([]);
  const [topics, setTopics] = useState<WritingTopicRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [actionsAnchor, setActionsAnchor] = useState<ContextMenuAnchor | null>(null);
  const [menuTarget, setMenuTarget] = useState<{
    entry: WritingEntryRecord;
    anchor: ContextMenuAnchor;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WritingTopicRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [entryDeleteTarget, setEntryDeleteTarget] = useState<WritingEntryRecord | null>(null);
  const [entryDeleteError, setEntryDeleteError] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState(false);
  const [generatingTopic, setGeneratingTopic] = useState(false);
  const [topicError, setTopicError] = useState<string | null>(null);
  const [topicProviderMissing, setTopicProviderMissing] = useState(false);

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';
  const topicsById = useMemo(() => {
    const map = new Map<number, WritingTopicRecord>();
    for (const topic of topics) {
      map.set(topic.id, topic);
    }
    return map;
  }, [topics]);

  const fetchPage = useCallback(
    async (
      db: SqlDriver,
      offset: number,
    ): Promise<{ page: WritingEntryRecord[]; hasMore: boolean }> => {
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
      const db = await getLocalDatabase();
      const [pageResult, topicRows] = await Promise.all([fetchPage(db, 0), listWritingTopics(db)]);
      setEntries(pageResult.page);
      setHasMore(pageResult.hasMore);
      setTopics(topicRows);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [fetchPage, serverlessMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional reload trigger
  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage, reloadKey]);

  // Re-list when the screen regains focus so entries and topics created while
  // it was backgrounded appear without a manual refresh.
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
      const db = await getLocalDatabase();
      const { page, hasMore: more } = await fetchPage(db, entries.length);
      setEntries(current => appendEntries(current, page));
      setHasMore(more);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoadingMore(false);
    }
  }, [entries.length, fetchPage, hasMore, loading, loadingMore, serverlessMode]);

  const handleEntryPress = useCallback(
    (entry: WritingEntryRecord) => {
      // Drafts (topic drafts and daily drafts) go back to the composer;
      // everything else opens the read-only entry screen.
      if (entry.status === 'draft') {
        navigation.navigate('WritingCompose', { entryId: entry.id });
        return;
      }
      navigation.navigate('WritingEntry', { entryId: entry.id });
    },
    [navigation],
  );

  const handleWriteToday = useCallback(() => {
    navigation.navigate('WritingCompose', {});
  }, [navigation]);

  /**
   * "Let AI choose a situation": one request invents a brand-new prompt-style
   * situation — a single title section, with no separate situation detail —
   * which is saved as an AI topic (with the response audited), given its empty
   * draft entry, and opened in the composer. Past topics are deliberately never
   * sent as context.
   */
  const handleGenerateTopic = useCallback(async () => {
    if (!serverlessMode || generatingTopic) {
      return;
    }
    setGeneratingTopic(true);
    setTopicError(null);
    setTopicProviderMissing(false);
    try {
      const config = await loadServerlessConfig();
      if (!config) {
        setTopicProviderMissing(true);
        setTopicError(TOPIC_PROVIDER_MISSING_TEXT);
        return;
      }
      const db = await getLocalDatabase();
      const profile = await getLearningProfile(db);
      const client = createProviderClient(config);
      const generated = await generateWritingTopic(client, { level: profile.level });

      await recordWritingAiCall(db, {
        entryId: null,
        purpose: 'prompt',
        requestSummary: 'AI-chosen writing topic',
        rawResponse: generated.rawText,
        model: generated.model,
      });

      const topic = await createWritingTopic(db, {
        title: generated.title,
        description: '',
        source: 'ai',
      });
      setTopics(current => [topic, ...current]);
      const draft = await createTopicDraftEntry(db, topic);
      navigation.navigate('WritingCompose', { entryId: draft.id });
    } catch (err) {
      setTopicError(describeError(err));
    } finally {
      setGeneratingTopic(false);
    }
  }, [generatingTopic, navigation, serverlessMode]);

  const handleRowMenu = useCallback((entry: WritingEntryRecord, anchor: ContextMenuAnchor) => {
    setMenuTarget({ entry, anchor });
  }, []);

  const cancelDelete = useCallback(() => {
    if (deleting) {
      return;
    }
    setDeleteTarget(null);
    setDeleteError(null);
  }, [deleting]);

  const confirmDelete = useCallback(async () => {
    if (deleting || deleteTarget === null) {
      return;
    }
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      const db = await getLocalDatabase();
      await deleteWritingTopicWithEntries(db, target.id);
      setDeleteTarget(null);
      // The topic's entries are gone too, so refresh both lists.
      setReloadKey(key => key + 1);
    } catch (err) {
      setDeleteError(describeError(err));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, deleting]);

  const cancelEntryDelete = useCallback(() => {
    if (deletingEntry) {
      return;
    }
    setEntryDeleteTarget(null);
    setEntryDeleteError(null);
  }, [deletingEntry]);

  const confirmEntryDelete = useCallback(async () => {
    if (deletingEntry || entryDeleteTarget === null) {
      return;
    }
    const target = entryDeleteTarget;
    setDeletingEntry(true);
    setEntryDeleteError(null);
    try {
      const db = await getLocalDatabase();
      await deleteWritingEntry(db, target.id);
      setEntryDeleteTarget(null);
      setReloadKey(key => key + 1);
    } catch (err) {
      setEntryDeleteError(describeError(err));
    } finally {
      setDeletingEntry(false);
    }
  }, [entryDeleteTarget, deletingEntry]);

  const headerMenuItems: readonly ContextMenuItem[] = useMemo(
    () => [
      {
        key: 'custom',
        label: 'Write about your own situation',
        icon: 'edit',
        onPress: () => {
          setActionsAnchor(null);
          navigation.navigate('WritingTopicNew');
        },
      },
      {
        key: 'ai',
        label: 'Let AI choose a situation',
        icon: 'generate',
        onPress: () => {
          setActionsAnchor(null);
          // handleGenerateTopic owns its errors, so it never rejects.
          void handleGenerateTopic();
        },
      },
    ],
    [handleGenerateTopic, navigation],
  );

  const rowMenuItems: readonly ContextMenuItem[] = useMemo(() => {
    const target = menuTarget?.entry ?? null;
    if (target === null) {
      return [];
    }
    const topic = target.topic_id !== null ? (topicsById.get(target.topic_id) ?? null) : null;
    const items: ContextMenuItem[] = [];
    if (topic?.source === 'learner') {
      items.push({
        key: 'edit',
        label: 'Edit situation',
        icon: 'edit',
        onPress: () => {
          setMenuTarget(null);
          navigation.navigate('WritingTopicNew', { topicId: topic.id });
        },
      });
    }
    if (topic !== null) {
      items.push({
        key: 'delete',
        label: 'Delete situation',
        icon: 'trash',
        danger: true,
        onPress: () => {
          setMenuTarget(null);
          setDeleteError(null);
          setDeleteTarget(topic);
        },
      });
    } else {
      items.push({
        key: 'delete-entry',
        label: 'Delete entry',
        icon: 'trash',
        danger: true,
        onPress: () => {
          setMenuTarget(null);
          setEntryDeleteError(null);
          setEntryDeleteTarget(target);
        },
      });
    }
    return items;
  }, [menuTarget, navigation, topicsById]);

  const topicStatusBlock =
    generatingTopic || topicError !== null ? (
      <View style={styles.statusBlock}>
        {generatingTopic ? (
          <View style={styles.topicStateRow} testID="writing-journal-generating">
            <ActivityIndicator size="small" color={colors.primary} />
            <SelectableText style={styles.topicStateText}>
              Choosing a situation with AI…
            </SelectableText>
          </View>
        ) : null}
        {topicError !== null ? (
          <View style={styles.topicStateRow} testID="writing-journal-topic-error">
            <SelectableText role="alert" style={styles.topicErrorText}>
              {topicError}
            </SelectableText>
            {topicProviderMissing ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open AI provider settings"
                testID="writing-journal-open-settings"
                onPress={() => navigation.navigate('AIProviderSettings')}
                style={({ pressed }) => pressed && styles.rowPressed}>
                <Text style={styles.topicActionText}>Open AI settings</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    ) : null;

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
            accessibilityLabel="Writing journal actions"
            testID="writing-journal-actions"
            hitSlop={8}
            disabled={!serverlessMode}
            onPress={event =>
              setActionsAnchor({
                x: event.nativeEvent.pageX,
                y: event.nativeEvent.pageY - 25,
              })
            }
            style={({ pressed }) => pressed && styles.rowPressed}>
            <Icon name="more" size={22} color={colors.accent} />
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

          {topicStatusBlock}

          {entries.length === 0 ? (
            error === null ? (
              <View style={styles.centered} testID="writing-journal-empty">
                <SelectableText style={styles.emptyTitle}>No entries yet</SelectableText>
                <SelectableText style={styles.emptyHint}>
                  Tap Write today for today's situation, or open the ⋮ menu to start from your own
                  or an AI-chosen situation.
                </SelectableText>
              </View>
            ) : null
          ) : (
            <ScreenList
              data={entries}
              keyExtractor={item => String(item.id)}
              renderItem={({ item }) => {
                const topic =
                  item.topic_id !== null ? (topicsById.get(item.topic_id) ?? null) : null;
                return (
                  <EntryRow
                    entry={item}
                    topic={topic}
                    topicDraft={topic !== null && isTopicDraft(item)}
                    colors={colors}
                    styles={styles}
                    onPress={handleEntryPress}
                    onMenu={handleRowMenu}
                  />
                );
              }}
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
                ) : undefined
              }
              contentContainerStyle={styles.listContent}
              testID="writing-journal-list"
            />
          )}
        </>
      )}

      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete situation?"
        message={`"${deleteTarget?.title ?? ''}" and every journal entry written from it will be removed, including their feedback. This cannot be undone.`}
        busy={deleting}
        error={deleteError}
        onCancel={cancelDelete}
        onConfirm={() => {
          // confirmDelete handles its own errors, so it never rejects.
          confirmDelete();
        }}
        testID="writing-journal-topic-delete"
      />

      <ConfirmModal
        visible={entryDeleteTarget !== null}
        title="Delete entry?"
        message="This journal entry and its feedback will be removed. This cannot be undone."
        busy={deletingEntry}
        error={entryDeleteError}
        onCancel={cancelEntryDelete}
        onConfirm={() => {
          // confirmEntryDelete handles its own errors, so it never rejects.
          confirmEntryDelete();
        }}
        testID="writing-journal-entry-delete"
      />

      <ContextMenu
        visible={actionsAnchor !== null}
        anchor={actionsAnchor}
        items={headerMenuItems}
        onCancel={() => setActionsAnchor(null)}
        testID="writing-journal-actions-menu"
      />

      <ContextMenu
        visible={menuTarget !== null}
        anchor={menuTarget?.anchor ?? null}
        items={rowMenuItems}
        onCancel={() => setMenuTarget(null)}
        testID="writing-journal-row-menu"
      />
    </Screen>
  );
}
