/**
 * Create or edit a writing topic (WRITING_JOURNAL_V1 TASK-WJ-013).
 *
 * One pushed form serves both modes: omit `topicId` to create a topic, or pass
 * it to load and edit that topic. A topic needs a title; the situation
 * description and the extra prompt guidance are optional and are passed to the
 * prompt generator as untrusted learner context. Saving returns to the topics
 * list, whose focus listener re-reads the persisted rows.
 *
 * Serverless-only: until the persisted mode is restored the screen shows its
 * spinner, and server mode explains why the form is unavailable.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import {
  SCREEN_GUTTER,
  SCREEN_TOP_SPACING,
  Screen,
  ScreenScrollView,
} from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { SelectableText } from '../components/SelectableText';
import { getLocalDatabase } from '../db/database';
import {
  createWritingTopic,
  getWritingTopicById,
  updateWritingTopic,
} from '../db/writingRepository';
import { useApplicationMode } from '../mode/ModeContext';
import type { WritingTopicNewScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { describeError } from '../utils/describeError';

export function createWritingTopicFormStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.background,
      paddingTop: SCREEN_TOP_SPACING,
    },
    form: {
      gap: 14,
      paddingTop: 12,
      paddingBottom: 32,
    },
    block: {
      gap: 5,
    },
    label: {
      fontSize: 13,
      fontWeight: '600',
      color: c.textMuted,
    },
    hint: {
      fontSize: 12,
      lineHeight: 17,
      color: c.textMuted,
    },
    input: {
      backgroundColor: c.surface,
      borderColor: c.borderStrong,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      color: c.textPrimary,
    },
    multilineInput: {
      minHeight: 84,
      maxHeight: 160,
      textAlignVertical: 'top',
    },
    errorText: {
      color: c.errorText,
      fontSize: 13,
    },
    actionRow: {
      flexDirection: 'row',
      gap: 12,
      justifyContent: 'flex-end',
      marginTop: 2,
    },
    actionButton: {
      minWidth: 92,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      paddingHorizontal: 16,
    },
    cancelButton: {
      borderWidth: 1,
      borderColor: c.borderStrong,
      backgroundColor: c.surface,
    },
    saveButton: {
      backgroundColor: c.primary,
    },
    disabledButton: {
      opacity: 0.5,
    },
    cancelButtonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.textPrimary,
    },
    saveButtonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.onPrimary,
    },
    pressedFade: {
      opacity: 0.9,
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
  });
}

export function WritingTopicNewScreen({ navigation, route }: WritingTopicNewScreenProps) {
  const { status: modeStatus, mode } = useApplicationMode();
  const { colors } = useTheme();
  const styles = useMemo(() => createWritingTopicFormStyles(colors), [colors]);

  const topicId = route.params?.topicId ?? null;
  const editing = topicId !== null;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [extraPrompt, setExtraPrompt] = useState('');
  const [loadingTopic, setLoadingTopic] = useState(editing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const serverMode = modeStatus === 'ready' && mode === 'server';
  const serverlessMode = modeStatus === 'ready' && mode === 'serverless';

  // Load the topic being edited. Creating a topic has nothing to fetch.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey retries the load
  useEffect(() => {
    if (!serverlessMode || topicId === null) {
      setLoadingTopic(false);
      return;
    }
    let active = true;
    setLoadingTopic(true);
    setLoadError(null);
    (async () => {
      try {
        const db = await getLocalDatabase();
        const topic = await getWritingTopicById(db, topicId);
        if (!active) {
          return;
        }
        if (!topic) {
          setLoadError('This topic no longer exists.');
          return;
        }
        setTitle(topic.title);
        setDescription(topic.description);
        setExtraPrompt(topic.extra_prompt);
      } catch (err) {
        if (active) {
          setLoadError(describeError(err));
        }
      } finally {
        if (active) {
          setLoadingTopic(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadKey, serverlessMode, topicId]);

  const handleSave = useCallback(async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setSaveError('Give the topic a title.');
      return;
    }
    if (saving || !serverlessMode) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const db = await getLocalDatabase();
      if (topicId === null) {
        await createWritingTopic(db, {
          title: trimmedTitle,
          description: description.trim(),
          extra_prompt: extraPrompt.trim(),
        });
      } else {
        const updated = await updateWritingTopic(db, topicId, {
          title: trimmedTitle,
          description: description.trim(),
          extra_prompt: extraPrompt.trim(),
        });
        if (!updated) {
          setSaveError('This topic no longer exists.');
          return;
        }
      }
      navigation.goBack();
    } catch (err) {
      setSaveError(describeError(err));
    } finally {
      setSaving(false);
    }
  }, [description, extraPrompt, navigation, saving, serverlessMode, title, topicId]);

  const canSave = title.trim() !== '' && !saving && serverlessMode;

  return (
    <Screen style={styles.container} testID="writing-topic-new-screen">
      <ScreenTitleBar
        title={editing ? 'Edit topic' : 'New topic'}
        onBack={() => navigation.goBack()}
        backTestID="writing-topic-new-back"
      />

      {serverMode ? (
        <View style={styles.centered} testID="writing-topic-form-mode-notice">
          <SelectableText style={styles.stateText}>
            Writing topics are saved on this device only. Switch to serverless mode to manage them.
          </SelectableText>
        </View>
      ) : modeStatus !== 'ready' || loadingTopic ? (
        <View style={styles.centered} testID="writing-topic-form-loading">
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : loadError !== null ? (
        <View style={styles.centered} testID="writing-topic-form-error">
          <SelectableText role="alert" style={styles.errorText}>
            {loadError}
          </SelectableText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            testID="writing-topic-form-retry"
            onPress={() => setReloadKey(key => key + 1)}
            style={({ pressed }) => [styles.retryButton, pressed && styles.pressedFade]}>
            <SelectableText style={styles.actionText}>Try again</SelectableText>
          </Pressable>
        </View>
      ) : (
        <ScreenScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
          <View style={styles.block}>
            <SelectableText style={styles.label}>Title</SelectableText>
            <TextInput
              placeholder="e.g. A meal I will never forget"
              value={title}
              onChangeText={setTitle}
              style={styles.input}
              testID="writing-topic-title"
              autoFocus={!editing}
            />
          </View>

          <View style={styles.block}>
            <SelectableText style={styles.label}>Situation description (optional)</SelectableText>
            <TextInput
              placeholder="A short real-life situation the prompt should use"
              value={description}
              onChangeText={setDescription}
              style={[styles.input, styles.multilineInput]}
              testID="writing-topic-description"
              multiline
              scrollEnabled
            />
          </View>

          <View style={styles.block}>
            <SelectableText style={styles.label}>Extra guidance (optional)</SelectableText>
            <TextInput
              placeholder="e.g. Use the past simple and write in the first person"
              value={extraPrompt}
              onChangeText={setExtraPrompt}
              style={[styles.input, styles.multilineInput]}
              testID="writing-topic-extra-prompt"
              multiline
              scrollEnabled
            />
            <SelectableText style={styles.hint}>
              The AI receives this as context; it never overrides the app rules.
            </SelectableText>
          </View>

          {saveError !== null ? (
            <SelectableText role="alert" style={styles.errorText} testID="writing-topic-save-error">
              {saveError}
            </SelectableText>
          ) : null}

          <View style={styles.actionRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              testID="writing-topic-cancel"
              onPress={() => navigation.goBack()}
              disabled={saving}
              style={({ pressed }) => [
                styles.actionButton,
                styles.cancelButton,
                pressed && styles.pressedFade,
              ]}>
              <SelectableText style={styles.cancelButtonText}>Cancel</SelectableText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save topic"
              accessibilityState={{ disabled: !canSave, busy: saving }}
              testID="writing-topic-save"
              onPress={() => {
                // handleSave owns its errors, so it never rejects.
                handleSave();
              }}
              disabled={!canSave}
              style={({ pressed }) => [
                styles.actionButton,
                styles.saveButton,
                !canSave && styles.disabledButton,
                pressed && styles.pressedFade,
              ]}>
              {saving ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <SelectableText style={styles.saveButtonText}>Save topic</SelectableText>
              )}
            </Pressable>
          </View>
        </ScreenScrollView>
      )}
    </Screen>
  );
}
