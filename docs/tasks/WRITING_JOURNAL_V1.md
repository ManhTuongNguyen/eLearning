# Writing Journal — Detailed AI Feedback (V1)

## 0. Purpose and instructions for the coding agent

This document is a focused **feature task list**. It adds a **Writing Journal** to the
mobile app: a daily writing prompt, a 50–200 word writing box, and very detailed AI
feedback on the writing.

IMPORTANT:

- Do **NOT** restart or re-audit the original MVP (`SPEC.md`).
- Do **NOT** read the whole `SPEC.md` before starting. Read the existing source code
  and the current implementation of the closest features first.
- This feature is **serverless only**. The whole implementation lives in `mobile/`.
  **Do NOT change the Django backend.** There is no server-mode endpoint, model or
  screen for this feature, and the Home row is hidden in server mode.
- Keep the scope limited to the tasks in this file. Do not perform unrelated
  refactoring.
- Add or update regression tests for **every** task.
- **Every UI task must instruct the agent to use the `ui-ux-pro-max` skill** found at
  `~/.agents/skills/ui-ux-pro-max` before designing the screen, and **every screen
  must use `ScreenTitleBar`** from `mobile/src/components/ScreenTitleBar`.
- Never log or persist the provider API key (`serverless/secureApiKey.ts` owns it).
- All prompts, feedback and commentary are **English only**. No Vietnamese is added
  anywhere in this feature.
- **All AI responses are saved** to the local database so the learner can revisit a
  past entry together with its full review (see §2.1, `writing_ai_calls`).
- Sentence blocks target **5 sentences** (`BLOCK_TARGET = 5`) and are reduced (down
  to `BLOCK_MIN = 3`) only when a fair, even split is impossible, with a
  **2-sentence neighbour-context overlap** (`BLOCK_OVERLAP = 2`) — single named
  constants, not ranges (see §2.2).
- Finishing the writing **never** triggers an AI request. Auto-save every 5 seconds is
  a local write only; the review starts only after the learner presses **Review with
  AI** and confirms the estimated request count (see Rule 2b and TASK-WJ-015).
- **Every text block the learner reads must be selectable/copyable** (Rule 2c).

Priority does not override dependencies: always take the first incomplete
dependency-safe task.

---

# 1. Product definition

## 1.1 The problem

The learner practices conversation, listening, speaking and vocabulary, but there is
no place to **write at length** and get structured feedback. Chat messages are short;
an "Improve my English" correction is one sentence. A journal entry is a whole
paragraph: the learner needs feedback on grammar, vocabulary, coherence and
naturalness — and, crucially, needs to **compare their original writing with a
better version** so they understand their mistakes instead of copying a correction.

## 1.2 The feature

**Writing Journal**: each day the app offers a writing prompt (from a user-created
topic/situation, or an AI-generated daily prompt). The learner writes 50–200 words.
The writing is **auto-saved** while the learner types (see §1.4 and TASK-WJ-014).

Finishing the writing **does not automatically call the AI**. The learner reviews
nothing until they press a single **"Review with AI"** button, which opens a
confirmation modal showing the estimated number of AI requests. Only after
confirming does the **multi-request AI review** run:

1. The text is split into sentence blocks that **target 5 sentences each**
   (`BLOCK_TARGET = 5`). If a 5-per-block division would leave an unfair, ragged last
   block, the target is reduced (down to `BLOCK_MIN = 3`) until the block sizes are
   even (e.g. 7 → 4+3, 21 → 3×7). A **2-sentence neighbour-context overlap**
   (`BLOCK_OVERLAP = 2`) is sent between consecutive blocks (see §2.2). Each block is
   reviewed in its own AI request, sentence by sentence, with very detailed
   per-sentence output.
2. One extra request produces the **overall review**: estimated CEFR level, a new
   paragraph written slightly above the learner's level, and general marks about the
   writing.

Every request goes through the configured provider client, which already applies the
user's model failover chain (primary model, then fallbacks). Transient failures are
retried automatically during the run; if the run still cannot finish (for example a
token/credit limit), it stops safely and the feature offers a **Retry** action that
resumes from where it left off.

Every original sentence is preserved and shown side by side with the corrected and
rewritten version. Wrong text is shown **struck through in red**, new/improved text
**in green** — or, when a sentence is too different, the whole original sentence is
struck through and the rewrite shown in full.

All AI responses (prompts, per-block reviews, overall review) are persisted, so the
learner can open any past entry and see the complete review again.

## 1.3 User journey

```text
Home
  └── Practice → Writing journal            (journal history list, newest first)
        ├── Write today                     (daily prompt, or pick a topic, or let AI choose)
        │     └── Compose screen            (50–200 words, live counter, auto-save every 5s)
        │           ├── Save draft          (no AI call)
        │           └── Review with AI      (confirmation modal → estimated request count)
        │                 └── Entry screen  (review progress → full feedback)
        │                       ├── Comparison    (original vs better version)
        │                       ├── Per-sentence review cards (issues, corrected, rewrite)
        │                       └── Overall review (CEFR estimate, marks, level+ paragraph)
        ├── Topics                          (create/edit/delete writing topics)
        │     └── New topic                 (title + description + extra prompt)
        └── Tap an entry                    (re-open the saved entry and its full review)
```

## 1.4 Confirmed product decisions

These decisions were confirmed by the product owner and are binding for this task
list.

