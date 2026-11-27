# Architecture

This document describes how the English Learning Chat system is built: the two
product modes (server and serverless), the LLM provider abstraction, streaming,
conversation memory, background processing with Celery, and the vocabulary
enrichment flow.

For setup and running the project, see the [README](../README.md). For the
product goals and constraints, see [ROADMAP.md](../ROADMAP.md).

---

## 1. High-level overview

The product has two completely isolated modes. They share no database and no
synchronization path.

```text
Server mode (default, authenticated):

  React Native app
        |  HTTPS (JWT bearer)
        v
  Django REST API  ──  PostgreSQL
        |             Redis (broker DB 1 / result DB 2)
        v             Celery worker
  LLM provider (server-side key; selected by LLM_PROVIDER)

Serverless mode (local only):

  React Native app
        ├── Local SQLite (@op-engineering/op-sqlite)
        └── LLM provider directly (user-selected provider, user-supplied key)
```

Isolation rules:

- Switching modes never merges or migrates data.
- While serverless is active, server history is hidden; restoring server mode
  makes it available again.
- The serverless provider key never reaches the backend; the server key is
  never sent to the mobile app.
- Serverless local data is removed only by an explicit "Clear local data"
  action in Settings.

### Mode enforcement in the mobile app

The active mode (`'server' | 'serverless'`) is stored in AsyncStorage
(`mobile/src/mode/`) and exposed through `ModeProvider` / `useApplicationMode()`.
Transport code cannot be bypassed: `assertServerApiAllowed()` in
`mobile/src/api/client.ts` (REST) and `mobile/src/api/chatStream.ts` (SSE)
throws `ServerApiBlockedError` before any connection opens when the runtime
mode is `serverless`. Serverless-local data therefore cannot leak into server
API calls.

---

## 2. Backend architecture (Django)

### 2.1 Apps and responsibilities

| App | Responsibility |
| --- | --- |
| `config` | Settings (`config/settings.py`), root URLs, health endpoint, Celery app (`config/celery.py`) |
| `api` | Shared API error format: `APIErrorCode`, `api_exception_handler`, LLM error mapping |
| `accounts` | Custom user model, registration, JWT login/refresh/logout, `me` endpoint, auth throttling |
| `learning` | Per-user CEFR learning level (`Profile.level`: A1–C2 or `AUTO`) |
| `conversations` | Sessions, messages, chat write path, topic generation, context assembly, rolling summaries, suggestions, improvement |
| `vocabulary` | Saved expressions, async enrichment, Anki CSV export |
| `llm` | Provider abstraction and registry (OpenRouter, Gemini, OpenAI, 9Router, OpenAI-compatible), model fallback, streaming normalization, SSE plumbing (no DB models) |

Layering conventions (enforced by review and tests):

- Django views never call LLM providers directly; they use application services.
- Serializers only validate/shape data; business logic lives in service modules.
- Every LLM-consuming service receives an `LLMProvider` via constructor
  injection; production wiring uses cached `FallbackProvider.from_settings()`
  per process (`@lru_cache` getters double as test seams).

### 2.2 Configuration

A single `config/settings.py` driven by `python-decouple`; there is no
base/dev/prod split. When `DEBUG=False`, `validate_production_configuration()`
fails startup unless `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`,
`POSTGRES_PASSWORD` and the selected provider's API key (resolved from
`LLM_PROVIDER`) are set. All variables are documented in the root
`.env.example`. Key LLM/memory settings:

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `openrouter` | Server-side provider integration (`openrouter`, `gemini`, `openai`, `ninerouter`, `openai-compatible`) |
| `<PROVIDER>_API_KEY` / `<PROVIDER>_BASE_URL` | per provider | Credentials of the selected provider (e.g. `OPENROUTER_API_KEY` / `GEMINI_API_KEY`); the base URL is optional except for `openai-compatible` |
| `LLM_PRIMARY_MODEL` | `openai/gpt-4o-mini` | First model tried |
| `LLM_FALLBACK_MODELS` | `openai/gpt-4o,anthropic/claude-3.5-haiku` | Ordered fallbacks |
| `LLM_REQUEST_TIMEOUT_SECONDS` / `_CONNECT_` / `_READ_` | 60 / 10 / 60 | HTTP timeouts |
| `CONTEXT_RECENT_MESSAGE_WINDOW` | 20 | Recent-message window sent to the LLM |
| `CONTEXT_SUMMARY_TRIGGER_THRESHOLD` | 40 | Messages past the window before summarization fires |
| `JWT_ACCESS_TOKEN_MINUTES` / `JWT_REFRESH_TOKEN_DAYS` | 15 / 7 | Token lifetimes |
| `CELERY_BROKER_URL` / `CELERY_RESULT_BACKEND` | Redis DB 1 / DB 2 | Celery transport |
| `AUTH_THROTTLE_RATE` | `10/min` | Anonymous auth-endpoint throttle |

