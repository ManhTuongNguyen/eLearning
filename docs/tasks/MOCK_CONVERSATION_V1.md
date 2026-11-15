# Mock & Custom Conversations (V1)

## 0. Purpose and instructions for the coding agent

This document is a focused **feature task list**. It adds two new ways to start a
conversation to the chat section of the mobile app:

- **Mock conversation** — the AI generates a complete, detailed dialogue from a
  situation, extra information and a chosen length. The generated dialogue becomes a
  real saved conversation.
- **Custom conversation** — the learner writes every message themselves, on both
  sides, with an optional situation that becomes context for future AI replies.

Existing "chat with the AI tutor" keeps working unchanged and stays the first menu
option.

IMPORTANT:

- Do **NOT** restart or re-audit the original MVP (`SPEC.md`).
- Do **NOT** read the whole `SPEC.md` before starting. Read the existing source code
  and the closest features first (`ChatScreen`, `NewConversationScreen`,
  `HistoryScreen`, `db/conversationRepository.ts`, `db/sessionStore.ts`,
  `db/messageStore.ts`, `serverless/topicGeneration.ts`).
- This feature is **serverless only**. The whole implementation lives in `mobile/`.
  **Do NOT change the Django backend.** There is no server-mode endpoint, model or
  screen for this feature; the menu hides both new options in server mode.
- Keep the scope limited to the tasks in this file. Do not perform unrelated
  refactoring.
- Add or update regression tests for **every** task.
- **Every UI task must instruct the agent to use the `ui-ux-pro-max` skill** found at
  `~/.agents/skills/ui-ux-pro-max` before designing the screen, and **every new screen
  must use `ScreenTitleBar`** from `mobile/src/components/ScreenTitleBar`.
- Icons are rendered only through the existing icon seam
  (`mobile/src/components/Icon.tsx`). `more`, `plus`, `trash`, `chat` and `edit`
  already exist — do not import Lucide icons in a screen.
- Mock and custom conversations are **ordinary session rows**. They reuse the existing
  `sessions` / `messages` tables, the Chat screen, History, rename, delete, TTS and
  copy. Only `sessions.kind` distinguishes them.
- **Custom conversations make zero AI requests** (no generation, no grammar
  auto-check, no suggested replies, no improvement). Their Chat view is read-only;
  messages are added only in the builder screen.
- **Mock conversations make exactly 1 or 2 AI requests** — 1 when the chosen target
  length is at most `MOCK_DIRECT_MAX_MESSAGES`, otherwise 1 outline request **plus** 1
  generation request. The budget follows the target the learner picked, never the final
  message count. No other request is made by the creation flow.
- All generated content is **English only**, pitched at the learner's profile level
  (`AUTO` means "infer the level from the request", reusing the pattern of
  `serverless/topicGeneration.ts`).
- Never log or persist the provider API key (`serverless/secureApiKey.ts` owns it).

Priority does not override dependencies: always take the first incomplete
dependency-safe task.

---

# 1. Product definition

## 1.1 The problem

Chat is the app's core, but every conversation starts the same way: a topic hint goes
to the provider, the tutor improvises, and the learner answers one short message at a
time. That is good for free practice and bad for two real learning needs:

1. **Prepare for a specific real conversation** — a job interview, a doctor's visit, a
   negotiation, a first day at work. The learner needs a *whole* dialogue to read,
   not an empty chat where the first reply decides the direction. They also need it
   to contain the questions they are worried about.
2. **Rehearse a dialogue they already know** — a script for a presentation, a
   customer call, an exam answer. There is no AI involved here; the learner needs to
   **type both sides** and keep it readably.

Neither exists today, and the Home "Continue learning" section is a dead-end heading
that only duplicates the Chat/History destinations.

## 1.2 The feature

The Chat screen gets a **conversation-start menu** with three options:

| Option | What happens |
| --- | --- |
| **New conversation** | Unchanged: the existing AI-tutor chat (`NewConversation` screen). |
| **New mock conversation** | A form collects the situation, optional extra information (e.g. questions the learner wants in the dialogue) and an approximate length. The AI generates an outline (only for long conversations) and then a **detailed, alternating dialogue** at the learner's level. The dialogue is saved as a real conversation and opens in Chat. |
| **New custom conversation** | A builder where the learner types every message: a `+` control on the **left** adds an AI (tutor) message, a `+` control on the **right** adds the learner's message. An optional situation is stored on the conversation as context for future AI replies. Saving opens the conversation in Chat, read-only. |

Mock and custom conversations appear in History together with normal chats, each
carrying a small badge (**Mock** / **Custom**) so the list stays legible. The Home
section previously called "Continue learning" is renamed **Conversations**; its two
rows are unchanged.

## 1.3 User journey

```text
Home
  └── Conversations → Conversations row → Chat
        └── Chat header “•••” menu
              ├── New conversation      → NewConversation → Chat
              ├── New mock conversation → MockConversation form
              │     ├── situation (required)
              │     ├── additional information (optional — questions to include)
              │     ├── length target (slider: 8 – 30 messages in steps of 2)
              │     └── Generate
              │           ├── length ≤ 12 → 1 request → Chat (saved conversation)
              │           └── length > 12 → outline request → generation request
              │                             → Chat (saved conversation)
              └── New custom conversation → CustomConversation builder
                    ├── situation (optional, saved as context)
                    ├── “＋ AI message” (left) / “＋ My message” (right)
                    └── Save → Chat (read-only conversation, “Edit” in the header)

History
  └── every conversation, with a Mock / Custom badge when applicable
```

## 1.4 Confirmed product decisions

These decisions were confirmed by the product owner and are binding for this task
list.

| Decision | Choice |
| --- | --- |
| Application mode | **Serverless only** — local SQLite + the user's own provider key. No Django changes. The menu shows only "New conversation" in server mode. |
| Home section | The `Continue learning` heading is **renamed to `Conversations`**; its two rows (Conversations, History) stay as they are. |
| Length unit | The length is the **total number of messages** in the generated dialogue (learner + AI). |
| Length input | A **slider**, not presets: **8 to 30 messages in steps of 2**, default 12. The current number is shown live; when it passes 12 a small note states that the generation will consume **2 AI requests**. |
| Length semantics | The slider value is an **approximate pacing target, not a cap**. A response may be up to 20% shorter, but there is deliberately **no upper turn limit**: the AI keeps every useful follow-up needed for depth. The UI always labels it `About N messages`, and no screen claims an exact number. |
| Outline split | At **most 12 messages** → a single generation request. **More than 12** → one **outline** request, then one **generation** request that follows the outline. |
| Question flow | The questions come from the side that would ask them in real life: a **job interview** → the AI asks; a **doctor's visit** → the learner asks. The outline decides which side leads, and the prompt follows the situation instead of assuming the AI always interviews. |
| Custom conversation | **Fully manual, zero AI requests.** An optional situation field is saved and feeds future AI replies as conversation context. |
| Custom conversation in Chat | **Read-only**: the composer is hidden and the header context menu offers **Edit conversation**, which reopens the builder. |
| Storage | Mock and custom conversations are **normal sessions** with a `kind` column; the dialogue messages live in the existing `messages` table. |
| Badges | History rows and the Chat topic bar show a **Mock** or **Custom** pill **on the same line as the conversation title** (never a separate column, row or wrapped line); normal chats show nothing. |
| Level | Prompts use the learner's profile level (`getLearningProfile`), with the same `AUTO` inference branch as the other serverless prompts. |
| Menu placement | The Chat header's right action becomes a **`•••` menu button** opening an anchored context menu for conversation actions. |