| Decision | Choice |
| --- | --- |
| Application mode | **Serverless only** — local SQLite + the user's own provider key. No Django changes. |
| Home entry | One row in the Home **Practice** section. Tapping it opens the **journal history list first** (not the composer). |
| Prompt source | **AI daily prompt + user topics**: a fresh prompt each day, user-created topics/situations, and an "let AI choose" option. |
| Auto-save | The composer **auto-saves the draft every 5 seconds** while there are unsaved changes (and immediately when the screen loses focus/app backgrounds). Auto-save is a local write only — **never** an AI call. |
| Review trigger | Finishing the writing never calls the AI. A single **"Review with AI"** button opens a **confirmation modal** showing the estimated number of AI requests; the review starts only after the learner confirms. |
| Failure handling | Requests use the provider client's model failover chain. Transient failures retry automatically during the run; a run that still fails (e.g. token/credit limit) stops safely and exposes a **Retry** action that resumes without repeating completed work. |
| Feedback generation | **Background job with live progress**: the entry is saved immediately; after confirmation the review runs as queued AI calls, shows progress, streams results in per section, and is **resumable** if the app is backgrounded. |
| Sentence block | **`BLOCK_TARGET = 5`** sentences per block by default. The target is reduced only when a fair, even split is impossible (down to **`BLOCK_MIN = 3`**), so a lone/ragged leftover block is never produced (e.g. 7 sentences → 4+3; 21 → seven blocks of 3; 20 → four blocks of 5). Consecutive blocks overlap by **`BLOCK_OVERLAP = 2`** sentences of neighbour context. Single named constants, not ranges. |
| CEFR estimate | **Informational only** — displayed with its rationale but never changes the stored learning profile. |
| Feedback language | **English only**, pitched at the learner's CEFR level. |
| Persistence | **All AI responses are saved**; the full review is available from the history forever. |
| Per-sentence output | Corrected sentence, better version (rewrite of the learner's idea), issue list, vocabulary upgrades, naturalness, coherence, register, and a "show full rewrite" mode. |
| Comparison view | Original kept immutable; wrong text struck red, improved text green; whole sentence struck when the difference is large. |
| Word count | Soft guidance 50–200 words; the composer warns outside the range but the AI review still runs (see TASK-WJ-014). |
| Level+ paragraph | One new paragraph written slightly above the learner's estimated level, with an explanation. |

---

# 2. Technical specification

## 2.1 Local schema (migration version 13)

Append `MIGRATION_013` to `mobile/src/db/migrations.ts` (append-only; never edit
shipped migrations). Existing schema version is 12.

`writing_topics` — learner-created topic/situation, mirrors the other topic tables.

| Column | Notes |
| --- | --- |
| `id` | PK |
| `title` | required |
| `description` | learner context / situation, may be empty |
| `extra_prompt` | optional extra instruction folded into prompts |
| `is_system` | reserved for a future seeded topic; default 0 |
| `created_at`, `updated_at` | ISO strings |

`writing_entries` — one journal entry.

| Column | Notes |
| --- | --- |
| `id` | PK |
| `topic_id` | nullable FK → `writing_topics(id)` `ON DELETE SET NULL` |
| `prompt_text` | the prompt shown to the learner (verbatim) |
| `prompt_source` | `daily` / `topic` / `custom` |
| `prompt_day` | `YYYY-MM-DD` when the prompt is the daily one, else NULL |
| `content` | the learner's writing; empty while a draft |
| `word_count` | stored for list rendering |
| `status` | `draft` / `submitted` / `reviewing` / `reviewed` / `failed` |
| `cefr_estimate` | denormalized copy of the latest estimate (nullable) |
| `error_message` | last failure, nullable |
| `created_at`, `updated_at`, `submitted_at`, `reviewed_at` | ISO strings |

`writing_daily_prompts` — caches the generated daily prompt so it is generated once
per day (local day boundary).

| Column | Notes |
| --- | --- |
| `id` | PK |
| `day_key` | `YYYY-MM-DD`, UNIQUE |
| `topic_id` | nullable FK, when generated for a topic |
| `prompt_text` | generated prompt |
| `created_at` | ISO string |

`writing_feedback_jobs` — one row per entry, drives progress and resume.

| Column | Notes |
| --- | --- |
| `id` | PK |
| `entry_id` | FK → `writing_entries(id)` `ON DELETE CASCADE` |
| `status` | `queued` / `running` / `done` / `failed` |
| `total_blocks` | number of sentence blocks |
| `completed_blocks` | number of blocks persisted |
| `overall_done` | 0/1 |
| `attempts` | retry counter |
| `error_message` | nullable |
| `created_at`, `updated_at` | ISO strings |

`writing_sentence_reviews` — the merged per-sentence result.

| Column | Notes |
| --- | --- |
| `id` | PK |
| `entry_id` | FK, cascade |
| `sentence_index` | 0-based global sentence index |
| `original_text` | the learner's exact sentence (echoed by the app) |
| `review_json` | structured per-sentence review (contract in §2.4) |
| `created_at` | ISO string |
| | UNIQUE `(entry_id, sentence_index)` |

`writing_overall_reviews` — one row per overall review attempt.

| Column | Notes |
| --- | --- |
| `id` | PK |
| `entry_id` | FK, cascade |
| `review_json` | structured overall review (§2.5) |
| `raw_text` | raw model text, for debugging/replay |
| `model` | resolved model id |
| `created_at` | ISO string |

`writing_ai_calls` — every AI request and its raw response ("all responses saved").

| Column | Notes |
| --- | --- |
| `id` | PK |
| `entry_id` | FK, cascade |
| `purpose` | `prompt` / `sentence_block` / `overall` |
| `block_index` | block number for `sentence_block`, else NULL |
| `request_summary` | short, **never** contains the API key |
| `raw_response` | the model's raw text |
| `model` | resolved model id |
| `status` | `ok` / `error` |
| `error_message` | nullable |
| `created_at` | ISO string |

Indexes: `idx_writing_entries_created`, `idx_writing_sentence_reviews_entry`,
`idx_writing_overall_reviews_entry`, `idx_writing_feedback_jobs_entry`.
`writing_daily_prompts.day_key` is UNIQUE.

## 2.2 Sentence segmentation and block chunking (pure module)

`mobile/src/writing/chunking.ts`:

- `segmentSentences(text): WritingSentence[]` where
  `WritingSentence = { index: number; text: string; start: number; end: number }`.
  Handles common abbreviations (`Mr.`, `e.g.`, `i.e.`, `etc.`, `...`, ...), decimals (`3.14`),
  ellipses and trailing quotes so a sentence is not split mid-token. Never returns
  empty sentences; preserves the learner's exact text.
- Constants (single named values, **not** ranges): `BLOCK_TARGET = 5` (the desired —
  and maximum — sentences per block), `BLOCK_MIN = 3` (the smallest target the split
  may be reduced to) and `BLOCK_OVERLAP = 2` (sentences of neighbour context).
- `planSegments(count): SentenceSegment[]` — splits the N sentences into the segments
  that will each be reviewed in one request:
  - **default target is 5 sentences per block** (`BLOCK_TARGET = 5`);
  - the target is **reduced only when the split is not fair**: choose the largest
    block size `s` from `BLOCK_TARGET` down to `BLOCK_MIN` for which chunking N
    sequentially into blocks of `s` is **fair**, i.e. every block has `s` sentences
    except possibly the last, and the last has `s - 1` — so sizes differ by at most 1
    and no trailing block of 1–2 sentences is left (`N mod s ∈ {0, s-1}`);
  - if no `s` in `[BLOCK_MIN, BLOCK_TARGET]` is fair, fall back to the minimum number
    of blocks `k = ceil(N / BLOCK_TARGET)` and spread N across them as evenly as
    possible (sizes still differ by at most 1);
  - **`BLOCK_TARGET` is a ceiling, not a fixed size**: a short writing is spread
    evenly instead of being forced into a 5-sentence block, and a trailing 1-sentence
    block is never produced.
  - `SentenceSegment = { segmentIndex: number; startIndex: number; endIndex: number }`
    (inclusive).
  - Worked examples (own sentence counts):
    `N=5 → [5]`, `N=6 → [3,3]`, `N=7 → [4,3]`, `N=8 → [4,4]`, `N=9 → [5,4]`,
    `N=11 → [4,4,3]`, `N=12 → [4,4,4]`, `N=13 → [5,4,4]`, `N=20 → [5,5,5,5]`,
    `N=21 → [3,3,3,3,3,3,3]`, `N=22 → [5,5,4,4,4]`, `N=17 → [5,5,4,3]`.
- `buildSentenceBlocks(segments, overlap = BLOCK_OVERLAP): SentenceBlock[]` — for
  each segment build one request block that **reviews the segment's own sentences**
  and adds up to `overlap` preceding and up to `overlap` following neighbour
  sentences as **context** (a boundary is therefore seen from both sides, which is
  what makes the coherence feedback reliable).
  `SentenceBlock = { blockIndex, ownStartIndex, ownEndIndex, startIndex, endIndex }`
  where `[ownStartIndex, ownEndIndex]` is the 3–5 sentences to review and
  `[startIndex, endIndex]` is the full request range including context. The model is
  instructed to review only the own range. The number of requests for one entry equals
  the number of segments (`k`).
- `mergeBlockReviews(reviews): SentenceReview[]` — returns exactly one review per
  global sentence index. It folds the results of adaptive sub-splits (TASK-WJ-007)
  and defensively ignores a duplicate index (first non-empty wins). Because segments
  partition the text, a normal run produces no duplicates.

## 2.3 Word-level comparison diff (pure module)

`mobile/src/writing/writingDiff.ts`:

- `tokenizeWords(text): string[]` — whitespace tokenization with punctuation kept
  attached to the word it follows.
- `diffWords(original, improved): DiffSegment[]` where
  `DiffSegment = { kind: 'same' | 'removed' | 'added'; text: string }`, computed with
  a standard LCS over token arrays.
- `changeRatio(original, improved): number` — changed tokens / total tokens (0–1).
- `shouldPresentAsRewrite(ratio, threshold = 0.6): boolean` — when true the UI shows
  the entire original sentence struck through and the rewrite below, instead of an
  inline word diff.
- Optional: `diffSummary(segments)` returning "N changed" for a one-line caption.

## 2.4 Per-sentence review contract

One sentence-block request returns JSON only:

```json
{
  "sentences": [
    {
      "index": 0,
      "corrected": "minimal grammar/typo correction preserving the learner's wording",
      "rewrite": "better version expressing the learner's idea, level-appropriate",
      "issues": [
        {
          "type": "tense",
          "wrong": "go",
          "suggestion": "went",
          "explanation": "one or two plain sentences",
          "rule": "short rule name, e.g. \"past simple for finished actions\""
        }
      ],
      "vocabulary_upgrades": [
        { "from": "good", "to": "remarkable", "reason": "more precise and vivid" }
      ],
      "naturalness": { "level": "natural", "note": "reads like a native speaker" },
      "coherence": { "note": "connects to the previous sentence with 'because'" },
      "register": "neutral",
      "rewrite_reason": "why the rewrite is better without changing the meaning",
      "major_change": false
    }
  ]
}
```

Issue `type` values: `grammar`, `spelling`, `punctuation`, `tense`, `articles`,
`preposition`, `word_order`, `word_choice`, `agreement`, `unclear`, `other`.
`naturalness.level`: `natural` | `slightly_unnatural` | `unnatural`.
`register`: `neutral` | `formal` | `informal`.
`major_change` is `true` when the rewrite differs so much that the UI should show the
full rewritten sentence (the app also computes `shouldPresentAsRewrite` defensively).

Parsing rules (`mobile/src/writing/reviewParsing.ts`):

- Tolerate JSON inside code fences and JSON surrounded by prose (reuse the
  `extractJsonObject` technique from `serverless/improvement.ts`).
- `index` must fall inside the block's **own** sentence range (the 3–5 sentences to
  review, not the neighbour context); out-of-range sentences are dropped.