`ATOMIC_REQUESTS` is deliberately off so LLM streaming responses do not hold a
database transaction open for the duration of a stream.

### 2.3 Data model

- `accounts.User` — `AbstractUser` with unique `email`; login accepts
  username or email.
- `learning.Profile` — one-to-one with the user; `level` choices
  `A1..C2, AUTO` (default `AUTO`).
- `conversations.Session` — user-owned; `title`, `topic`, `topic_hint`,
  `learning_level`, plus the rolling-memory fields `summary` and
  `summary_message_boundary` (last message sequence covered by the summary).
- `conversations.Message` — belongs to a session; `role` (`user`/`assistant`),
  `status` (`pending`/`complete`/`failed`), `content`, `sequence`
  (unique per session). User rows must be `complete`; assistant rows start
  `pending` and settle to `complete` or `failed`. Performance indexes exist on
  `(session, status, sequence)` and `(user, -updated_at)`.
- `vocabulary.VocabularyItem` — user-owned; `expression` plus
  `normalized_expression` (dedupe key), enrichment fields
  (`definition`, `translation`, `pronunciation`, `part_of_speech`, `example`),
  optional `source_message`/`source_session`, and `status`
  (`pending`/`complete`/`failed`).

Ownership is enforced everywhere by user-scoped querysets with 404-collapsing
lookups — a foreign object is indistinguishable from a missing one.

### 2.4 API surface

All endpoints live under `/api/v1/` and are JWT-protected unless noted:

```text
GET  /api/v1/health/                                  (public; probes the database)
POST /api/v1/auth/register/ | login/ | refresh/ | logout/   (public + throttled)
GET  /api/v1/auth/me/
GET,PATCH /api/v1/profile/
GET,POST /api/v1/sessions/                            POST generates topic + sample conversation
GET,PATCH,DELETE /api/v1/sessions/{id}/               PATCH renames
GET  /api/v1/sessions/{id}/messages/
POST /api/v1/sessions/{id}/messages/stream/           SSE chat turn
POST /api/v1/sessions/{id}/messages/{mid}/retry/      SSE retry of a failed generation
POST /api/v1/sessions/{id}/messages/{mid}/suggestions/  three suggested replies
POST /api/v1/sessions/{id}/messages/{mid}/improve/    improve-my-English
GET,POST /api/v1/vocabulary/                          list / immediate save
GET  /api/v1/vocabulary/export/                       Anki CSV download (anki-vocabulary.csv)
POST /api/v1/llm/stream/                              generic SSE completion (no persistence)
```

Errors use the shared format from `api/errors.py`: a machine-readable `code`
(`VALIDATION_ERROR`, `AUTHENTICATION_FAILED`, `NOT_FOUND`, `CONFLICT`,
`LLM_TIMEOUT`, `LLM_UNAVAILABLE`, `LLM_AUTH_FAILED`, `RATE_LIMITED`, …).
Retryable LLM failures map to 503, permanent ones to 502.

---

## 3. LLM provider abstraction

All provider interaction is funneled through the `llm` app. Nothing outside it
knows a provider's HTTP details. Selecting a provider is a configuration
change — `LLM_PROVIDER` — never a code change.

```text
LLMProvider (ABC, llm/provider.py)
    ├── OpenAICompatibleProvider   (llm/openai_compatible.py, shared contract)
    │     ├── OpenRouterProvider   (llm/openrouter.py)
    │     ├── OpenAIProvider       (llm/openai.py)
    │     └── NineRouterProvider   (llm/ninerouter.py)
    ├── GeminiProvider             (llm/gemini.py)
    └── FallbackProvider           (llm/fallback.py, ordered model chain)
```

- **Registry** (`llm/registry.py`, `llm/provider_specs.py`): `LLM_PROVIDER`
  selects the integration; each `ProviderSpec` carries the provider's name and
  its `<PREFIX>_API_KEY`/`<PREFIX>_BASE_URL` settings. Vendors whose wire
  contract is genuinely the OpenAI chat-completions shape (OpenRouter, OpenAI,
  9Router, generic OpenAI-compatible) share one implementation; Gemini, whose
  API surface differs, implements `LLMProvider` directly. `FallbackProvider`
  wraps whichever provider the registry builds.

- **Interface**: `complete(request) -> CompletionResponse` and
  `stream(request) -> Iterator[StreamEvent]`. The first stream event is always
  `StreamStart`; generator exhaustion means success; failures raise `LLMError`
  subclasses.
- **Normalized types** (`llm/types.py`): `Message`, `CompletionRequest`,
  `CompletionResponse`, stream events `StreamStart | StreamDelta` and terminal
  `StreamCompleted | StreamFailed`, `ModelInfo` for the model catalog.