Additional design decisions taken for this task list (keep them unless a task says
otherwise):

- The menu uses the shared **anchored `ContextMenu` popover** beside the `•••` trigger,
  with a dismissible backdrop and Android-back dismissal.
- A session's **situation** is stored in the existing `sessions.topic` column and the
  extra mock information in `sessions.topic_hint`, because
  `serverless/conversationContext.ts` already feeds both into later AI replies. No new
  situation column is needed.
- Session **titles** come from the generated outline / the learner (custom), and stay
  editable through History's existing rename.
- Mock conversations behave exactly like a normal chat **after** creation: the learner
  can keep chatting and every existing message action works.
- The builder's add controls are labelled **"AI message"** and **"My message"** and
  append to the bottom of the list (bubble sides follow the Chat convention: AI left,
  learner right).

---

# 2. Technical specification

## 2.1 Local schema (migration version 15)

Append `MIGRATION_015` to `mobile/src/db/migrations.ts` (append-only; never edit
shipped migrations). The current schema version is 14.

```sql
ALTER TABLE sessions ADD COLUMN kind TEXT NOT NULL DEFAULT 'chat'
  CHECK (kind IN ('chat', 'mock', 'custom'));
ALTER TABLE sessions ADD COLUMN mock_brief_json TEXT;
CREATE INDEX idx_sessions_kind ON sessions (kind);
```

- Existing rows become `kind = 'chat'` through the column default — no backfill is
  needed.
- `mock_brief_json` is nullable and holds the mock generation provenance as JSON:
  `{ "brief": { ... }, "outline": { ... } | null, "requests": 1 | 2 }`. It is never
  read for rendering the dialogue (the dialogue is the `messages` rows); it exists so a
  generated conversation stays explainable and testable.
- `LocalSession` gains `kind: SessionKind` and `mock_brief_json: string | null`.
  `NewLocalSession` gains optional `kind` and `mock_brief_json`.
  `SessionKind = 'chat' | 'mock' | 'custom'` is exported from `db/types.ts`.
- The database layer treats `mock_brief_json` as an **opaque string**; parsing it into
  `{ brief, outline, requests }` belongs to the mock module (§2.3) so storage and prompt
  contracts stay separate. A malformed value therefore never breaks a session read.
- Any unknown/missing `kind` value read from the database is coerced to `'chat'`.

## 2.2 Session and message stores

`mobile/src/db/sessionStore.ts`:

- `SESSION_COLUMNS` includes `kind, mock_brief_json`; `mapSession` maps them with the
  safe `'chat'` fallback.
- `insertSession` writes `kind` (default `'chat'`) and `mock_brief_json` (default
  `NULL`) and returns them.
- Listing order is unchanged (most recently updated first).

`mobile/src/db/conversationRepository.ts`:

- `createConversationWithMessages(input, turns)` — **one transaction**: insert the
  session, then append every turn through `appendMessage` inside the same transaction
  so sequences are `1..N`, then touch `updated_at`. Resolves the session and the
  persisted messages; any failure rolls everything back (no orphan session, no partial
  dialogue).
- `replaceMessages(sessionId, turns)` — **one transaction**: delete the session's
  messages and append the new list with fresh sequences (`1..N`). Used when editing a
  custom conversation. The session row, its `kind`, `topic`, title and history
  metadata survive.
- Both accept `NewRepositoryMessage[]`-shaped turns (`role`, `content`, optional
  `status`), so callers never write SQL.

## 2.3 Mock brief and length model (pure module)

`mobile/src/conversation/mockBrief.ts` — pure (no storage, no clock, no network).
This module owns the mock domain types; `db/types.ts` stores the brief as a raw string
only.

Constants (single named values, not ranges):

| Constant | Value | Meaning |
| --- | --- | --- |
| `MOCK_MIN_MESSAGES` | `8` | slider minimum (6 is an acceptable alternative if a shorter rehearsal is wanted; 8 keeps at least four turns) |
| `MOCK_MAX_MESSAGES` | `30` | slider maximum |
| `MOCK_LENGTH_STEP` | `2` | slider step; lengths stay **even** so the dialogue ends on a learner turn |
| `MOCK_DEFAULT_LENGTH` | `12` | value the slider starts at |
| `MOCK_DIRECT_MAX_MESSAGES` | `12` | at or below → one request; above (14+) → outline + generation |
| `MOCK_TURN_TOLERANCE` | `0.2` | accepted turn count must reach 80% of the target; there is no upper limit and generated turns are never trimmed |
| `MOCK_MIN_DETAILED_ANSWER_WORDS` | `80` | minimum guidance for substantive answering turns; there is no per-turn maximum |
| `MOCK_MAX_EXTRA_INFO_CHARS` | `600` | additional-information input cap |
| `MOCK_MAX_SITUATION_CHARS` | `400` | situation input cap |
| `MOCK_REQUESTS_RETRY` | `1` | one retry per failing request |
| `CUSTOM_MAX_MESSAGES` | `40` | ceiling for a manually built dialogue |

Types:

```ts
export interface MockBrief {
  /** The learner's situation/prompt, verbatim (trimmed). */
  situation: string;
  /** Questions or details the learner wants inside the dialogue (may be ''). */
  additionalInformation: string;
  /**
   * Target total messages — even, between MOCK_MIN_MESSAGES and MOCK_MAX_MESSAGES.
   * Approximate: the dialogue must reach 80% of the target but may exceed it by any amount.
   */
  length: number;
}

export interface MockOutline {
  title: string;
  scene: string;
  learner_role: string;
  ai_role: string;
  goal: string;
  /**
   * Which side leads with questions in this situation.
   * "I have a job interview" → 'assistant' (the AI interviews the learner).
   * "I am going to the doctor" → 'user' (the learner asks the doctor).
   * Negotiation, small talk, catching up → 'both'.
   * These are contextual examples, not fixed role-name mappings: if the learner is
   *   the interviewer or doctor, the sides reverse.
   */
  question_asker: 'assistant' | 'user' | 'both';
  beats: string[];
  questions_to_cover: string[];
}

export interface MockTurn {
  role: 'user' | 'assistant';
  content: string;
}
```

