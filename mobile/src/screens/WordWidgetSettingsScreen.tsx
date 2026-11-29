/**
 * Home-screen word widget settings (WORD_WIDGET_V1 TASK-WW-008, spec §2.12).
 *
 * One surface for everything the widget shows and how often it changes. The
 * preview is rebuilt from the real word bank with the *same* pure snapshot
 * builder the sync pipeline uses, so the scope fallbacks, eligibility rules and
 * content switches cannot drift between this screen and the native widget.
 *
 * Every control applies immediately: save the preference, push a fresh
 * snapshot through the sync pipeline and confirm with a short toast. There is
 * deliberately no Apply button and no second settings store — the widget
 * snapshot stays the single derived view of the word bank.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScrollViewInstance } from 'react-native';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Icon } from '../components/Icon';
import {
  SCREEN_GUTTER,
  SCREEN_TOP_SPACING,
  Screen,
  ScreenScrollView,
} from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { Toast } from '../components/Toast';
import { getLocalDatabase } from '../db/database';
import { getSystemWordTopic, listAllWords, listWordTopics } from '../db/wordRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WordWidgetSettingsScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { DEFAULT_SPEECH_PREFERENCES } from '../tts/types';
import { describeError } from '../utils/describeError';
import { requestPinWordWidget } from '../widget/nativeWidget';
import type {
  WidgetScope,
  WidgetSettings,
  WidgetSnapshot,
  WidgetTopicRef,
  WidgetWord,
} from '../widget/types';
import { WIDGET_ALLOWED_REFRESH_MINUTES } from '../widget/types';
import {
  DEFAULT_WIDGET_SETTINGS,
  loadWidgetSettings,
  saveWidgetSettings,
} from '../widget/widgetSettings';
import { buildWidgetSnapshot } from '../widget/widgetSnapshot';
import { nativeWidgetBridge, syncWordWidget } from '../widget/widgetSync';

/** Same notice as the word-bank screens: local data never leaves the device. */
const MODE_NOTICE_TEXT =
  'The word bank is saved on this device only. Switch to server mode to manage ' +
  'your server account — your local words are never sent there.';

const PIN_FALLBACK_TEXT =
  'Long-press the home screen → Widgets → eLearning, then drag the widget where ' + 'you want it.';

const TOAST_DURATION_MS = 2400;

/** Which of the three sources the scope selector is presenting. */
type ScopeSource = 'collected' | 'topic' | 'all';

interface RefreshOption {
  minutes: number;
  label: string;
  testID: string;
}

/** Exactly the five supported intervals; `0` is Manual only. */
const REFRESH_OPTIONS: readonly RefreshOption[] = [
  { minutes: 15, label: '15 minutes', testID: 'widget-settings-refresh-15' },
  { minutes: 30, label: '30 minutes', testID: 'widget-settings-refresh-30' },
  { minutes: 60, label: '1 hour', testID: 'widget-settings-refresh-60' },
  { minutes: 180, label: '3 hours', testID: 'widget-settings-refresh-180' },
  { minutes: 0, label: 'Manual only', testID: 'widget-settings-refresh-0' },
];

const SCOPE_OPTIONS: ReadonlyArray<{
  source: ScopeSource;
  label: string;
  description: string;
  testID: string;
}> = [
  {
    source: 'collected',
    label: 'Collected words',
    description: 'Every word you capture or save, in one deck.',
    testID: 'widget-settings-scope-collected',
  },
  {
    source: 'topic',
    label: 'Choose a topic',
    description: 'Only words from one of your topics.',
    testID: 'widget-settings-scope-topic',
  },
  {
    source: 'all',
    label: 'All topics',
    description: 'Mix eligible words from every topic.',
    testID: 'widget-settings-scope-all',
  },
];

/** The source represented by a persisted scope. */
function sourceForScope(scope: WidgetScope): ScopeSource {
  return scope.kind;
}

/** Compare two scopes without caring about object identity. */
function sameScope(left: WidgetScope, right: WidgetScope): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === 'topic' && right.kind === 'topic') {
    return left.topicId === right.topicId;
  }
  return true;
}