- **Error normalization** (`llm/exceptions.py`): `LLMRequestError`,
  `LLMTimeoutError`, `LLMAuthenticationError`, `LLMBadRequestError`,
  `LLMAvailabilityError`, `LLMResponseError` — each carries a `retryable` flag.
  HTTP statuses map to classes (401/403 → auth; 400/404/413/422 → bad request;
  408 → timeout; 429/5xx → availability). Error snippets are capped and secrets
  are never logged.
- **Fallback**: `FallbackProvider` walks `primary → fallbacks…`; only
  retryable failures advance to the next model, exhaustion raises a single
  aggregated `LLMAvailabilityError`. A per-request model pin bypasses the
  chain. In streaming, fallback probing happens only before the first emitted
  event; once a stream has delivered text, a mid-stream failure is terminal
  (partial text is never duplicated by switching models).
- **Streaming service** (`llm/streaming.py`): `StreamingCompletionService`
  guarantees exactly one `StreamStart`, zero or more `StreamDelta`, and exactly
  one terminal event; contract violations from the provider become
  `StreamFailed` (`LLMResponseError`).
- **Model discovery**: every provider implements `list_models()`, normalizing
  its catalog into `ModelInfo` entries (malformed entries skipped, optional
  fields handled defensively). Discovery is keyless where the catalog is
  public (OpenRouter, 9Router) and key-authenticated elsewhere (Gemini,
  OpenAI). The server exposes no `/models` HTTP endpoint; server-side models
  are configured purely through the environment.

---

## 4. Streaming

### 4.1 SSE transport

`llm/sse.py` encodes events as `event: <name>\ndata: <json>\n\n` frames and
wraps them in a `StreamingHttpResponse` with `Cache-Control: no-cache` and
`X-Accel-Buffering: no`. Because the streaming views answer with a plain Django
response outside DRF's renderer contract, `api/negotiation.py` extends content
negotiation per view (`ServerSentEventNegotiation` on the stream views,
`CsvNegotiation` on the vocabulary export): `Accept: text/event-stream` /
`Accept: text/csv` are accepted, errors still render as JSON, unmatched media
types still 406, and global negotiation is untouched. Frame names map 1:1 to
the normalized events:

```text
event: start       data: {"model": "..."}
event: delta       data: {"text": "..."}
event: completed   data: {"text": "...", "model": "...", "delta_count": N}
event: error       data: {"error": "...", "retryable": true|false}
```

Every stream ends with exactly one terminal frame (`completed` or `error`).

### 4.2 Chat turn lifecycle

`POST /api/v1/sessions/{id}/messages/stream/`
(`MessageStreamView` → `conversations/chat.py`):

1. Inside one transaction (session locked with `select_for_update`):
   append the user message (`complete`), append an assistant row (`pending`),
   build the `CompletionRequest` via `ContextBuilder`.
2. After commit: enqueue the asynchronous summary update via
   `transaction.on_commit(...)`.
3. Stream the LLM response through `finalize_turn`, which persists the
   **final** assistant content and flips the row to `complete` *before*
   yielding the `completed` frame (a client that saw `completed` can trust the
   database write). On `StreamFailed` the row is marked `failed`; partial
   output is never persisted as complete. Abandoned streams simply leave the
   row `pending`.

Streaming chunks are transient — only the canonical final message is stored.

### 4.3 Retry

`POST .../messages/{message_pk}/retry/` (`RetryService.prepare_retry`) re-arms
the same failed assistant row in place (same primary key and sequence, reset to
`pending`, content blanked) under row locks, rebuilds the original turn request
from the prior user message, and streams again. Only `failed` assistant rows
are retryable (409 otherwise); the user message is never duplicated.

### 4.4 Mobile SSE client

`mobile/src/api/chatStream.ts` consumes the SSE stream over `XMLHttpRequest`
(RN `fetch` buffers response bodies) with an `onprogress` cursor, splitting
frames on blank lines; typed events (`start`/`delta`/`completed`/`error`) are
dispatched to the chat screen. `mobile/src/screens/streamingUx.ts` provides
`DeltaBuffer`, which coalesces token bursts into at most one render per 50 ms
tick, keeping streaming smooth without excessive re-renders.

---

## 5. Conversation memory

Long conversations never send the full history to the LLM. The effective
context is:

```text
system instructions + learning profile + topic
+ rolling summary + recent messages (window) + current user message
```

- **Context builder** (`conversations/context.py`): pure and deterministic;
  assembles the system prompt (tutor persona, CEFR level line, topic title and
  scenario, and — only if non-blank — the summary header block), then history
  turns, then the current message. The tutor persona explicitly confines the
  reply to the chat message itself: no meta-commentary, no parenthesized
  notes about modelling or correcting grammar, no strategy talk — correct
  English is shown by using it, never by explaining that it is being shown.
- **Recent window** (`conversations/window.py`): the last
  `CONTEXT_RECENT_MESSAGE_WINDOW` (default 20) `complete` messages after the
  summary boundary; the SQL query itself is bounded and ordered
  (`sequence` desc, sliced, re-sorted chronologically).