- `snapMockLength(value)` — rounds to the nearest multiple of `MOCK_LENGTH_STEP` and
  clamps to `[MOCK_MIN_MESSAGES, MOCK_MAX_MESSAGES]`. The slider and the brief both go
  through it, so an odd or out-of-range value can never reach a prompt.
- `normalizeMockBrief(input)` — trims both texts, clamps them to the character caps,
  rejects an empty `situation`, and snaps `length` with `snapMockLength`. Returns a value
  object or throws a `MockBriefError` with a readable message.
- `requestsForLength(length)` — `1` when `length <= MOCK_DIRECT_MAX_MESSAGES`, else `2`.
  The form uses it for the live two-request hint **while the slider moves**, before
  anything is generated.
- `buildMockOutlineSystemPrompt()` / `buildMockOutlineUserPrompt(brief, level)` and
  `buildMockConversationSystemPrompt()` / `buildMockConversationUserPrompt(brief, outline, level)`
  — JSON-only instructions, English only, level-appropriate language, with the `AUTO`
  branch (`"The learner's English level is unknown; infer an appropriate level ..."`).
  The **detail requirements** are explicit in the generation prompt:
  - **approximately** `length` turns — treat the number as a pacing target, never a
    maximum: the dialogue must reach 80% of the target but may exceed it by any amount
    when depth or natural follow-up needs more turns. Always alternate and always
    **start with the AI**; prefer ending on the learner's turn, but a closing AI line is
    acceptable; never pad with filler turns just to reach the number;
  - **the questions come from the side that would ask them in real life.** The prompt
    names both roles and gives the rule plus worked examples: a **job interview** → the
    AI is the interviewer and asks about experience, skills and motivation, while the
    learner answers; a **doctor's visit** → the learner is the patient and asks about
    symptoms, causes and treatment, while the AI (the doctor) answers and asks only
    short clarifying questions; a negotiation or customer-support call → both sides ask;
    small talk → both. The outline's `question_asker` is passed into the prompt, and the
    AI must **not** be forced to ask questions when the situation gives that role to the
    learner;
  - the question-leading side asks only when a question advances a substantive topic or
    obtains necessary clarification; it is **not** forced to end every turn with a
    question. The **answering side** gives a deep answer: direct response,
    step-by-step mechanism/reasoning, concrete
    example, trade-offs/alternatives, when to choose each option, practical effects,
    edge cases and common mistakes where relevant. A substantive answer normally has at
    least `MOCK_MIN_DETAILED_ANSWER_WORDS` words and has **no maximum length**;
  - technical comparison answers must go beyond definitions (for example, `git merge`
    vs `git rebase` covers history shape, commands/workflow, collaboration trade-offs,
    conflicts and the risk of rebasing shared history);
  - concrete specifics (names, places, numbers, times, examples), no stage directions,
    no asterisks, no bullet lists, no placeholders like `[Your name]`, no meta
    commentary, no duplicated phrasing;
  - both speakers stay fully in character and treat the situation as actually happening.
    The outline, title and spoken dialogue never call it a mock, practice, rehearsal,
    role-play, simulation, exercise or lesson. The first turn opens exactly as a real
    person would (for example, a real interviewer greets briefly and asks the first
    interview question instead of announcing a "mock technical interview");
  - stop immediately after the last substantive answer. Never add a debrief, performance
    evaluation, praise, readiness/confidence question, practice summary, offer to
    continue or reciprocal thank-you exchange. A closing line is allowed only when it
    carries necessary real-world next steps/instructions and does not trigger an empty
    reply;
  - every item of `additionalInformation` must appear as a question or point **spoken by
    the side that would raise it** in that situation (when present);
  - when an outline is supplied, its beats and questions drive the order.
- `parseMockOutline(raw)` — tolerates fenced/prose-wrapped JSON (reuse the
  `extractJsonObject` technique from `serverless/topicGeneration.ts`); normalizes
  strings, drops empty beats, and coerces only explicit side aliases for
  `question_asker` (`'assistant'`/`'ai'`/`'tutor'` → `'assistant'`,
  `'user'`/`'learner'`/`'me'` → `'user'`, anything else or missing → `'both'`). Semantic
  role names such as `'interviewer'`, `'doctor'` and `'patient'` are contextual and
  therefore never mapped to a fixed side. A missing/empty `title`, `beats` or
  `questions_to_cover` is a contract violation (`MockContractError`).
- `parseMockConversation(raw, targetLength)` — returns `MockTurn[]`; accepts a bare
  array or `{ "turns": [...] }`, coerces `'ai'`/`'assistant'`/`'tutor'` to `assistant`
  and `'learner'`/`'user'`/`'me'` to `user`, trims each turn's whitespace (never its
  wording), drops empty turns, and validates:
  - roles strictly alternate and the first turn is `assistant`;
  - `isAcceptableTurnCount(actual, target)` — `actual` between
    `round(target * (1 - MOCK_TURN_TOLERANCE))` and
    `round(target * (1 + MOCK_TURN_TOLERANCE))`, i.e. 6–10 turns for a target of 8 and
    16–24 for a target of 20. **The parsed count is kept as generated** — turns are
    never trimmed down to the target or padded up to it. Parity is not enforced: an
    odd count (ending on an AI line) is valid;
  - every `role` is valid and every `content` is non-empty.
  Any violation raises `MockContractError` (the service retries once).
  `isAcceptableTurnCount` is exported for tests.

## 2.4 Mock generation service

`mobile/src/serverless/mockConversation.ts` (no React, no direct HTTP):

```ts
export async function generateMockConversation(
  complete: CompleteFn,
  input: { brief: MockBrief; level: EnglishLevel },
): Promise<{
  title: string;
  topic: string;
  turns: MockTurn[];
  outline: MockOutline | null;
  requests: 1 | 2;
}>;
```

Flow:

1. `requestsForLength(brief.length)` decides the path.
2. **Short path** (`length <= 12`): one generation request containing the brief only.
3. **Long path**: one **outline** request, then one **generation** request that embeds
   the outline.
4. Each request gets **one retry** (`MOCK_REQUESTS_RETRY`) when the response is
   unparseable or violates the contract; a second failure raises
   `MockGenerationError` with a learner-readable message. Provider errors pass through
   the normalized error contract (`serverless/errors.ts`) unchanged.
5. `title` and `topic` come from the parsed conversation payload (the outline's title
   is the fallback); `topic` is a one-sentence scene summary suitable for the Chat
   topic bar.
6. Nothing is persisted here. `complete` is the only network seam; no client is
   constructed in this module.

`createServerlessMockSession(db, complete, input)` (same module):