- Unknown `type` values fall back to `other`; missing optional fields get safe
  defaults; a missing/empty `corrected` or `rewrite` for a listed sentence is a
  contract violation that triggers the adaptive retry (§2.6).
- The app never asks the model to echo `original`; it composes `original_text` from
  the learner's exact sentence.

## 2.5 Overall review contract

One overall request returns JSON only:

```json
{
  "estimated_level": "B1",
  "level_confidence": "medium",
  "level_rationale": "why the level was estimated, citing evidence from the text",
  "summary": "a short overall assessment of the writing",
  "strengths": ["..."],
  "weaknesses": ["..."],
  "recurring_errors": [
    { "type": "articles", "note": "missing 'the' before specific nouns", "example": "..." }
  ],
  "grammar_notes": ["..."],
  "vocabulary_notes": ["..."],
  "coherence_notes": ["..."],
  "next_steps": ["one actionable practice tip each"],
  "encouragement": "one motivating sentence",
  "level_plus_paragraph": "a new paragraph written slightly above estimated_level",
  "level_plus_explanation": "why this paragraph is a reachable next step",
  "suggested_prompts": ["follow-up writing ideas"]
}
```

`estimated_level` is one of `A1,A2,B1,B2,C1,C2`. The level and rationale are stored
on the entry (`cefr_estimate`) but **never** written to the learning profile
(informational only — §1.4). `level_plus_paragraph` targets one CEFR sub-level above
the estimate (C2 caps at C2), reusing the ladder idea from
`serverless/improvement.ts`.

## 2.6 Feedback job runner

`mobile/src/writing/feedbackRunner.ts` (no React):

`runWritingFeedback(input, deps, listener)` where `deps = { db, complete, now }` and
`complete` is the `LLMClient.complete` seam.

The runner is **only started by the learner's explicit confirmation** in the review
confirmation modal (TASK-WJ-015); nothing in the app calls it automatically after
writing. The **estimated request count** shown in that modal is one request per
sentence block plus one overall request (`blockCount + 1`). It never constructs an
HTTP client: `complete` already applies the user's model failover chain.

Flow:

1. Mark the entry `reviewing`, ensure a `writing_feedback_jobs` row (`running`).
2. Segment the content (`planSegments` + `buildSentenceBlocks`) and persist
   `total_blocks`.