- **Summarizer** (`conversations/summarizer.py`): consumes exactly the
  increment — previous summary plus the turns that just left the window — and
  produces the new summary. It never re-reads the whole conversation.
- **Trigger** (`conversations/trigger.py`): when the number of messages beyond
  the window and past the persisted boundary reaches
  `CONTEXT_SUMMARY_TRIGGER_THRESHOLD` (default 40), the inclusive range
  `(boundary+1, total-window)` is archived. `SessionSummaryTrigger.update()`
  re-reads the session under a row lock, summarizes only `complete` turns, and
  persists `summary` + `summary_message_boundary` atomically — so duplicate
  task deliveries are no-ops and a provider failure rolls both fields back.
- **Asynchronous maintenance** (`conversations/tasks.py`): the chat request
  never waits for summarization; a Celery task
  (`conversations.update_session_summary`) performs it after the transaction
  commits. Conversation remains fully usable if summarization fails.

The mobile serverless mode mirrors this design exactly
(`mobile/src/serverless/contextConfig.ts`: window 20, threshold 40, plus the
same context builder, window selector, trigger math and summarizer), persisting
summaries in the local `summaries` table.

---

## 6. Celery

- App: `config/celery.py` (`Celery("elearning")`, autodiscovery, namespace
  `CELERY`). Broker and result backend are Redis DB 1 and DB 2 respectively.
- Tasks:
  - `conversations.update_session_summary` — rolling summary maintenance.
  - `vocabulary.enrich_vocabulary_item` — vocabulary enrichment.
- Both tasks share the same policy: `acks_late=True`, `max_retries=5`,
  exponential backoff starting at 5 s capped at 600 s with jitter. Retryable
  LLM failures retry; permanent failures are logged and swallowed (the next
  threshold crossing or user action naturally retries). Enrichment exhausts
  its budget by marking the item `failed`; summarization leaves the boundary
  untouched so the same range is retried later.
- **Enqueue discipline**: background work is always enqueued from
  `transaction.on_commit(...)` — never from `post_save` signals — so a rolled
  back transaction never spawns a task against phantom rows. Enqueue points:
  `conversations/chat.py` (turn creation and retry) and
  `vocabulary/views.py` (vocabulary save).
- There is no Celery Beat schedule; all work is commit-triggered.

---

## 7. Vocabulary enrichment flow

```text
select text (mobile)
    → POST /api/v1/vocabulary/          (save is immediate, synchronous)
    → transaction commits               (item created in status "pending")
    → on_commit → Celery task
    → LLM enrichment (definition, translation, pronunciation,
      part_of_speech, example)          (status → "complete", or "failed")
    → GET /api/v1/vocabulary/           (list reflects enrichment status)
    → GET /api/v1/vocabulary/export/    (Anki CSV)
```

- Saving never waits for enrichment; the API returns `201` (or `200` for an
  exact duplicate — same user + normalized expression — which is left
  unchanged and never re-enriched).
- The enrichment level is resolved from the source session, falling back to the
  user's profile, then `AUTO`. The service demands structured JSON output;
  malformed responses raise a normalized error.
- Export (`vocabulary/csv_export.py`) builds RFC 4180 CSV with columns
  `Front, Back, Example, Pronunciation` (expression, definition, example,
  pronunciation); pending/failed items export with empty enrichment fields.
- Vocabulary features are server-mode only; the serverless mode intentionally
  does not provide them.

---

## 8. Mobile architecture (React Native)

React Native 0.81 (New Architecture, Hermes), TypeScript strict mode, pnpm.
State management is plain React Context — no external store library.

### 8.1 Navigation

`App.tsx` nests `SafeAreaProvider → ModeProvider → ThemeProvider → AuthProvider`.
`RootNavigator` swaps whole stacks based on auth state:

```text
loading      → SplashScreen
unauthenticated → AuthNavigator   (Login, Register)
authenticated   → MainNavigator   (Chat, NewConversation, History,
                                   Settings, Level, Vocabulary, AIProviderSettings,
                                   SentenceTopics, SentenceTopic, SentencePractice)
```

Navigation params are fully typed (`src/navigation/types.ts`), including the
`sampleTurns` route param that carries the generated sample conversation from
session creation into the chat screen.

### 8.2 Server mode data flow

- **API client** (`src/api/client.ts`): typed request helper producing a
  normalized `ApiError` with categories
  `network | authentication | validation | server | llm | timeout`.
- **Environment configuration** (`src/config.ts`): the backend base URL comes
  from the virtual `@env` module (react-native-dotenv babel plugin) and is
  never hard-coded. Mode files select the value per build type
  (`.env.development` debug, `.env.test` jest, `.env.production` release); a
  missing or malformed `API_BASE_URL` fails the bundle with an actionable
  message instead of failing at request time.
- **Auth state** (`src/auth/AuthContext.tsx`): startup token restore, single
  flight token refresh (concurrent 401s trigger exactly one refresh), automatic
  one-retry of failed authenticated requests.