- Reads the profile level with `getLearningProfile(db)`.
- Calls `generateMockConversation`.
- Persists **atomically** through `LocalConversationRepository.createConversationWithMessages`
  with `kind: 'mock'`, `title`, `topic` (generated scene summary), `topic_hint`
  (the brief's additional information), `learning_level` (profile level) and
  `mock_brief_json` (`{ brief, outline, requests }`).
- Returns `{ session, turns }`. A generation failure leaves **no** session behind.

## 2.5 Custom conversation model

No AI module exists for this feature — that is the point. Only persistence and UI:

- Create: session `kind: 'custom'`, `title` (learner input, default
  `"Custom conversation"`), `topic` (optional situation text), `topic_hint: ''`,
  `learning_level` (profile level, for consistency), then all turns in the same
  transaction.
- Edit: keep the session row (id, kind, title, topic) and call
  `replaceMessages(sessionId, turns)`.
- Because the situation is stored in `sessions.topic`, `serverless/conversationContext.ts`
  already passes it to future AI replies — no extra plumbing is added in V1.
- Validation: at least 2 turns; every turn non-empty; at most
  `CUSTOM_MAX_MESSAGES = 40` turns; the first turn may be either role but the list must
  not contain two consecutive turns of the same role once **Save** is pressed (the
  builder prevents it while editing: adding a message is only offered for the role that
  does not repeat the last turn).

## 2.6 UI specification

All three tasks below (menu, mock form, builder) are **UI tasks**: open the
`ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max` first, choose layout,
hierarchy, states and accessibility behaviour there, then keep the surrounding code
style. Every new screen uses `ScreenTitleBar`; the sheet is not a screen.

### 2.6.1 Conversation actions menu (`ConversationStartMenu`)

- Anchored popover using the shared `ContextMenu`, opened beside the Chat header's `•••`
  trigger and dismissed by its backdrop or Android back.
- Three creation rows with semantic icons:

  | Title | Description |
  | --- | --- |
  | New conversation | Chat with the AI tutor about a topic or your questions. |
  | New mock conversation | Let the AI write a detailed dialogue from a situation. |
  | New custom conversation | Type both sides of a dialogue yourself. |

- In server mode only **New conversation** is listed (no dead controls).
- For an open custom conversation, **Edit conversation** is the first row and reopens
  that session in the custom builder.
- testIDs: `conversation-menu`, `conversation-menu-backdrop`,
  `conversation-menu-edit`, `conversation-menu-new`, `conversation-menu-mock`,
  `conversation-menu-custom`.

### 2.6.2 Mock conversation form (`MockConversationScreen`)

- `ScreenTitleBar` title **"New mock conversation"**, back button.
- Fields, top to bottom:
  1. **Situation** — required, multiline (4 lines visible), character guidance from
     `MOCK_MAX_SITUATION_CHARS`, placeholder:
     `I am a software developer preparing for an interview. Help me get ready for a conversation about AI.`
  2. **Additional information** — optional, multiline, placeholder:
     `Questions you want in the conversation, one per line. e.g. What experience do you have with machine learning?`
  3. **Length** — a **slider** from `MOCK_MIN_MESSAGES` to `MOCK_MAX_MESSAGES` with
     `MOCK_LENGTH_STEP`, starting at `MOCK_DEFAULT_LENGTH`. Show the current value as a
     prominent label with the word **About** (`About 16 messages`), the range ends as
     small labels (`8` … `30`), and a caption explaining the count covers **both**
     speakers and is approximate. Sliding updates the value live (no "apply" step); only
     even values are reachable. No copy anywhere may promise an exact number of messages.
  4. **Two-request hint** — driven by `requestsForLength`, not by a hard-coded
     comparison. Below the threshold show the quiet baseline `1 AI request`; the moment
     the slider passes `MOCK_DIRECT_MAX_MESSAGES` (14 and up) a small muted note appears
     next to the value: `This length needs 2 AI requests: an outline first, then the
     conversation.` It must appear and disappear as the handle moves and must never
     disagree with what the service actually does. The budget follows the **target**, so
     a target of 12 that ends up generating 14 messages still costs one request.
  5. **Generate conversation** — primary action, disabled while the situation is empty
     or generation is running.
- Provider not configured (`loadServerlessConfig()` returns null): a notice with a
  link that opens `AIProviderSettings`; the Generate action stays disabled.
- Progress: while running show the step — `"Writing an outline…"` then
  `"Writing the conversation…"` (single-request path shows only the first label as
  `"Writing the conversation…"`).
- Errors: inline banner with the normalized message; the form keeps every input and
  offers **Try again** (a second press starts a fresh generation; it never double-starts
  while one is running).
- Success: `navigation.replace('Chat', { sessionId })` so back never returns to a
  submitted form.
- Leaving the screen aborts the UI (results are ignored; no session is written because
  persistence happens after generation resolves).
- testIDs: `mock-situation-input`, `mock-extra-input`, `mock-length-slider`,
  `mock-length-value`, `mock-request-hint`, `mock-generate`, `mock-progress`,
  `mock-error`.

### 2.6.3 Custom conversation builder (`CustomConversationScreen`)

- `ScreenTitleBar` title **"Custom conversation"** (edit mode: **"Edit conversation"**),
  back button, with a **Save** action in the header or as a sticky primary button at the
  bottom.
- Header fields: **Situation (optional)** (multiline, 2–3 lines, hint that it becomes
  context for later AI replies) and **Title** (optional, defaults to
  `Custom conversation`).
- Message list, newest at the bottom, bubbles aligned like Chat (AI **left**, learner
  **right**). Each bubble:
  - shows its role label (`AI` / `You`),
  - is an inline editable multiline `TextInput` when focused,
  - has a delete control (`trash` icon) on its free side,
  - has a sequence hint only in the accessibility label (no visible numbers).
- Boundary between list and add controls: an **add bar** with two buttons —
  **`＋ AI message`** on the **left** and **`＋ My message`** on the **right**. The
  button for the role that would repeat the last turn is **disabled** (with
  `accessibilityState.disabled`), so the saved dialogue always alternates.
- The list scrolls; the add bar sits directly above the keyboard-safe container
  (`KeyboardAvoidingView`, Android default).
- Empty state: "No messages yet. Add the AI's first line on the left."
- Save is disabled when: fewer than 2 messages, any message is blank after trimming,
  or a save is already running.
- Saving an existing conversation replaces the messages atomically and returns to
  `Chat` with `navigation.replace('Chat', { sessionId })`.
- **Zero AI calls**: this screen never loads the provider config, never imports
  `createProviderClient`, and never calls `complete`.

## 2.7 Chat screen behaviour per kind

`mobile/src/screens/ChatScreen.tsx`:

- Header right becomes the menu trigger (`Icon name="more"`, testID `chat-open-menu`);
  the previous inline "New" text link is removed and its existing tests are updated.
- The no-session landing's primary action opens the **same sheet** (testID
  `chat-start-new` keeps working, now opening the sheet).
