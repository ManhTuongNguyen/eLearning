/** Serverless form for generating and atomically saving a mock dialogue. */
import Slider from '@react-native-community/slider';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { toErrorMessage } from '../auth/AuthContext';
import {
  MOCK_DEFAULT_LENGTH,
  MOCK_LENGTH_STEP,
  MOCK_MAX_EXTRA_INFO_CHARS,
  MOCK_MAX_MESSAGES,
  MOCK_MAX_SITUATION_CHARS,
  MOCK_MIN_MESSAGES,
  type MockBrief,
  normalizeMockBrief,
  requestsForLength,
  snapMockLength,
} from '../conversation/mockBrief';
import { Screen, ScreenScrollView } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { getLocalDatabase } from '../db/database';
import type { MockConversationScreenProps } from '../navigation/types';
import {
  createServerlessMockSession,
  type MockGenerationStep,
} from '../serverless/mockConversation';
import { createProviderClient } from '../serverless/providerRegistry';
import { loadServerlessConfig } from '../serverless/settings';
import type { LLMClientConfig } from '../serverless/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

type ConfigStatus = 'loading' | 'ready' | 'missing' | 'error';

export function MockConversationScreen({ navigation }: MockConversationScreenProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [situation, setSituation] = useState('');
  const [additionalInformation, setAdditionalInformation] = useState('');
  const [length, setLength] = useState(MOCK_DEFAULT_LENGTH);
  const [configStatus, setConfigStatus] = useState<ConfigStatus>('loading');
  const [configError, setConfigError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<MockGenerationStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const configRef = useRef<LLMClientConfig | null>(null);
  const activeRef = useRef(true);
  const generationInFlightRef = useRef(false);

  // A blurred/unmounted form must never navigate or persist after a late AI
  // result. Focus restores the guard when returning from provider settings.
  useEffect(() => {
    activeRef.current = true;
    const unsubscribeFocus = navigation.addListener('focus', () => {
      activeRef.current = true;
    });
    const unsubscribeBlur = navigation.addListener('blur', () => {
      activeRef.current = false;
    });
    return () => {
      activeRef.current = false;
      unsubscribeFocus();
      unsubscribeBlur();
    };
  }, [navigation]);

  // Refresh on focus so configuring a provider and returning enables the
  // existing form without losing any input.
  useEffect(() => {
    let disposed = false;
    let run = 0;
    const refreshConfig = async () => {
      const currentRun = ++run;
      setConfigStatus('loading');
      setConfigError(null);
      try {
        const config = await loadServerlessConfig();
        if (disposed || currentRun !== run) {
          return;
        }
        configRef.current = config;
        setConfigStatus(config ? 'ready' : 'missing');
      } catch (loadError) {
        if (!disposed && currentRun === run) {
          configRef.current = null;
          setConfigStatus('error');
          setConfigError(toErrorMessage(loadError));
        }
      }
    };
    void refreshConfig();
    const unsubscribe = navigation.addListener('focus', refreshConfig);
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [navigation]);

  const requestCount = requestsForLength(length);
  const canGenerate =
    situation.trim().length > 0 && configStatus === 'ready' && !generating;

  const handleGenerate = useCallback(async () => {
    if (!canGenerate || generationInFlightRef.current) {
      return;
    }
    const config = configRef.current;
    if (!config) {
      return;
    }

    let brief: MockBrief;
    try {
      brief = normalizeMockBrief({ situation, additionalInformation, length });
    } catch (validationError) {
      setError(toErrorMessage(validationError));
      return;
    }

    generationInFlightRef.current = true;
    setGenerating(true);
    setProgress(null);
    setError(null);
    try {
      const client = createProviderClient(config);
      const db = await getLocalDatabase();
      const { session } = await createServerlessMockSession(
        db,
        request => client.complete(request),
        {
          brief,
          shouldPersist: () => activeRef.current,
          onProgress: step => {
            if (activeRef.current) {
              setProgress(step);
            }
          },
        },
      );
      if (activeRef.current) {
        navigation.replace('Chat', { sessionId: session.id });
      }
    } catch (generationError) {
      if (activeRef.current) {
        setError(toErrorMessage(generationError));
      }
    } finally {
      generationInFlightRef.current = false;
      if (activeRef.current) {
        setGenerating(false);
        setProgress(null);
      }
    }
  }, [additionalInformation, canGenerate, length, navigation, situation]);

  const progressLabel =
    progress === 'outline' ? 'Writing an outline…' : 'Writing the conversation…';

  return (
    <Screen testID="mock-conversation-screen">
      <ScreenTitleBar
        title="New mock conversation"
        onBack={() => navigation.goBack()}
        backTestID="mock-conversation-back"
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'android' ? undefined : 'padding'}>
        <ScreenScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Situation</Text>
              <Text style={styles.counter}>
                {situation.length}/{MOCK_MAX_SITUATION_CHARS}
              </Text>
            </View>
            <Text style={styles.guidance}>Required. Describe who you are and what will happen.</Text>
            <TextInput
              style={[styles.input, styles.situationInput]}
              placeholder="I am a software developer preparing for an interview. Help me get ready for a conversation about AI."
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={MOCK_MAX_SITUATION_CHARS}
              value={situation}
              onChangeText={setSituation}
              editable={!generating}
              textAlignVertical="top"
              accessibilityLabel="Situation, required"
              testID="mock-situation-input"
            />
          </View>

          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Additional information</Text>
              <Text style={styles.counter}>
                {additionalInformation.length}/{MOCK_MAX_EXTRA_INFO_CHARS}
              </Text>
            </View>
            <Text style={styles.guidance}>Optional questions or details, one per line.</Text>
            <TextInput
              style={[styles.input, styles.extraInput]}
              placeholder="Questions you want in the conversation, one per line. e.g. What experience do you have with machine learning?"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={MOCK_MAX_EXTRA_INFO_CHARS}
              value={additionalInformation}
              onChangeText={setAdditionalInformation}
              editable={!generating}
              textAlignVertical="top"
              accessibilityLabel="Additional information, optional"
              testID="mock-extra-input"
            />
          </View>

          <View style={styles.lengthCard}>
            <Text style={styles.label}>Length</Text>
            <View style={styles.lengthHeading}>
              <Text style={styles.lengthValue} testID="mock-length-value">
                About {length} messages
              </Text>
              <Text
                style={[styles.requestHint, requestCount === 2 && styles.requestHintLong]}
                testID="mock-request-hint">
                {requestCount === 1
                  ? '1 AI request'
                  : '2 AI requests · An outline first, then the conversation.'}
              </Text>
            </View>
            <Slider
              value={length}
              minimumValue={MOCK_MIN_MESSAGES}
              maximumValue={MOCK_MAX_MESSAGES}
              step={MOCK_LENGTH_STEP}
              disabled={generating}
              minimumTrackTintColor={colors.primary}
              maximumTrackTintColor={colors.borderStrong}
              thumbTintColor={colors.primary}
              onValueChange={value => {
                setLength(snapMockLength(value));
              }}
              accessibilityLabel={`Approximate conversation length, about ${length} messages across both speakers`}
              accessibilityValue={{
                min: MOCK_MIN_MESSAGES,
                max: MOCK_MAX_MESSAGES,
                now: length,
                text: `About ${length} messages across both speakers`,
              }}
              testID="mock-length-slider"
            />
            <View style={styles.rangeRow}>
              <Text style={styles.rangeText}>{MOCK_MIN_MESSAGES}</Text>
              <Text style={styles.rangeText}>{MOCK_MAX_MESSAGES}</Text>
            </View>
            <Text style={styles.guidance}>
              This approximate total includes both speakers. The dialogue may be naturally shorter or
              longer.
            </Text>
          </View>

          {configStatus === 'missing' ? (
            <View style={styles.notice} testID="mock-provider-notice">
              <Text style={styles.noticeText}>
                Configure an AI provider before generating a mock conversation.
              </Text>
              <Pressable
                style={({ pressed }) => [styles.noticeLink, pressed && styles.pressed]}
                onPress={() => navigation.navigate('AIProviderSettings')}
                accessibilityRole="button"
                accessibilityLabel="Open AI provider settings"
                testID="mock-provider-settings">
                <Text style={styles.noticeLinkText}>Open AI provider settings</Text>
              </Pressable>
            </View>
          ) : null}

          {configStatus === 'error' && configError ? (
            <Text role="alert" style={styles.errorText} testID="mock-config-error">
              {configError}
            </Text>
          ) : null}

          {error !== null ? (
            <View style={styles.errorBanner}>
              <Text role="alert" style={styles.errorText} testID="mock-error">
                {error}
              </Text>
              <Pressable
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
                disabled={generating}
                onPress={() => {
                  void handleGenerate();
                }}
                accessibilityRole="button"
                accessibilityLabel="Try generating the conversation again"
                testID="mock-retry">
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            style={({ pressed }) => [
              styles.generate,
              !canGenerate && styles.disabled,
              pressed && canGenerate && styles.pressed,
            ]}
            disabled={!canGenerate}
            onPress={() => {
              void handleGenerate();
            }}
            accessibilityRole="button"
            accessibilityLabel="Generate mock conversation"
            accessibilityState={{ disabled: !canGenerate, busy: generating }}
            testID="mock-generate">
            {generating ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : null}
            <Text style={styles.generateText}>Generate conversation</Text>
          </Pressable>

          {generating ? (
            <View style={styles.progress} testID="mock-progress" accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.progressText}>{progressLabel}</Text>
            </View>
          ) : null}
        </ScreenScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingTop: 12, gap: 18 },
    field: { gap: 6 },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    label: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    counter: { fontSize: 12, color: c.textMuted },
    guidance: { fontSize: 13, lineHeight: 18, color: c.textSecondary },
    input: {
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: 12,
      backgroundColor: c.surface,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      lineHeight: 21,
      color: c.textPrimary,
    },
    situationInput: { minHeight: 112 },
    extraInput: { minHeight: 96 },
    lengthCard: {
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      backgroundColor: c.surface,
      padding: 14,
    },
    lengthHeading: { gap: 4 },
    lengthValue: { fontSize: 20, fontWeight: '700', color: c.textPrimary },
    requestHint: { fontSize: 12, color: c.textMuted },
    requestHintLong: { color: c.textSecondary },
    rangeRow: { flexDirection: 'row', justifyContent: 'space-between' },
    rangeText: { fontSize: 12, color: c.textMuted },
    notice: {
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      backgroundColor: c.surface,
      padding: 14,
    },
    noticeText: { fontSize: 14, lineHeight: 20, color: c.textSecondary },
    noticeLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    noticeLinkText: { fontSize: 14, fontWeight: '600', color: c.accent },
    errorBanner: {
      gap: 8,
      borderWidth: 1,
      borderColor: c.errorText,
      borderRadius: 12,
      backgroundColor: c.surface,
      padding: 12,
    },
    errorText: { fontSize: 13, lineHeight: 18, color: c.errorText },
    retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    retryText: { fontSize: 14, fontWeight: '600', color: c.accent },
    generate: {
      minHeight: 50,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      borderRadius: 12,
      backgroundColor: c.primary,
      paddingHorizontal: 18,
    },
    generateText: { fontSize: 16, fontWeight: '700', color: c.onPrimary },
    disabled: { opacity: 0.5 },
    pressed: { opacity: 0.7 },
    progress: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    progressText: { fontSize: 13, color: c.textSecondary },
  });
}