- **Secure storage**: JWT tokens in the device keychain via
  `react-native-keychain` (`src/auth/secureStorage.ts`, service
  `com.elearningmobile.auth`) — never AsyncStorage.

### 8.3 Chat experience

`ChatScreen` (`src/screens/ChatScreen.tsx`) owns the turn pipeline: optimistic
user echo plus a pending assistant bubble (synthetic negative ids), streamed
deltas buffered by `DeltaBuffer`, authoritative replacement from the
`completed` event, then a silent message re-sync. Topic header is collapsible;
the sample conversation renders in a modal with per-turn TTS. Long-press opens
`MessageActionsMenu` (improve English — user messages only; suggest replies —
latest assistant message only; copy, speak, select text). Text selection uses an editable `TextInput` mirror
(`TextSelectionSheet`); its `Save word` action saves immediately via
`useVocabularySave` with a success toast — no second confirmation step — and
enrichment status appears in the vocabulary screen later. The list is windowed
and `MessageRow` is memoized
(`streamingUx.ts` tuning constants) for large histories.

Grammar auto-check is an opt-in layer on top of the improvement pipeline
(default off; Settings toggle with an explicit token-usage warning, persisted
in AsyncStorage): when enabled, `useGrammarAutoCheck` checks every user
message sent during the current chat visit — server mode through the improve
endpoint, serverless through the local port — and keeps the result in memory
keyed by message id. The response's `severity` classifies the original
(`none` / `minor` / `critical`): correct messages stay untouched, `minor`
renders a small warning badge and `critical` an error badge on the user
bubble. Pressing a badge opens the improvement sheet with the cached result —
no second provider call. The session's loaded history is seeded as already
settled, so opening old conversations never triggers a burst of hidden
provider requests; messages that arrive while the feature is off are never
retro-checked.

### 8.4 Local SQLite database (serverless)

- Library: `@op-engineering/op-sqlite` behind a driver seam
  (`src/db/driver.ts`, `nativeDriver.ts`, `elearning-serverless.db`), foreign
  keys on, transactions through the library's `transaction()` wrapper.
- Schema is versioned with append-only migrations applied atomically and
  tracked in `PRAGMA user_version` (`src/db/migrations.ts`): `learning_profile`
  (single row), `settings` (key/value), `sessions`, `messages`
  (unique `(session_id, sequence)`, cascading delete), `summaries`
  (one per session with `message_boundary`), the schema-v4 sentence bank
  (`sentence_topics`, `sentences`, `sentence_review_log`) and the schema-v7
  word bank (`word_topics`, `words`, `word_review_log`).
- Typed entity stores (`sessionStore`, `messageStore`, `summaryStore`,
  `profileStore`, `settingsStore`) are wrapped by
  `LocalConversationRepository` (`src/db/conversationRepository.ts`),
  `sentenceRepository` owns the sentence-bank tables and `wordRepository` the
  word-bank tables; feature code never writes SQL.
- `clearServerlessLocalData()` (`src/db/clearLocalData.ts`) wipes serverless
  tables — including sentence and word topics, their items and review logs —
  in one transaction and clears the stored provider keys — it never touches
  auth tokens, the theme preference, or the mode flag.

### 8.5 Serverless LLM provider layer

`src/serverless/` mirrors the backend's LLM architecture on-device:

- `providerRegistry.ts` — the mobile analogue of `llm/registry.py`: maps a
  provider id (`openrouter`, `gemini`, `openai`, `ninerouter`) onto its
  `LLMClient` factory and model discovery. OpenAI-compatible vendors share
  `openAICompatibleClient.ts`; Gemini, with a genuinely different API surface,
  implements `LLMClient` directly in `geminiClient.ts`. The selected provider
  is a persisted setting, never a code change.
- Provider clients (`openrouterClient.ts`, `openAIClient.ts`,
  `nineRouterClient.ts`, …) — direct provider calls with the user's key,
  ordered primary/fallback model chain, XHR-based SSE streaming with the same
  fallback-before-first-event rule, and model discovery (keyless where the
  catalog is public — OpenRouter, 9Router; key-authenticated for Gemini and
  OpenAI).
- `errors.ts` — error hierarchy mirroring `llm/exceptions.py` (retryable vs
  permanent).
- `secureApiKey.ts` — API keys live in the keychain under a dedicated service
  (`com.elearningmobile.serverless`), namespaced per provider, separate from
  auth tokens; they are never written to SQLite, AsyncStorage, or logs.
  Non-secret configuration (selected provider, per-provider primary/fallback
  models) and the per-provider cached model catalogs live in the local
  `settings` table (`settings.ts`, `modelCatalog.ts`; a catalog is refreshed
  only on success so a failed refresh never destroys the cache).