- The topic bar shows a `ConversationKindBadge` for `kind !== 'chat'`, **inline on the
  title line** (the title truncates, the badge keeps its size), and is unchanged
  otherwise.
- For `kind === 'custom'`:
  - the composer and its send action are **not rendered**;
  - the header context menu gains an **Edit conversation** action that opens
    `CustomConversation: { sessionId }` (there is no separate Edit button);
  - `MessageActionsMenu` receives `aiActionsEnabled={false}` so **Improve my English**
    and **Suggest replies** are not offered (Copy / Select text / Read aloud remain);
  - grammar auto-check is **not** run for this session (no requests in the background);
  - an empty conversation shows "Add messages in the editor." instead of "Say hello…".
- Mock and normal chats keep every existing behaviour, including sending, streaming,
  grammar auto-check, improvements, suggestions and TTS.

## 2.8 File map (expected)

```text
mobile/src/db/migrations.ts                     (append MIGRATION_015)
mobile/src/db/types.ts                          (SessionKind, kind, mock_brief_json, parsers)
mobile/src/db/sessionStore.ts                   (kind + mock_brief_json columns)
mobile/src/db/conversationRepository.ts         (createConversationWithMessages, replaceMessages)
mobile/src/conversation/mockBrief.ts            (pure: constants, brief, prompts, parsers)
mobile/src/serverless/mockConversation.ts       (1–2 request generation + local persistence)
mobile/src/components/ConversationStartMenu.tsx (bottom-sheet menu)
mobile/src/components/ConversationKindBadge.tsx (Mock / Custom pill)
mobile/src/components/MessageActionsMenu.tsx    (aiActionsEnabled gate)
mobile/src/screens/MockConversationScreen.tsx   (situation + information + length form)
mobile/src/screens/CustomConversationScreen.tsx (manual builder)
mobile/src/screens/ChatScreen.tsx               (menu trigger, kind-aware read-only mode)
mobile/src/screens/HistorySessionRow.tsx        (kind badge)
mobile/src/screens/HomeScreen.tsx               (section rename)
mobile/src/navigation/types.ts                  (routes + prop types)
mobile/src/navigation/MainNavigator.tsx         (register both screens)
mobile/src/guide/types.ts, guideContent.ts      (guide entry)
mobile/src/db/clearLocalData.ts                 (verify only — sessions are already wiped)
```

---

# 3. Rules

## Rule 1 — Serverless only

No change to `backend/`. Generation goes directly to the configured provider with the
user's own key (`createProviderClient` / `complete`). The menu hides the two new options
in server mode.

## Rule 2 — One kind, one behaviour

`sessions.kind` is the single source of truth. Screens branch on `kind`, never on
title/ID heuristics. `'chat'` is the default for every existing and newly created
normal conversation.

## Rule 3 — Request budget is exact and visible

Mock creation costs **1 request** at `length <= 12` and **2 requests** above it, where
`length` is the **target** the learner picked (an approximate count never changes the
budget). The slider drives a live note that switches to "2 AI requests" the moment the
value passes `MOCK_DIRECT_MAX_MESSAGES`, so the cost is visible before the learner
presses Generate. Custom conversations cost
**0 requests**, including background features (no grammar auto-check, no suggestions,
no improvement).

## Rule 4 — Detail, not filler

A generated dialogue must be **detailed**, and its questions must come from the side
that would ask them in real life (job interview → the AI asks, doctor's visit → the
learner asks). Questions appear only when they advance a substantive topic; no side is
forced to end every turn with one. The answering side responds in depth and adds facts
of its own. After the final substantive answer, the dialogue stops without a debrief,
readiness check, practice summary or reciprocal thank-you exchange. Every turn is a
full, plausible sentence written at the learner's level. One-word turns, placeholders,
stage directions and repeated phrasing are contract violations.

## Rule 5 — Atomic persistence

A conversation is written only after it is fully available: one transaction for the
session plus all messages. A failed generation leaves nothing behind; a failed edit
leaves the previous messages intact.

## Rule 6 — Same conversation, same tools

Mock and custom conversations are ordinary sessions: they appear in History, can be
renamed and deleted, and their messages are selectable and readable aloud. Nothing
about the existing chat pipeline is forked.

## Rule 7 — UI consistency

Every new screen uses `ScreenTitleBar`. Before implementing a screen, use the
`ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max` for layout, hierarchy, states
and accessibility, then keep the surrounding code style. Icons go through the icon
seam.

## Rule 8 — No secrets, no Vietnamese

Never log or persist the API key. No Vietnamese string is added anywhere.

---

# 4. Tasks

Priority does not override dependencies: always take the first incomplete
dependency-safe task.

## TASK-MC-001 — Schema version 15: session kind and mock provenance

Status: `[x]`

Priority: `P1`

### Requirements

- Append `MIGRATION_015` to `mobile/src/db/migrations.ts` with the DDL from §2.1
  (`kind` column with its CHECK, nullable `mock_brief_json`, `idx_sessions_kind`).
  Keep it append-only and atomic.
- Export `SessionKind = 'chat' | 'mock' | 'custom'` from `mobile/src/db/types.ts` and
  extend `LocalSession` / `NewLocalSession` with `kind` and `mock_brief_json`
  (§2.1). Coerce unknown/missing `kind` values to `'chat'` when reading.
- Update `mobile/src/db/sessionStore.ts` to read and write both new columns, defaulting
  `kind` to `'chat'` and `mock_brief_json` to `NULL`.
- Confirm `mobile/src/db/clearLocalData.ts` already wipes these rows through
  `DELETE FROM sessions`; update its docstring if the new column deserves a mention.

### Acceptance criteria

- A fresh database reaches `SCHEMA_VERSION` (15) with the `kind` column, the nullable
  `mock_brief_json` column and `idx_sessions_kind`.
- A database created at version 14 migrates to 15 with every existing session still
  present and reading `kind = 'chat'`.
- Inserting a session without a kind stores `'chat'`; inserting `'mock'` / `'custom'`
  round-trips.
- An invalid stored kind string is read as `'chat'`; a malformed `mock_brief_json`
  string never breaks a session read (it is returned verbatim, parsed later by the mock
  module).
- Clearing local data still removes every session (including mock/custom ones).
- Tests cover fresh install, upgrade from 14, defaults and round-trip.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-002 — Atomic conversation writing

Status: `[x]`

Priority: `P1`

### Requirements

- Add to `mobile/src/db/conversationRepository.ts`:
  - `createConversationWithMessages(input: NewLocalSession, turns: NewRepositoryMessage[])`
    — one transaction inserting the session and appending every turn (§2.2), returning
    `{ session, messages }`.
  - `replaceMessages(sessionId: number, turns: NewRepositoryMessage[])` — one
    transaction that deletes the session's messages and appends the new list with
    sequences restarting at 1, returning the persisted messages.