/** Short, locale-independent clock label for the status footer. */
function formatClock(iso: string | null): string {
  if (!iso) {
    return 'not yet';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'not yet';
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** Pluralize the footer's eligible-word count. */
function wordCountLabel(count: number): string {
  return count === 1 ? '1 eligible word' : `${count} eligible words`;
}

export function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    scroll: {
      gap: 22,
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
      lineHeight: 20,
    },
    errorText: {
      color: c.errorText,
      fontSize: 13,
      textAlign: 'center',
    },
    section: {
      alignSelf: 'stretch',
      gap: 10,
    },
    sectionLabel: {
      fontSize: 13,
      fontWeight: '600',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: c.textMuted,
      alignSelf: 'stretch',
    },
    sectionHeading: {
      fontSize: 16,
      fontWeight: '700',
      color: c.textPrimary,
      alignSelf: 'stretch',
    },
    note: {
      fontSize: 12,
      lineHeight: 17,
      color: c.textMuted,
      alignSelf: 'stretch',
    },
    /* Preview */
    previewCard: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 18,
      padding: 18,
      gap: 8,
      alignSelf: 'stretch',
    },
    previewHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    previewWord: {
      flex: 1,
      fontSize: 30,
      fontWeight: '700',
      color: c.textPrimary,
    },
    previewIpa: {
      fontSize: 14,
      color: c.textMuted,
      fontWeight: '500',
    },
    previewPosRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    previewChip: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      backgroundColor: c.accentSoft,
      paddingHorizontal: 9,
      paddingVertical: 3,
    },
    previewChipText: {
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.3,
      color: c.accent,
    },
    previewDefinition: {
      fontSize: 15,
      lineHeight: 21,
      color: c.textSecondary,
    },
    previewExtraDefinition: {
      fontSize: 14,
      lineHeight: 20,
      color: c.textSecondary,
    },
    previewExample: {
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      color: c.textMuted,
    },
    previewDivider: {
      height: 1,
      backgroundColor: c.border,
      alignSelf: 'stretch',
      marginVertical: 2,
    },
    previewFooterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      flexWrap: 'wrap',
    },
    previewTopic: {
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '600',
      color: c.textMuted,
    },
    previewIconActions: {
      flexDirection: 'row',
      gap: 4,
    },
    previewIconAction: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accentSoft,
    },
    emptyCard: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.borderStrong,
      backgroundColor: c.surface,
      borderRadius: 18,
      padding: 20,
      gap: 8,
      alignItems: 'center',
      alignSelf: 'stretch',
    },
    emptyTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: c.textPrimary,
      textAlign: 'center',
    },
    emptyText: {
      fontSize: 13,
      lineHeight: 19,
      color: c.textMuted,
      textAlign: 'center',
    },
    linkText: {
      fontSize: 14,
      fontWeight: '600',
      color: c.accent,
      textAlign: 'center',
    },
    /* Add to home */
    primaryButton: {
      borderRadius: 12,
      backgroundColor: c.primary,
      paddingVertical: 13,
      paddingHorizontal: 18,
      alignItems: 'center',
      alignSelf: 'stretch',
    },
    primaryButtonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.onPrimary,
    },
    /* Radio / switch rows */
    card: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      overflow: 'hidden',
      alignSelf: 'stretch',
    },
    scopeSection: {
      alignSelf: 'stretch',
      gap: 10,
    },
    scopeSectionFocused: {
      borderWidth: 1,
      borderColor: c.primary,
      borderRadius: 16,
      padding: 10,
      backgroundColor: c.accentSoft,
    },
    radioRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 12,
      paddingVertical: 13,
      paddingHorizontal: 14,
    },
    radioRowPressed: {
      opacity: 0.85,
    },
    radioRowDivider: {
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    radioOuter: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: c.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
    },
    radioOuterSelected: {
      borderColor: c.primary,
    },
    radioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: c.primary,
    },
    radioTexts: {
      flex: 1,
      gap: 2,
    },
    radioTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    radioDescription: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textMuted,
    },
    /* Topic picker */
    picker: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      overflow: 'hidden',
      alignSelf: 'stretch',
    },
    pickerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
    },
    pickerRowDivider: {
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    topicList: {
      maxHeight: 314,
    },
    pickerTexts: {
      flex: 1,
      gap: 2,
    },
    pickerTitle: {
      fontSize: 14,
      fontWeight: '600',
      color: c.textPrimary,
    },
    pickerMeta: {
      fontSize: 12,
      color: c.textMuted,
    },
    badge: {
      borderRadius: 999,
      backgroundColor: c.accentSoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    badgeText: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.3,
      color: c.accent,
      textTransform: 'uppercase',
    },
    check: {
      fontSize: 16,
      fontWeight: '700',
      color: c.primary,
    },
    /* Refresh segments */
    segmentRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      alignSelf: 'stretch',
    },
    segment: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 10,
      paddingVertical: 9,
      paddingHorizontal: 12,
    },
    segmentSelected: {
      borderColor: c.primary,
      backgroundColor: c.accentSoft,
    },
    segmentText: {
      fontSize: 13,
      fontWeight: '600',
      color: c.textPrimary,
    },
    segmentTextSelected: {
      color: c.accent,
    },
    /* Toggle rows */
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      alignSelf: 'stretch',
    },
    toggleRowStandalone: {
      borderWidth: 0,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    toggleRowDivider: {
      borderWidth: 0,
      borderTopWidth: 1,
      borderTopColor: c.border,
      borderRadius: 0,
      backgroundColor: 'transparent',
    },
    toggleTexts: {
      flex: 1,
      gap: 2,
    },
    toggleTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    toggleDescription: {
      fontSize: 13,
      lineHeight: 18,
      color: c.textMuted,
    },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 13,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      alignSelf: 'stretch',
    },
    linkRowPressed: {
      opacity: 0.8,
    },
    chevron: {
      fontSize: 18,
      color: c.textMuted,
    },
    status: {
      fontSize: 12,
      lineHeight: 17,
      color: c.textMuted,
      textAlign: 'center',
      alignSelf: 'stretch',
    },
    /* Misc */
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 24,
    },
    retryButton: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.borderStrong,
      paddingVertical: 10,
      paddingHorizontal: 18,
      alignSelf: 'center',
    },
    retryText: {
      fontSize: 14,
      fontWeight: '600',
      color: c.textPrimary,
    },
  });
}