- Local feature services mirror the backend: `topicGeneration.ts`,
  `sentenceGeneration.ts` (real-life sentence bank, below),
  `contextBuilder.ts` / `conversationContext.ts` (identical context shape and
  thresholds), `summarizer.ts` + `summaryTrigger.ts` (same trigger math),
  `suggestions.ts` (exactly three replies), `improvement.ts`.
- `chatStreaming.ts` implements the local turn pipeline
  (`streamServerlessTurn` / `retryServerlessTurn`): user message + `pending`
  assistant slot persisted in one transaction, terminal state persisted before
  delivering the `completed` event, failed rows retryable in place.

**Wiring status**: the serverless pipeline is fully wired and validated — in
serverless mode the chat, new-conversation, history, level and settings screens
operate entirely on the local SQLite + provider-direct stack (server/journey
validation in `SPEC.md` Phase 20), while the runtime mode gate blocks every
server transport.

### 8.6 Text-to-speech

`src/tts/textToSpeech.ts` defines the `TextToSpeechEngine` interface and a
module registry; the UI never imports native modules directly. The Android
implementation (`src/tts/androidSpeech.ts`) adapts the Kotlin native module
`SpeechModule.kt` (`com.elearningmobile.Speech`), which handles engine state,
English voice-data availability (`E_TTS_LANGUAGE_UNAVAILABLE`) and single
pending-promise playback. `useSpeechPlayback` enforces one active playback and
silences on unmount/session switch.

### 8.7 Real-life sentence bank (serverless)

A local, English-only bank of everyday sentences with spaced-repetition
practice. It never calls the Django backend. The Home row exists only in
serverless mode; in server mode `SentenceTopicsScreen` renders an explicit mode
notice and performs zero local reads, while before the persisted mode has been
restored it shows a spinner.

**Store.** `src/db/sentenceRepository.ts` owns every SQL statement for schema
version 6: `sentence_topics`, `sentences`, `sentence_review_log` and the
single-row `srs_config` (migrations in `src/db/migrations.ts`; v6 rebuilds the
sentence tables to replace the old ease/interval columns with FSRS fields). It
provides typed topic CRUD, batch insertion, sentence listing and deletion,
review-state persistence, review logging and due queries (`countDueSentences`,
`countDueSentencesForTopic`, `listDueSentences`). Batch insertion computes
`normalized_text` and silently skips duplicates within a topic; a generated
sentence is due immediately. Deleting a topic cascades to its sentences and log
rows, and `clearServerlessLocalData()` clears all four tables. The same
repository backs the Home due badge and the per-topic due counts. Suspension is
Anki's `suspended` flag, independent of the FSRS state.

**Pure scheduler.** `src/srs/scheduler.ts` adapts the `ts-fsrs` package (the
TypeScript port of the FSRS-6 model Anki ships) instead of hand-rolling a
review algorithm. `reviewSentence(state, grade, now, config)` and
`previewSchedule(state, now, config)` are pure: the clock, the stored row and
the collection config are parameters. The four Anki buttons — **Again / Hard /
Good / Easy** — map to FSRS ratings 1–4, and the practice screen shows each
button's next interval (`1m`, `10m`, `8d`, …) exactly like Anki. Learning steps
are Anki's defaults (`1m 10m` for new cards, `10m` for relearning); graduated
intervals grow through FSRS stability and are capped by the configured maximum
(36500 days, as in Anki). `src/srs/dayBoundary.ts` implements the local **4 a.m.
study-day rollover**: `elapsed_days` is the number of local study days between
reviews, and a graduated card becomes due at the start of its target study day,
so a 1 a.m. review still counts as the previous day. `src/srs/config.ts` holds
the Anki-style defaults; `src/db/srsConfigStore.ts` stores the optimized weight
vector, desired retention, interval cap, fuzz, steps and rollover hour and
exports the revlog rows the offline FSRS optimizer consumes.
`src/srs/session.ts` holds the session rules: only non-suspended cards with
`due_at <= now`, oldest due first, at most 20 cards, practice unlocked at 5
sentences. A card leaves the session only when FSRS graduates it to `review`;
while it is in a learning/relearning step it is requeued at the end (Anki's
learn-ahead behaviour). `src/srs/answerCheck.ts` supplies the word-level diff
and the Good/Again suggestion for dictation; `src/srs/normalize.ts` is the
shared duplicate key.

### 8.8 Word bank (serverless)

A vocabulary bank per learner-created topic (WORD_BANK_V1), the sibling of the
sentence bank. It is serverless-only and never calls the Django backend; the
Home row and the topics screen follow the same mode-gating pattern. The
division of labour is the feature's core rule: **the AI only chooses which
words** belong to the learner's domain; every stored dictionary fact comes from
the Free Dictionary API (`dictionaryapi.dev` — no key, no auth; definitions
originate from Wiktionary, CC BY-SA, credited in Settings).