- Both must reuse `sessionStore` / `messageStore` helpers inside the caller's
  transaction (no nested transactions, no SQL in the repository beyond these calls).
- A missing session in `replaceMessages` resolves to `null` (or throws a typed error —
  pick one and test it) and writes nothing.
- Keep the existing methods untouched.

### Acceptance criteria

- `createConversationWithMessages` persists the session's `kind`, `title`, `topic`,
  `topic_hint`, `learning_level` and `mock_brief_json` exactly as given, plus all turns
  with sequences `1..N` in order.
- A failure while appending (e.g. a message with an invalid role) rolls the whole
  operation back: no session row and no message rows remain.
- `replaceMessages` replaces the previous list completely (no leftovers, no duplicate
  sequences) and leaves the session row and its metadata intact.
- Replacing with an empty list is allowed by the store (the UI enforces the minimum).
- Tests use the in-memory driver and cover success, rollback, replacement and the
  missing-session case.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-003 — Mock brief, length model, prompts and parsers

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/conversation/mockBrief.ts` per §2.3: the constants table, the
  `MockBrief` / `MockOutline` / `MockTurn` types (defined **once**, here),
  `normalizeMockBrief`, `snapMockLength`, `parseMockBriefJson`, `requestsForLength`,
  the four prompt builders and
  `parseMockOutline` / `parseMockConversation` / `isAcceptableTurnCount`.
- The module is pure: no storage, no clock, no network, no React.
- JSON extraction must tolerate code fences and surrounding prose (same technique as
  `serverless/topicGeneration.ts`).
- The generation prompt must state every detail requirement from §2.3, including the
  **approximate** target turn count (80% minimum, no upper limit, never padded with filler
  just to hit the number), the alternate-roles-starting-with-the-AI rule, deeply detailed
  answers with no word ceiling, "no placeholders / no stage directions", and that each
  item of `additionalInformation` appears as a real question in the dialogue.
- The prompts must carry the **question-flow rule** of §2.3: work out who would ask in
  the real situation and put the questions there, spelling out at least the job
  interview (the AI asks) and the doctor's-visit (the learner asks) examples. The
  outline prompt emits `question_asker`; the generation prompt receives it and follows
  it.
- Prompts include the learner level with the `AUTO` inference branch.

### Acceptance criteria

- `snapMockLength`: `7 → 8`, `9 → 8`, `13 → 14`, `29 → 30`, `31 → 30`, `4 → 8`.
- `normalizeMockBrief`: trims text, rejects an empty situation with a typed error,
  clamps text to its character cap and snaps an odd or out-of-range length into
  `[8, 30]` in steps of 2.
- `requestsForLength(8) === 1`, `requestsForLength(12) === 1`,
  `requestsForLength(14) === 2`, `requestsForLength(30) === 2`.
- Prompt builders: the generation prompt contains the situation verbatim, the length,
  the word bounds, the question-flow rule and — when supplied — the outline's
  `question_asker`, beats and questions; the interview example instructs the AI to ask
  and the doctor's-visit example instructs the learner to ask; the system prompt is
  JSON-only; `AUTO` produces the inference instruction and a concrete level names that
  level.
- `parseMockBriefJson`: a stored `{ brief, outline, requests }` object round-trips;
  malformed JSON and a non-object payload return `null` without throwing.
- `parseMockOutline`: valid JSON; fenced JSON; prose-wrapped JSON; missing title / empty
  beats / empty questions raise a contract error; extra fields ignored;
  `question_asker` normalizes explicit side aliases (`'ai'` → `'assistant'`, `'learner'`
  → `'user'`), while semantic role names (`'interviewer'`, `'doctor'`, `'patient'`) and
  missing values normalize to `'both'` rather than assuming which side the learner is.
- `parseMockConversation`: valid `{ "turns": [...] }`; bare array; `'ai'`/`'learner'`
  role synonyms normalized; empty turns dropped; non-alternating roles rejected;
  a conversation not starting with `assistant` rejected; an empty `content` rejected;
  a count below 80% of the target rejected; any count at or above that floor returned
  **exactly as generated** with no upper limit (no trimming to the target, no padding);
  unparseable text rejected.
- `isAcceptableTurnCount`: target 20 accepts 16, 25 or 100 and rejects 15; target 8
  accepts 6, 11 or 40 and rejects 5.
- No HTTP client or storage is touched.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-004 — Mock conversation generation service

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/serverless/mockConversation.ts` with
  `generateMockConversation(complete, { brief, level })` per §2.4.
- Short path (`length <= MOCK_DIRECT_MAX_MESSAGES`): one generation request.
- Long path: one outline request, then one generation request whose prompt embeds the
  parsed outline.
- Retry each failing request once (`MOCK_REQUESTS_RETRY`); a second failure raises
  `MockGenerationError` with a learner-readable message. Provider errors keep their
  normalized shape.
- `complete` is the only network seam; the module constructs no HTTP client and knows
  nothing about React or storage.
- Return `{ title, topic, turns, outline, requests }` with `requests` equal to
  `requestsForLength(brief.length)`.

### Acceptance criteria

- Tests (fake `complete`) cover:
  - short path makes exactly **one** request and returns the parsed turns;
  - long path (e.g. 20) makes exactly **two** requests, the second prompt containing the
    outline's title, beats and `question_asker`;
  - `requests` is 1 for 8/10/12 and 2 for 14/16/30;
  - a contract-violating first response is retried once and the retry's result is
    returned;
  - two failures raise `MockGenerationError` and no partial result is returned;
  - a provider rejection surfaces as the normalized error (not swallowed).
- The returned turns alternate, start with `assistant`, contain no empty content, and
  their count sits inside the tolerance band instead of being forced to the target.
- `title`/`topic` come from the payload, falling back to the outline when the payload
  omits them.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-005 — Persist a generated mock conversation

Status: `[x]`

Priority: `P1`

### Requirements

- Add `createServerlessMockSession(db, complete, input)` to
  `mobile/src/serverless/mockConversation.ts` per §2.4: read the profile level with
  `getLearningProfile`, generate, then persist atomically through
  `createConversationWithMessages` with `kind: 'mock'`, the generated title/topic, the
  brief's additional information in `topic_hint`, the profile level and
  `mock_brief_json = { brief, outline, requests }`.
- Resolve `{ session, turns }`; generation or persistence failures leave the local
  database exactly as before.

### Acceptance criteria

- Tests (in-memory database + fake `complete`): a successful run creates exactly one
  session with `kind = 'mock'`, the expected title/topic, `topic_hint` equal to the
  additional information, the profile level and a parseable `mock_brief_json`; its
  messages equal the generated turns in order.
