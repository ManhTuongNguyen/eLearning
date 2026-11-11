/**
 * Homepage hub (TASK-HOME-001): the authenticated landing screen that
 * routes to every main destination instead of burying practice behind
 * Settings. The Conversations section groups the Chat and History rows;
 * each row pushes its route, and Chat's no-session landing restores the most recent
 * conversation (TASK-AUDIT-008) or offers the new-conversation form.
 * The layout follows the Settings row-group pattern so every destination
 * reads as one familiar list.
 *
 * Every row carries a leading icon (TASK-SENT-002) rendered through the icon
 * seam, so the hub is scannable at a glance. The icon sits in a fixed-width
 * column and the text column keeps `flex: 1`, which is what keeps long
 * descriptions wrapping instead of being squeezed on narrow screens.
 *
 * Real-life sentences (TASK-SENT-014) are on-device only: the row exists in
 * serverless mode and carries a due-today badge read from the local review
 * schedule. The Writing journal row follows the same gate and shows a subtle
 * “Write today” status until a non-draft entry exists for the local day.
 * Server mode never shows either row or touches the local database.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { IconName } from '../components/Icon';
import { Icon } from '../components/Icon';
import { SCREEN_TOP_SPACING, Screen, ScreenScrollView } from '../components/ScreenLayout';
import { getLocalDatabase } from '../db/database';
import { countDueSentences } from '../db/sentenceRepository';
import { countDueWords } from '../db/wordRepository';
import { countWritingEntriesForDay } from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { HomeScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { localDayKey } from '../writing/dayKey';

interface HomeRow {
  title: string;
  description: string;
  icon: IconName;
  onPress: () => void;
  testID: string;
  /** Rendered only in these modes; omitted means every mode. */
  modes?: ('server' | 'serverless')[];
  /** Trailing count pill; zero (or omitted) hides it. */
  badgeCount?: number;
  /** Optional contextual status pill, e.g. “Write today”. */
  trailingLabel?: string;
}

interface HomeSection {
  title: string;
  rows: HomeRow[];
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    scrollView: {
      marginTop: 12,
    },
    content: {
      gap: 18,
    },
    heroCard: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 16,
      paddingVertical: 16,
      paddingHorizontal: 16,
      gap: 6,
    },
    title: {
      fontSize: 26,
      fontWeight: '700',
      color: c.textPrimary,
    },
    subtitle: {
      fontSize: 15,
      lineHeight: 21,
      color: c.textMuted,
    },
    section: {
      gap: 10,
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
      color: c.textMuted,
      paddingHorizontal: 2,
    },
    rowGroup: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 60,
      paddingVertical: 14,
      paddingHorizontal: 16,
      gap: 14,
    },
    rowIcon: {
      width: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
      gap: 4,
    },
    rowBadge: {
      minWidth: 26,
      height: 26,
      borderRadius: 13,
      paddingHorizontal: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
    },
    rowBadgeText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.onPrimary,
    },
    rowStatus: {
      minHeight: 28,
      borderRadius: 999,
      paddingHorizontal: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.accentSoft,
      borderColor: c.primary,
      borderWidth: 1,
    },
    rowStatusText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.primary,
    },
    rowPressed: {
      backgroundColor: c.accentSoft,
      opacity: 0.9,
    },
    rowDivider: {
      borderTopWidth: 1,
      borderTopColor: c.border,
    },
    rowTitle: {
      fontSize: 16,
      fontWeight: '600',
      color: c.textPrimary,
    },
    rowDescription: {
      fontSize: 13,
      color: c.textMuted,
      lineHeight: 18,
    },
  });
}