3. For each block **without persisted sentence reviews**: one `complete` request,
   parse, upsert `writing_sentence_reviews`, log a `writing_ai_calls` row, bump
   `completed_blocks`, emit `{ type: 'progress', completed, total }`.
4. **Adaptive retry**: if a block response is missing data or otherwise violates the
   contract, split that block's **own** range in half and retry each half as its own
   request (bounded depth, e.g. 2 splits); a still-failing block fails the job. This
   keeps "one block = one request" while shrinking a block that "carries too much
   information".
5. **Transient-failure retry**: a request that fails for a retryable reason (network,
   timeout, 429, provider 5xx) is retried automatically in the same run with bounded
   attempts and backoff before the block is considered failed. The provider client's
   own primary→fallback model chain runs inside each attempt.
6. After all blocks succeed: one overall request, parse, persist
   `writing_overall_reviews`, write `writing_ai_calls`, set `overall_done`, set the
   entry `reviewed` + `cefr_estimate` + `reviewed_at`.
7. On unrecoverable failure (for example a token/credit limit or every model
   failing): entry `failed`, job `failed`, store `error_message`, emit
   `{ type: 'failed', message, retryable }`. The learner can press **Retry** in the
   feature (TASK-WJ-016), which resumes without repeating completed work. A
   non-retryable failure must not be retried more than once automatically.
8. Return a handle with `abort()`; aborting stops further requests and leaves the
   job resumable.

Listener events: `progress` | `block` (per-sentence results ready) | `overall` |
`done` | `failed`.

Resume contract: calling the runner again on an entry skips already-persisted blocks
and the overall review; it is idempotent. There is **no OS background worker** in
serverless mode: the job runs while the app is foregrounded and persists enough
state to resume.

## 2.7 Prompt generation

`mobile/src/serverless/writingPrompt.ts`:

- `generateDailyPrompt(client, { level, recentPrompts, topic })` — one request that
  returns a short, concrete writing prompt suited to the level. `topic` is optional
  (user topic/situation or `null` for "let AI choose").
- The prompt is cached per local day in `writing_daily_prompts` so it is generated
  once and shown again on later visits the same day.
- Prompt requests are also saved to `writing_ai_calls` with `purpose = 'prompt'`
  (linked to the entry once one exists; a standalone generated prompt with no entry
  yet may store `entry_id` of the entry it seeds).

## 2.8 File map (expected)

```text
mobile/src/db/migrations.ts                     (append MIGRATION_013)
mobile/src/db/types.ts                          (writing row types + JSON parsers)
mobile/src/db/writingRepository.ts              (all writing SQL)
mobile/src/db/clearLocalData.ts                 (include writing tables)
mobile/src/writing/chunking.ts                  (pure)
mobile/src/writing/writingDiff.ts               (pure)
mobile/src/writing/reviewParsing.ts             (pure)
mobile/src/writing/feedbackRunner.ts            (pure orchestration)
mobile/src/writing/types.ts                     (shared writing types)
mobile/src/serverless/writingPrompt.ts          (AI prompt generation)
mobile/src/serverless/writingReview.ts          (sentence-block requests + adaptive retry)
mobile/src/serverless/writingOverallReview.ts   (overall/CEFR request)
mobile/src/screens/WritingJournalScreen.tsx     (history list)
mobile/src/screens/WritingTopicsScreen.tsx      (topic list)
mobile/src/screens/WritingTopicNewScreen.tsx    (new topic)
mobile/src/screens/WritingComposeScreen.tsx     (writing box)
mobile/src/screens/WritingEntryScreen.tsx       (feedback detail)
mobile/src/components/WritingDiffText.tsx       (red/green diff rendering)
mobile/src/components/SelectableText.tsx        (selectable text wrapper, TASK-WJ-000)
mobile/src/components/WritingSentenceReviewCard.tsx
mobile/src/components/WritingOverallReview.tsx
mobile/src/navigation/types.ts                  (routes + screen prop types)
mobile/src/navigation/MainNavigator.tsx         (register screens)
mobile/src/screens/HomeScreen.tsx               (Practice row)
mobile/src/components/Icon.tsx                  (journal glyph)
mobile/src/guide/types.ts, guideContent.ts      (guide entry)
```

---

# 3. Rules

## Rule 1 — Serverless only

No change to `backend/`. All storage is local SQLite and all AI calls go directly to
the configured provider with the user's own key (`LLMClient`).

## Rule 2 — LLM calls are isolated and mockable

AI requests live in services/runner modules, never in components, and are injected as
the `complete` seam so tests never hit the network.

## Rule 2b — No automatic AI on writing completion

Auto-save is a local write only. Finishing the writing **never** triggers an AI
request. The review starts only after the learner presses **"Review with AI"** and
confirms the estimated request count in the confirmation modal.

## Rule 2c — All text blocks are selectable

Every text block the learner reads — the prompt, the original entry, corrected and
rewritten sentences, diff text, issue explanations and the whole overall review —
must be **selectable/copyable** (`selectable` on React Native `Text`). This applies
to every screen in this feature, not just the entry detail.

## Rule 3 — Preserve the original

The learner's original entry and every original sentence are immutable after
submission. Corrections and rewrites are stored separately and shown as comparisons.

## Rule 4 — Save every AI response

Every prompt, block review and overall review is persisted (`writing_ai_calls` plus
the parsed rows) so a past entry can be fully revisited.

## Rule 5 — No secrets, no Vietnamese

Never log or persist the API key. No Vietnamese string is added anywhere.

## Rule 6 — UI consistency

Every new screen uses `ScreenTitleBar`. Before implementing a screen, use the
`ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max` to choose the layout,
hierarchy, states and accessibility behaviour, then keep the surrounding code style.

---

# 4. Tasks

Priority does not override dependencies: always take the first incomplete
dependency-safe task.

> **Baseline requirement for the whole feature (read before TASK-WJ-001):** every
> text block the learner reads must be **selectable** (copyable). See Rule 2c and
> TASK-WJ-000.

## TASK-WJ-000 — Selectable text baseline

Status: `[x]`

Priority: `P1`

### Requirements

- Establish selectable text as a shared requirement for the feature: every reading
  block — the prompt, the original entry, corrected/rewritten sentences, diff text,
  issue explanations, notes and the overall review — uses React Native `Text` with
  the `selectable` prop enabled.
- Provide one small shared wrapper (for example `SelectableText` in
  `mobile/src/components/`) or a documented convention so every writing component
  stays consistent, and use it in every writing screen/component.