- A generation failure creates no session and no messages.
- A learner at `AUTO` still gets a level-appropriate prompt (assert the inference line
  reached the request) and the session stores `AUTO`.
- Request count is unchanged (1 or 2) and no extra provider call is made while saving.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-006 — Routes and the conversation-start menu

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the sheet, and keep the surrounding Chat header pattern.**

### Requirements

- Add routes and prop types in `mobile/src/navigation/types.ts` and register the
  screens in `mobile/src/navigation/MainNavigator.tsx`:
  `MockConversation: undefined` and `CustomConversation: { sessionId?: number } | undefined`.
  Both must stay valid parameterless deep-link targets for the guide.
- Create `mobile/src/components/ConversationStartMenu.tsx` per §2.6.1: an anchored
  context-menu wrapper with the three described rows, server-mode gating and documented
  testIDs. It reports the selected option upward and closes on a backdrop tap and
  Android back.
- In `mobile/src/screens/ChatScreen.tsx`:
  - replace the header's inline **New** link with the `•••` menu trigger
    (testID `chat-open-menu`) rendering `Icon name="more"`;
  - make the no-session primary action (`chat-start-new`) open the same sheet;
  - wire the three options to `NewConversation`, `MockConversation` and
    `CustomConversation`.
- Both new routes must be reachable now (the screens themselves arrive in
  TASK-MC-007/008; a minimal placeholder screen may be registered and replaced there).
- Update the existing Chat tests that assert the inline "New" link.

### Acceptance criteria

- Tapping `chat-open-menu` opens the context menu; a backdrop tap and Android back close
  it.
- Selecting **New conversation** navigates to `NewConversation`; **New mock
  conversation** to `MockConversation`; **New custom conversation** to
  `CustomConversation` (each with the sheet dismissed).
- In serverless mode all three rows are listed; in server mode only **New
  conversation** is listed and no mock/custom navigation is possible.
- The popover is an accessibility modal (`accessibilityViewIsModal`) and every row is a
  labelled button with its description read out.
- The no-session action opens the sheet instead of navigating directly.
- Tests (RTL): open/close paths, all three navigations, server-mode gating, accessibility
  labels, updated header test.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-007 — Mock conversation form screen

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screen, and use `ScreenTitleBar` for the header.**

### Requirements

- Create `mobile/src/screens/MockConversationScreen.tsx` per §2.6.2 with the situation
  field, the additional-information field, the **length slider**, the live AI-request
  note and the Generate action.
- The slider uses `MOCK_MIN_MESSAGES`, `MOCK_MAX_MESSAGES`, `MOCK_LENGTH_STEP` and
  `MOCK_DEFAULT_LENGTH`, shows the current value live as `About N messages` and only
  produces even values (through `snapMockLength`). The copy and the accessibility label
  must make clear the count is approximate.
- The request note follows `requestsForLength(length)`: one request at or below
  `MOCK_DIRECT_MAX_MESSAGES`, and from 14 upward a small **"2 AI requests"** note that
  appears/disappears as the handle moves.
- Validation through `normalizeMockBrief`: an empty situation disables Generate; the
  character caps come from the constants.
- Provider configuration: load it with `loadServerlessConfig()`; when missing, show the
  configuration notice with a link to `AIProviderSettings` and keep Generate disabled.
- Generate: create the provider client (`createProviderClient`), the local database and
  call `createServerlessMockSession`, showing the step labels while running. On success
  `navigation.replace('Chat', { sessionId })`.
- Errors: an inline banner with the normalized message, inputs preserved, **Try again**
  available; a running generation can never be started twice.
- Leaving the screen ignores the in-flight result (the session is only written after
  generation resolves, so nothing orphaned is left).

### Acceptance criteria

- Generate is disabled with an empty situation, while generating and when the provider
  is not configured.
- The slider starts at 12, spans 8–30 and never yields an odd value.
- The length label reads `About 12 messages` at the default and keeps the `About`
  wording at every value; no screen text promises an exact message count.
- The request note reads "1 AI request" at 12 and below and switches to the small
  "2 AI requests" hint at 14 and above, updating live while sliding (testIDs
  `mock-length-slider`, `mock-length-value`, `mock-request-hint`).
- A successful generation with length 8 calls the provider once; with length 20 it calls
  twice and then opens `Chat` with the new session id via `replace`.
- A generation failure shows the message, keeps the form values and writes no session.
- A retry after a failure runs a fresh generation.
- `ScreenTitleBar` is used (title "New mock conversation", back button with a testID).
- Tests (RTL + in-memory db + fake `complete`): disabled states, live request note at
  both sides of the threshold, successful
  1-request and 2-request runs, progress labels, failure + retry, provider-not-configured
  path, unconfigured navigation to `AIProviderSettings`.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-008 — Custom conversation builder screen

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screen, and use `ScreenTitleBar` for the header.**

### Requirements

- Create `mobile/src/screens/CustomConversationScreen.tsx` per §2.6.3, handling both
  create (`sessionId` absent) and edit (`sessionId` present; load the session and its
  messages, reject a session that is not `kind === 'custom'` with a clear message).
- Header fields: optional **Situation** (stored in `topic`) and optional **Title**.
- Message list with left/right bubbles and inline editable text; each bubble has a
  delete control.
- Add bar: **`＋ AI message`** on the left, **`＋ My message`** on the right; the button
  for the role that would repeat the last turn is disabled. Each new message is appended
  at the bottom and focused for typing.
- Save: validate (≥ 2 messages, no blank message, ≤ `CUSTOM_MAX_MESSAGES`, alternating
  roles) then persist — create through `createConversationWithMessages` with
  `kind: 'custom'`, or edit through `replaceMessages` — and
  `navigation.replace('Chat', { sessionId })`.
- The screen must make **no AI requests** and must not import the provider client.
- Loading, error and empty states; the keyboard must not hide the active input.

### Acceptance criteria

- Adding an AI message and a learner message appends them with the correct roles and
  the correct bubble sides; the add button for a repeating role is disabled.
- Deleting a message removes it and re-enables the matching add button.
- Editing a message's text is persisted on save.
- Save is disabled for fewer than 2 messages and for a blank message; the validation
  message explains why.
- Creating writes one session (`kind = 'custom'`, situation in `topic`, title default
  "Custom conversation") plus all messages atomically, then opens `Chat`.
- Editing replaces the messages and keeps the session row, its id and its title.
- A non-custom session id shows an error and offers a way back.
- No provider configuration is read and `complete` is never called (assert by test).
- `ScreenTitleBar` is used ("Custom conversation" / "Edit conversation", back button with
  a testID).
- Tests (RTL + in-memory db): add/delete/edit, alternating-role enforcement, disabled
  save states, create flow, edit flow, non-custom guard, no-AI assertion.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-009 — Custom conversations open read-only in Chat

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before deciding the read-only states, and keep `ScreenTitleBar` on the screen.**

