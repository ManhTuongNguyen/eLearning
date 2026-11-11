/** Manual, zero-AI conversation builder for create and edit flows. */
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
import { Icon } from '../components/Icon';
import { Screen, ScreenScrollView } from '../components/ScreenLayout';
import { ScreenTitleBar } from '../components/ScreenTitleBar';
import { CUSTOM_MAX_MESSAGES } from '../conversation/mockBrief';
import {
  LocalConversationRepository,
  type NewConversationTurn,
} from '../db/conversationRepository';
import { getLocalDatabase } from '../db/database';
import { getLearningProfile } from '../db/profileStore';
import type { LocalMessageRole } from '../db/types';
import type { CustomConversationScreenProps } from '../navigation/types';
import type { ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';

interface EditableTurn {
  key: number;
  role: LocalMessageRole;
  content: string;
}

function validationMessage(turns: readonly EditableTurn[]): string | null {
  if (turns.length < 2) {
    return 'Add at least 2 messages before saving.';
  }
  if (turns.length > CUSTOM_MAX_MESSAGES) {
    return `A custom conversation can have at most ${CUSTOM_MAX_MESSAGES} messages.`;
  }
  if (turns.some(turn => !turn.content.trim())) {
    return 'Every message needs text before saving.';
  }
  for (let index = 1; index < turns.length; index++) {
    if (turns[index]?.role === turns[index - 1]?.role) {
      return 'Messages must alternate between AI and you.';
    }
  }
  return null;
}

export function CustomConversationScreen({ route, navigation }: CustomConversationScreenProps) {
  const sessionId = route.params?.sessionId;
  const editing = sessionId !== undefined;
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [title, setTitle] = useState('');
  const [situation, setSituation] = useState('');
  const [turns, setTurns] = useState<EditableTurn[]>([]);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextKeyRef = useRef(-1);
  const saveInFlightRef = useRef(false);

  useEffect(() => {
    if (sessionId === undefined) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const db = await getLocalDatabase();
        const repository = new LocalConversationRepository(async () => db);
        const [session, messages] = await Promise.all([
          repository.readSession(sessionId),
          repository.listMessages(sessionId),
        ]);
        if (!session) {
          throw new Error('This conversation no longer exists.');
        }
        if (session.kind !== 'custom') {
          throw new Error('Only custom conversations can be edited here.');
        }
        if (!cancelled) {
          setTitle(session.title);
          setSituation(session.topic);
          setTurns(
            messages.map(message => ({
              key: message.id,
              role: message.role,
              content: message.content,
            })),
          );
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(toErrorMessage(loadError));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const validation = validationMessage(turns);
  const fatalLoadError = error !== null && editing && turns.length === 0;
  const saveDisabled = loading || saving || fatalLoadError || validation !== null;
  const lastRole = turns.at(-1)?.role;
  const atLimit = turns.length >= CUSTOM_MAX_MESSAGES;
  const assistantAddDisabled = saving || atLimit || lastRole === 'assistant';
  const userAddDisabled = saving || atLimit || lastRole === 'user';

  const addTurn = useCallback(
    (role: LocalMessageRole) => {
      if (
        saving ||
        turns.length >= CUSTOM_MAX_MESSAGES ||
        turns.at(-1)?.role === role
      ) {
        return;
      }
      const key = nextKeyRef.current--;
      setTurns(current => [...current, { key, role, content: '' }]);
      setFocusKey(key);
    },
    [saving, turns],
  );

  const updateTurn = useCallback((key: number, content: string) => {
    setTurns(current => current.map(turn => (turn.key === key ? { ...turn, content } : turn)));
  }, []);

  const deleteTurn = useCallback((key: number) => {
    setTurns(current => current.filter(turn => turn.key !== key));
    setFocusKey(current => (current === key ? null : current));
  }, []);

  const handleSave = useCallback(async () => {
    if (saveDisabled || saveInFlightRef.current) {
      return;
    }
    saveInFlightRef.current = true;
    setSaving(true);
    setError(null);
    const persistedTurns: NewConversationTurn[] = turns.map(turn => ({
      role: turn.role,
      content: turn.content.trim(),
    }));
    try {
      const db = await getLocalDatabase();
      const repository = new LocalConversationRepository(async () => db);
      let persistedSessionId: number;
      if (sessionId === undefined) {
        const profile = await getLearningProfile(db);
        const result = await repository.createConversationWithMessages(
          {
            kind: 'custom',
            title: title.trim() || 'Custom conversation',
            topic: situation.trim(),
            topic_hint: '',
            learning_level: profile.level,
            mock_brief_json: null,
          },
          persistedTurns,
        );
        persistedSessionId = result.session.id;
      } else {
        const replaced = await repository.replaceMessages(sessionId, persistedTurns);
        if (replaced === null) {
          throw new Error('This conversation no longer exists.');
        }
        persistedSessionId = sessionId;
      }
      navigation.replace('Chat', { sessionId: persistedSessionId });
    } catch (saveError) {
      setError(toErrorMessage(saveError));
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  }, [navigation, saveDisabled, sessionId, situation, title, turns]);

  const saveAction = (
    <Pressable
      style={({ pressed }) => [
        styles.saveAction,
        saveDisabled && styles.disabled,
        pressed && !saveDisabled && styles.pressed,
      ]}
      disabled={saveDisabled}
      onPress={() => {
        void handleSave();
      }}
      accessibilityRole="button"
      accessibilityLabel="Save custom conversation"
      accessibilityState={{ disabled: saveDisabled, busy: saving }}
      testID="custom-save">
      <Text style={styles.saveActionText}>{saving ? 'Saving…' : 'Save'}</Text>
    </Pressable>
  );

  return (
    <Screen testID="custom-conversation-screen">
      <ScreenTitleBar
        title={editing ? 'Edit conversation' : 'Custom conversation'}
        onBack={() => navigation.goBack()}
        backTestID="custom-conversation-back"
        right={saveAction}
      />

      {loading ? (
        <View style={styles.centered} testID="custom-loading">
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.secondaryText}>Loading conversation…</Text>
        </View>
      ) : fatalLoadError ? (
        <View style={styles.centered} testID="custom-load-error">
          <Text role="alert" style={styles.errorText} testID="custom-error">
            {error}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.backAction, pressed && styles.pressed]}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            testID="custom-error-back">
            <Text style={styles.backActionText}>Go back</Text>
          </Pressable>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'android' ? undefined : 'padding'}>
          <ScreenScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled">
            <View style={styles.field}>
              <Text style={styles.label}>Situation (optional)</Text>
              <Text style={styles.fieldHint}>
                This becomes context if you continue the conversation with AI later.
              </Text>
              <TextInput
                style={[styles.input, styles.situationInput, editing && styles.readOnlyInput]}
                value={situation}
                onChangeText={setSituation}
                editable={!editing && !saving}
                multiline
                textAlignVertical="top"
                placeholder="e.g. Ordering at a café"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Conversation situation, optional"
                testID="custom-situation-input"
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Title (optional)</Text>
              <TextInput
                style={[styles.input, editing && styles.readOnlyInput]}
                value={title}
                onChangeText={setTitle}
                editable={!editing && !saving}
                placeholder="Custom conversation"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Conversation title, optional"
                testID="custom-title-input"
              />
              {editing ? (
                <Text style={styles.fieldHint}>Rename this conversation from History.</Text>
              ) : null}
            </View>

            <View style={styles.messagesSection}>
              <View style={styles.messagesHeading}>
                <Text style={styles.label}>Messages</Text>
                <Text style={styles.countText}>
                  {turns.length}/{CUSTOM_MAX_MESSAGES}
                </Text>
              </View>

              {turns.length === 0 ? (
                <Text style={styles.emptyText} testID="custom-empty">
                  No messages yet. Add the AI's first line on the left.
                </Text>
              ) : (
                turns.map((turn, index) => {
                  const assistant = turn.role === 'assistant';
                  const bubble = (
                    <View
                      style={[
                        styles.bubble,
                        assistant ? styles.assistantBubble : styles.userBubble,
                      ]}
                      testID={`custom-message-bubble-${turn.key}`}>
                      <Text
                        style={[
                          styles.roleLabel,
                          assistant ? styles.assistantText : styles.userText,
                        ]}>
                        {assistant ? 'AI' : 'You'}
                      </Text>
                      <TextInput
                        style={[
                          styles.messageInput,
                          assistant ? styles.assistantText : styles.userText,
                        ]}
                        value={turn.content}
                        onChangeText={content => updateTurn(turn.key, content)}
                        editable={!saving}
                        multiline
                        autoFocus={focusKey === turn.key}
                        textAlignVertical="top"
                        placeholder={assistant ? "Type the AI's message" : 'Type your message'}
                        placeholderTextColor={assistant ? colors.textMuted : colors.onPrimary}
                        accessibilityLabel={`${assistant ? 'AI' : 'Your'} message ${index + 1}`}
                        testID={`custom-message-input-${turn.key}`}
                      />
                    </View>
                  );
                  const deleteButton = (
                    <Pressable
                      style={({ pressed }) => [
                        styles.deleteButton,
                        pressed && styles.pressed,
                      ]}
                      onPress={() => deleteTurn(turn.key)}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${assistant ? 'AI' : 'your'} message ${index + 1}`}
                      testID={`custom-delete-${turn.key}`}>
                      <Icon name="trash" size={18} color={colors.errorText} />
                    </Pressable>
                  );
                  return (
                    <View
                      key={turn.key}
                      style={[
                        styles.messageRow,
                        assistant ? styles.assistantRow : styles.userRow,
                      ]}
                      testID={`custom-message-${turn.key}`}>
                      {assistant ? (
                        <>
                          {bubble}
                          {deleteButton}
                        </>
                      ) : (
                        <>
                          {deleteButton}
                          {bubble}
                        </>
                      )}
                    </View>
                  );
                })
              )}

              <View style={styles.addBar} testID="custom-add-bar">
                <Pressable
                  style={({ pressed }) => [
                    styles.addButton,
                    styles.addAssistant,
                    assistantAddDisabled && styles.disabled,
                    pressed && !assistantAddDisabled && styles.pressed,
                  ]}
                  disabled={assistantAddDisabled}
                  onPress={() => addTurn('assistant')}
                  accessibilityRole="button"
                  accessibilityLabel="Add AI message"
                  accessibilityState={{ disabled: assistantAddDisabled }}
                  testID="custom-add-assistant">
                  <Icon name="plus" size={18} color={colors.textPrimary} />
                  <Text style={styles.addText}>AI message</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.addButton,
                    styles.addUser,
                    userAddDisabled && styles.disabled,
                    pressed && !userAddDisabled && styles.pressed,
                  ]}
                  disabled={userAddDisabled}
                  onPress={() => addTurn('user')}
                  accessibilityRole="button"
                  accessibilityLabel="Add my message"
                  accessibilityState={{ disabled: userAddDisabled }}
                  testID="custom-add-user">
                  <Icon name="plus" size={18} color={colors.textPrimary} />
                  <Text style={styles.addText}>My message</Text>
                </Pressable>
              </View>

              {validation !== null ? (
                <Text style={styles.validationText} testID="custom-validation">
                  {validation}
                </Text>
              ) : null}
              {error !== null ? (
                <Text role="alert" style={styles.errorText} testID="custom-error">
                  {error}
                </Text>
              ) : null}
            </View>
          </ScreenScrollView>
        </KeyboardAvoidingView>
      )}
    </Screen>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    flex: { flex: 1 },
    content: { paddingTop: 12, gap: 18 },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 12,
      padding: 24,
    },
    secondaryText: { fontSize: 14, color: c.textSecondary },
    field: { gap: 6 },
    label: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    fieldHint: { fontSize: 13, lineHeight: 18, color: c.textSecondary },
    input: {
      minHeight: 48,
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: 12,
      backgroundColor: c.surface,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: c.textPrimary,
    },
    situationInput: { minHeight: 76 },
    readOnlyInput: { opacity: 0.75 },
    messagesSection: { gap: 10 },
    messagesHeading: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    countText: { fontSize: 12, color: c.textMuted },
    emptyText: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.borderStrong,
      borderRadius: 12,
      padding: 18,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      color: c.textSecondary,
    },
    messageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    assistantRow: { justifyContent: 'flex-start' },
    userRow: { justifyContent: 'flex-end' },
    bubble: {
      width: '78%',
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 4,
    },
    assistantBubble: {
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    userBubble: { alignSelf: 'flex-end', backgroundColor: c.primary },
    roleLabel: { fontSize: 12, fontWeight: '700' },
    assistantText: { color: c.textPrimary },
    userText: { color: c.onPrimary },
    messageInput: { minHeight: 48, padding: 0, fontSize: 15, lineHeight: 21 },
    deleteButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 22,
    },
    addBar: {
      flexDirection: 'row',
      gap: 10,
      paddingTop: 4,
    },
    addButton: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: 12,
      backgroundColor: c.surface,
      paddingHorizontal: 10,
    },
    addAssistant: { alignItems: 'center' },
    addUser: { alignItems: 'center' },
    addText: { fontSize: 14, fontWeight: '600', color: c.textPrimary },
    validationText: { fontSize: 13, lineHeight: 18, color: c.textSecondary },
    errorText: { fontSize: 14, lineHeight: 20, color: c.errorText, textAlign: 'center' },
    backAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
    backActionText: { fontSize: 15, fontWeight: '600', color: c.accent },
    saveAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
    saveActionText: { fontSize: 15, fontWeight: '700', color: c.accent },
    disabled: { opacity: 0.45 },
    pressed: { opacity: 0.65 },
  });
}