- Selectable text must not break scrolling, layout or the diff styling.

### Acceptance criteria

- All text rendered by the writing screens and components is selectable/copyable.
- Long-press selection works on the composer prompt, the per-sentence review cards,
  the diff view and the overall review.
- Tests assert `selectable` is set on the writing text blocks.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-001 — Icon seam: writing-journal glyph

Status: `[x]`

Priority: `P1`

### Requirements

- Add a `journal` name to `ICON_NAMES` and `ICON_COMPONENTS` in
  `mobile/src/components/Icon.tsx`, mapped to an appropriate `lucide-react-native`
  glyph (e.g. `NotebookPen`). Do not import Lucide icons outside this seam.

### Acceptance criteria

- `Icon name="journal"` renders and is covered by the existing icon test.
- No icon is imported directly in any screen.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-002 — Schema version 13 and writing row types

Status: `[x]`

Priority: `P1`

### Requirements

- Append `MIGRATION_013` to `mobile/src/db/migrations.ts` with the DDL from §2.1
  (`writing_topics`, `writing_entries`, `writing_daily_prompts`,
  `writing_feedback_jobs`, `writing_sentence_reviews`, `writing_overall_reviews`,
  `writing_ai_calls` and the documented indexes). Keep it append-only and atomic.
- Add row types and JSON parse/serialize helpers to `mobile/src/db/types.ts` for
  every writing table (topics, entries, daily prompts, feedback jobs, sentence
  reviews, overall reviews, AI calls) plus the structured review types from §2.4 and
  §2.5. Malformed JSON must yield safe defaults, never throw.

### Acceptance criteria

- A fresh database reaches the new `SCHEMA_VERSION` with all seven tables and
  indexes.
- A database created at version 12 migrates to 13 without data loss.
- Cascade delete works: deleting an entry removes its job, sentence reviews, overall
  reviews and AI calls; deleting a topic leaves its entries with `topic_id = NULL`.
- `(entry_id, sentence_index)` is unique.
- Tests cover fresh install, upgrade, cascade and JSON round-trip.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-003 — Writing repository

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/db/writingRepository.ts` with typed functions and no SQL
  elsewhere, mirroring `wordRepository.ts` / `sentenceRepository.ts`:
  - topics: `createWritingTopic`, `listWritingTopics`, `getWritingTopicById`,
    `updateWritingTopic`, `deleteWritingTopic`.
  - entries: `createWritingEntry`, `getWritingEntryById`,
    `listWritingEntries` (newest first, paginated), `updateWritingEntryDraft`,
    `markWritingEntrySubmitted`, `setWritingEntryStatus`,
    `setWritingEntryCefrEstimate`, `countWritingEntriesForDay` (for the Home
    indicator).
  - daily prompts: `getDailyPrompt(dayKey)`, `upsertDailyPrompt`.
  - jobs: `getFeedbackJob(entryId)`, `upsertFeedbackJob`, `updateFeedbackJobProgress`.
  - reviews: `upsertSentenceReview`, `listSentenceReviews(entryId)`,
    `getLatestOverallReview(entryId)`, `insertOverallReview`, `insertAiCall`.

### Acceptance criteria

- Every function is typed and tested against the in-memory `sql.js` driver.
- `listWritingEntries` is newest-first and paginates.
- `countWritingEntriesForDay` counts non-draft entries for a local day.
- Drafts are never counted as reviewed; `updateWritingEntryDraft` only touches
  `content`, `word_count`, `updated_at` while the entry is a draft.
- Upserting a sentence review replaces the existing row for the same index.
- Cascade + ownership behaviour matches TASK-WJ-002.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-004 — Sentence segmentation and block chunking

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/writing/chunking.ts` per §2.2: `segmentSentences`,
  `planSegments`, `buildSentenceBlocks`, `mergeBlockReviews`, plus the
  `WritingSentence` / `SentenceSegment` / `SentenceBlock` types (or re-export from
  `mobile/src/writing/types.ts`).
- The module is pure (no storage, no clock, no network).

### Acceptance criteria

- Tests cover segmentation: single sentence; multiple sentences; abbreviations
  (`Mr.`, `e.g.`, `etc.`); decimals (`3.14`) not split; ellipsis; a trailing quoted
  sentence; text with no terminal punctuation.
- `planSegments`: targets 5 sentences per block and reduces only when the split is
  unfair. Test `N=5 → [5]`, `N=6 → [3,3]`, `N=7 → [4,3]`, `N=8 → [4,4]`,
  `N=9 → [5,4]`, `N=11 → [4,4,3]`, `N=12 → [4,4,4]`, `N=13 → [5,4,4]`,
  `N=20 → [5,5,5,5]`, `N=21 → [3,3,3,3,3,3,3]`, `N=22 → [5,5,4,4,4]`; every segment
  size is 3–5 (fewer than 3 only when `N < 3`); sizes differ by at most 1; no 1- or
  2-sentence segment; ranges are contiguous, inclusive and sum to N; `N ≤ 5` yields
  one segment; the fallback (no fair `s`) still yields a balanced split.
- `buildSentenceBlocks`: the number of blocks equals the number of segments; each
  block's own range matches its segment exactly; context adds up to 2 preceding and
  2 following sentences, capped at the text bounds; ranges are inclusive and ordered;
  the first block has no preceding context and the last block has no following
  context.
- `mergeBlockReviews` returns exactly one review per sentence index, folds duplicate
  indices (first non-empty wins) and covers every sentence.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-005 — Word-level comparison diff

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/writing/writingDiff.ts` per §2.3: `tokenizeWords`, `diffWords`,
  `changeRatio`, `shouldPresentAsRewrite`, `diffSummary`. Pure module.

### Acceptance criteria

- Tests cover: identical text (one `same` segment); a single inserted word; a single
  removed word; a replaced word producing a `removed` + `added` pair; punctuation
  kept attached; multiple changes.
- `changeRatio` is 0 for identical text and 1 for fully different text.
- `shouldPresentAsRewrite` is false below the threshold and true above it.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-006 — Sentence-block review contract and parser

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/writing/reviewParsing.ts` with:
  - `SENTENCE_REVIEW_SYSTEM_PROMPT` describing the §2.4 contract for a learner at a
    given level, instructing JSON-only output and the corrected/rewrite/issues/
    vocabulary/naturalness/coherence/register fields.
  - `parseSentenceBlockReview(raw, { ownStartIndex, ownEndIndex })` returning the
    parsed per-sentence reviews, tolerating fenced or prose-wrapped JSON (reuse the
    `extractJsonObject` approach from `serverless/improvement.ts`).
  - `isBlockReviewComplete(reviews, expectedIndices)` used by the adaptive retry.