export function HomeScreen({ navigation }: HomeScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Real-life sentences are on-device only; the row appears once the
  // persisted mode has been restored and only in serverless mode
  // (TASK-SENT-014), so server-mode users never see a dead destination.
  const serverlessReady = modeStatus === 'ready' && mode === 'serverless';
  const [dueCount, setDueCount] = useState(0);
  // Word bank due badge (WORD_BANK_V1 TASK-WB-015): same advisory contract.
  const [wordDueCount, setWordDueCount] = useState(0);
  const [writeToday, setWriteToday] = useState(false);

  const loadDueCount = useCallback(async () => {
    if (!serverlessReady) {
      setDueCount(0);
      setWordDueCount(0);
      setWriteToday(false);
      return;
    }
    try {
      const db = await getLocalDatabase();
      const [sentencesDue, wordsDue, writingToday] = await Promise.all([
        countDueSentences(db),
        countDueWords(db),
        countWritingEntriesForDay(db, localDayKey(new Date())),
      ]);
      setDueCount(sentencesDue);
      setWordDueCount(wordsDue);
      setWriteToday(writingToday === 0);
    } catch {
      // The badge is advisory: a local database failure must never take the
      // Home hub down with it.
      setDueCount(0);
      setWordDueCount(0);
      setWriteToday(false);
    }
  }, [serverlessReady]);

  useEffect(() => {
    loadDueCount();
  }, [loadDueCount]);

  // Refresh after practice or topic edits; the badge is computed when Home
  // regains focus rather than polled.
  useEffect(() => {
    const unsubscribe = navigation.addListener?.('focus', () => {
      loadDueCount();
    });
    return () => {
      unsubscribe?.();
    };
  }, [navigation, loadDueCount]);

  const sections: HomeSection[] = useMemo(
    () => [
      {
        title: 'Conversations',
        rows: [
          {
            title: 'Conversations',
            description: 'Chat with the AI tutor about a topic or your questions.',
            icon: 'chat',
            onPress: () => navigation.navigate('Chat'),
            testID: 'home-open-chat',
          },
          {
            title: 'History',
            description: 'Revisit your past conversations.',
            icon: 'history',
            onPress: () => navigation.navigate('History'),
            testID: 'home-open-history',
          },
        ],
      },
      {
        title: 'Practice',
        rows: [
          {
            title: 'Listening practice',
            description: 'Train reflexes for numbers and letters you hear.',
            icon: 'listening',
            onPress: () => navigation.navigate('Practice'),
            testID: 'home-open-listening',
          },
          {
            title: 'Speaking practice',
            description: 'Read aloud with a karaoke-style scrolling text.',
            icon: 'speaking',
            onPress: () => navigation.navigate('SpeakingPractice'),
            testID: 'home-open-speaking',
          },
          {
            title: 'Speaking history',
            description: 'Review your completed speaking practice sessions.',
            icon: 'speakingHistory',
            onPress: () => navigation.navigate('SpeakingHistory'),
            testID: 'home-open-speaking-history',
          },
          {
            title: 'Writing journal',
            description: 'Build a daily writing habit and review your English with AI.',
            icon: 'journal',
            onPress: () => navigation.navigate('WritingJournal'),
            testID: 'home-open-writing',
            modes: ['serverless'],
            trailingLabel: writeToday ? 'Write today' : undefined,
          },
          {
            title: 'Real-life sentences',
            description: 'Collect everyday English and drill it with spaced repetition.',
            icon: 'sentences',
            onPress: () => navigation.navigate('SentenceTopics'),
            testID: 'home-open-sentences',
            modes: ['serverless'],
            badgeCount: dueCount,
          },
          {
            title: 'Word bank',
            description: 'Build topic vocabulary with AI-picked, dictionary-verified words.',
            icon: 'words',
            onPress: () => navigation.navigate('WordTopics'),
            testID: 'home-open-words',
            modes: ['serverless'],
            badgeCount: wordDueCount,
          },
        ],
      },
      {
        title: 'Account and app',
        rows: [
          {
            title: 'Settings',
            description: 'Account, AI provider, level, speech and theme.',
            icon: 'settings',
            onPress: () => navigation.navigate('Settings'),
            testID: 'home-open-settings',
          },
          {
            title: 'App guide',
            description: 'How every feature works and where it uses the AI.',
            icon: 'help',
            onPress: () => navigation.navigate('Guide'),
            testID: 'home-open-guide',
          },
        ],
      },
    ],
    [navigation, dueCount, wordDueCount, writeToday],
  );

  return (
    <Screen style={styles.container} testID="home-screen">
      <ScreenScrollView
        style={styles.scrollView}
        bounces={false}
        showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          <View style={styles.heroCard}>
            <Text style={styles.title}>Home</Text>
            <Text style={styles.subtitle}>What would you like to practice today?</Text>
          </View>
          {sections.map(section => {
            const rows = section.rows.filter(row => {
              if (!row.modes) {
                return true;
              }
              return modeStatus === 'ready' && row.modes.includes(mode);
            });
            if (rows.length === 0) {
              return null;
            }
            return (
              <View key={section.title} style={styles.section}>
                <Text style={styles.sectionTitle}>{section.title}</Text>
                <View style={styles.rowGroup}>
                  {rows.map((row, index) => (
                    <Pressable
                      key={row.testID}
                      accessibilityRole="button"
                      accessibilityLabel={`${row.title} — ${row.description}${
                        row.trailingLabel ? ` — ${row.trailingLabel}` : ''
                      }`}
                      hitSlop={6}
                      onPress={row.onPress}
                      style={({ pressed }) => [
                        styles.row,
                        index > 0 && styles.rowDivider,
                        pressed && styles.rowPressed,
                      ]}
                      testID={row.testID}>
                      <View style={styles.rowIcon}>
                        <Icon name={row.icon} color={colors.accent} />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle}>{row.title}</Text>
                        <Text style={styles.rowDescription}>{row.description}</Text>
                      </View>
                      {row.badgeCount && row.badgeCount > 0 ? (
                        <View
                          accessibilityLabel={`${row.badgeCount} due today`}
                          style={styles.rowBadge}
                          testID={`${row.testID}-badge`}>
                          <Text style={styles.rowBadgeText}>{row.badgeCount}</Text>
                        </View>
                      ) : null}
                      {row.trailingLabel ? (
                        <View
                          accessibilityLabel={row.trailingLabel}
                          accessibilityLiveRegion="polite"
                          style={styles.rowStatus}
                          testID={`${row.testID}-indicator`}>
                          <Text style={styles.rowStatusText}>{row.trailingLabel}</Text>
                        </View>
                      ) : null}
                    </Pressable>
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      </ScreenScrollView>
    </Screen>
  );
}
