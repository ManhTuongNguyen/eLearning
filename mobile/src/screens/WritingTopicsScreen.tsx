/**
 * Learner writing topics (WRITING_JOURNAL_V1 TASK-WJ-013).
 *
 * Lists the learner's own writing topics newest first. A topic stores the
 * title the journal shows in its picker plus an optional situation description
 * and extra prompt guidance. Adding and editing share the pushed
 * `WritingTopicNew` form; deleting asks for confirmation first and keeps every
 * journal entry (the schema clears only `entry.topic_id`).
 *
 * The feature is serverless-only: until the persisted mode is restored the
 * screen shows its spinner, and server mode replaces the list with an explicit
 * notice instead of touching the local database.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ConfirmModal } from '../components/ConfirmModal';
import type { ContextMenuAnchor, ContextMenuItem } from '../components/ContextMenu';
import { ContextMenu } from '../components/ContextMenu';
import { Icon } from '../components/Icon';
import { SCREEN_GUTTER, SCREEN_TOP_SPACING, Screen, ScreenList } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import { getLocalDatabase } from '../db/database';
import type { WritingTopicRecord } from '../db/types';
import { deleteWritingTopic, listWritingTopics } from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingTopicsScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';

const MODE_NOTICE_TEXT =
  'Writing topics are saved on this device only. Switch to server mode to use ' +
  'your server account — your local topics are never sent there.';

export function createWritingTopicsStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    newTopicButton: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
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
    listContent: {
      gap: 10,
      paddingBottom: 32,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: 14,
      paddingLeft: 12,
      paddingRight: 4,
      paddingVertical: 10,
    },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 44,
    },
    rowIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accentSoft,
    },
    rowText: {
      flex: 1,
      gap: 3,
    },
    rowTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: c.textPrimary,
    },
    rowDescription: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textSecondary,
    },
    rowMeta: {
      fontSize: 12,
      color: c.textMuted,
    },
    rowMenuButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressedFade: {
      opacity: 0.9,
    },
  });
}

interface TopicRowProps {
  topic: WritingTopicRecord;
  styles: ReturnType<typeof createWritingTopicsStyles>;
  colors: ThemeColors;
  onEdit: (topic: WritingTopicRecord) => void;
  onMenu: (topic: WritingTopicRecord, anchor: ContextMenuAnchor) => void;
}

function TopicRow({ topic, styles, colors, onEdit, onMenu }: TopicRowProps) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit writing topic ${topic.title}`}
        testID={`writing-topic-${topic.id}`}
        onPress={() => onEdit(topic)}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressedFade]}>
        <View style={styles.rowIcon}>
          <Icon name="journal" size={20} color={colors.accent} />
        </View>
        <View style={styles.rowText}>
          <SelectableText numberOfLines={1} style={styles.rowTitle}>
            {topic.title}
          </SelectableText>
          {topic.description ? (
            <SelectableText numberOfLines={2} style={styles.rowDescription}>
              {topic.description}
            </SelectableText>
          ) : null}
          {topic.extra_prompt ? (
            <SelectableText numberOfLines={1} style={styles.rowMeta}>
              Extra guidance included
            </SelectableText>
          ) : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Topic actions for ${topic.title}`}
        testID={`writing-topic-menu-${topic.id}`}
        onPress={event =>
          onMenu(topic, {
            x: event.nativeEvent.pageX,
            y: event.nativeEvent.pageY - 25,
          })
        }
        style={({ pressed }) => [styles.rowMenuButton, pressed && styles.pressedFade]}>
        <Icon name="more" size={18} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

export function WritingTopicsScreen({ navigation }: WritingTopicsScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingTopicsStyles(colors), [colors]);

  const [topics, setTopics] = useState<WritingTopicRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [menuTarget, setMenuTarget] = useState<{
    topic: WritingTopicRecord;
    anchor: ContextMenuAnchor;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WritingTopicRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';

  const loadTopics = useCallback(async () => {
    if (!serverlessMode) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const db = await getLocalDatabase();
      setTopics(await listWritingTopics(db));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [serverlessMode]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional reload trigger
  useEffect(() => {
    loadTopics();
  }, [loadTopics, reloadKey]);

  // Re-list when the screen regains focus so topics created or edited on the
  // pushed form appear immediately.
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

  const handleNewTopic = useCallback(() => {
    navigation.navigate('WritingTopicNew');
  }, [navigation]);

  const handleEditTopic = useCallback(
    (topic: WritingTopicRecord) => {
      navigation.navigate('WritingTopicNew', { topicId: topic.id });
    },
    [navigation],
  );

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
      await deleteWritingTopic(db, target.id);
      setTopics(current => current.filter(topic => topic.id !== target.id));
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(describeError(err));
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, deleting]);

  const menuItems: readonly ContextMenuItem[] = useMemo(() => {
    const target = menuTarget?.topic ?? null;
    if (target === null) {
      return [];
    }
    return [
      {
        key: 'edit',
        label: 'Edit topic',
        icon: 'edit',
        onPress: () => {
          setMenuTarget(null);
          handleEditTopic(target);
        },
      },
      {
        key: 'delete',
        label: 'Delete topic',
        icon: 'trash',
        danger: true,
        onPress: () => {
          setMenuTarget(null);
          setDeleteError(null);
          setDeleteTarget(target);
        },
      },
    ];
  }, [handleEditTopic, menuTarget]);

  return (
    <Screen style={styles.container} testID="writing-topics-screen">
      <ScreenTitleBar
        title="Writing topics"
        onBack={() => navigation.goBack()}
        backTestID="writing-topics-back"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New writing topic"
            testID="writing-topics-new"
            onPress={handleNewTopic}
            disabled={!serverlessMode}
            style={({ pressed }) => [styles.newTopicButton, pressed && styles.pressedFade]}>
            <Icon name="plus" size={22} color={colors.accent} />
          </Pressable>
        }
      />

      {serverMode ? (
        <View style={styles.centered} testID="writing-topics-mode-notice">
          <SelectableText style={styles.stateText}>{MODE_NOTICE_TEXT}</SelectableText>
        </View>
      ) : modeStatus !== 'ready' || loading ? (
        <View style={styles.centered} testID="writing-topics-loading">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={styles.centered} testID="writing-topics-error">
          <SelectableText role="alert" style={styles.errorText}>
            {error}
          </SelectableText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            testID="writing-topics-retry"
            onPress={() => setReloadKey(key => key + 1)}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
            <SelectableText style={styles.actionText}>Try again</SelectableText>
          </Pressable>
        </View>
      ) : topics.length === 0 ? (
        <View style={styles.centered} testID="writing-topics-empty">
          <SelectableText style={styles.stateText}>
            No topics yet. Tap + above to create one.
          </SelectableText>
        </View>
      ) : (
        <ScreenList
          data={topics}
          keyExtractor={item => String(item.id)}
          renderItem={({ item }) => (
            <TopicRow
              topic={item}
              styles={styles}
              colors={colors}
              onEdit={handleEditTopic}
              onMenu={(topic, anchor) => setMenuTarget({ topic, anchor })}
            />
          )}
          contentContainerStyle={styles.listContent}
          testID="writing-topics-list"
        />
      )}

      <ConfirmModal
        visible={deleteTarget !== null}
        title="Delete topic?"
        message={`"${deleteTarget?.title ?? ''}" will be removed. Its journal entries stay in your history without a topic. This cannot be undone.`}
        busy={deleting}
        error={deleteError}
        onCancel={cancelDelete}
        onConfirm={() => {
          // confirmDelete handles its own errors, so it never rejects.
          confirmDelete();
        }}
        testID="writing-topic-delete"
      />

      <ContextMenu
        visible={menuTarget !== null}
        anchor={menuTarget?.anchor ?? null}
        items={menuItems}
        onCancel={() => setMenuTarget(null)}
        testID="writing-topic-row-menu"
      />
    </Screen>
  );
}