### Acceptance criteria

- Tests cover: valid JSON; JSON in code fences; JSON with surrounding prose;
  unknown issue `type` normalized to `other`; out-of-range `index` dropped; missing
  optional fields defaulted; a listed sentence with an empty `corrected`/`rewrite`
  reported incomplete; non-object payload raising a response error.
- No HTTP client or storage is touched.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-007 — Sentence-block review service

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/serverless/writingReview.ts` exposing
  `reviewSentenceBlock(client, { content, block, level, topic })` that builds the
  user prompt from the block's **own** sentences plus its neighbour **context**, marks
  which sentences to review, calls `client.complete`, and returns the parsed reviews
  plus the raw text and model.
- `reviewAllSentenceBlocks(client, { content, level, topic, onBlock })` iterates the
  blocks from `chunking.ts`, applies the **adaptive split-and-retry** (§2.6 step 4),
  and merges via `mergeBlockReviews`.
- No HTTP client is constructed inside the service; `client.complete` is the seam.

### Acceptance criteria

- Tests (fake `complete`): a clean one-block response; a multi-block response where
  every own sentence is covered exactly once after merge; a block whose first response
  is missing data is split and retried successfully; a block that keeps failing raises
  a response error after the bounded retries.
- The user prompt contains the verbatim own sentences, the neighbour context, the
  level and the topic context; the system prompt is JSON-only and states that only the
  own sentences must be reviewed.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-008 — Overall review service

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/serverless/writingOverallReview.ts` exposing
  `reviewWritingOverall(client, { content, level, sentenceReviews })` that runs the
  single §2.5 request and parses it into the structured overall review
  (`parseOverallReview`).
- Build the level+ paragraph at one CEFR sub-level above `estimated_level`
  (reuse the ladder idea from `serverless/improvement.ts`); C2 caps at C2.
- Provide the system and user prompts (JSON-only), passing the estimated level and
  the per-sentence findings so the general marks are grounded.

### Acceptance criteria

- Tests (fake `complete`): a valid response parses every field; fenced/prose JSON is
  tolerated; a missing `estimated_level` or `summary` is a contract violation;
  unknown/extra fields are ignored; `suggested_prompts` defaults to `[]`.
