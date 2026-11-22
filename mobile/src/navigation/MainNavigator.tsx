/**
 * Main stack of the authenticated application (TASK-043): Home is the
 * homepage hub routing to every destination; Chat, History and Settings
 * remain direct stack entries. NewConversation is the topic-hint/questions
 * form pushed from Chat (TASK-051); Level and Vocabulary are pushed from
 * Settings (TASK-018, TASK-072); AIProviderSettings is the serverless AI
 * configuration editor pushed from Settings (TASK-092); Practice is the
 * listening trainer and SpeakingPractice the karaoke read-aloud screen.
 */
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { AIProviderSettingsScreen } from '../screens/AIProviderSettingsScreen';
import { ChatScreen } from '../screens/ChatScreen';
import { CustomConversationScreen } from '../screens/CustomConversationScreen';
import { GuideDetailScreen } from '../screens/GuideDetailScreen';
import { GuideScreen } from '../screens/GuideScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { LevelScreen } from '../screens/LevelScreen';
import { MockConversationScreen } from '../screens/MockConversationScreen';
import { NewConversationScreen } from '../screens/NewConversationScreen';
import { PracticeScreen } from '../screens/PracticeScreen';
import { SentenceDetailScreen } from '../screens/SentenceDetailScreen';
import { SentenceEditScreen } from '../screens/SentenceEditScreen';
import { SentencePracticeScreen } from '../screens/SentencePracticeScreen';
import { SentenceTopicNewScreen } from '../screens/SentenceTopicNewScreen';
import { SentenceTopicScreen } from '../screens/SentenceTopicScreen';
import { SentenceTopicsScreen } from '../screens/SentenceTopicsScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SpeakingHistoryScreen } from '../screens/SpeakingHistoryScreen';
import { SpeakingPracticeScreen } from '../screens/SpeakingPracticeScreen';
import { TTSSettingsScreen } from '../screens/TTSSettingsScreen';
import { VocabularyScreen } from '../screens/VocabularyScreen';
import { VoiceManagerScreen } from '../screens/VoiceManagerScreen';
import { WordDetailScreen } from '../screens/WordDetailScreen';
import { WordPracticeScreen } from '../screens/WordPracticeScreen';
import { WordTopicScreen } from '../screens/WordTopicScreen';
import { WordTopicsScreen } from '../screens/WordTopicsScreen';
import { WordWidgetSettingsScreen } from '../screens/WordWidgetSettingsScreen';
import { WritingComposeScreen } from '../screens/WritingComposeScreen';
import { WritingEntryScreen } from '../screens/WritingEntryScreen';
import { WritingJournalScreen } from '../screens/WritingJournalScreen';
import { WritingTopicNewScreen } from '../screens/WritingTopicNewScreen';
import { stackScreenOptions } from './stackScreenOptions';
import type { MainStackParamList } from './types';

const Stack = createNativeStackNavigator<MainStackParamList>();

export function MainNavigator() {
  return (
    <Stack.Navigator initialRouteName="Home" screenOptions={stackScreenOptions}>
      <Stack.Screen name="Home" component={HomeScreen} />
      <Stack.Screen name="Chat" component={ChatScreen} />
      <Stack.Screen name="NewConversation" component={NewConversationScreen} />
      <Stack.Screen name="MockConversation" component={MockConversationScreen} />
      <Stack.Screen name="CustomConversation" component={CustomConversationScreen} />
      <Stack.Screen name="History" component={HistoryScreen} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={stackScreenOptions} />
      <Stack.Screen name="Level" component={LevelScreen} />
      <Stack.Screen name="Vocabulary" component={VocabularyScreen} />
      <Stack.Screen name="AIProviderSettings" component={AIProviderSettingsScreen} />
      <Stack.Screen name="TTSSettings" component={TTSSettingsScreen} />
      <Stack.Screen name="VoiceManager" component={VoiceManagerScreen} />
      <Stack.Screen name="Practice" component={PracticeScreen} />
      <Stack.Screen name="SpeakingPractice" component={SpeakingPracticeScreen} />
      <Stack.Screen name="SpeakingHistory" component={SpeakingHistoryScreen} />
      <Stack.Screen name="SentenceTopics" component={SentenceTopicsScreen} />
      <Stack.Screen name="SentenceTopicNew" component={SentenceTopicNewScreen} />
      <Stack.Screen name="SentenceTopic" component={SentenceTopicScreen} />
      <Stack.Screen name="SentenceDetail" component={SentenceDetailScreen} />
      <Stack.Screen name="SentenceEdit" component={SentenceEditScreen} />
      <Stack.Screen name="SentencePractice" component={SentencePracticeScreen} />
      <Stack.Screen name="WordTopics" component={WordTopicsScreen} />
      <Stack.Screen name="WordTopic" component={WordTopicScreen} />
      <Stack.Screen name="WordDetail" component={WordDetailScreen} />
      <Stack.Screen name="WordPractice" component={WordPracticeScreen} />
      <Stack.Screen name="WordWidgetSettings" component={WordWidgetSettingsScreen} />
      <Stack.Screen name="Guide" component={GuideScreen} />
      <Stack.Screen name="GuideDetail" component={GuideDetailScreen} />
      <Stack.Screen name="WritingJournal" component={WritingJournalScreen} />
      <Stack.Screen name="WritingTopicNew" component={WritingTopicNewScreen} />
      <Stack.Screen name="WritingCompose" component={WritingComposeScreen} />
      <Stack.Screen name="WritingEntry" component={WritingEntryScreen} />
    </Stack.Navigator>
  );
}
