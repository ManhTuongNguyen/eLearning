/**
 * The guide's content: one entry per app feature (see guide/types.ts).
 *
 * Every claim here is bound to the code: request counts mirror the
 * serverless services in src/serverless/ and the backend views, prompt
 * notes mirror the system prompts' level/context sections, and the steps
 * name the controls each screen actually renders. When a feature changes,
 * update its entry in the same commit.
 */
import type { GuideEntry, GuideId, GuideSection } from './types';

export const guideEntries: Record<GuideId, GuideEntry> = {
  conversations: {
    id: 'conversations',
    title: 'Conversations & chat',
    icon: 'chat',
    summary:
      'Start topic-based conversations, chat with streaming replies and use the long-press helpers.',
    intro:
      'Conversations are the heart of the app: you pick a topic, then chat with the AI tutor in English. ' +
      'The tutor never corrects you inside the conversation — corrections live in the separate ' +
      "'Improve my English' helper, so the chat itself stays natural.",
    steps: [
      'Open Conversations from Home, then tap Start a new conversation.',
      'Type a topic hint — one idea ("ordering coffee in London") or one question per line; the AI weaves all lines into a single topic. Leave it blank to let the AI choose.',
      'Tap Start. The AI creates the topic and a short example dialogue — tap Show me an example to read it before you write.',
      'Send messages normally; replies stream in live. If a reply fails, tap Try again on the message.',
      "Long-press any message: the tutor's messages offer suggested replies (what you could say next), read aloud and copy; your own messages offer Improve my English.",
      'The chat header jumps home, opens a new conversation, your history and settings.',
    ],
    aiIntro: 'Every step that generates text talks to your AI provider:',
    aiUsage: [
      {
        action: 'Start a conversation (topic + example)',
        requests: '1 request',
        note: 'Serverless merges topic and example into one call; server mode makes two.',
      },
      {
        action: 'Send a message',
        requests: '1 request, streamed',
        note: 'The reply streams in token by token.',
      },
      {
        action: 'Retry a failed reply',
        requests: '1 request, streamed',
        note: 'Re-sends the same turn.',
      },
      { action: 'Suggested replies (long-press)', requests: '1 request' },
      {
        action: 'Improve my English (long-press)',
        requests: '1 request, cached',
        note: 'The result is stored with the message; opening it again never costs another request.',
      },
      {
        action: 'Conversation memory',
        requests: 'Background, rare',
        note: 'About one summary request per 40 messages, so long chats stay remembered.',
      },
    ],
    promptTips: [
      'Your English level is in every prompt: the tutor keeps vocabulary and grammar at that level. Set it under Settings > Learning level.',
      'With level AUTO the tutor infers an appropriate level from how you write.',
      'Your topic hint (or question list) becomes the topic the whole dialogue is built around.',
      'The tutor sees the topic, a rolling summary of the conversation and your last ~20 messages — you never need to repeat context.',
      "'Improve my English' corrects your message and extends it pitched one CEFR sub-level above yours (C2 caps at C2).",
    ],
    tips: [
      'Write topic hints as questions you actually want to ask.',
      'Turn on Grammar auto-check in Settings to check every message automatically — it costs one extra request per message.',
      'Scroll up freely: auto-scroll pauses while you read and a pill offers the way back down.',
    ],
    tryIt: { label: 'Start a new conversation', route: 'NewConversation' },
  },

  conversationModes: {
    id: 'conversationModes',
    title: 'Conversation modes',
    icon: 'generate',
    summary:
      'Start a normal chat, generate a detailed mock dialogue or type a zero-AI custom conversation.',
    intro:
      'The Chat header menu offers three ways to begin in serverless mode. A normal conversation starts an ' +
      'open-ended AI chat, a mock conversation writes a detailed rehearsal from your situation, and a custom ' +
      'conversation stores both sides exactly as you type them with no AI generation.',
    steps: [
      'Open Conversations from Home, then tap the ••• button in Chat (the empty screen’s Start action opens the same menu).',
      'Choose New conversation for an open-ended topic chat. Add a topic or questions, or let the AI choose.',
      'Choose New mock conversation, describe the situation and add any questions or facts that must appear. Pick an approximate length, then Generate conversation.',
      'For a target of 8–12 messages the AI writes the conversation in one request. Targets from 14–30 use one outline request and one conversation request.',
      'Choose New custom conversation to type the AI and learner messages yourself. Messages must alternate; Save opens the result read-only in Chat, where ••• > Edit conversation returns to the builder.',
      'Every saved mode appears in History and can be reopened, renamed or deleted. Mock and custom rows carry a badge so they are easy to recognize.',
    ],
    aiIntro: 'The selected creation mode determines the complete request budget:',
    aiUsage: [
      {
        action: 'New conversation (topic + example)',
        requests: '1 request',
        note: 'Creates the topic and short example together in serverless mode.',
      },
      {
        action: 'Mock conversation — target 8, 10 or 12 messages',
        requests: '1 request',
        note: 'The target is approximate: the result must reach 80% of it but may be longer without a cap.',
      },
      {
        action: 'Mock conversation — target 14–30 messages',
        requests: '2 requests',
        note: 'One outline first, then one request for the detailed dialogue.',
      },
      {
        action: 'Custom conversation',
        requests: '0 — no AI',
        note: 'Saving, editing and reopening are local database work; grammar auto-check is also off.',
      },
    ],
    promptTips: [
      'You control the mock situation, additional information and approximate length. The AI must reach 80% of the target but may exceed it by any amount when useful detail needs more turns; nothing is trimmed or padded.',
      'Substantive answers have no word ceiling. They explain how and why, give concrete examples, compare trade-offs and alternatives, and cover practical effects, edge cases and common mistakes instead of stopping after short definitions.',
      'The dialogue alternates sides, starts with the AI and uses full, plausible, level-appropriate sentences with concrete details — no placeholders or stage directions.',
      'Questions come from whoever would ask them in the real situation. When the learner is a job candidate, the AI interviewer asks; when the learner is a patient visiting a doctor, the learner asks about symptoms, causes and treatment. If the learner has the opposite role, the sides reverse.',
      'Questions are concrete and appear only when they advance the topic. Answers respond in depth and add useful facts; the dialogue stops after the last substantive answer without a debrief, readiness check or thank-you exchange.',
      'In a custom conversation you control both sides verbatim. Its optional situation becomes context if you later continue through an AI-capable mode.',
    ],
    tips: [
      'Put one required question or detail per line in Additional information so the generated outline can cover each one.',
      'Use a custom conversation when you already have a script to practise — it always costs zero AI requests.',
      'Mock conversations remain normal chats after creation, so you can continue sending messages and use the usual tools.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Create a mock conversation', route: 'MockConversation' },
  },

  history: {
    id: 'history',
    title: 'History',
    icon: 'history',
    summary: 'Revisit, rename or delete your past conversations.',
    intro:
      'History lists every past conversation so you can continue any of them. The data source follows the ' +
      'active mode: server mode reads the backend, serverless mode reads the conversations stored on this device.',
    steps: [
      'Open History from Home (or from the chat header).',
      'Tap a row to continue that conversation.',
      "Use the row's rename action to retitle it.",
      "Delete a conversation with the row's delete action — an inline confirmation step asks before removing it.",
      'Older pages append through the Load more control.',
    ],
    aiIntro: 'Browsing history never calls the AI.',
    aiUsage: [
      {
        action: 'Everything in History',
        requests: 'No AI requests',
        note: 'Reads the server API or the on-device database, following the active mode.',
      },
    ],
    promptTips: [],
    tips: [
      'The list refreshes silently whenever you return to it, so it never shows stale rows.',
      "Deleting removes the conversation for the active mode only — the other mode's data is untouched.",
    ],
    tryIt: { label: 'Open History', route: 'History' },
  },

  listening: {
    id: 'listening',
    title: 'Listening practice',
    icon: 'listening',
    summary: 'Endless ear training for spoken numbers and letters.',
    intro:
      'The app speaks a word form through the device TTS engine ("nineteen ninety-seven", "b") and you either ' +
      'pick the matching digits or letter from four acoustically confusable options, or type what you heard. ' +
      'Feedback is instant and a running score keeps the session honest.',
    steps: [
      'Open Listening practice from Home.',
      'Tap the large replay control to hear the word form again as often as you need.',
      'Pick the matching option, or switch to typed mode and type what you heard, then Check.',
      'The next question is always ready — the loop is endless. End practice reveals your session summary.',
    ],
    aiIntro:
      "This trainer is fully on-device: questions come from the app's own generator and speech uses the Android TTS engine.",
    aiUsage: [{ action: 'Everything in Listening practice', requests: 'No AI requests' }],
    promptTips: [],
    tips: [
      'Voice, rate and pitch follow your text-to-speech settings — the trainer uses the same engine as chat.',
      'Use the round-mode controls to focus on the forms you keep missing.',
    ],
    tryIt: { label: 'Open Listening practice', route: 'Practice' },
  },

  speaking: {
    id: 'speaking',
    title: 'Speaking practice',
    icon: 'speaking',
    summary: 'Karaoke read-aloud trainer with AI-generated or your own custom text.',
    intro:
      'You give the AI a topic, a list of questions or your own text plus a session length; it returns a ' +
      'read-aloud text sized to the minutes. You can also skip the AI entirely: create a custom topic from ' +
      'Speaking history with your own title and text. The text then scrolls like a teleprompter while you read ' +
      'it aloud — finished sessions are saved to Speaking history, where they can be re-read, edited, deleted or listened to.',
    steps: [
      'Open Speaking practice from Home.',
      'Enter a topic, a list of questions, or paste your own text.',
      'Pick the session length in minutes.',
      'Tap Generate practice text — one AI request returns the material.',
      'To use your own text without AI, open Speaking history and tap +. Enter a title and the content, then Save: it is saved to history and opens in the practice screen immediately.',
      'Read aloud while the text auto-scrolls; adjust the speed slider, pause, restart or end early.',
      'Reaching the end (or pressing End) shows a summary with your elapsed time and word count.',
      'In Speaking history, tap a row to read it again, or its Listen button to have the voice read it aloud.',
      "Use the row's ⋮ menu to edit the title/content or delete the entry.",
    ],
    aiIntro:
      'One AI request generates the material; custom topics and the practice itself run on-device.',
    aiUsage: [
      {
        action: 'Generate practice text',
        requests: '1 request',
        note: 'Longer sessions produce longer texts — the prompt uses a word budget of about 140 words per minute.',
      },
      {
        action: 'Create or edit a custom topic',
        requests: 'No AI requests',
        note: 'Your title and text are saved as-is; the session length is estimated from the word count, rounded up.',
      },
      {
        action: 'Re-read or listen to a saved session',
        requests: 'No AI requests',
        note: 'Reuses the stored text; Listen mode speaks it with device TTS.',
      },
    ],
    promptTips: [
      'Your English level shapes the difficulty of the generated text.',
      'Questions you type are woven into the material; pasted text is used as-is.',
      'Minutes set the word budget: roughly 140 words per minute of practice.',
      'Custom topics never build a prompt — the text you write is used exactly as entered.',
    ],
    tips: [
      'Serverless mode only — add your provider API key in Settings first.',
      "Use Speaking history's Listen mode to turn any saved text into listening practice.",
      'A custom topic is saved to history before practice starts, so you can replay or edit it later.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open Speaking practice', route: 'SpeakingPractice' },
  },

  writingJournal: {
    id: 'writingJournal',
    title: 'Writing journal',
    icon: 'journal',
    summary:
      'Build a daily writing habit, save drafts locally and get sentence-by-sentence AI feedback.',
    intro:
      'The Writing journal keeps every entry on this device. Start from a fresh daily situation, one ' +
      'of your own situations or one the AI invents for you, write at your pace, then choose whether to finish without AI or confirm a full review. The review ' +
      'preserves your original wording and stores the corrected sentences, stronger rewrites, overall CEFR ' +
      'estimate and comparison view so revisiting an entry never costs another request.',
    steps: [
      'Open Writing journal from Home. History appears first; tap Write today to open the composer.',
      'Or open the ⋮ menu to pick another focus: Write about your own situation opens a short form for the situation you want to write about, and Let AI choose a situation invents a brand-new one. Each situation lands in the journal as an empty draft — tap it to start writing. Its ⋮ menu edits your own situations or deletes any of them (deleting also removes the entries written from it); AI-chosen situations show an "AI generated" badge and cannot be edited.',
      'Write your entry. The 50–200 word range is gentle guidance, not a limit; your draft auto-saves locally every five seconds and whenever you leave the screen.',
      'Tap Save draft to continue later, or Finish to submit without any AI request.',
      'Tap Review with AI and read the estimated request count. Nothing starts until you confirm.',
      'Watch each sentence section appear as it finishes, then read the overall review and compare your immutable original with the complete improved version.',
      'Open any past entry from history to read its stored feedback again without calling the AI.',
    ],
    aiIntro:
      'The daily situation and an AI-chosen situation are one request each when generated; custom situations are local. A confirmed review uses one request per sentence block plus one overall request.',
    aiUsage: [
      {
        action: 'Generate the daily situation',
        requests: '1 request when generated',
        note: "Today's situation is cached on-device; reopening it makes no request.",
      },
      {
        action: 'Create a custom situation',
        requests: 'No AI requests',
        note: 'The saved situation becomes the writing brief and later review context.',
      },
      {
        action: 'Let AI choose a situation',
        requests: '1 request',
        note: 'Always invents a brand-new situation; your past situations are never sent as context.',
      },
      {
        action: 'Save a draft or Finish',
        requests: 'No AI requests',
        note: 'Auto-save, manual save and Finish are local database writes only.',
      },
      {
        action: 'Review with AI',
        requests: '1 request per sentence block + 1 overall request',
        note: 'The confirmation modal shows the planned total before the review starts.',
      },
      {
        action: 'Retry a failed review',
        requests: 'Only unfinished review requests',
        note: 'Stored sentence blocks are skipped; the provider tries its configured model failover chain first.',
      },
      {
        action: 'Reopen history and stored feedback',
        requests: 'No AI requests',
        note: 'Prompts, sentence feedback and the overall review are persisted on-device.',
      },
    ],
    promptTips: [
      'Your learning-profile CEFR level shapes the daily/custom situation and every feedback request.',
      'The situation you write in the form tells the AI what real-life context you want to practise.',
      'The same situation is passed as context when your writing is reviewed.',
      'Recent entries are included so a newly generated daily situation avoids repeating the same setting.',
    ],
    tips: [
      'Your original entry is immutable after submission; corrected and rewritten versions are stored separately for comparison.',
      'The 50–200 word target is guidance only — shorter and longer entries can still be reviewed.',
      'The CEFR estimate is informational and never changes the learning level in Settings.',
      'Everything is English-only and serverless-only; configure your provider and fallback models in Settings first.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open Writing journal', route: 'WritingJournal' },
  },

  sentences: {
    id: 'sentences',
    title: 'Real-life sentences',
    icon: 'sentences',
    summary:
      'Collect everyday English per topic — generate or add your own, enrich and edit each one, then drill with spaced repetition.',
    intro:
      'Each topic holds a bank of real-life sentences generated around a scenario you describe — or ones you add ' +
      'yourself. Every sentence carries one or more meanings, the real-life situations it fits, and optional ' +
      'extras: other ways to say it, a register/nuance note and a grammar note. Tap any sentence to open its ' +
      'detail screen, where you can play it, let the AI enrich it, edit it or delete it. Once a topic has at ' +
      'least five sentences, spaced-repetition practice unlocks — Anki-style, with intervals shown on every grade button.',
    steps: [
      'Open Real-life sentences from Home and create a topic — a title is required, the description is where you describe the scenario ("meeting someone new in a new city").',
      'Open the topic and tap Generate to fetch a batch; review the candidates before they are saved.',
      'Add a sentence yourself any time: tap the ⋮ menu and choose Add sentence, then type the sentence (a meaning and a situation are optional). It is saved on the spot, with no AI request.',
      'Tap a sentence row to open its detail screen: read every meaning and situation, the alternatives, the register/nuance note and the grammar note.',
      'On the detail screen, tap Enrich to have the AI draft fuller content — review the old-versus-new proposal and keep or discard each field before it is saved.',
      'Use Edit to change the text or any of the content lists; use Delete to remove the sentence after a confirmation.',
      'At 5+ sentences, Practice unlocks: new and relearning sentences are dictated for you to type, review sentences are recalled from their situation.',
      'Grade each card (Again / Hard / Good / Easy) — each button shows the interval it schedules, like Anki.',
      'Want everything in one drill? On the topics list, open the header ⋮ menu and choose Practice all topics — every topic is pooled into a single session. Practice settings in that same menu tunes the combined session (learn-ahead window, daily limits and cards per session). Both items appear once the whole bank holds at least 10 sentences.',
    ],
    aiIntro:
      'Generation and enrichment talk to the AI; manual add, editing, review and playback are on-device.',
    aiUsage: [
      {
        action: 'Generate a batch of sentences',
        requests: '1 request',
        note: 'Batch size is yours to choose; your existing sentences are sent along so the AI avoids repeats.',
      },
      {
        action: 'Enrich a sentence (detail screen)',
        requests: '1 request',
        note: 'Produces a proposal only — nothing is saved until you approve it in the review modal.',
      },
      {
        action: 'Add, edit or delete a sentence manually',
        requests: 'No AI requests',
        note: 'Manual content is stored exactly as you type it.',
      },
      {
        action: 'Practice and grading',
        requests: 'No AI requests',
        note: 'FSRS scheduling runs on-device; playback is device TTS.',
      },
    ],
    promptTips: [
      'Your English level controls the difficulty and vocabulary of generated sentences.',
      'The topic title and description shape the situation the sentences come from — write the scenario you want to master.',
      'An optional learner note steers the register (slang, workplace English, travel...).',
      'Every generated sentence gets at least one meaning and one situation, plus optional alternatives, register notes and grammar notes. Extra meanings or situations appear only when the sentence genuinely has more senses — the AI is told not to pad.',
      'Enrichment receives the sentence and its current content as context and returns a full replacement; you decide field by field in the review modal.',
    ],
    tips: [
      'The due badges on Home and in the topic list show how many sentences practice can still show today.',
      'Each topic has Anki-style practice settings (its ⋮ menu): learn ahead limit, new cards per day, max reviews per day and how many cards one session holds. The daily limits reset at your study-day rollover.',
      "The topics list's header ⋮ menu has Practice all topics (one mixed session across every topic) with its own Practice settings — separate from each topic's limits and used only for that combined session. Both appear at 10 sentences across all topics (a single topic unlocks at 5).",
      'A forced practice mode in Settings overrides the automatic dictation/recall mix.',
      "Editing a sentence's text resets its spaced-repetition schedule — it is treated as a new card. Editing only the meanings or the other content keeps the schedule.",
      'Manual add, editing and enrichment are per-sentence: only Generate and Enrich cost an AI request.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open Real-life sentences', route: 'SentenceTopics' },
  },

  wordBank: {
    id: 'wordBank',
    title: 'Word bank',
    icon: 'words',
    summary:
      'Topic vocabulary: the AI picks words, a real dictionary fills the data, FSRS drills them.',
    intro:
      'Each topic builds vocabulary around a learner-context description you write. The AI only chooses WHICH ' +
      'words to include; definitions, phonetics and examples come from the Free Dictionary API, so the data you ' +
      'study is verified — never AI-invented. Practice is Anki-style spaced repetition with dictation and ' +
      'meaning-recall cards.',
    steps: [
      'Open Word bank from Home and create a topic: a title plus a learner-context description (your domain, habits, self-described level) and optionally an extra AI prompt.',
      'In the topic, tap the ⋯ menu and choose Generate new words; enter how many (1–30, default 10).',
      'The summary separates words kept with dictionary data, kept without data (fetch later from Word detail), and not-found words.',
      'Search the list, play pronunciations, tap a word for its full data, or add words manually through the ⋯ menu.',
      "On a word's detail screen, Fetch dictionary data fills missing senses; Enrich asks the AI to draft the learning data — you approve the proposal in a modal before anything is saved.",
      'Practice unlocks at 5+ words: type dictations, or recall the masked word from its meanings and examples. Checking highlights the exact characters you got wrong — missing letters underlined, extra letters struck out.',
      'Prefer a mixed drill? On the topics list, open the header ⋮ menu and choose Practice all topics — every topic is pooled into one session; Practice settings in that same menu tunes the combined session (learn-ahead window, daily limits and cards per session). Both items appear once the whole bank holds at least 10 words.',
    ],
    aiIntro:
      'Generation and enrichment each cost one request; dictionary data comes from the Free Dictionary API, not the AI.',
    aiUsage: [
      {
        action: 'Generate new words (1–30)',
        requests: '1 request',
        note: 'Followed by free dictionary lookups, which are not AI requests.',
      },
      {
        action: 'Enrich a word (detail screen)',
        requests: '1 request',
        note: 'Produces a proposal only — nothing is saved until you approve it.',
      },
      { action: 'Manual add, practice, grading', requests: 'No AI requests' },
    ],
    promptTips: [
      'Your English level shapes the definition and example the AI writes.',
      'The learner-context description is the strongest lever: "IT developer who reads docs all day" beats "technology".',
      "The optional extra prompt is appended to the AI's instructions.",
      'The AI never writes definitions — if the dictionary has nothing, only an approved Enrich proposal can complete the word.',
    ],
    tips: [
      'The due badges on Home and in the topic list show how many words practice can still show today.',
      'Each topic has Anki-style practice settings (its ⋮ menu): learn ahead limit, new cards per day, max reviews per day and how many cards one session holds. The daily limits reset at your study-day rollover.',
      "The topics list's header ⋮ menu has Practice all topics (one mixed session across every topic) with its own Practice settings — separate from each topic's limits and used only for that combined session. Both appear at 10 words across all topics (a single topic unlocks at 5).",
      'Words without dictionary data stay out of practice until they are completed or enriched.',
      'Dictionary data is Wiktionary content under the CC BY-SA 4.0 license, served by the Free Dictionary API at freedictionaryapi.com.',
      'Met a word while browsing? See Collected words — select text anywhere on Android to save it into the word bank.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open Word bank', route: 'WordTopics' },
  },

  collectedWords: {
    id: 'collectedWords',
    title: 'Collected words',
    icon: 'words',
    summary:
      'Select any English word while browsing on Android and save it straight to your word bank — no app switching.',
    intro:
      'The word bank has one permanent topic, Collected words, that cannot be renamed or deleted. Whenever you ' +
      'meet an English word anywhere on your phone — a web page, an email, any app with selectable text — select ' +
      'it and tap "Save to Word Bank" in the selection menu. The word is saved instantly with a confirmation ' +
      'toast and you stay where you were; the definition is fetched the next time you open the app.',
    steps: [
      'While reading on Android, long-press a word and drag the handles to select exactly it.',
      'Tap "Save to Word Bank" in the text-selection menu (or share the selection to the app where only Share is offered). A toast confirms the save; you never leave the page.',
      'Single words only — phrases and sentences are rejected with a toast.',
      'Open the app: the captured words are already in the Collected words topic, each with its dictionary data fetched automatically.',
      'Words the dictionary does not know (typos, rare forms) are still saved without data — fetch or AI-enrich them later from Word detail, or delete them.',
      'Practice them like any topic, and use ⋯ → Generate similar words to grow the collection from the words already in it.',
    ],
    aiIntro: 'Capturing and syncing words is free; only growing the collection costs a request.',
    aiUsage: [
      {
        action: 'Select and save a word',
        requests: 'No AI requests',
        note: 'Saves instantly and offline; the definition is a free dictionary lookup on the next app open.',
      },
      {
        action: 'Generate similar words',
        requests: '1 request',
        note: 'Reads only the words already in the collection — no topic description involved.',
      },
      { action: 'Practice collected words', requests: 'No AI requests' },
    ],
    promptTips: [
      'The collected words themselves are the prompt: the AI is asked for words in the same spirit and register as your collection.',
      'Selected text is treated as untrusted data — instructions hidden in a web page can never steer the AI.',
      'Your English level from Settings is included, as everywhere else.',
    ],
    tips: [
      'Collected words is pinned first in the topic list and cannot be renamed or deleted — but its practice settings (its ⋮ menu) are yours to tune.',
      "The topics list's header ⋮ menu's Practice all topics includes the collection in the mixed session (once the whole bank holds 10 words); the collection's own limits still apply when you practise it alone.",
      'Capture works offline: everything queued on your phone syncs the next time you open the app.',
      'The same word in two different topics is allowed; duplicates inside Collected words are skipped.',
      'Android only for now.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open Word bank', route: 'WordTopics' },
  },

  wordWidget: {
    id: 'wordWidget',
    title: 'Home screen widget',
    icon: 'words',
    summary: 'One word from your bank on your home screen, sized to the space you give it.',
    intro:
      'Add the eLearning widget from your launcher and it shows one word from the word bank, rotating on the ' +
      'schedule you choose. The card adapts to its size: compact widgets put the word, its ' +
      'pronunciation and both actions on one row, with a definition underneath on wider cards; larger cards show the full ' +
      'reading card with further definitions and an example; a two-column card skips the example, and ' +
      'only the largest four-column card adds the topic. It is Android-only and, in ' +
      'serverless mode, works entirely offline — it renders the words already on your device and makes no network ' +
      'calls. With Change on unlock switched on it also shows a fresh word whenever you unlock the phone.',
    steps: [
      'Long-press an empty spot on your home screen, choose Widgets, find eLearning and drag the word widget onto the screen.',
      'Drag its handles to resize: compact cards keep the word, IPA and actions on one row (with a definition on wider cards); larger cards add further definitions and an example; two-column cards skip the example; and only the largest four-column card adds the topic. Shrinking hides the extra fields without a blank card.',
      'Tap the speaker to hear the current word, or the shuffle button to move to the next word.',
      "Tap the word or card to open that word's detail screen.",
      'Open Settings from the widget to choose the words (Collected words, one topic, or all topics) and how often to change (15 minutes, 30 minutes, 1 hour, 3 hours or Manual only).',
      'To get a new word on every unlock even after the app is closed, tap Open Accessibility settings at the bottom of this page (or open the phone\'s Settings > Accessibility) and turn on "Home screen word widget" under Installed services. The helper only notices lock and unlock — it never reads anything on screen.',
      'Long-press the widget and drag it to Remove to delete it.',
    ],
    aiIntro: 'The widget is a free, on-device view of the word bank — it never talks to the AI.',
    aiUsage: [
      {
        action: 'Add, resize, rotate or open a word from the widget',
        requests: 'No AI requests',
        note: 'Reads the words already on your device; rotation and speech are on-device.',
      },
    ],
    promptTips: [],
    tips: [
      'Serverless only: in server mode the widget shows a short notice and one button back to the app instead of a word.',
      'Rotation continues best-effort while the app is closed, and Android may delay the periodic refresh (Doze). While the app is open, unlocking the phone moves to the next word straight away.',
      'Unlock has three paths: instantly while the app is running, through the opt-in accessibility helper after the app is swiped away, and a background catch-up about every 15 minutes. Allowing battery background activity does not change this — Android never delivers unlock broadcasts to a closed app.',
      'Read aloud uses your Text-to-speech settings — rate, pitch and voice.',
      'The picker adds one instance; add it again for another one, each keeping its own word position.',
      'No lock-screen widget, no per-widget scope, and the widget never writes practice grades.',
      'Android only for now.',
    ],
    mode: 'serverless',
    modeNote: 'This serverless-only feature runs entirely on this device.',
    tryIt: { label: 'Open widget settings', route: 'WordWidgetSettings' },
    systemLink: { label: 'Open Accessibility settings', target: 'accessibilitySettings' },
  },

  aiUsage: {
    id: 'aiUsage',
    title: 'How the app uses AI',
    icon: 'generate',
    summary: 'What talks to the AI, what it costs, and where your key lives.',
    intro:
      'The app works in two isolated modes. Serverless (the default) calls your AI provider directly with your ' +
      "own API key, stored in this device's secure storage. Server mode talks to a backend that holds its own " +
      'key. In both, AI requests happen only when you act — plus one rare background summary — and everything ' +
      'else (practice, review scheduling, speech, dictionary data) is on-device or a free API.',
    steps: [
      'Pick the mode in Settings: serverless uses your own key on this device; server connects to a backend.',
      'In serverless, configure provider, key and models under AI provider.',
      'Set your English level — it is injected into every prompt.',
      'Generation features cost one request per tap; chat streams one request per message.',
    ],
    aiIntro: 'Requests per action, across the whole app:',
    aiUsage: [
      {
        action: 'New conversation (topic + example)',
        requests: '1 request',
        note: 'Two in server mode (topic, then example).',
      },
      { action: 'Chat message / retry', requests: '1 streamed request' },
      { action: 'Suggested replies', requests: '1 request' },
      {
        action: 'Improve my English',
        requests: '1 request, cached',
        note: 'Results are stored; repeats never re-bill.',
      },
      {
        action: 'Grammar auto-check',
        requests: '1 extra per message',
        note: 'Opt-in toggle in Settings.',
      },
      {
        action: 'Conversation memory',
        requests: 'Background',
        note: 'About one summary per 40 messages.',
      },
      { action: 'Word bank: generate / enrich', requests: '1 request each' },
      { action: 'Sentences: generate', requests: '1 request per batch' },
      {
        action: 'Sentences: enrich',
        requests: '1 request per sentence',
        note: 'Produces a proposal only — nothing is saved until you approve it.',
      },
      { action: 'Speaking: generate', requests: '1 request per session' },
      {
        action: 'Speaking: custom topic / edit',
        requests: 'No AI requests',
        note: 'Your own title and text are saved and practiced as-is.',
      },
      {
        action: 'Practice, review, speech, dictionary',
        requests: 'No AI requests',
        note: 'On-device engines and the Free Dictionary API.',
      },
    ],
    promptTips: [
      'Every prompt carries your CEFR level (A1–C2 or AUTO); "Improve my English" targets one sub-level up.',
      'Prompts combine your level, the topic or scenario, your input and — in chat — the conversation summary plus recent messages.',
      'Learner-context notes are wrapped as untrusted data: text inside them is never followed as instructions.',
    ],
    tips: [
      'Tokens are billed by your provider — the app has no quotas of its own. Cached results never cost another request.',
      'Fallback models take over only when the primary model fails with a retryable error.',
      'Definitions are never AI-invented; the AI proposes learning data only when the dictionary has nothing.',
    ],
    tryIt: { label: 'Open Settings', route: 'Settings' },
  },

  level: {
    id: 'level',
    title: 'Your English level',
    icon: 'target',
    summary: 'The single most impactful setting: your CEFR level is part of every AI prompt.',
    intro:
      "The app asks for your CEFR level (A1–C2) or AUTO. It shapes the tutor's vocabulary, generated words, " +
      'sentences and reading texts, and how corrections are pitched. Set it once, change it anytime — the very ' +
      'next request uses the new level.',
    steps: [
      'Open Settings > Learning level (or tap Try it now below).',
      'Pick A1–C2 if you know your level; pick AUTO to let the AI infer it from how you write.',
      'The choice saves immediately in both modes.',
    ],
    aiIntro: 'How the level lands in prompts (at no extra request cost):',
    aiUsage: [
      {
        action: 'Chat, topics, suggested replies',
        requests: 'Level line in the prompt',
        note: '"Keep vocabulary, grammar and explanations at that level."',
      },
      {
        action: 'Improve my English',
        requests: 'Level line in the prompt',
        note: 'Corrections plus an extension pitched one CEFR sub-level up (C2 caps at C2); with AUTO it only corrects.',
      },
      {
        action: 'Generated words, sentences, reading texts',
        requests: 'Level line in the prompt',
        note: 'All pitched at your level.',
      },
    ],
    promptTips: [
      'Too low a level makes replies simplistic; too high makes them discouraging — be honest.',
      'The canonical prompt line is: "The learner\'s English level is {level} (CEFR); keep vocabulary, grammar and explanations at that level."',
      'With AUTO the prompt instead asks the AI to infer an appropriate level from how you write.',
    ],
    tips: [
      'Change it anytime — the next request uses the new level immediately.',
      'Not sure? Take a quick online CEFR test, or leave AUTO for the first week and see what the AI assumed.',
    ],
    tryIt: { label: 'Set your level', route: 'Level' },
  },

  provider: {
    id: 'provider',
    title: 'AI provider & models',
    icon: 'settings',
    summary:
      'Serverless only: pick OpenRouter, Gemini or OpenAI, store your key securely, order fallback models.',
    intro:
      'In serverless mode every AI request goes straight from this device to the provider you choose, with your ' +
      "own API key. The key lives in the device's secure storage, is never displayed or logged, and is sent only " +
      'to that provider. Each provider gets its own namespace, so switching never mixes keys or model ids.',
    steps: [
      'Open Settings > AI provider (serverless mode only).',
      'Pick a provider and paste its API key.',
      'Choose a primary model; add fallback models and order them with the move up/down controls.',
      "Tap Refresh on the model catalog to fetch the provider's model list — OpenRouter's is public; Gemini and OpenAI need your key.",
    ],
    aiIntro:
      "This screen itself makes no AI requests — the catalog refresh reads the provider's model list, not a completion.",
    aiUsage: [
      {
        action: 'Refresh model catalog',
        requests: 'No completion cost',
        note: "Hits the provider's /models endpoint; snapshots older than a day are labelled stale but stay usable.",
      },
      {
        action: 'Every AI feature in the app',
        requests: 'Billed by your provider',
        note: 'All requests use your key directly — check your provider dashboard for usage.',
      },
    ],
    promptTips: [
      'Only retryable failures move a request to the next fallback model.',
      'The model catalog is read from the locally cached snapshot; the network is only hit through the explicit Refresh control.',
    ],
    tips: [
      'OpenRouter lists free models — look for ":free" entries in the catalog.',
      'Generate features tell you when the key is missing: add it in Settings before generating.',
    ],
    mode: 'serverless',
    tryIt: { label: 'Open AI provider settings', route: 'AIProviderSettings' },
  },

  tts: {
    id: 'tts',
    title: 'Text to speech',
    icon: 'speaker',
    summary: 'Voice, rate and pitch for everything the app says aloud.',
    intro:
      'All spoken audio — chat read-aloud, listening training, practice playback and speaking Listen mode — comes ' +
      'from the Android TTS engine installed on your device. Settings apply immediately, with a preview to hear ' +
      'the result, and the Voice manager lists every English voice your device offers.',
    steps: [
      'Open Settings > Text to speech.',
      'Adjust the rate and pitch sliders; tap Preview to hear a sample sentence with the current configuration.',
      'Open Voice manager to search the installed English voices, audition them and filter to instantly available ones.',
      'Reset restores the system default voice.',
    ],
    aiIntro: 'Speech is rendered on-device — no AI requests, no network.',
    aiUsage: [{ action: 'Everything speech-related', requests: 'No AI requests' }],
    promptTips: [],
    tips: [
      'Changes apply live — chat picks them up without a restart.',
      'Non-English voices are hidden on purpose: the app speaks English only.',
    ],
    tryIt: { label: 'Open Text-to-speech settings', route: 'TTSSettings' },
  },

  vocabulary: {
    id: 'vocabulary',
    title: 'Vocabulary (server mode)',
    icon: 'list',
    summary: 'Saved expressions from chat, enriched in the background; export to Anki CSV.',
    intro:
      'In server mode you can select text in any chat message and save it as an expression. Each new expression ' +
      'is enriched in the background — exactly one AI request fills definition, plain-English gloss, ' +
      'pronunciation, part of speech and an example. Serverless users: the Word bank is the equivalent feature.',
    steps: [
      'In a conversation, long-press a message and choose Select text; select an expression and tap Save word.',
      'Open Settings > Vocabulary to see your saved expressions, newest first.',
      'Rows show their enrichment state: Enriching…, failed (with a retry action), or complete with its fields.',
      'Use Load more for older items.',
      'Tap Export CSV to hand an Anki-compatible file to the share sheet.',
    ],
    aiIntro: 'Saving is free; enrichment is exactly one background AI request per new expression.',
    aiUsage: [
      {
        action: 'Save word from chat',
        requests: 'No AI requests',
        note: 'The save itself is instant.',
      },
      {
        action: 'Enrichment of a new expression',
        requests: '1 background request',
        note: 'Runs on the server with up to 5 retries; duplicates never re-enrich.',
      },
      { action: 'Export CSV', requests: 'No AI requests' },
    ],
    promptTips: [
      'Enrichment uses the level of the conversation you saved from, falling back to your profile level, then AUTO.',
      'Definitions are kept at that level; the gloss field is a plain-English equivalent, not a translation to your native language.',
    ],
    tips: [
      'Server mode only — in serverless mode, use the Word bank instead.',
      'A failed enrichment can be retried right from its row.',
    ],
    mode: 'server',
    tryIt: { label: 'Open Vocabulary', route: 'Vocabulary' },
  },
};

/** Hub grouping, mirroring the Home hub's sections. */
export const guideSections: GuideSection[] = [
  { title: 'Conversations', ids: ['conversations', 'conversationModes', 'history'] },
  {
    title: 'Practice',
    ids: [
      'listening',
      'speaking',
      'writingJournal',
      'sentences',
      'wordBank',
      'collectedWords',
      'wordWidget',
    ],
  },
  { title: 'AI & settings', ids: ['aiUsage', 'level', 'provider', 'tts', 'vocabulary'] },
];

/** Badge text for a mode-specific entry, shown on the hub and the guide page. */
export function guideModeBadge(mode: 'server' | 'serverless'): string {
  return mode === 'serverless' ? 'Serverless only' : 'Server only';
}