**Store.** `src/db/wordRepository.ts` owns every SQL statement for schema
version 7: `word_topics` (title, learner-context description, optional
`extra_prompt`), `words` (the dictionary facts stored verbatim as JSON in the
API's own shape — `senses_json` POS groups with definitions/examples and
`phonetics_json` IPA strings — plus `data_source`/`data_status`/`enriched_at`
and the same FSRS card fields as sentences) and `word_review_log` (Anki's
revlog shape, mirroring the sentence log). `normalized_text` is the per-topic
duplicate key (lowercase, trimmed, whitespace-collapsed, surrounding
punctuation stripped — `src/srs/normalizeWord.ts`, deliberately simpler than
the sentence normalizer). `data_status='missing'` marks a word kept after a
transient dictionary error: it is excluded from sessions and due counts until
`fillWordDictionaryData` stores fetched senses and flips it to complete.
`applyWordEnrichment` replaces the senses wholesale and stamps
`data_source='enriched'`/`enriched_at`, never touching phonetics or the FSRS
state.

**Dictionary client.** `src/serverless/dictionaryApi.ts` performs one
`GET /api/v2/entries/en/{word}` per word with an injected `fetch` seam and a
per-word timeout. The pure mapper keeps every sense the API returns (merging
same-POS groups), skips malformed entries, and yields one of three outcomes:
`found` (rows to store), `not-found` (404, empty body, unusable JSON — the word
is dropped) and `unavailable` (429/5xx/network/timeout — transient, the word
survives as a dataless candidate). The API's audio URLs are deliberately
ignored: word audio is device TTS only.

**Generation and enrichment services.** `src/serverless/wordGeneration.ts`
runs one completion that must return ONLY a JSON array of single English words
(base dictionary form, no phrases or inflections); the prompt carries the
topic title, the learner-context description verbatim, the additional prompt,
the requested count (user-typed 1–30, clamped defensively) and up to 100
existing words. After parsing (fenced/prose-tolerant, normalized dedupe), each
chosen word goes through the dictionary client sequentially; found words are
inserted complete, unavailable words as `missing` candidates, not-found words
are dropped, and the summary reports kept-with-data / kept-without-data /
not-found. `parseManualWordInput` shares the same lookup-persist pipeline for
comma-separated manual input. `src/serverless/wordEnrichment.ts` improves one
word's data per completion: the current senses go in as context and the AI
proposes a full replacement in the stored shape; the proposal is returned
WITHOUT writing — the change-review modal on `WordDetailScreen` diffs old vs
new side by side and Apply performs the deterministic repository write while
Cancel writes nothing. Learner-supplied text is wrapped as untrusted
`<learner_context>` data in every prompt.

**Shared session rules.** Words reuse the sentence scheduler, config and
review-log shape unchanged. The one shared-code change is
`src/srs/session.ts` generalized over a minimal `SchedulableItem` shape so
`buildPracticeSession` / `createPracticeSessionState` / `applyPracticeGrade`
serve both kinds (behavior unchanged for sentences); a word with
`data_status='missing'` never enters a session. `src/srs/wordMask.ts` masks
the target word and its documented regular inflections on recall fronts
(first letter + underscores, word boundaries only, presentation-only).
`src/preferences/wordPracticeMode.ts` persists the `auto | dictation | recall`
preference for words; `selectCardMode` is reused as-is, dictation cards speak
the word and pre-suggest Good on an exact or one-typo answer, and recall cards
show the masked meanings.

**Generation service.** `src/serverless/sentenceGeneration.ts` makes one
completion through the existing registry seam (the user's own provider,
resolved by `createProviderClient` + `loadServerlessConfig`) and reads the
learner's CEFR level from the local profile. The prompt carries the topic,
level, requested count (1 / 5 / 10) and up to 50 existing sentences. The parser
tolerates fenced or prose-wrapped JSON, drops entries without a sentence or
meaning, defaults a missing situation to blank, and filters duplicates through
the normalized key; only an empty valid result is fatal. Kept candidates are
persisted in one transaction from the review modal.

**Card modes and screens.** `src/srs/cardMode.ts` maps `auto` to dictation for
`new`/`learning`/`relearning` sentences and recall for `review` sentences;
`src/preferences/practiceMode.ts` persists the `auto | dictation | recall`
preference in AsyncStorage (default `auto`, invalid values fall back to
`auto`). The Settings row is serverless-only and applies to the next card.
`SentencePracticeScreen` builds a due-only session, plays TTS through the shared
speech seam (one playback, silenced on card change or unmount), persists the
scheduler result and an Anki-shaped review-log row (rating, state before the
review, elapsed/scheduled days, stability/difficulty, review duration) after
every grade, and ends with a summary of cards reviewed and
Again/Hard/Good/Easy counts. When nothing is due it shows "All caught up" and
the next due time instead of allowing practice ahead.

### 8.9 Home-screen word widget (serverless, Android)

An Android-only home-screen widget (WORD_WIDGET_V1) showing one word-bank word.
It is serverless-only and offline: React Native pushes a **snapshot** and all
subsequent rendering happens natively with `RemoteViews`, with no network calls
and no database reads after the snapshot is stored.