### Requirements

- In `mobile/src/screens/ChatScreen.tsx`, branch on the loaded session's `kind` per
  §2.7:
  - hide the composer and its send action for `kind === 'custom'`;
  - show **Edit conversation** inside the header context menu (not as a separate button),
    opening `CustomConversation: { sessionId }`;
  - do not run grammar auto-check for these sessions;
  - pass `aiActionsEnabled={false}` to `MessageActionsMenu`;
  - render the empty-conversation hint "Add messages in the editor."
- Add the `aiActionsEnabled` prop to `mobile/src/components/MessageActionsMenu.tsx`
  (default `true`) so **Improve my English** and **Suggest replies** are hidden when
  false, while Copy / Select text / Read aloud stay.
- Mock and normal sessions keep the current behaviour exactly.

### Acceptance criteria

- Opening a custom conversation shows the messages with no composer or send control;
  **Edit conversation** in the `•••` context menu navigates to the builder.
- The message action menu on a custom conversation lists only Copy / Select text /
  Read aloud.
- No grammar auto-check request is fired for a custom conversation (assert with a fake
  complete or by asserting the hook is not invoked).
- A custom conversation with no messages shows the editor hint.
- Mock and normal conversations still render the composer, sending still works, and
  their action menus are unchanged; existing Chat tests still pass.
- Tests (RTL): custom read-only layout, Edit navigation, restricted action menu,
  no auto-check, normal/mock unchanged.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-010 — Conversation kind badge in History and Chat

Status: `[x]`

Priority: `P2`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the badge, and keep both hosting screens' existing headers.**

### Requirements

- Create `mobile/src/components/ConversationKindBadge.tsx`: a small pill rendering
  **Mock** or **Custom** from `kind`, using theme tokens (`accentSoft` / `primary` for
  mock, neutral surface / `textSecondary` for custom) and accessible labelling
  ("Mock conversation", "Custom conversation"). It renders nothing for `'chat'`.
- Show it in `mobile/src/screens/HistorySessionRow.tsx` **on the same line as the
  conversation title**, and in the Chat topic bar in
  `mobile/src/screens/ChatScreen.tsx` (also on the title line).
- History row layout: one horizontal title line `[title] [badge]` — the title keeps
  `flexShrink: 1` with `numberOfLines={1}` and ellipsis, the badge is `flexShrink: 0` and
  vertically centered. The badge must **not** create a separate column, add a second
  row, or push the title onto its own line, and the topic line plus the rename/delete
  controls keep their current positions.
- History's local → UI mapping carries `kind` through (extend the screen's local model,
  not the backend `Session` DTO).

### Acceptance criteria

- History rows for mock and custom conversations show the right badge; normal chats show
  none.
- The Chat topic bar shows the same badge for mock/custom sessions.
- The badge sits on the title line in both places: a very long title ellipsizes on one
  line while the badge stays fully visible, and the row height and surrounding controls
  stay identical to a normal chat row.
- Badges have distinct accessibility labels.
- Server mode is unaffected (no `kind` is ever present there).
- Tests (RTL): badge per kind in History, absence for `chat`, badge in Chat, accessibility
  labels, title layout sanity.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-011 — Rename the Home section to "Conversations"

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
only if the row layout changes; the section heading and existing Home pattern must stay
consistent.**

### Requirements

- In `mobile/src/screens/HomeScreen.tsx`, rename the `Continue learning` section
  heading to **`Conversations`**. Keep both rows (Conversations, History) with their
  current destinations, descriptions, icons and testIDs.
- Update the screen's docstring so it no longer describes the old heading.

### Acceptance criteria

- Home renders a section titled `Conversations`; no `Continue learning` string remains in
  the app source.
- `home-open-chat` still opens Chat and `home-open-history` still opens History.
- Other sections (Practice, Account and app) are unchanged.
- Tests (RTL): the new heading is rendered, the old one is absent, both rows still
  navigate.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-012 — Guide entry

Status: `[x]`

Priority: `P2`

### Requirements

- Add `conversationModes` to `GUIDE_IDS` (`mobile/src/guide/types.ts`), to
  `guideEntries` and to the Conversations section of `guideSections`
  (`mobile/src/guide/guideContent.ts`).
- The entry explains the three ways to start a conversation, the steps of each, the
  detail rules of a mock dialogue (including who asks the questions in an interview
  versus a doctor's visit), the AI request budget (mock: 1 request at ≤ 12 messages,
  2 from 14 messages up; custom: 0), what the learner controls (situation, extra
  information, the approximate length slider — the AI may be up to 20% shorter and has
  no upper turn limit — and both sides of a custom dialogue), and a `tryIt` deep link to
  `MockConversation`. `mode: 'serverless'` (the entry explains the options are
  serverless-only).
- Icons must come from the existing seam (`chat`, `edit`, `generate` are enough).

### Acceptance criteria

- The guide invariants test passes (every id has exactly one entry; deep links resolve
  to parameterless routes).
- AI-usage rows state the exact request model, including "0 — no AI" for custom
  conversations.
- The guide renders the new entry in the Conversations section.
- Tests pass and no icon is imported outside the seam.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-MC-013 — Final quality gates and regression audit

Status: `[x]`

Priority: `P1`

### Requirements

- Verify the whole journey end to end in serverless mode:
  `Home → Conversations → Chat → ••• menu → New mock conversation (situation +
  questions + length) → Generate → Chat shows the detailed dialogue → History shows the
  Mock badge → continue chatting normally`, and
  `Chat → ••• menu → New custom conversation → add AI/learner messages → Save → Chat
  read-only with Custom badge → Edit → change messages → Save`.
- Confirm the request budget: target 8/10/12 = 1 request, target 14/16/…/30 = 2
  requests, custom = 0 requests, including no background grammar auto-check.
- Confirm an approximate count is accepted: generate with a target of 12 and check that
  a dialogue of 11, 12 or 14 messages is saved and opened without an error, with no
  trimming or padding.
- Confirm the question flow in generated dialogues: an interview has the AI asking, a
  doctor's visit has the learner asking.
- Confirm the History badge renders on the title line and never wraps the title.
- Confirm a failed mock generation leaves no session and no messages, and that Try again
  starts a fresh run.
- Confirm server mode hides mock/custom entry points and that no `backend/` file
  changed.
- Confirm migration from a version-14 database preserves existing conversations.
- Run the mobile quality gates. (This feature does not touch the backend, so no backend
  checks are required.)

### Acceptance criteria

- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass (mobile).
- No task in this file is marked complete unless its acceptance criteria are met.
- All new screens use `ScreenTitleBar`, the menu behaves as specified, and mock/custom
  conversations are indistinguishable from normal chats in History except for the badge.