- The level+ paragraph instruction targets one sub-level above the estimate.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-009 — Daily prompt and topic prompt service

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/serverless/writingPrompt.ts` per §2.7:
  `buildPromptSystemPrompt`, `buildPromptUserPrompt`, `parseGeneratedPrompt`, and
  `generateDailyPrompt(client, { level, recentPrompts, topic })`.
- `parseGeneratedPrompt` accepts either a bare prompt string or a small JSON object
  with a `prompt` field, and always returns a non-empty trimmed string.

### Acceptance criteria

- Tests (fake `complete`): a daily prompt with no topic; a topic-scoped prompt that
  includes the topic title/description and `extra_prompt`; recent prompts are passed
  to avoid repetition; an empty/garbage response raises a response error.
- No storage or HTTP inside the module.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-010 — Feedback persistence and merge

Status: `[x]`

Priority: `P1`

### Requirements

- Add a persistence layer (in `mobile/src/writing/feedbackStore.ts` or
  `db/writingRepository.ts`) used by the runner to:
  - read the entry's content and existing sentence reviews,
  - upsert merged sentence reviews keyed by global sentence index,
  - insert the overall review and update `writing_entries.cefr_estimate` /
    `reviewed_at`,
  - record each AI call (prompt/block/overall) with raw response + status.
- Persist **raw responses** even on parse errors (status `error`).

### Acceptance criteria

- Tests (in-memory driver): merged reviews are written exactly once per index;
  re-running persistence is idempotent; the overall review is appended (not
  overwritten) and the entry is marked reviewed; failed calls are recorded with
  status `error` and the error message.
- No API key is ever written to `writing_ai_calls`.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-011 — Feedback job runner with progress and resume

Status: `[x]`

Priority: `P1`

### Requirements

- Create `mobile/src/writing/feedbackRunner.ts` per §2.6 with
  `runWritingFeedback(input, deps, listener)` and the event union
  (`progress` / `block` / `overall` / `done` / `failed`).
- Orchestrate: mark reviewing → compute blocks → per-block review (TASK-WJ-007) →
  persist (TASK-WJ-010) → overall review (TASK-WJ-008) → mark reviewed. Update
  `writing_feedback_jobs` and emit progress at each step.
- **Retry/failover**: retry retryable request failures automatically with bounded
  attempts and backoff inside the run (the provider client's primary→fallback model
  chain runs within each attempt). A still-failing run ends `failed` and stays
  resumable for a manual **Retry**.
- The runner is started **only** on explicit confirmation (TASK-WJ-015); nothing
  calls it automatically after writing.
- Idempotent resume: skip persisted blocks and an existing overall review.
- Return a handle with `abort()`.

### Acceptance criteria

- Tests (fake `complete` + in-memory driver): a full run emits progress for every
  block then `overall` then `done`, and the entry ends `reviewed` with a CEFR
  estimate; a block failure after retries emits `failed` and leaves the entry
  `failed` with a resumable job; calling the runner again resumes and completes
  without duplicating reviews; `abort()` stops before the next request and leaves the
  job resumable.
- A retryable failure is retried automatically up to the bounded count, then
  surfaces as `failed` with `retryable` set; a non-retryable failure is not retried
  in a loop.
- The runner is not a React hook, imports no screen, and is only invoked from the
  confirmed review action.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-012 — Routes and journal history screen

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screen, and use `ScreenTitleBar` for the header.**

### Requirements

- Add routes and param types to `mobile/src/navigation/types.ts` and register the
  screens in `mobile/src/navigation/MainNavigator.tsx`:
  `WritingJournal`, `WritingTopics`, `WritingTopicNew`,
  `WritingCompose: { entryId?: number }`, `WritingEntry: { entryId: number }`.
- Create `mobile/src/screens/WritingJournalScreen.tsx`: the history list, newest
  first (paginated), each row showing date, prompt excerpt, word count and a status
  chip (draft / reviewing / reviewed + CEFR badge). A prominent **Write today**
  primary action and a header action to open **Topics**.
- States: loading, empty ("No entries yet"), error with retry.

### Acceptance criteria

- Tapping **Write today** opens `WritingCompose` with no entry id.
- Tapping an entry opens `WritingEntry` with its id.
- Row status/CEFR badge reflects the entry data; reviewed entries are visually
  distinct from drafts.
- `ScreenTitleBar` is used (title "Writing journal", back button with a testID).
- Row prompt text is **selectable** (Rule 2c).
- Tests (RTL): list rendering, empty state, error state, navigation on row tap and on
  **Write today**.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-013 — Writing topic management screens

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screens, and use `ScreenTitleBar` on each screen.**

### Requirements

- Create `mobile/src/screens/WritingTopicsScreen.tsx` (list of learner topics with
  add/edit/delete) and `mobile/src/screens/WritingTopicNewScreen.tsx` (title +
  description + optional extra prompt), mirroring `SentenceTopicsScreen` /
  `SentenceTopicNewScreen`.
- Delete requires a confirmation modal (use the existing `ConfirmModal`).
- Deleting a topic keeps its entries with `topic_id = NULL` (they remain in history).

### Acceptance criteria

- Creating a topic persists it and returns to the list.
- Editing updates title/description/extra prompt.
- Delete confirms, then removes the topic; its entries survive without a topic.
- Empty and error states exist.
- `ScreenTitleBar` is used on both screens.
- Tests (RTL): create, edit, delete-confirm, list, navigation.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-014 — Composer screen (prompt, writing, word count)

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screen, and use `ScreenTitleBar` for the header.**

### Requirements

- Create `mobile/src/screens/WritingComposeScreen.tsx`:
  - Resolve the prompt: a saved draft resumes its prompt; otherwise a topic selected
    by the learner, or the cached/generated **daily prompt**, or "let AI choose".
  - A topic picker (choose an existing writing topic or "Daily prompt (AI)").
  - If no prompt exists yet, generate it through `writingPrompt.generateDailyPrompt`
    with the learner's profile level (read via `profileStore`).
  - A multi-line composer with a **live word counter** and soft 50–200 guidance; the
    counter warns (not blocks) outside the range.
  - **Auto-save every 5 seconds** while the text has unsaved changes (a local write
    only — never an AI call), plus an immediate save when the screen loses focus or
    the app is backgrounded. Show a subtle "Saved" / "Saving…" indicator.
  - **Save draft**, **Finish** and **Review with AI** actions (see TASK-WJ-015).
- The prompt and the learner's text are **selectable** (Rule 2c).
- Show a clear explanation of the request cost (e.g. "review uses several AI
  requests") before the review is confirmed.

### Acceptance criteria

- The prompt is visible above the input and is immutable for the entry's lifetime.
- The word counter updates live and shows the target range.
- Short (< 50) and long (> 200) text shows a warning but can still be counted.
- Empty text cannot be finished/reviewed.
- The draft is auto-saved at the 5-second cadence and on blur/background; no AI
  request is made by auto-save.
- Loading/error states exist for prompt generation.
- `ScreenTitleBar` is used; prompt and text are selectable.
- Tests (RTL): word counter, warning thresholds, disabled actions when empty, prompt
  generation success/failure, topic selection, auto-save cadence (fake timers) and
  no AI call on auto-save.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-015 — Finish writing, confirmation modal and review kickoff

Status: `[x]`

Priority: `P1`

### Requirements

- **Finish**: `markWritingEntrySubmitted` (status `submitted`) and return to the
  journal list / entry screen. Finishing performs **no AI request**.
- Add a single **"Review with AI"** action (on the entry screen, and offered after
  finishing). Pressing it opens a **confirmation modal** (reuse `ConfirmModal`)
  showing:
  - the **estimated number of AI requests** = number of sentence blocks (from
    `chunking.ts`) + the one overall request, e.g. "About 5 AI requests";
  - a short note that requests use the model failover chain and can be retried.
- Only after the learner confirms does the app navigate to `WritingEntry` and start
  `runWritingFeedback` (TASK-WJ-011) with the configured provider client (load config
  via `loadServerlessConfig` + `createProviderClient`, matching `WordTopicScreen`).
- **Failure over**: the runner applies the provider client's primary→fallback model
  chain and automatic retries (TASK-WJ-011). A run that still fails (e.g.
  token/credit limit) leaves the entry `failed` and shows a **Retry** action rather
  than re-asking for confirmation.
- Prevent duplicate jobs: re-opening an entry whose review is `done` (or in
  progress) never starts a second job.

### Acceptance criteria

- Finishing a draft performs no AI request and the entry is listed as `submitted`.
- The confirmation modal shows the correct estimated request count (blocks + 1) and
  cancelling starts nothing.
- Confirming starts the job exactly once and transitions
  `submitted → reviewing → reviewed`.
- A failed run exposes Retry and resumes without repeating completed blocks; the
  model fallback chain is used before the run is considered failed.
- If the provider is not configured, the screen explains how to configure it and does
  not start a job.
- Tests (RTL + repository + fake `complete`): finish without AI, modal request count,
  cancel, confirm-once, retry after failure, unconfigured-provider path.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-016 — Feedback progress states

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the states, and use `ScreenTitleBar` for the screen header.**

### Requirements

- In `WritingEntryScreen`, render the runner's progress: a determinate progress
  indicator ("Reviewing 3 of 7 sections"), a list of completed sentence reviews that
  appears incrementally via the `block` event, and a placeholder for the overall
  review until it arrives.
- On `failed`, show a clear error and a **Retry** action that resumes the run.
- Resume rule: an entry whose review was already confirmed and is `reviewing` or
  `failed` resumes `runWritingFeedback` on mount **without** asking again; a
  never-confirmed entry (`submitted`) shows the **Review with AI** button and modal
  instead (TASK-WJ-015).

### Acceptance criteria

- Progress advances as blocks complete; sections appear without a full reload.
- Retry resumes from the last persisted block (no duplicate requests for completed
  blocks).
- Leaving and re-entering the screen resumes an in-progress/failed run automatically;
  a `submitted` entry does not auto-start and shows the confirmation action.
- `ScreenTitleBar` is used.
- Tests (RTL): progress rendering, incremental sections, failed + retry, resume on
  mount, submitted entry does not auto-start.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-017 — Per-sentence review UI with red/green diff

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the component, and use `ScreenTitleBar` on the hosting screen.**

### Requirements

- Create `mobile/src/components/WritingDiffText.tsx` that renders `DiffSegment[]`:
  `removed` = red + line-through, `added` = green, `same` = normal text, using theme
  colors (`colors.danger`, `colors.success`, `colors.textPrimary`).
- Create `mobile/src/components/WritingSentenceReviewCard.tsx` showing, for one
  sentence:
  - the learner's original sentence (read-only),
  - the **corrected** sentence with an inline diff (original → corrected),
  - the **better version** (rewrite) with an inline diff,
  - the issue list (type badge, wrong → suggestion, explanation, rule),
  - vocabulary upgrades, naturalness, coherence and register notes,
  - when `major_change` / `shouldPresentAsRewrite` is true, show the **whole
    original sentence struck through** and the rewrite below instead of an inline
    diff.
- Render the cards in `WritingEntryScreen` grouped by sentence order.

### Acceptance criteria

- Red strike-through and green additions are visually correct and use theme tokens.
- Whole-sentence replacement mode triggers on a large difference.
- Every §2.4 field renders when present and is omitted cleanly when absent.
- Accessibility: the diff has a readable accessibility label; the struck/added text
  is understandable without color alone (e.g. prefix labels in the a11y label).
- `ScreenTitleBar` is used on `WritingEntryScreen`.
- Every text block in the cards (original, corrected, rewrite, issues, notes) is
  **selectable** (Rule 2c).
- Tests (RTL): inline diff rendering, replacement mode, issue list, notes,
  accessibility labels, `selectable` set on the text blocks.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-018 — Overall review UI

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the component, and use `ScreenTitleBar` on the hosting screen.**

### Requirements

- Create `mobile/src/components/WritingOverallReview.tsx` rendering §2.5: the
  estimated CEFR level with confidence and rationale, the summary, strengths,
  weaknesses, recurring errors, grammar/vocabulary/coherence notes, next steps,
  encouragement, the **level+ paragraph** with its explanation, and suggested
  prompts.
- The CEFR estimate is informational only: show it, but never offer a control that
  changes the learning profile.
- Render below the per-sentence cards on `WritingEntryScreen`.

### Acceptance criteria

- All fields render when present; unknown/absent fields are omitted cleanly.
- The level badge shows the estimate; tapping it does not modify the profile.
- The level+ paragraph is visually separated and labelled as a stretch paragraph.
- All review text is **selectable** (Rule 2c).
- `ScreenTitleBar` is used on `WritingEntryScreen`.
- Tests (RTL): full render, missing optional fields, informational-only behaviour,
  suggested prompts, `selectable` set.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-019 — Original vs improved comparison view

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the view, and use `ScreenTitleBar` on the hosting screen.**

### Requirements

- Add a comparison section to `WritingEntryScreen` that shows the **whole original
  entry** beside/above the **complete improved entry** (the corrected-and-rewritten
  sentences joined), with a toggle between:
  - **Inline diff** (word-level red/green over the whole entry), and
  - **Side by side** (original panel vs improved panel) for narrow screens becoming
    stacked.
- Use `writingDiff.diffWords` over the reconstructed improved text; keep the
  original immutable and re-derived from the sentence reviews' `original_text` so it
  always matches what the learner wrote.

### Acceptance criteria

- The original paragraph is shown exactly as written.
- The improved paragraph is the concatenation of corrected/rewritten sentences, in
  order.
- Toggling between inline diff and side-by-side works and preserves scroll sanity.
- The original and improved paragraphs are **selectable** (Rule 2c).
- `ScreenTitleBar` is used.
- Tests (RTL): both modes render, toggle works, original text matches the entry
  content, `selectable` set.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-020 — Home entry row and serverless gating

Status: `[x]`

Priority: `P1`

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before finalizing the row, and keep the Home layout consistent with the existing
rows.**

### Requirements

- Add a **Writing journal** row to the Practice section in
  `mobile/src/screens/HomeScreen.tsx`: `icon: 'journal'`,
  `modes: ['serverless']`, `testID: 'home-open-writing'`, navigating to
  `WritingJournal`.
- Optional trailing indicator: show "Write today" when the learner has no
  non-draft entry for the current local day (reuse `countWritingEntriesForDay`),
  computed on focus like the due badges.

### Acceptance criteria

- The row appears only in serverless mode and navigates to the journal list.
- In server mode the row is absent.
- The "Write today" indicator updates after an entry is submitted and Home regains
  focus; a local database failure never breaks the Home hub.
- Tests (RTL): row visible serverless / hidden server, navigation, indicator
  presence.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-021 — Guide entry

Status: `[x]`

Priority: `P2`

### Requirements

- Add `writingJournal` to `GUIDE_IDS` (`mobile/src/guide/types.ts`), to
  `guideEntries` and to the Practice section of `guideSections`
  (`mobile/src/guide/guideContent.ts`).
- The entry explains the feature, the steps, the AI request budget (prompt request +
  one request per sentence block + one overall request), what the learner controls
  (topic, extra prompt), the fact that the original is preserved, and a `tryIt`
  deep link to `WritingJournal`. `mode: 'serverless'`.

### Acceptance criteria

- The guide invariants test passes (every id has exactly one entry; deep links are
  valid parameterless routes).
- The AI-usage rows accurately state the request count model.
- Tests pass and the guide renders in the Practice section.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-022 — Clear local data

Status: `[x]`

Priority: `P1`

### Requirements

- Extend `mobile/src/db/clearLocalData.ts` to delete the writing tables (following
  the existing explicit order: AI calls / sentence reviews / overall reviews /
  feedback jobs / entries / daily prompts / topics) and to reset the matching
  `sqlite_sequence` names.
- Update the function's docstring to list the writing tables.

### Acceptance criteria

- "Clear local data" removes all writing topics, entries, reviews, jobs, prompts and
  AI calls.
- Authentication tokens, theme and application mode are untouched.
- Tests: clearing removes writing rows and leaves the rest intact.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WJ-023 — Final quality gates and regression audit

Status: `[ ]`

Priority: `P1`

### Requirements

- Verify the full serverless journey end to end:
  `Home → Writing journal → Write today → prompt → write 50–200 words → auto-save →
  finish (no AI) → Review with AI → confirmation modal (estimated request count) →
  progress → per-sentence reviews → overall review → comparison view → revisit from
  history → Topics (create/edit/delete) → clear local data`.
- Confirm finishing never triggers an AI request and that the review starts only
  after confirmation.
- Confirm a failed run can be retried (model failover first, then the feature's
  Retry) without repeating completed blocks.
- Confirm the feature is invisible in server mode and that no `backend/` file
  changed.
- Confirm every AI response is persisted and a revisiting entry shows the complete
  review without new requests.
- Run the mobile quality gates. (This feature does not touch the backend, so no
  backend checks are required.)

### Acceptance criteria

- `pnpm lint`, `pnpm test`, `pnpm typecheck` pass (mobile).
- No task in this file is marked complete unless its acceptance criteria are met.
- All UI screens use `ScreenTitleBar`, and all review text is selectable.