/** Build a deterministic preview snapshot from the current word bank. */
async function readPreviewSnapshot(settings: WidgetSettings): Promise<WidgetSnapshot> {
  const db = await getLocalDatabase();
  const [topics, systemTopic, words] = await Promise.all([
    listWordTopics(db),
    getSystemWordTopic(db),
    listAllWords(db),
  ]);
  return buildWidgetSnapshot({
    words,
    topics,
    settings,
    systemTopicId: systemTopic?.id ?? null,
    mode: 'serverless',
    speech: DEFAULT_SPEECH_PREFERENCES,
    generatedAt: new Date().toISOString(),
    // Preserve the stored order so the preview always shows the same first
    // eligible word for a given scope instead of a random rotation entry.
    random: () => 0.999999,
  });
}

/** The first renderable word of the preview snapshot, or null. */
function firstPreviewWord(snapshot: WidgetSnapshot | null): WidgetWord | null {
  return snapshot?.available === true ? (snapshot.words[0] ?? null) : null;
}

/** Accessible one-sentence summary of the preview card. */
function previewAccessibilityLabel(word: WidgetWord, settings: WidgetSettings): string {
  const parts = [`Widget preview. ${word.text}`];
  if (word.ipa) {
    parts.push(word.ipa);
  }
  if (settings.showPartOfSpeech && word.partOfSpeech) {
    parts.push(word.partOfSpeech);
  }
  if (settings.showDefinition) {
    parts.push(word.definition, ...word.extraDefinitions);
  }
  if (settings.showExample && word.example) {
    parts.push(`Example: ${word.example}`);
  }
  parts.push(`Topic: ${word.topicTitle}.`);
  return parts.join(' ');
}