**Snapshot bridge (JS → native).** `src/widget/widgetSnapshot.ts` is pure and
builds the snapshot from the word bank: it resolves the scope (Collected words
default, one topic, or all topics, falling back to Collected words when the
chosen topic was deleted), filters to eligible words, picks one primary
definition, up to two additional definitions and one example, shuffles
deterministically, applies the
display cap and reports `available` plus an `unavailableReason`
(`server-mode`, `not-configured`, `no-words`, `cleared`). `src/widget/widgetSync.ts`
reads the application mode **first**: in server mode it returns
`available=false, unavailableReason='server-mode'` without touching the word
database. `src/widget/nativeWidget.ts` wraps the single native module
(`syncNativeWidgetSnapshot`), and `src/widget/WordWidgetSync.tsx` (mounted in
`App.tsx`) triggers a sync on mount, on app foreground and after word / topic /
settings mutations, debounced and coalesced per commit so a burst of changes
pushes one snapshot. `src/widget/WidgetLaunchHandler.tsx` consumes a widget's
one-shot launch request exactly once (open a word, the word bank, or the
settings screen — optionally focused on the scope section).

**Native components.** `mobile/android/.../wordwidget/`:
`WordWidgetStore` (last snapshot, per-instance cursor, last-word id, speech
preferences, pending launch, all in `SharedPreferences`), `WordWidgetProvider`
(`AppWidgetProvider` that renders via `WordWidgetRenderer`, routes the action
`PendingIntent`s and owns each instance's cursor), `WordWidgetRenderer` (pure
`pickTier` size rule + `RemoteViews` assembly with `WordWidgetStatus` mapping
each unavailable reason to one card and one action), `WordWidgetSelection`
(pure deck/cursor advance with no immediate repeat), `WordWidgetScheduler` +
`WordWidgetSystemReceiver` (inexact `AlarmManager` rotation; `ACTION_USER_PRESENT`
unlock refresh with a dedupe window; `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`
reschedule + re-render), `WordWidgetTtsService` (+ the transparent
`WordWidgetTtsActivity` fallback when a background service start is blocked) for
one-shot speech using the app's rate/pitch/voice, and `WordWidgetLaunch`
(encodes the deep links into `MainActivity`). The provider is deliberately not
exported; a corrupt or missing snapshot renders the empty/unavailable state
instead of crashing the host.

The renderer derives one tier from the reported dp size (`tierForSize`): ≤ 2
rows is the compact card — word, IPA, speaker and shuffle on one row
(2x1/2x2 use `word_widget_small.xml`), with part of speech on 4x1 and the
definition on 3x1/4x1 (`word_widget_compact.xml`); 3+ rows is the large card
(`word_widget_large.xml`) with up to two further definitions and the example; a
two-column large card omits the example because there is no horizontal room; and
4 columns × 5+ rows adds the topic footer. Missing bounds fall back to the medium
card (`word_widget.xml`). Content is vertically balanced inside the host bounds
and the light card uses an off-white surface. The whole card opens Word detail,
so no duplicate Details icon is rendered.

---

## 9. Testing strategy

- **Backend** (`backend/tests/`, pytest + pytest-django): unit tests for
  provider/fallback/streaming with scripted fake providers, service tests
  (context, window, summarizer, trigger, topics, suggestions, improvement),
  API/integration tests (auth, chat lifecycle, retry, ownership, vocabulary,
  CSV), Celery task tests with `transaction.on_commit` hooks drained manually,
  DB-performance assertions over SQL query counts, secret-handling regression
  tests, and the audit regression suite (`test_audit_regression.py`,
  `test_sse_content_negotiation.py`, `test_server_mode_journey.py`) covering
  the post-MVP fixes (SSE/CSV negotiation, keyless model discovery, one-time
  token refresh, provider strategy wiring). External HTTP is always mocked;
  the test database (`test_elearning`) is isolated from the development
  database.
- **Mobile** (`mobile/__tests__/`, `mobile/src/serverless/__tests__/`): Jest +
  React Native Testing Library with a real-SQL in-memory `sql.js` driver for
  database tests, a scriptable `FakeOpenRouterClient` for LLM seams, and
  in-memory mocks for keychain/AsyncStorage/SQLite/share. Component,
  navigation, streaming-state, mode-isolation, serverless-journey and
  serverless service tests all run without a device (`pnpm test`, `pnpm lint`,
  `pnpm typecheck`). The sentence bank adds schema/repository tests, pure
  scheduler/session/answer-check tests, generation-parser tests, and screen
  tests for topics, topic generation/review, practice cards and mode gating.
  The word bank adds schema/repository tests, dictionary-client tests over an
  injected `fetch`, generation/enrichment parser tests, masking tests and
  screen tests for topics, topic list/search/generation, the review modal,
  manual input, detail, practice cards, mode gating, the Home row and the
  clear-data wipe.
