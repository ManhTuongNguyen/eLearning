# eLearning Mobile

React Native (TypeScript) application for the English Learning Chat project.

- **React Native 0.81** with the **New Architecture** enabled (`newArchEnabled=true` in `android/gradle.properties`)
- **Hermes** JS engine
- **pnpm** with `node-linker=hoisted` (`.npmrc`) for React Native compatibility
- No Expo dependency
- Android module name: `com.elearningmobile`, display name: `eLearning`

## Feature index (where to find it)

A map of every feature to the screen or control that opens it. Behavior — how a
feature works and what it costs — lives in the dedicated sections below; where
one exists, the entry links to it instead of repeating it. In-app, **Home → App
guide** carries the same list per feature plus each action's AI-request cost.
Entries marked *server-only* / *serverless-only* are hidden in the other
application mode (see [Application modes](#application-modes)).

### Before sign-in (onboarding)

| Feature | Where to find it |
| --- | --- |
| Sign in | `Login` screen (server-mode landing) |
| Create an account | `Register`, reached from Login |
| Use the app without an account | Login → serverless entry point |
| Session + mode restore | `Splash` → `RootNavigator` |

### Home hub (`Home`)

**Continue learning**

| Feature | Where to find it |
| --- | --- |
| Conversations | Continue learning → Conversations (`Chat`) |
| History | Continue learning → History (`History`) |

**Practice**

| Feature | Where to find it |
| --- | --- |
| Listening practice | Practice → Listening practice (`Practice`) |
| Speaking practice | Practice → Speaking practice (`SpeakingPractice`) |
| Speaking history | Practice → Speaking history (`SpeakingHistory`) |
| Real-life sentences *(serverless-only, due badge)* | Practice → Real-life sentences — see [Real-life sentences](#real-life-sentences-serverless) |
| Word bank *(serverless-only, due badge)* | Practice → Word bank — see [Word bank](#word-bank-serverless) |

**Account and app**

| Feature | Where to find it |
| --- | --- |
| Settings | Account and app → Settings (`Settings`) |
| App guide | Account and app → App guide — see [App guide](#app-guide-in-app-help) |

### Chat (`Chat`)

| Feature | Where to find it |
| --- | --- |
| Send / stream a message | Chat composer |
| New conversation | Chat header → **New** (`NewConversation`) |
| Example dialogue | Chat → **Show me an example** |
| Topic details | Chat → topic bar |
| Retry a reply | Chat → **Try again** on the failed message |
| Suggested replies | Chat → long-press the latest tutor message → **Suggest replies** |
| Improve my English | Chat → long-press your message → **Improve my English** (`ImprovementSheet`) |
| Copy / Read aloud | Chat → long-press a message |
| Save a word to Vocabulary *(server-only)* | Chat → long-press → **Select text** → **Save word** → Settings → Vocabulary |
| Grammar badges *(opt-in)* | Chat badges, enabled in Settings → Grammar — see [Grammar auto-check](#grammar-auto-check-opt-in) |
| Jump to latest | Chat → jump-to-latest pill |
| Open Settings | Chat header → Settings |

### Practice screens

| Feature | Where to find it |
| --- | --- |
| Listening drills | Home → Listening practice (`Practice`) |
| Speaking text generation / teleprompter | Home → Speaking practice (`SpeakingPractice`) |
| Speaking Listen mode | `SpeakingHistory` row → **Listen** |
| Custom speaking topic | `SpeakingHistory` → **+** (`SpeakingPracticeFormModal`) |
| Speaking history | Home → Speaking history (`SpeakingHistory`) |

### Real-life sentences & Word bank *(serverless-only)*

Both features are documented in full below — this index only points at them.

| Feature | Where to find it |
| --- | --- |
| Real-life sentences | Home → Real-life sentences — see [Real-life sentences](#real-life-sentences-serverless) |
| Word bank | Home → Word bank — see [Word bank](#word-bank-serverless) |
| Collected words | Word bank → **Collected words** topic (captured via the Android text-selection menu) |
| Home screen widget | Android launcher widget; configure in Settings → Home screen widget — see [Home screen widget](#home-screen-widget-android-serverless) |

### Settings (`Settings`)

| Feature | Where to find it |
| --- | --- |
| Account identity *(server-only)* | Settings → account card |
| AI provider *(serverless-only)* | Settings → AI provider card (`AIProviderSettings`) |
| Learning level | Settings → Learning → Learning level (`Level`) |
| Vocabulary *(server-only)* | Settings → Learning → Vocabulary (`Vocabulary`) |
| Grammar auto-check | Settings → Grammar — see [Grammar auto-check](#grammar-auto-check-opt-in) |
| Sentence practice mode *(serverless-only)* | Settings → Sentence practice |
| Word practice mode *(serverless-only)* | Settings → Word practice |
| Home screen widget *(serverless-only)* | Settings → Home screen widget (`WordWidgetSettings`) — see [Home screen widget](#home-screen-widget-android-serverless) |
| Dictionary attribution *(serverless-only)* | Settings → Word bank |
| Text to speech | Settings → Speech → Text to speech (`TTSSettings`) |
| Voice manager | `TTSSettings` → Voice manager (`VoiceManager`) |
| Reading scroll speed | Settings → Speaking practice |
| Theme | Settings → Theme |
| Application mode | Settings → Application mode — see [Application modes](#application-modes) |
| Clear local data *(serverless-only)* | Settings → Local data — see [Local database](#local-database-serverless) |
| Log out *(server-only)* | Settings → Log out |

### App guide (in-app help)

| Feature | Where to find it |
| --- | --- |
| Guide hub | Home → App guide (`Guide`) — see [App guide](#app-guide-in-app-help) |
| Guide detail page | `Guide` hub → any entry (`GuideDetail`) |

## Requirements

- Node.js >= 20 and pnpm
- JDK 17+ (`JAVA_HOME`)
- Android SDK (`ANDROID_HOME`), e.g. `~/Android/Sdk`
- `local.properties` in `android/` (or `ANDROID_HOME`) pointing at the SDK — not committed

## Getting started

```bash
pnpm install
pnpm start          # Metro dev server
```

In a second terminal:

```bash
pnpm android        # build + install + launch on a connected device/emulator
```

Debug builds fetch JS from Metro. For an emulator on the same machine, Metro is reachable via `adb reverse tcp:8081 tcp:8081` (done automatically by `run-android`).

## Native dependencies (icons)

`react-native-svg` and `lucide-react-native` provide the icon set used by the Home hub and the Real-life sentences screens (TASK-SENT-001). Every icon is rendered through the single seam `src/components/Icon.tsx` — screens never import the icon library directly.

`react-native-svg` contains native Android code, so an existing checkout must be rebuilt after pulling these dependencies; reloading Metro is not enough:

```bash
pnpm install
pnpm android                      # or: cd android && ./gradlew assembleRelease
```

Under Jest the library is mapped to its published CommonJS entry in `jest.config.js`, so the ~3800 icon modules are not transformed on every suite.

## Configuration (backend server URL)

The backend base URL is environment-driven (`src/config.ts` reads it from the virtual `@env` module via the `react-native-dotenv` babel plugin) — it is never hard-coded in application source.

```bash
cp .env.example .env   # one-time setup; .env is gitignored
```

- **`API_BASE_URL`** — base URL of the Django backend. The Android emulator uses `http://10.0.2.2:8000` (the emulator's alias for the host loopback, where Docker Compose publishes the backend); a physical device on the same network needs the host's LAN IP.
- File selection follows the build mode: `.env` is the base, `.env.development` applies to debug bundles, `.env.test` (committed, mock values only) applies to jest runs, and `.env.production` applies to release bundles. A missing `API_BASE_URL` fails the bundle instead of producing `undefined` URLs.
- `.env` values are inlined into the JS bundle at build time, so only public configuration belongs there — never API keys or other secrets. Changes to `.env` files require a Metro cache reset (`pnpm start -- --reset-cache`) to take effect.

## Commands

```bash
pnpm typecheck      # tsc --noEmit
pnpm lint           # eslint
pnpm test           # jest + React Native Testing Library
pnpm android        # run-android
```

## Quality gates

- **TypeScript strict mode** is inherited from `@react-native/typescript-config` (`strict: true`); enforced via `tsc --noEmit`.
- **ESLint** uses `@react-native/eslint-config` (`.eslintrc.js`) with Jest globals enabled.
- **Tests** use Jest with the `react-native` preset and React Native Testing Library.
  `jest.setup.js` mocks native-module-dependent libraries (currently `react-native-safe-area-context`)
  so components render deterministically in the Node test environment.

## Application modes

The app runs in exactly one of two explicit modes (SPEC Phase 13):

- **Server mode** (default) — authenticated; conversations go through the Django backend.
- **Serverless mode** — data stays on-device and AI requests go directly to OpenRouter.

State lives in `src/mode/`:

- `types.ts` — the `ApplicationMode` union (`'server' | 'serverless'`) plus deterministic parsing of untrusted values.
- `modeStorage.ts` — persists the selection in AsyncStorage so it survives app restarts; missing/corrupt values fall back to server mode.
- `ModeContext.tsx` — restores the mode at startup and switches deterministically via `useApplicationMode()`.
- `runtime.ts` — process-wide mode holder and the server-API gate: while serverless, `apiRequest` (REST) and SSE streaming fail fast with `ServerApiBlockedError` without opening a connection, so serverless-local data can never be sent to server APIs.

The two modes are intentionally isolated; switching never merges or synchronizes their data (ROADMAP §15).

## Real-life sentences (serverless)

A local bank of the everyday English a native speaker actually uses, drilled with
spaced repetition. The feature is **serverless-only**: it never calls the Django
backend. Its Home row is hidden in server mode, the topics screen shows a mode
notice there instead of reading SQLite, and the practice-mode setting is hidden as
well.

### Topics and generation

- Home → **Real-life sentences** lists topics newest first with each topic's
  sentence count and how many sentences are due now. The Home row carries a due
  badge that disappears at zero.
- A topic has a required title and an optional English description, for example
  "meeting someone new in a new city". Creating one opens its (empty) sentence
  list. Each topic row has a delete action that opens an in-app confirmation
  modal and then removes the topic together with its sentences and review
  history.
- Every sentence stores the English `text`, an English-only `meaning` paraphrase
  and a short real-life `situation`. Generation leans on everyday spoken English,
  including common slang and abbreviations, and spells out any slang in full in
  the `meaning`. There is no Vietnamese anywhere in this feature.
- The topic screen shows the sentence, its meaning and situation, a due/status
  hint, a speaker button for TTS and a delete action.
- **Generate** offers 1 / 5 / 10 sentences (default 5) through the learner's own
  serverless provider. The request carries the topic, the learner's CEFR level
  and up to 50 existing sentences. A review modal then keeps all candidates, a
  selection, or discards the batch; kept candidates are written in one
  transaction and normalized duplicates are skipped.
- **Practice** unlocks at 5 sentences. A session contains only due, non-suspended
  cards, oldest due first, capped at 20. A card stays in the session while it is
  in an FSRS learning/relearning step, so the first `Good` on a new card and any
  `Again` bring it back; it leaves once FSRS graduates it to review.

### FSRS schedule (Anki-compatible, 4 a.m. day)

Scheduling is delegated to [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs),
the TypeScript port of the FSRS-6 model Anki ships. The practice screen has Anki's
four buttons, each labelled with the interval it would schedule:

| Button | Rating | New card (default steps `1m 10m`) | Review card |
| --- | --- | --- | --- |
| **Again** | 1 | 1-minute step; card stays in learning | lapse → relearning at `10m`, lapses +1 |
| **Hard** | 2 | 6-minute step | shorter review interval from FSRS stability |
| **Good** | 3 | 10-minute step (a second Good graduates) | next review interval from FSRS stability |
| **Easy** | 4 | graduates straight to review (~8 days) | longest review interval |

Defaults mirror Anki: 90% desired retention, a 36500-day interval cap, fuzz on
(seeded per card so the button preview matches the saved schedule), and a new
study day starting at **4 a.m. local time**. `elapsed_days` counts local study
days, and a graduated card becomes due at the start of its target study day, so
reviewing at 1 a.m. still belongs to the previous day. The pure adapter lives in
`src/srs/scheduler.ts`, the rollover math in `src/srs/dayBoundary.ts`, the
defaults in `src/srs/config.ts`, and the persisted result in
`src/db/sentenceRepository.ts`.

Collection settings — optimized weights, desired retention, interval cap, fuzz,
learning steps and rollover hour — live in the single-row `srs_config` table
(`src/db/srsConfigStore.ts`). The same store exports the Anki-shaped revlog rows
(`card_id`, `review_time`, `rating`, state, elapsed/scheduled days, stability,
difficulty, duration) that the offline FSRS optimizer trains on; write the
optimized vector back with `saveSrsConfig({ weights })`.

### Practice modes

Settings → **Sentence practice mode** (serverless only, persisted in AsyncStorage,
default `auto`):

- **Auto** — `new` / `learning` / `relearning` sentences are dictation cards;
  `review` sentences are situation-recall cards.
- **Dictation** — every card is a dictation: the sentence is spoken once, the
  learner types it, and a word-level diff pre-selects `Good` or `Again`. The
  learner can always override with Again / Hard / Good / Easy.
- **Recall** — every card shows the situation and an optional English meaning
  hint; revealing the answer plays TTS, then the grade buttons appear.

Both card types allow one playback at a time and silence it on card change or
unmount.

### Storage and icons

The bank lives in schema version 6 of the local SQLite database
(`sentence_topics`, `sentences`, `sentence_review_log`, `srs_config`).
`src/db/sentenceRepository.ts` owns every statement, and **Clear local data**
empties all four tables in the same transaction. The screens use the shared
`src/components/Icon.tsx` seam, so the native dependency and rebuild requirement
in [Native dependencies (icons)](#native-dependencies-icons) applies.

## Word bank (serverless)

A vocabulary bank per learner-created topic, the sibling of the Real-life
sentences feature (WORD_BANK_V1). It is **serverless-only**: the AI only *chooses
which words* belong to the learner's domain, and every stored dictionary fact
(meanings, IPA) comes from the Free Dictionary API (`dictionaryapi.dev` — no key,
no auth, definitions originate from Wiktionary, CC BY-SA). The Django backend is
never called; the Home row is hidden in server mode and the topics screen shows a
mode notice there instead of reading SQLite.

### Topics, generation and manual input

- Home → **Word bank** lists topics newest first with word count, due count and
  a due badge that disappears at zero.
- A topic has a required title, a free-form **learner-context description**
  (domain, habits and self-described level in one text, e.g. "I'm a chef, I
  often read cooking blogs, I can understand about 85 percent of simple texts")
  and an optional **additional prompt** ("focus on words about cooking"). All
  three are editable later and are passed verbatim to every generation and
  enrichment prompt (wrapped as untrusted learner context).
- **Generate** takes a user-typed count (1–30, default 10). The model returns
  ONLY a JSON array of single English words in their base dictionary form; the
  dictionary API then fills the verified data. The client
  (`src/serverless/dictionaryApi.ts`) calls `freedictionaryapi.com/api/v1`
  (no key, no auth; definitions originate from Wiktionary, CC BY-SA 4.0) and
  stores every sense per part of speech — subsenses flattened — with up to
  three examples per sense, usage tags ("informal", "UK", …) and up to eight
  synonyms/antonyms at sense and definition level, plus up to six deduplicated
  IPA pronunciations. A 404 — or the API's "HTTP 200 with empty entries" —
  drops the word; a transient API error (429, network, timeout) keeps it as a
  `data_status='missing'` candidate that stays out of practice until **Word
  detail** fills it — either **Fetch dictionary data** (dictionary first) or,
  when the dictionary cannot provide it, the approved **Enrich** proposal from
  the AI. The summary reports kept-with-data / kept-without-data / not-found.
- **Add words** accepts comma-separated input in a fixed-height, internally
  scrolling field and runs the same dictionary pipeline and review modal.
- The review modal shows one row per candidate (word, POS, first sense) with a
  keep toggle, an "already in \<topic\>" hint for cross-topic duplicates and a
  "dictionary unavailable — fetch its data later" hint for dataless rows. The
  generation pipeline persists the candidates before review, so keep-all just
  confirms, keep-selected removes the unticked rows in one transaction, and
  discard closes without writing.
- The topic screen has a client-side search box (normalized substring match,
  live count), per-word TTS playback and confirmed deletes that work on
  filtered rows. Practice unlocks at 5 words.

### Word detail, masking and enrichment

- **Word detail** renders the word in large type with phonetics and a play
  button (device TTS), every sense grouped by POS with usage-tag chips, all
  examples, and synonyms/antonyms lines at sense and definition level, plus
  the FSRS schedule block (state, due, stability, difficulty, reps, lapses,
  last grade/date). **Fetch dictionary data** appears only while the word has
  no data; **Delete** cascades the review log.
- **Enrich** sends one completion per word: the current senses go in as
  context and the AI proposes a full replacement in the stored JSON shape. For
  a dataless word the AI drafts the whole entry from scratch, and applying it
  flips the word to complete — the only path that completes a word the
  dictionary could not. The change-review modal diffs old vs new side by
  side; **Apply** replaces the senses in one transaction and stamps
  `data_source='enriched'`/`enriched_at`, while the FSRS schedule is never
  touched. **Cancel** writes nothing.
- Recall cards mask the target word wherever a meaning or example shows it —
  the word and its documented regular inflections (-s, -es, -ed, -d, -ing,
  doubled final consonant, -ies/-ied), first letter + underscores, word
  boundaries only. Masking is presentation-only (see `src/srs/wordMask.ts`).

### Word practice

Practice mirrors the sentence bank: due-only sessions capped at 20 through the
shared `srs/session.ts` queue, Again / Hard / Good / Easy with the interval
each button would schedule, and the same `srs_config` collection (90% retention,
4 a.m. study day). **Dictation** cards (new/learning/relearning words) speak the
word once automatically and pre-suggest `Good` for an exact or one-typo answer
(never `Easy`). **Recall** cards (review words) show the meanings and masked
examples and reveal with audio. Settings → **Word practice mode** (serverless
only, default `auto`) can force either card shape.

Known limitations, accepted for v1: irregular inflections (`ran` for `run`) are
not masked; the dictionary client has no retry loop; a word containing a comma
cannot be entered manually; dictionary quotes and inflection forms are fetched
but not stored, and word audio is device TTS only (the API's recordings are
ignored).

## Home screen widget (Android, serverless)

An **Android-only** home-screen widget (WORD_WIDGET_V1) that shows one word from
the word bank and rotates it. It is **serverless-only**: in server mode it
renders a short unavailable state with a single button back to the app, and the
update path reads no local word data. Everything it shows comes from a snapshot
the app pushes; the widget itself makes no network calls.

### Adding, sizing and removing

- Long-press an empty spot on the home screen → **Widgets** → **eLearning** →
  drag the word widget out. The picker shows a live preview card.
- The card is **size-adaptive**. Android reports the instance size; the renderer
  derives one tier from its rows and columns:

  | Tier | Rough size | Layout |
  | --- | --- | --- |
  | Compact | ≤ 2 rows: 2x1, 2x2, 3x1, 3x2, 4x1, 4x2 | one row with `word /IPA/` + part of speech (4x1) + speaker + shuffle, then the definition on 3x1/4x1 |
  | Large | 3+ rows: 2x3, 3x3, 4x3, 4x4, … | large card + further definitions + example |
  | Large, narrow | 2 columns from 4 rows: 2x4, 2x5 | large card **without** the example |
  | Full | 4 columns × 5+ rows | large card + further definitions + example + topic footer |

  Resizing re-renders in place; shrinking hides the extra fields again and never
  leaves a blank card. The tier applies **first**; the learner's content
  switches then trim what remains. Content is vertically balanced through the
  available card instead of leaving one large dead area. Horizontal resizing
  can reach the launcher's full width.
- The actions are **Read aloud** (device TTS using the app's speech rate, pitch
  and voice) and **Change word** (a shuffle icon: advances immediately and stops
  any speech). The speaker stays beside the word/IPA; the compact card keeps the
  shuffle action right-aligned on the word row, while the large card keeps both
  actions in the header. Tapping the word or card opens that word's detail
  screen, so there is no redundant Details icon.
- Long-press the widget → **Remove** to delete it. Multiple instances share one
  scope and interval but each keeps its own word position.

### Source, rotation and settings

- Home → **Settings** → **Home screen widget** (also reachable in one tap from
  the widget while in serverless mode) configures one shared snapshot for every
  instance:
  - **Words to show** — *Collected words* (default), *Choose a topic*, or
    *All topics*. Deleting the chosen topic falls back to Collected words.
  - **Change every** — 15 minutes / 30 minutes (default) / 1 hour / 3 hours /
    *Manual only*.
  - **Rotation on unlock** — advance the word when the phone is unlocked.
  - The three per-field **content switches** (part of speech, definition,
    example) — a field the learner turns off is dropped from every tier.
- Rotation is scheduled with an inexact `AlarmManager` alarm (Doze may delay
  it); unlock refresh is best-effort on top. With *Manual only*, **Change word**
  is the only way the word advances.

### How it is wired

- `src/widget/widgetSnapshot.ts` builds the snapshot purely from the word bank
  (scope resolution, eligibility filtering, primary plus extra definition and
  example selection, deterministic shuffle and a display cap) and reports
  `available` / `unavailableReason` (`server-mode`, `not-configured`, `no-words`,
  `cleared`).
- `src/widget/widgetSync.ts` reads the mode **first**: server mode returns
  `available=false, unavailableReason='server-mode'` without touching the word
  database. `src/widget/nativeWidget.ts` is the small native seam, and
  `WordWidgetSync` (mounted in `App.tsx`) syncs on mount, on app foreground and
  after word/topic/settings mutations (debounced and coalesced per commit).
- The native side (`android/app/src/main/java/com/elearningmobile/wordwidget/`)
  stores the last snapshot in `SharedPreferences` and renders it with
  `RemoteViews`: `WordWidgetProvider` (render + action routing + per-instance
  cursor), `WordWidgetStore` (snapshot, cursors, speech prefs),
  `WordWidgetSelection` (deck/cursor math), `WordWidgetScheduler` and
  `WordWidgetSystemReceiver` (alarm, boot, unlock), `WordWidgetTtsService` /
  `WordWidgetTtsActivity` (one-shot speech) and `WordWidgetLaunch` (deep links
  back into the app).
- In-app, the widget's launch requests are consumed exactly once by
  `src/widget/WidgetLaunchHandler.tsx`: a word tap/deleted word opens the word
  or the word bank, and the widget's scope shortcut opens the settings screen
  focused on the scope section.
- **Clear local data** clears the stored snapshot and the empty state appears.
- Plain JVM tests cover the native pure helpers (`pickTier`, the snapshot
  parser, cursor selection, rotation, launch encoding, status mapping); Jest
  covers the snapshot builder, the sync pipeline, the settings screen and the
  launch handler.

Known limitations, accepted for v1: **Android only** (no iOS WidgetKit); **no
lock-screen widget**; **Doze may delay** the periodic refresh; **no per-widget
scope** (one shared snapshot, though each instance keeps its own cursor);
**no writing practice grades from the widget**; and a **dictionary example may
be missing** for a word, in which case the large card simply omits that line.
The full manual device matrix (Android 15 / API 35) is recorded in
`docs/tasks/WORD_WIDGET_V1.md` under TASK-WW-012.

## Grammar auto-check (opt-in)

An opt-in learning aid (default off) built on the improvement pipeline of
both modes. When enabled in Settings → Grammar (below Text to speech), every
user message sent during the current chat visit is checked by one LLM
request — server mode through the backend improve endpoint, serverless mode
through the user's own provider key — and the response's `severity`
classifies the original: `none` (already correct, nothing shown), `minor`
(small warning badge) or `critical` (error badge) under the user's message.
Pressing a badge opens the improvement sheet with the already-fetched
result, so viewing a suggestion never performs a second API call. The
toggle carries an explicit token-usage warning (one extra AI request per
sent message), the loaded history is never retro-checked, and messages that
arrive while the feature is off stay unchecked forever.

Results are **persisted**: serverless mode stores each improvement on the
local message row (schema v2); server mode stores it on the backend and the
message payloads embed it. Reopening the conversation — or the app —
restores badges and suggestions from the store with zero provider calls,
and the manual "Improve my English" action reuses the stored suggestion for
already-checked messages.

State lives in `src/preferences/grammarCheck.ts` (AsyncStorage flag,
default off) and `src/hooks/useGrammarAutoCheck.ts` (check pipeline, cache
and stale-result guards); the badge renders inside `MessageRow` and reuses
the `ImprovementSheet` of the manual "Improve my English" action.

## App guide (in-app help)

Home → **App guide** opens the guide hub (`src/screens/GuideScreen.tsx`),
which lists one entry per feature grouped like the Home hub
(`src/guide/guideContent.ts`). Every entry opens a full page
(`src/screens/GuideDetailScreen.tsx`) with:

- an intro and numbered "how to use it" steps naming the screen's real controls;
- an **AI requests** card: each learner action and its exact request cost
  (streamed, cached, background or none), mirroring the serverless services
  and backend views;
- **Getting better results**: how the prompts are built — the CEFR level line
  present in every prompt, topic hints and question lists, learner-context
  descriptions and batch counts;
- practical tips and a mode notice for serverless-only or server-only features
  (the hub badges them instead of hiding them);
- a **Try it** deep link that navigates straight to the real screen — the
  `GuideDeepLinkRoute` type restricts targets to parameterless routes, so
  every link typechecks against `MainStackParamList`.

Guide text is plain data in `src/guide/types.ts` / `guideContent.ts`; when a
feature changes, update its entry in the same commit. The content invariants
(one entry per id, complete sections, unique steps, every entry deep-linked)
are pinned by `__tests__/guideContent.test.ts`.

## Local database (serverless)

Serverless mode persists conversations on-device in SQLite (`src/db/`, SPEC TASK-081):

- `driver.ts` — the small SQL seam (`execute` / `transaction` / `close`) all stores depend on.
- `nativeDriver.ts` — adapter over `react-native-sqlite-storage`; enables foreign keys so deleting a session cascades to its messages and summary.
- `migrations.ts` — append-only, ordered migration list; the applied version is stored in SQLite's `user_version`. Each migration runs in a transaction and a failure leaves the recorded version untouched.
- `database.ts` — `getLocalDatabase()` opens and migrates the database automatically on first use.
- Entity stores (`sessionStore`, `messageStore`, `summaryStore`, `profileStore`, `settingsStore`, `sentenceRepository`, `wordRepository`, `srsConfigStore`) expose typed CRUD mirroring the backend serializers. The OpenRouter API key must not be stored here (secure storage only).

Tests run against real SQL via a sql.js-backed driver (`testing/sqlJsDriver.ts`, dev-only, never bundled); `react-native-sqlite-storage` is mocked globally in `jest.setup.js`.

## Release build

```bash
cd android && ./gradlew assembleRelease

./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a  # for a single architecture (faster, smaller)
```

Output: `android/app/build/outputs/apk/release/`.