export function WordWidgetSettingsScreen({ navigation, route }: WordWidgetSettingsScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [settings, setSettings] = useState<WidgetSettings>(DEFAULT_WIDGET_SETTINGS);
  const settingsRef = useRef<WidgetSettings>(DEFAULT_WIDGET_SETTINGS);
  const [snapshot, setSnapshot] = useState<WidgetSnapshot | null>(null);
  const [source, setSource] = useState<ScopeSource>('collected');
  const [topicFallback, setTopicFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pinHint, setPinHint] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);

  // Every change commits in order, so a quick burst cannot save a stale
  // settings object on top of a newer one.
  const commitChain = useRef<Promise<void>>(Promise.resolve());
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scopeOffset = useRef<number | null>(null);
  const focusScope = route.params?.focus === 'scope';

  const serverMode = modeStatus === 'ready' && mode === 'server';

  // The confirmation toast dismisses itself, like every other settings screen.
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Load persisted preferences and the first deterministic preview. */
  const load = useCallback(async (cancelled?: () => boolean) => {
    setLoading(true);
    setError(null);
    try {
      const stored = await loadWidgetSettings();
      const preview = await readPreviewSnapshot(stored);
      if (cancelled?.()) {
        return;
      }
      settingsRef.current = stored;
      setSettings(stored);
      let nextSource = sourceForScope(stored.scope);
      let fallback = false;
      if (stored.scope.kind === 'topic') {
        const topicId = stored.scope.topicId;
        const topic = preview.topics.find(candidate => candidate.id === topicId);
        if (!topic) {
          nextSource = 'collected';
          fallback = true;
        } else if (topic.isSystem) {
          nextSource = 'collected';
        }
      }
      setSource(nextSource);
      setTopicFallback(fallback);
      setSnapshot(preview);
      setLastSyncedAt(preview.generatedAt);
    } catch (err) {
      if (!cancelled?.()) {
        setError(describeError(err));
      }
    } finally {
      if (!cancelled?.()) {
        setLoading(false);
      }
    }
  }, []);

  // Server mode never reads local data. The mode must be restored first so a
  // server account never even opens the local database for a preview.
  useEffect(() => {
    if (modeStatus !== 'ready') {
      return;
    }
    if (mode === 'server') {
      setLoading(false);
      return;
    }
    let isCancelled = false;
    load(() => isCancelled);
    return () => {
      isCancelled = true;
    };
  }, [load, mode, modeStatus]);

  // A one-tap settings entry from the widget asks for the scope section.
  useEffect(() => {
    if (!focusScope || loading || scopeOffset.current === null) {
      return;
    }
    scrollRef.current?.scrollTo({ y: Math.max(0, scopeOffset.current - 12), animated: false });
  }, [focusScope, loading]);

  /**
   * Save one settings object, push the matching snapshot and refresh the
   * preview. Called exactly once per user change, in commit order.
   */
  const commit = useCallback(async (next: WidgetSettings) => {
    try {
      await saveWidgetSettings(next);
      const db = await getLocalDatabase();
      const synced = await syncWordWidget(db, nativeWidgetBridge, {
        settings: next,
        mode: 'serverless',
      });
      const preview = await readPreviewSnapshot(next);
      setSnapshot(preview);
      setLastSyncedAt(synced.generatedAt);
      setError(null);
      setToast({ message: 'Widget updated.', kind: 'success' });
    } catch (err) {
      setToast({ message: describeError(err), kind: 'error' });
    }
  }, []);

  /** Queue a settings patch: optimistic UI, then save + sync exactly once. */
  const applySettings = useCallback(
    (patch: Partial<WidgetSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      setSettings(next);
      commitChain.current = commitChain.current.then(() => commit(next));
    },
    [commit],
  );

  const selectScope = useCallback(
    (next: WidgetScope, nextSource: ScopeSource) => {
      setSource(nextSource);
      setTopicFallback(false);
      if (!sameScope(settingsRef.current.scope, next)) {
        applySettings({ scope: next });
      }
    },
    [applySettings],
  );

  const handleCollected = useCallback(() => {
    selectScope({ kind: 'collected' }, 'collected');
  }, [selectScope]);

  const handleAllTopics = useCallback(() => {
    selectScope({ kind: 'all' }, 'all');
  }, [selectScope]);

  const handleTopicSource = useCallback(() => {
    const current = settingsRef.current.scope;
    if (current.kind === 'topic') {
      setSource('topic');
      return;
    }
    const topics = snapshot?.topics ?? [];
    const firstTopic = topics.find(topic => !topic.isSystem);
    if (!firstTopic) {
      // No user topic exists yet: reveal the picker (it still offers the
      // Collected words topic and All topics) without saving a dead scope.
      setSource('topic');
      return;
    }
    selectScope({ kind: 'topic', topicId: firstTopic.id }, 'topic');
  }, [selectScope, snapshot]);

  const handlePickTopic = useCallback(
    (topic: WidgetTopicRef) => {
      if (topic.isSystem) {
        selectScope({ kind: 'collected' }, 'collected');
        return;
      }
      selectScope({ kind: 'topic', topicId: topic.id }, 'topic');
    },
    [selectScope],
  );

  const handleRefresh = useCallback(
    (minutes: number) => {
      if (settingsRef.current.refreshMinutes !== minutes) {
        applySettings({ refreshMinutes: minutes });
      }
    },
    [applySettings],
  );

  const handleUnlock = useCallback(
    (enabled: boolean) => {
      if (settingsRef.current.refreshOnUnlock !== enabled) {
        applySettings({ refreshOnUnlock: enabled });
      }
    },
    [applySettings],
  );

  const handleContent = useCallback(
    (key: 'showDefinition' | 'showExample' | 'showPartOfSpeech', enabled: boolean) => {
      if (settingsRef.current[key] !== enabled) {
        applySettings({ [key]: enabled });
      }
    },
    [applySettings],
  );

  const handleAddToHome = useCallback(async () => {
    const pinning = await requestPinWordWidget();
    setPinHint(pinning ? null : PIN_FALLBACK_TEXT);
    setToast({
      message: pinning
        ? 'Choose where to place the widget.'
        : 'Add it from your home screen using the steps below.',
      kind: 'success',
    });
  }, []);

  const titleBar = (
    <ScreenTitleBar
      title="Home screen widget"
      onBack={() => navigation.goBack()}
      backTestID="widget-settings-back"
    />
  );

  if (modeStatus !== 'ready' || (loading && !serverMode)) {
    return (
      <Screen style={styles.container} testID="widget-settings-screen">
        {titleBar}
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" testID="widget-settings-loading" />
        </View>
      </Screen>
    );
  }

  if (serverMode) {
    return (
      <Screen style={styles.container} testID="widget-settings-screen">
        {titleBar}
        <View style={styles.centered}>
          <Text style={styles.stateText} testID="widget-settings-mode-notice">
            {MODE_NOTICE_TEXT}
          </Text>
        </View>
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen style={styles.container} testID="widget-settings-screen">
        {titleBar}
        <View style={styles.centered}>
          <Text style={styles.errorText} testID="widget-settings-error">
            {error}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reload widget settings"
            onPress={() => load()}
            style={({ pressed }) => [styles.retryButton, pressed && styles.linkRowPressed]}
            testID="widget-settings-retry">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const previewWord = firstPreviewWord(snapshot);
  const topics = snapshot?.topics ?? [];
  const eligibleWordCount = snapshot?.eligibleWordCount ?? 0;
  const statusText = `${wordCountLabel(eligibleWordCount)} · Updated ${formatClock(
    lastSyncedAt ?? snapshot?.generatedAt ?? null,
  )}`;

  return (
    <Screen style={styles.container} testID="widget-settings-screen">
      {titleBar}
      <ScreenScrollView ref={scrollRef} contentContainerStyle={styles.scroll}>
        {/* 1. Preview of the large card. */}
        <View style={styles.section} testID="widget-settings-preview">
          <Text style={styles.sectionLabel}>Preview</Text>
          {previewWord ? (
            <View
              accessible
              accessibilityLabel={previewAccessibilityLabel(previewWord, settings)}
              style={styles.previewCard}
              testID="widget-settings-preview-card">
              <View style={styles.previewHeader}>
                <Text numberOfLines={1} style={styles.previewWord}>
                  {previewWord.text}
                </Text>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={styles.previewIconActions}>
                  <View style={styles.previewIconAction}>
                    <Icon
                      name="speaker"
                      size={20}
                      color={colors.textSecondary}
                      testID="widget-settings-preview-speak-icon"
                    />
                  </View>
                  <View style={styles.previewIconAction}>
                    <Icon
                      name="shuffle"
                      size={20}
                      color={colors.textSecondary}
                      testID="widget-settings-preview-shuffle-icon"
                    />
                  </View>
                </View>
              </View>
              {previewWord.ipa || (settings.showPartOfSpeech && previewWord.partOfSpeech) ? (
                <View style={styles.previewPosRow}>
                  {previewWord.ipa ? (
                    <Text style={styles.previewIpa} testID="widget-settings-preview-ipa">
                      {previewWord.ipa}
                    </Text>
                  ) : null}
                  {settings.showPartOfSpeech && previewWord.partOfSpeech ? (
                    <View style={styles.previewChip}>
                      <Text style={styles.previewChipText}>{previewWord.partOfSpeech}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {settings.showDefinition ? (
                <Text style={styles.previewDefinition} testID="widget-settings-preview-definition">
                  {previewWord.definition}
                </Text>
              ) : null}
              {settings.showDefinition
                ? previewWord.extraDefinitions.map((definition, index) => (
                    <Text
                      key={definition}
                      style={styles.previewExtraDefinition}
                      testID={`widget-settings-preview-extra-definition-${index}`}>
                      • {definition}
                    </Text>
                  ))
                : null}
              {settings.showExample && previewWord.example ? (
                <Text style={styles.previewExample} testID="widget-settings-preview-example">
                  “{previewWord.example}”
                </Text>
              ) : null}
              <View style={styles.previewDivider} />
              <View style={styles.previewFooterRow}>
                <Text style={styles.previewTopic} numberOfLines={1}>
                  Topic · {previewWord.topicTitle || 'Collected words'}
                </Text>
                {previewWord.senseCount > 1 ? (
                  <View style={styles.previewChip}>
                    <Text style={styles.previewChipText}>
                      +{previewWord.senseCount - 1} meanings
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          ) : (
            <View style={styles.emptyCard} testID="widget-settings-empty">
              <Text style={styles.emptyTitle}>No words yet</Text>
              <Text style={styles.emptyText}>
                Add words to your word bank and the widget will start showing them here.
              </Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Open word bank"
                onPress={() => navigation.navigate('WordTopics')}
                style={({ pressed }) => [pressed && styles.linkRowPressed]}
                testID="widget-settings-empty-link">
                <Text style={styles.linkText}>Open the word bank</Text>
              </Pressable>
            </View>
          )}
          <Text style={styles.note}>
            This is the large card. Shorter widgets keep the same actions but show fewer fields.
          </Text>
        </View>

        {/* 2. Add to the home screen. */}
        <View style={styles.section} testID="widget-settings-add-section">
          <Text style={styles.sectionLabel}>Add to home screen</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add widget to home screen"
            onPress={handleAddToHome}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.linkRowPressed]}
            testID="widget-settings-add">
            <Text style={styles.primaryButtonText}>Add to home screen</Text>
          </Pressable>
          {pinHint ? (
            <Text style={styles.note} testID="widget-settings-add-fallback">
              {pinHint}
            </Text>
          ) : null}
        </View>

        {/* 3. Words to show. */}
        <View
          style={[styles.scopeSection, focusScope && styles.scopeSectionFocused]}
          onLayout={event => {
            const offset = event.nativeEvent.layout.y;
            scopeOffset.current = offset;
            if (focusScope) {
              scrollRef.current?.scrollTo({ y: Math.max(0, offset - 12), animated: false });
            }
          }}
          testID="widget-settings-scope">
          <Text style={styles.sectionLabel}>Words to show</Text>
          <View style={styles.card}>
            {SCOPE_OPTIONS.map((option, index) => {
              const checked = source === option.source;
              return (
                <Pressable
                  key={option.source}
                  accessibilityRole="radio"
                  accessibilityLabel={`${option.label}. ${option.description}`}
                  accessibilityState={{ checked }}
                  onPress={
                    option.source === 'collected'
                      ? handleCollected
                      : option.source === 'all'
                        ? handleAllTopics
                        : handleTopicSource
                  }
                  style={({ pressed }) => [
                    styles.radioRow,
                    index > 0 && styles.radioRowDivider,
                    pressed && styles.radioRowPressed,
                  ]}
                  testID={option.testID}>
                  <View style={[styles.radioOuter, checked && styles.radioOuterSelected]}>
                    {checked ? <View style={styles.radioInner} /> : null}
                  </View>
                  <View style={styles.radioTexts}>
                    <Text style={styles.radioTitle}>{option.label}</Text>
                    <Text style={styles.radioDescription}>{option.description}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {topicFallback ? (
            <Text style={styles.note} testID="widget-settings-topic-fallback">
              The topic you had chosen was deleted, so the widget uses Collected words again.
            </Text>
          ) : null}
          {source === 'topic' ? (
            <View style={styles.picker} testID="widget-settings-topic-picker">
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel="All topics"
                accessibilityState={{ checked: settings.scope.kind === 'all' }}
                onPress={handleAllTopics}
                style={({ pressed }) => [styles.pickerRow, pressed && styles.radioRowPressed]}
                testID="widget-settings-topic-option-all">
                <View style={styles.pickerTexts}>
                  <Text style={styles.pickerTitle}>All topics</Text>
                  <Text style={styles.pickerMeta}>Mix words from every topic</Text>
                </View>
                {settings.scope.kind === 'all' ? <Text style={styles.check}>✓</Text> : null}
              </Pressable>
              <View style={styles.pickerRowDivider} />
              <ScrollView
                nestedScrollEnabled
                showsVerticalScrollIndicator
                style={styles.topicList}
                testID="widget-settings-topic-list">
                {topics.map(topic => {
                  const checked = topic.isSystem
                    ? settings.scope.kind === 'collected'
                    : settings.scope.kind === 'topic' && settings.scope.topicId === topic.id;
                  return (
                    <Pressable
                      key={topic.id}
                      accessibilityRole="radio"
                      accessibilityLabel={`${topic.title}, ${wordCountLabel(topic.wordCount)}${
                        topic.isSystem ? ', default' : ''
                      }`}
                      accessibilityState={{ checked }}
                      onPress={() => handlePickTopic(topic)}
                      style={({ pressed }) => [
                        styles.pickerRow,
                        styles.pickerRowDivider,
                        pressed && styles.radioRowPressed,
                      ]}
                      testID={`widget-settings-topic-option-${topic.id}`}>
                      <View style={styles.pickerTexts}>
                        <Text style={styles.pickerTitle}>{topic.title}</Text>
                        <Text style={styles.pickerMeta}>{wordCountLabel(topic.wordCount)}</Text>
                      </View>
                      {topic.isSystem ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>Default</Text>
                        </View>
                      ) : null}
                      {checked ? <Text style={styles.check}>✓</Text> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
        </View>

        {/* 4. Change every. */}
        <View style={styles.section} testID="widget-settings-refresh">
          <Text style={styles.sectionLabel}>Change every</Text>
          <View style={styles.segmentRow}>
            {REFRESH_OPTIONS.filter(option =>
              WIDGET_ALLOWED_REFRESH_MINUTES.includes(option.minutes),
            ).map(option => {
              const selected = settings.refreshMinutes === option.minutes;
              return (
                <Pressable
                  key={option.minutes}
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityState={{ checked: selected }}
                  onPress={() => handleRefresh(option.minutes)}
                  style={({ pressed }) => [
                    styles.segment,
                    selected && styles.segmentSelected,
                    pressed && styles.linkRowPressed,
                  ]}
                  testID={option.testID}>
                  <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.note}>
            Android may delay updates to save battery. Unlocking the phone always refreshes the
            widget when the switch below is on.
          </Text>
        </View>

        {/* 5. Change on unlock. */}
        <View style={styles.toggleRow} testID="widget-settings-unlock-row">
          <View style={styles.toggleTexts}>
            <Text style={styles.toggleTitle}>Change on unlock</Text>
            <Text style={styles.toggleDescription}>
              Show a fresh word when you unlock the phone.
            </Text>
          </View>
          <Switch
            accessibilityRole="switch"
            accessibilityLabel="Change word on unlock"
            accessibilityState={{ checked: settings.refreshOnUnlock }}
            value={settings.refreshOnUnlock}
            onValueChange={handleUnlock}
            trackColor={{ false: colors.borderStrong, true: colors.primary }}
            testID="widget-settings-unlock"
          />
        </View>

        {/* 6. Content switches. */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Show on the widget</Text>
          <View style={styles.card}>
            <View style={[styles.toggleRow, styles.toggleRowStandalone]}>
              <View style={styles.toggleTexts}>
                <Text style={styles.toggleTitle}>Part of speech</Text>
                <Text style={styles.toggleDescription}>
                  The word's grammatical label, such as noun or verb.
                </Text>
              </View>
              <Switch
                accessibilityRole="switch"
                accessibilityLabel="Show part of speech"
                accessibilityState={{ checked: settings.showPartOfSpeech }}
                value={settings.showPartOfSpeech}
                onValueChange={enabled => handleContent('showPartOfSpeech', enabled)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                testID="widget-settings-show-pos"
              />
            </View>
            <View style={[styles.toggleRow, styles.toggleRowDivider]}>
              <View style={styles.toggleTexts}>
                <Text style={styles.toggleTitle}>Definition</Text>
                <Text style={styles.toggleDescription}>The first meaning of the word.</Text>
              </View>
              <Switch
                accessibilityRole="switch"
                accessibilityLabel="Show definition"
                accessibilityState={{ checked: settings.showDefinition }}
                value={settings.showDefinition}
                onValueChange={enabled => handleContent('showDefinition', enabled)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                testID="widget-settings-show-definition"
              />
            </View>
            <View style={[styles.toggleRow, styles.toggleRowDivider]}>
              <View style={styles.toggleTexts}>
                <Text style={styles.toggleTitle}>Example</Text>
                <Text style={styles.toggleDescription}>One example sentence, when available.</Text>
              </View>
              <Switch
                accessibilityRole="switch"
                accessibilityLabel="Show example"
                accessibilityState={{ checked: settings.showExample }}
                value={settings.showExample}
                onValueChange={enabled => handleContent('showExample', enabled)}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                testID="widget-settings-show-example"
              />
            </View>
          </View>
          <Text style={styles.note}>
            The word and its pronunciation are always shown. Tap the word or card to open its
            details; no separate Details button is needed.
          </Text>
        </View>

        {/* 7. Voice. */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Voice</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Text to speech settings"
            onPress={() => navigation.navigate('TTSSettings')}
            style={({ pressed }) => [styles.linkRow, pressed && styles.linkRowPressed]}
            testID="widget-settings-voice">
            <View style={styles.toggleTexts}>
              <Text style={styles.toggleTitle}>Text to speech</Text>
              <Text style={styles.toggleDescription}>
                The widget uses your Text to speech settings.
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        </View>

        {/* 9. How much shows. */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>How much shows</Text>
          <Text style={styles.note} testID="widget-settings-size-note">
            The widget adapts to its size. Up to 2 rows, 2-column cards show the word, pronunciation
            and actions; 3- and 4-column cards add one definition, and 4-column cards also the part
            of speech. From 3 rows up, cards show the full card with further definitions and the
            example, except 2×4, which leaves out the example. Only 4-column cards of 5 rows or more
            add the Change topic footer.
          </Text>
        </View>

        {/* 8. Status footer. */}
        <Text style={styles.status} testID="widget-settings-status">
          {statusText}
        </Text>
        <Text style={styles.status} testID="widget-settings-footer-note">
          Changing the topic here updates the home-screen widget immediately.
        </Text>
      </ScreenScrollView>

      <Toast message={toast?.message ?? null} kind={toast?.kind} testID="widget-settings-toast" />
    </Screen>
  );
}
