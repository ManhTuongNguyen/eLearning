# English Learning Chat — Home Screen Word Widget (V1)

## 0. Purpose and instructions for the coding agent

This document is a focused **feature task list**. It adds an Android home-screen
widget that shows one word from the learner's word bank with its IPA, and shows
more or less detail depending on the widget's size on the home screen — compact
widgets show the word, IPA and actions, while large widgets show the full
card (part of speech, multiple definitions, example and topic). It also adds
**Read aloud** (TTS), a shuffle action, card-to-detail navigation, and rotation
that changes the word on a timer and whenever the phone is unlocked.

The widget is a **native Android App Widget**. React Native cannot render a
home-screen widget and cannot be started by the launcher, so the split is:

```text
React Native (JS)                         Native Android (Kotlin)
─────────────────                         ───────────────────────
SQLite word bank                          SharedPreferences snapshot
      │                                         ▲
      ▼                                         │
buildWidgetSnapshot() ── WordWidgetModule ──────┘
                                          AppWidgetProvider + RemoteViews
                                          AlarmManager + unlock receiver
                                          TextToSpeech service
```

React Native only builds and pushes a **compact JSON snapshot** of eligible
words. The native side owns rendering, rotation and speech, so the widget keeps
working when the app is closed or the phone has just rebooted.

IMPORTANT:

- **Android only in V1.** An iOS WidgetKit version is a later phase (see §2.14
  and §5). Do **not** attempt to share the same rendering code with iOS.
- **Do NOT change the Django backend.** This feature is serverless-only, like
  the word bank (`WORD_BANK_V1.md`) and word capture (`WORD_CAPTURE_V1.md`).
- Read the existing word-bank, TTS, settings, capture and navigation code first:
  `db/wordRepository.ts`, `db/types.ts`, `screens/WordTopicsScreen.tsx`,
  `screens/WordTopicScreen.tsx`, `screens/WordDetailScreen.tsx`,
  `tts/*`, `screens/TTSSettingsScreen.tsx`, `screens/SettingsScreen.tsx`,
  `hooks/CapturedWordSync.tsx`, `db/clearLocalData.ts`, `navigation/*`,
  `android/.../MainApplication.kt`.
- **No new database migration is needed.** The widget snapshot is derived from
  the existing words tables. Do not add tables or columns for this feature.
- **The snapshot is the only bridge.** The native widget must never open the
  React Native SQLite database. All data it needs must be in the snapshot.
- **Offline by design.** The widget makes no network request. TTS uses the
  device engine. The Free Dictionary API is never called from the widget.
- **Do not log word content or user data.** The snapshot stays in app-private
  SharedPreferences.
- **Every UI task must use the `ui-ux-pro-max` skill** at
  `~/.agents/skills/ui-ux-pro-max` before designing anything, and every new
  React Native screen must use `ScreenTitleBar` from
  `mobile/src/components/ScreenTitleBar`.
- React Native icons go through the existing icon seam
  (`mobile/src/components/Icon.tsx`). Android widget icons are vector drawables
  and are not part of that seam.
- Add or update regression tests for **every** task. Native widgets need both
  Jest tests (snapshot/settings/sync) and Java/Kotlin unit tests for pure
  helpers; device-only behaviour is verified manually with the `adb` commands
  in the task.
- No Vietnamese string is added anywhere. All copy is English.
- Priority does not override dependencies: always take the first incomplete
  dependency-safe task.

---

# 1. Product definition

## 1.1 The problem

The word bank is a strong study tool, but it only exists when the learner opens
the app and navigates to it. The most valuable moments for vocabulary exposure
are the small gaps of the day — unlocking the phone, glancing at the home
screen between tasks. A home-screen widget turns those gaps into passive
exposure without adding another notification.

## 1.2 The feature

A resizable Android home-screen widget shows **one word at a time** and adapts
the amount of detail to its size on the home screen:

- the word in large type,
- its IPA when the dictionary provided one,
- its part of speech (as a small label on the definition line),
- its first definition,
- up to two further definitions on a large card,
- the topic it came from,
- a first example sentence when one exists.

The widget is **size-adaptive**: the detail it shows follows the widget's size on
the home screen — a **compact** widget (≤ 2 rows) puts the word, IPA, part of
speech and actions on one row, with the definition on 3x1/4x1 only, a **large**
widget (3+ rows) shows the full card (further definitions and example), the
two-column 2x4 card omits the example, and only a four-column card with five or
more rows adds the Change topic footer. See §2.6 for the size tiers. The content switches
remain available and default to on, so a field can still be hidden on a large
widget.

The learner can:

- tap **Read aloud** to hear the word through the device TTS engine,
- tap **Change word** to advance to another random word immediately,
- tap the word/card to open that word's **Word detail** screen directly in the
  app,
- open the **widget settings** from the widget,
- choose which words the widget draws from — **Collected words by default**,
  one specific topic, or all topics,
- set the rotation period (15 minutes / 30 minutes / 1 hour / 3 hours, or
  manual only) and whether unlocking the phone advances the word.

The widget is **serverless-only**, matching the word bank. In server mode it
shows a short "available in serverless mode" state instead of stale words.

## 1.3 User journey

```text
Settings
  └── Word bank
        └── Home screen widget
              ├── Add widget to home screen (Android 8+ pin request)
              ├── Words to show: Collected words (default) / a topic / all topics
              ├── Change every: 15 min / 30 min / 1 hour / 3 hours / Manual
              ├── Change on unlock: on (default)
              ├── Show definition / part of speech / example: on by default
              └── Preview card

Home screen widget
  ├── compact (≤ 2 rows: 2x1 / 2x2 / 3x1 / 3x2 / 4x1 / 4x2): one row with word + IPA + POS (4x1) + speaker + shuffle, then the definition on 3x1/4x1
  ├── large   (3+ rows): full reading card + further definitions + example
  ├── large, narrow (2 columns, 4+ rows): the large card without the example
  ├── full    (4 columns, 5+ rows): large card + topic footer
  ├── Read aloud (device TTS, no app launch)
  ├── Shuffle / Change word (advance to another random word)
  ├── tap word/card → Word detail
  └── topic label / settings icon → widget settings

Phone locked and unlocked
  └── current word advances (when "Change on unlock" is on)

Timer fires
  └── current word advances (when a period is selected)

App opened / word added / word deleted / word enriched
  └── snapshot refreshed so the widget never shows a deleted word
```

## 1.4 Confirmed product decisions

These decisions were confirmed by the product owner (2026-11-22) and are binding
for this task list.

| Decision | Confirmed choice |
| --- | --- |
| Platform | **Android only in V1**; iOS WidgetKit is a later phase. |
| Data source | The existing word bank. Default scope is the seeded **Collected words** topic. |
| Available modes | **Serverless only.** In server mode the widget shows an unavailable state. |
| Word eligibility | Only words with `data_status='complete'`, `suspended=0`, and at least one dictionary definition. Dataless words cannot be displayed. |
| Word source | Selectable: **Collected words** (default), **a single topic**, or **All topics** (all topics mixed). In every case, all eligible words in that source, **not** filtered by review state. |
| Card content | **Size-adaptive**: compact (≤ 2 rows) = word + IPA + actions (+ definition); large (3+ rows) = full card (+ further definitions + example); the two-column 2x4 card = large without the example; full (4 columns, 5+ rows) adds the topic footer. No AI calls are made for the widget. |
| Widget sizes | Resizable with one rule: compact at ≤ 2 rows (2x1/2x2/3x1/3x2/4x1/4x2), large at 3+ rows, the two-column 2x4 card without the example (2x5 shows it), and full with the topic footer at 4 columns and 5+ rows. Unknown bounds fall back to Medium. |
| Content switches | Advanced trims layered on top of the size tiers (definition, part of speech, example); all default to **on**. |
| Details action | Tapping the word or card opens that word's Word detail screen directly; there is no redundant Details icon. |
| Change word | An explicit **Change word** action advances to another random word (never the current one when more than one exists), in addition to the timer and unlock rotation. |
| TTS | Device TTS only, using the app's saved voice/rate/pitch. Reads **only the word**; no definition/example narration. |
| Rotation | Shuffled deck; the widget advances through it. Periodic refresh default **30 minutes**; unlock refresh default **on**. |
| Minimum interval | **15 minutes** (Android battery-friendly floor). Exact alarms are deliberately not used. |
| Lock screen | Modern Android does not support third-party custom lock-screen widgets. "After phone awake" means **refresh on unlock**, not a lock-screen widget. |
| Multiple widgets | V1 uses one shared scope/interval setting for every widget instance; each instance keeps its own cursor. Per-widget scope is a V2 item. |
| Topic changes | Settings in the app, reachable with **one tap from the widget** (the topic footer opens the scope section). No native in-widget picker in V1. |
| Snapshot storage | App-private `SharedPreferences`, written by a small native module. No new database table. |
| Snapshot refresh | On app start/foreground, after word mutations, after settings changes, after a mode change, and after clearing local data. |
| Deep links | Widget word/card → Word detail; widget topic/settings → the dedicated React Native settings screen. |
| Language | English only, consistent with the word bank. |

### 1.5 Suggested extras (in scope unless marked future)

These are low-cost additions that make the widget feel finished:

- **Change word** (shuffle) and **Read aloud** actions directly on the widget;
  the card itself opens Word detail.
- **Size-adaptive content**: a compact widget keeps the word, IPA and actions on
  one row (plus the definition on 3x1/4x1), while a large widget adds further
  definitions and an example; the two-column 2x4 card skips the example, and
  only the largest card adds the
  topic. The content switches remain as optional trims.
- **Empty and unavailable states** that link to the Word bank or Settings.
- **Preview card** in the widget settings so the learner sees the result before
  adding the widget.
- **No-repeat rotation**: a shuffled deck avoids showing the same word twice
  in a row.

Future (not V1): mark-known/star actions from the widget, per-widget topics,
iOS WidgetKit, lock-screen/always-on widgets, daily word-of-the-day, share/copy
from the widget.

---

# 2. Technical specification

## 2.1 Architecture and boundaries

- **JS owns data selection.** The snapshot builder reads SQLite, filters words,
  resolves topics and builds a shuffled deck. This is pure and fully testable.
- **Native owns presentation.** The AppWidgetProvider reads the snapshot,
  renders RemoteViews, advances the cursor, schedules updates and speaks.
- **One native module.** `WordWidgetModule` exposes only snapshot/settings
  operations to React Native. No screen talks to SharedPreferences directly.
- **No React on widget updates.** The widget update path must never start
  React Native, Hermes or the JS bundle.
- **No database access from native.** If the snapshot is missing, the widget
  shows an empty state.

## 2.2 Snapshot contract

`mobile/src/widget/types.ts` defines the shared types. The native side stores
the JSON verbatim and parses defensively.

```ts
export type WidgetScope =
  | { kind: 'collected' }
  | { kind: 'topic'; topicId: number }
  | { kind: 'all' };

export interface WidgetWord {
  /** words.id — used for the deep link and the no-repeat check. */
  id: number;
  text: string;
  /** First non-empty IPA, or null. */
  ipa: string | null;
  /** Part of speech of the selected sense, or null. */
  partOfSpeech: string | null;
  /** First definition of the selected sense (already shortened). */
  definition: string;
  /** Up to two further definitions, carried for the large tier. */
  extraDefinitions: string[];
  /** First available example (already shortened), or null. */
  example: string | null;
  topicId: number;
  topicTitle: string;
  /** Number of dictionary sense groups, for a small "+N meanings" hint. */
  senseCount: number;
}

export interface WidgetTopicRef {
  id: number;
  title: string;
  isSystem: boolean;
  /** Complete, non-suspended words eligible for the widget in this topic. */
  wordCount: number;
}

export type WidgetUnavailableReason =
  | 'server-mode'
  | 'cleared'
  | 'no-words'
  | 'not-configured';

export interface WidgetSnapshot {
  version: 1;
  generatedAt: string;
  /** false when the widget must show a notice instead of a word. */
  available: boolean;
  unavailableReason: WidgetUnavailableReason | null;
  scope: { kind: WidgetScope['kind']; topicId: number | null; label: string };
  /** The shuffled rotation deck. Native advances through it and wraps. */
  words: WidgetWord[];
  /** Topics available for the settings picker / a future native picker. */
  topics: WidgetTopicRef[];
  /** Content switches the native renderer must respect (the size tier caps these). */
  display: {
    showDefinition: boolean;
    showExample: boolean;
    showPartOfSpeech: boolean;
  };
  /** Rotation schedule the native scheduler must apply. */
  refresh: {
    minutes: number;
    onUnlock: boolean;
  };
  /** Mirrors the app's TTS preferences so native TTS matches the app. */
  speech: { rate: number; pitch: number; voiceId: string | null };
  /** Total complete/eligible words before the display cap. */
  eligibleWordCount: number;
}
```

Constants (single named values, not ranges):

| Constant | Value | Meaning |
| --- | --- | --- |
| `WIDGET_SNAPSHOT_VERSION` | `1` | Snapshot format version. |
| `WIDGET_DEFAULT_REFRESH_MINUTES` | `30` | Default rotation period. |
| `WIDGET_ALLOWED_REFRESH_MINUTES` | `[0, 15, 30, 60, 180]` | `0` = manual only. |
| `WIDGET_MIN_REFRESH_MINUTES` | `15` | Android battery-friendly floor. |
| `WIDGET_UNLOCK_DEDUPE_SECONDS` | `5` | Ignore duplicate unlock broadcasts. |
| `WIDGET_MAX_WORDS` | `300` | Snapshot display cap. |
| `WIDGET_DEFINITION_MAX_CHARS` | `180` | Definition truncation. |
| `WIDGET_EXTRA_DEFINITION_MAX` | `2` | Further definitions carried for the large tier. |
| `WIDGET_EXAMPLE_MAX_CHARS` | `160` | Example truncation. |
| `WIDGET_IPA_MAX_CHARS` | `40` | IPA truncation. |
| `WIDGET_TOPIC_MAX_CHARS` | `40` | Topic label truncation. |
| `WIDGET_MAX_SNAPSHOT_BYTES` | `524288` | Reject a runaway snapshot (512 KiB). |
| `WIDGET_TIER_CELL_DP` | `70` | Home-screen cell size used to derive the size tier. |
| `WIDGET_TIER_GUTTER_DP` | `30` | Constant in the cell formula `cells = (dp + 30) / 70`. |
| `WIDGET_TIER_MIN_COLS` | `2` | Narrowest supported span; also the floor in `columns()`. |
| `WIDGET_TIER_COMPACT_MAX_ROWS` | `2` | One- and two-row cards use the compact card. |
| `WIDGET_TIER_FULL_MIN_COLS` | `4` | The full card needs four columns **and** five rows. |
| `WIDGET_TIER_FULL_MIN_ROWS` | `5` | See above. |
| `WIDGET_TIER_NARROW_MAX_COLS` | `2` | Narrow cards at four rows use the large layout without the example. |
| `WIDGET_TIER_NARROW_LARGE_MIN_ROWS` | `4` | See above. |
| `WIDGET_TIER_NARROW_LARGE_MAX_ROWS` | `4` | A 2x5 card has room for the example, so it uses the regular large card. |

Snapshot rules:

- The snapshot is a **display deck**, not a second database. It is rebuilt from
  SQLite whenever data changes.
- `words` is already shuffled by the JS builder. Native owns only the cursor, so
  selection logic is deterministic and testable.
- The selected scope is recorded in `scope`; `topics` always lists every
  learner topic (including Collected words) for the settings picker.
- `speech` mirrors the current TTS preferences at sync time.
- If the chosen topic was deleted, the builder falls back to Collected words and
  sets `scope.label` to the fallback label; it never leaves the widget pointing
  at a dead id.
- If no eligible words exist, `available=false`, `unavailableReason='no-words'`,
  and the widget shows the empty state.

## 2.3 Snapshot builder (`mobile/src/widget/widgetSnapshot.ts`)

Pure module (no storage, no clock, no network, no React):

- `buildWidgetWord(word: WordRecord, topicTitle: string): WidgetWord | null`
  - returns `null` when the word has no usable definition;
  - picks the **first sense group with at least one non-empty definition**;
  - the definition is that group's first definition;
  - up to two further non-blank, non-duplicate definitions are carried for the
    large tier, in sense/definition order;
  - the example is the first non-empty `example` in that definition, then the
    next definitions of the same sense, then other senses (first match wins);
  - IPA is the first non-empty `phonetics_json` entry;
  - part of speech is the chosen sense's `partOfSpeech`;
  - `senseCount` is the number of sense groups with definitions;
  - all text passes `sanitizeWidgetText` (collapse whitespace/newlines, trim,
    cap length with `…` only when the widget renderer cannot ellipsize on its
    own; the stored `definition` is capped here).
- `sanitizeWidgetText(value, maxChars): string` — collapse whitespace, trim,
  cap. Missing/blank input returns `''`.
- `eligibleWidgetWords(words): WordRecord[]` — keeps `data_status='complete'`,
  `suspended=false`, and words that yield a `WidgetWord`.
- `resolveWidgetScope(scope, topics, systemTopicId): { scope, words, label, fallback }`
  - `collected` → the system topic's words;
  - `topic` → that topic's words; if the topic no longer exists, fall back to
    Collected words;
  - `all` → every eligible word across topics;
  - if Collected words doesn't exist (corrupt DB), fall back to all eligible
    words and label it `All words`.
- `shuffleWidgetDeck(words, random, previousWordId?)` — Fisher–Yates with an
  injected RNG; when more than one word exists and the first shuffled word is
  `previousWordId`, swap it with the next entry so a sync does not immediately
  repeat the currently displayed word.
- `buildWidgetSnapshot(input): WidgetSnapshot` — input:
  `{ words, topics, settings, systemTopicId, mode, speech, generatedAt, random, previousWordId? }`.
  - `mode !== 'serverless'` → `available=false`, reason `server-mode`, empty
    words, but still include topics for the settings screen.
  - empty deck → `available=false`, reason `no-words`.
  - copies `settings.refreshMinutes` / `refreshOnUnlock` into `refresh` and the
    three content switches into `display`, so the native renderer and scheduler
    need no second settings channel. The renderer further caps these by the
    widget size tier (§2.6).
  - applies `WIDGET_MAX_WORDS` after shuffling (never silently truncates before
    counting `eligibleWordCount`).
- No function mutates its inputs.

## 2.4 Widget settings (`mobile/src/widget/widgetSettings.ts`)

Persisted in AsyncStorage under `app.wordWidgetSettings`, following the same
policy as `tts/speechSettings.ts` (invalid values fall back to defaults).

```ts
export interface WidgetSettings {
  scope: WidgetScope;                 // default { kind: 'collected' }
  refreshMinutes: number;             // default 30; 0 = manual only
  refreshOnUnlock: boolean;           // default true
  showDefinition: boolean;            // default true
  showExample: boolean;               // default true
  showPartOfSpeech: boolean;          // default true
}

export const DEFAULT_WIDGET_SETTINGS: WidgetSettings = {
  scope: { kind: 'collected' },
  refreshMinutes: WIDGET_DEFAULT_REFRESH_MINUTES,
  refreshOnUnlock: true,
  showDefinition: true,
  showExample: true,
  showPartOfSpeech: true,
};
```

- `normalizeWidgetSettings(raw): WidgetSettings` — unknown scope → Collected
  words; `topic` scope without a positive `topicId` → Collected words; an
  unsupported interval snaps to the nearest allowed value or the default; booleans
  must be literal booleans or they fall back to defaults.
- `loadWidgetSettings()` / `saveWidgetSettings(settings)` / `clearWidgetSettings()`.
- Saving settings immediately triggers a widget sync (see TASK-WW-007); the
  settings screen does not write SharedPreferences directly.

## 2.5 Native bridge (`mobile/src/widget/nativeWidget.ts` + Kotlin module)

The JS wrapper resolves `NativeModules.WordWidget` lazily on every call, so it
is importable in Jest and on iOS, where it becomes a silent no-op.

```ts
export interface WordWidgetSyncResult {
  ok: boolean;
  bytes: number;
  reason?: 'too-large' | 'native-unavailable' | 'invalid';
}

export function isWordWidgetAvailable(): boolean;
export function syncNativeWidgetSnapshot(snapshot: WidgetSnapshot): Promise<WordWidgetSyncResult>;
export function clearNativeWidgetSnapshot(): Promise<void>;
export function refreshNativeWidget(): Promise<void>;
export function syncNativeSpeechPreferences(speech: SpeechPreferences): Promise<void>;
export function requestPinWordWidget(): Promise<boolean>;
export function consumeWidgetLaunchRequest(): Promise<WidgetLaunchRequest | null>;
```

Kotlin surface (`WordWidgetModule.kt`):

| Method | Behaviour |
| --- | --- |
| `syncSnapshot(snapshotJson, promise)` | Validates size, parses enough to prove it is an object with `version`, writes `snapshot_json` and `snapshot_updated_at`, applies the snapshot's `display` and `refresh` values, mirrors `speech` into `speech_json`, updates every widget and reschedules the alarm; when `available=false` it cancels the alarm instead. Never throws to JS. |
| `clearSnapshot(promise)` | Removes the snapshot and cursor keys, updates widgets to the empty state and cancels the alarm. |
| `refresh(promise)` | Sends the refresh broadcast/updates every widget immediately. |
| `syncSpeechPreferences(json, promise)` | Writes `speech_json` for the TTS service. |
| `requestPinWidget(promise)` | Uses `AppWidgetManager.requestPinAppWidget` on API 26+; resolves `false` when unsupported. |
| `consumeLaunchRequest(promise)` | Returns and clears the one-shot request left by `MainActivity` (word id or settings). |

Native storage contract (`SharedPreferences` file `word_widget`):

| Key | Value |
| --- | --- |
| `snapshot_json` | The snapshot string, verbatim. |
| `snapshot_updated_at` | ISO instant. |
| `cursor_<appWidgetId>` | Current deck position for that widget. |
| `last_advance_at` | Last time a rotation advanced a word (dedupe). |
| `speech_json` | `{ rate, pitch, voiceId }`. |
| `pending_launch_json` | One-shot MainActivity request. |

## 2.6 Android widgets (`android/app/src/main/java/com/elearningmobile/wordwidget/`)

- `WordWidgetProvider : AppWidgetProvider`
  - `onUpdate` renders every widget id.
  - `onReceive` handles `ACTION_CHANGE_WORD`, `ACTION_REFRESH`, `ACTION_OPEN_WORD`,
    `ACTION_OPEN_SETTINGS`, `ACTION_SPEAK`, `ACTION_STOP_TTS`.
  - `onEnabled` schedules the alarm; `onDisabled`/`onDeleted` cancels and removes
    that widget's cursor.
  - `onAppWidgetOptionsChanged` re-renders the widget with the tier for the new
    size (see "Size tiers" below).
- `WordWidgetStore` — safe JSON read/write, cursor helpers, last-advance time.
- `WordWidgetRenderer` — builds RemoteViews: text fields, visibility, pending
  intents, content descriptions, empty/unavailable states.
- `WordWidgetScheduler` — inexact repeating alarm + boot reschedule.
- `WordWidgetSystemReceiver` — `ACTION_USER_PRESENT`, `ACTION_BOOT_COMPLETED`,
  `ACTION_MY_PACKAGE_REPLACED`.
- `WordWidgetTtsService` — owns the Android `TextToSpeech` instance.
- `WordWidgetLaunch` — one-shot pending navigation request for `MainActivity`.
- Resource files:
  - `res/layout/word_widget_small.xml` (2x1 / 2x2: word + IPA + speaker and a
    right-aligned shuffle action; no definition view),
  - `res/layout/word_widget_compact.xml` (3x1 / 4x1: word, IPA, speaker and
    shuffle on one row, then the definition; 4x1 also shows the part of speech),
  - `res/layout/word_widget_large.xml` (large, 2x4 and full: the reading card
    with further definitions and the example; the 2x4 card hides the example and
    the full card adds the topic footer),
  - `res/layout/word_widget.xml` (Medium fallback when the launcher reports no
    bounds; contains every field, and the renderer shows or hides each field per
    tier and per content switch),
  - `res/xml/word_widget_info.xml` (`updatePeriodMillis=0`, resizable on both
    axes, `widgetCategory="home_screen"`, `minWidth=110dp`/`minHeight=40dp` and
    matching `minResizeWidth`/`minResizeHeight` so the 2x1 tier is reachable,
    `maxResizeHeight=240dp` (four rows by the renderer's cell formula), no
    horizontal maximum so four-column launchers can reach full width, and
    `previewLayout`),
  - `res/drawable/widget_background.xml`, `res/drawable/widget_button_ripple.xml`,
    action icons for speaker/shuffle/settings (vector by default, PNG
    fallback if a launcher cannot render vectors in RemoteViews),
  - `res/values/colors.xml` + `res/values-night/colors.xml` (light/dark widget
    palette matching the app's tokens),
  - `res/values/strings.xml` (widget description, empty/unavailable copy,
    accessibility labels).

RemoteViews constraints:

- Allowed views only (`LinearLayout`, `RelativeLayout`, `FrameLayout`, `TextView`,
  `ImageView`, `ImageButton`, `Button`). No Compose, no RecyclerView, no custom
  views, no `ConstraintLayout`.
- Use `@color/widget_*` resources and `values-night` for dark mode. The widget
  follows the **system** light/dark setting, which is the platform convention; it
  does not try to read the app's manual theme override from AsyncStorage.
- Buttons use a ripple background and have a minimum touch target close to
  48dp; content descriptions are set explicitly from Kotlin.
- Definitions use `maxLines` + `ellipsize="end"`. IPA is hidden when empty. The
  example uses `maxLines` + `ellipsize="end"` and is shown only on the Large and
  Full cards, when its setting is on and an example exists; the two-column 2x4
  card and the compact cards omit it. POS is shown on 4x1 and every large card,
  and hidden on 2x1/2x2/3x1 or when its setting is off.
- The word is the largest text. Tapping the word or card opens Word detail; no
  separate Details icon is rendered.
- The topic footer is a button that opens widget settings.
- No `android:configure` activity is used in V1: adding the widget starts with
  the saved/default settings (Collected words), and the learner configures it
  from the topic footer or from Settings → Home screen widget.
- Widget preview layout (`previewLayout` on API 31+) shows a sample word so the
  launcher picker is not a blank rectangle.

### Size tiers (responsive content)

Android does not let a widget rebuild its layout dynamically, but it does report
the current size in dp and fires `onAppWidgetOptionsChanged` when the learner
resizes it. The renderer converts the reported size into a tier with one rule,
`WordWidgetRenderer.tierForSize(widthDp, heightDp)`, and decides what to show. A
field is shown only when **both** the tier allows it and its content switch (if
any) is on.

| Tier | Home-screen size | Rule | Content |
| --- | --- | --- | --- |
| Compact (`TWO_BY_ONE` / `THREE_BY_ONE` / `FOUR_BY_ONE`) | 2x1, 2x2, 3x1, 3x2, 4x1, 4x2 | ≤ 2 rows, split by width | one row with word + IPA + speaker (+ part of speech on 4x1) + shuffle, then the definition on 3x1/4x1 |
| Large | 3+ rows, except the two-column four-row and full cases | rows ≥ 3 | large card: further definitions + example, no topic footer |
| Large narrow (`LARGE_TALL`) | 2x4 | 2 columns and exactly 4 rows | the large card **without** the example |
| Full | 4x5 and up | 4 columns and ≥ 5 rows | the full card plus the Change topic footer |
| Medium (fallback) | unknown bounds | width or height missing | the medium reading card |

- `cells(dp) = round((dp + WIDGET_TIER_GUTTER_DP) / WIDGET_TIER_CELL_DP)`.
- Read `OPTION_APPWIDGET_MIN_WIDTH` and the larger of
  `OPTION_APPWIDGET_MIN_HEIGHT` / `OPTION_APPWIDGET_MAX_HEIGHT` from
  `AppWidgetManager.getAppWidgetOptions(appWidgetId)`. The minimum height can
  be the landscape bound and must not collapse a multi-row card to the compact
  card.
- When the options are missing (an older launcher or a first render), default to
  **Medium** so the widget is never blank and is not stuck at the smallest tier.
- Layouts: `word_widget_small.xml` for `TWO_BY_ONE` (2x1/2x2),
  `word_widget_compact.xml` for `THREE_BY_ONE`/`FOUR_BY_ONE` (3x1/4x1),
  `word_widget_large.xml` for Large, the 2x4 card and Full, and
  `word_widget.xml` for the Medium fallback. Every layout is driven by
  per-field visibility (`setViewVisibility`).
- Read aloud and Change word are present in every tier. Speak stays beside the
  word/IPA; Shuffle is right-aligned below the compact definition and joins
  Speak in the large header.
- The example is shown only on Large and Full. The two-column 2x4 card omits it
  because four rows leave no room for a sentence; 2x5 has the room and shows it.
- Large and Full show the primary definition, up to two further definitions and
  the first example, subject to the content switches (which default to on).

Tier precedence (evaluated in this order):

1. Compact (≤ 2 rows): word, IPA, part of speech on 4x1 only, and one
   definition on 3x1/4x1 only.
2. Full (4 columns, ≥ 5 rows): the large card plus the topic footer.
3. Large narrow (2 columns, exactly 4 rows): the large card without the example.
4. Large (everything else with 3+ rows, including 2x5): the large card with the
   example and without the topic footer.

## 2.7 Rotation model

- **Deck**: JS shuffles eligible words and stores them in `words` order.
- **Cursor**: each widget instance has `cursor_<appWidgetId>`. Each advance
  increments it; at the end it wraps to 0 (the deck reshuffles on the next app
  sync).
- **No immediate repeat**: the JS builder avoids putting the last displayed word
  first when it rebuilds a deck.
- **Periodic**: `AlarmManager.setInexactRepeating(ELAPSED_REALTIME, ...)` with the
  setting interval (15/30/60/180 minutes). Inexact is deliberate: no
  `SCHEDULE_EXACT_ALARM` permission, no wake locks, and Doze may delay it.
- **Unlock**: advances the word when `refreshOnUnlock` is on and the last
  advance was more than `WIDGET_UNLOCK_DEDUPE_SECONDS` ago. `ACTION_USER_PRESENT`
  is not an implicit-broadcast exception on Android 8+, so a manifest filter only
  works on API 24–25; delivery therefore comes from three sources, all funnelled
  through `WordWidgetUnlock.advanceOnUnlock` so only one advance wins:
  1. the runtime `ACTION_USER_PRESENT` registration in `MainApplication`
     (instant, while the app process lives);
  2. the opt-in `WordWidgetUnlockService` accessibility service, which the
     system binds and rebinds itself, so an unlock is still seen after the app
     process was killed (no window content is read: it only maps window state
     changes to `KeyguardManager.isKeyguardLocked`);
  3. a 15-minute inexact wake-up ping (`ACTION_UNLOCK_CATCH_UP`) that measures
     deep-sleep time between observations and advances once when the phone was
     asleep, which is the no-permission fallback when the service is off.

  The accessibility service is the only way to react to the unlock moment with
  the app closed and without a persistent notification, so it is opt-in in
  Settings → Accessibility (the in-app guide's widget page opens that screen
  through `WordWidgetModule.openAccessibilitySettings`); while enabled it keeps
  the app process resident.
- **Boot / app update**: `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED` reschedule the
  alarm and re-render.
- **Manual**: the widget's Change word/refresh action advances immediately.
- **App sync**: when JS pushes a new snapshot, native keeps the currently shown
  word if it is still in the new deck; otherwise it shows the first deck entry.
  Opening the app therefore never randomly changes a healthy word.

## 2.8 TTS from the widget

- The speaker button sends an explicit `PendingIntent` to `WordWidgetTtsService`
  with the word text.
- The service creates one `TextToSpeech` instance, sets the language to English
  (US), applies `speech_json` (rate/pitch/voice id when that voice exists),
  requests transient audio focus and speaks with `QUEUE_FLUSH`.
- One utterance at a time: a new tap stops the previous utterance; Change word/refresh
  sends `ACTION_STOP_TTS` so the widget never speaks a word it is no longer
  showing.
- On completion, error, or a 30-second timeout the service releases focus and
  calls `stopSelf()`.
- A missing voice or a failed engine initialization is silent (no crash, no
  notification). TTS never touches the network beyond whatever the installed
  engine normally does.
- The app's TTS settings are mirrored to native by `syncNativeSpeechPreferences`
  on every snapshot sync and every TTS settings save.

## 2.9 Sync service and triggers

`mobile/src/widget/widgetSync.ts`:

```ts
export async function syncWordWidget(
  db: SqlDriver,
  bridge: WidgetBridge,
  options?: { settings?: WidgetSettings; speech?: SpeechPreferences; mode?: ApplicationMode },
): Promise<WidgetSnapshot>;
```

- Reads the mode first (`loadApplicationMode`). In server mode it must **not**
  read the word database; it builds the unavailable snapshot from the mode only.
- In serverless mode it reads settings, speech preferences, topics, the system
  topic and eligible words.
- Builds the snapshot and calls `bridge.syncSnapshot`.
- Serializes concurrent calls (a single in-flight promise) and coalesces a burst
  into one follow-up run.
- Never throws to the caller; a failure is a no-op with the previous snapshot
  still visible (the widget is not broken by a transient DB error).

`mobile/src/widget/widgetEvents.ts` — a tiny event bus:

```ts
export function notifyWordWidgetDataChanged(): void;
export function subscribeWordWidgetDataChanged(listener: () => void): () => void;
```

`WordWidgetSync` (React component mounted in `App.tsx` beside
`CapturedWordSync`) runs on mount and on `AppState` active, and subscribes to
the event bus with a **500 ms debounce**.

Call `notifyWordWidgetDataChanged()` after these mutations:

- `WordReviewModal` keep-all / keep-selected / discard that actually writes;
- `WordTopicScreen` manual add, word delete, generation review apply;
- `WordDetailScreen` dictionary fetch, enrichment apply, word delete;
- `WordTopicsScreen` create/edit/delete topic;
- `CapturedWordSync` after `processCapturedWords` writes;
- mode switch in `SettingsScreen` (also pushes a server-mode snapshot);
- `TTSSettingsScreen` after saving preferences (speech-only sync);
- widget settings save (explicit sync + settings).

`clearServerlessLocalData` calls `clearNativeWidgetSnapshot()` after the SQLite
transaction succeeds, so a failed wipe never leaves the widget with stale data.

## 2.10 Mode gating and data clearing

- **Serverless only.** The widget is a word-bank feature. In server mode:
  - the Settings row is hidden;
  - the snapshot is replaced with `available=false`,
    `unavailableReason='server-mode'`;
  - the periodic alarm is cancelled and any in-flight TTS is stopped;
  - the widget shows "Word bank is available in serverless mode" and a button
    that opens Settings.
- **Clear local data** removes the snapshot, resets the cursor, restores the
  widget settings to their defaults (Collected words, 30 minutes, unlock on,
  all content switches on) and shows the empty state. It does not remove the
  widget from the home screen.
- The widget snapshot contains word content only; no API key, no auth token, no
  server data.

## 2.11 Deep links and launch requests

Because the app does not currently configure React Navigation linking, use a
one-shot native request instead of a URL scheme:

- Widget word/card tap: an explicit provider `PendingIntent` opens `MainActivity`
  with `EXTRA_WIDGET_WORD_ID`.
- Widget settings/topic button: `EXTRA_WIDGET_OPEN_SETTINGS`.
- `MainActivity.onCreate` and `onNewIntent` (the activity is `singleTask`) store
  the request through `WordWidgetLaunch`; `consumeWidgetLaunchRequest()` returns
  and clears it.
- A small `WidgetLaunchHandler` component under `NavigationContainer` reads it on
  mount and on `AppState` active, then navigates through a shared
  `navigationRef`:
  - word id → `WordDetail: { wordId }`; if the word was deleted, show a toast and
    land on `WordTopics`;
  - settings → `WordWidgetSettings`.
- The widget settings route is a normal stack route and remains valid as a
  parameterless deep-link target.

## 2.12 React Native widget settings screen (`WordWidgetSettingsScreen`)

**UI task — use `ui-ux-pro-max` at `~/.agents/skills/ui-ux-pro-max` before
designing the screen, and use `ScreenTitleBar`.**

- Route: `WordWidgetSettings: { focus?: 'scope' } | undefined`.
- `ScreenTitleBar` title **"Home screen widget"**, back button.
- Serverless-only guard: in server mode show the same notice pattern as the word
  bank screens and do not read local data.
- Sections:
  1. **Preview** — a preview of the full (large) card (word, IPA, POS, primary
     and further definitions, example, topic, Read aloud/Shuffle affordances)
     using the first word from the current scope, with a note that a smaller
     widget on the home screen shows fewer fields. Empty state when there are no
     eligible words, with a link to `WordTopics`.
  2. **Add to home screen** — button calls `requestPinWordWidget()` on Android 8+;
     when unsupported, show short instructions ("Long-press the home screen →
     Widgets → eLearning"). Disabled/notice when the widget already exists is
     optional; the platform owns duplicates.
  3. **Words to show** — radio/segmented control with three sources:
     **Collected words** (default), **Choose a topic**, and **All topics**.
     - *Choose a topic* opens a topic picker (modal or inline list) listing
       every topic with its word count and the system-topic lock indicator, plus
       an **All topics** entry at the top that selects the third source.
     - *All topics* mixes eligible words from every topic into one deck.
     - A deleted topic falls back to Collected words with a note.
  4. **Change every** — segmented control: 15 minutes / 30 minutes / 1 hour /
     3 hours / Manual only. Default 30 minutes. A caption explains that Android
     may delay updates to save battery and that unlocking the phone always
     refreshes when the toggle is on.
  5. **Change on unlock** — switch, default on.
  6. **Content** — optional trims: switches for definition, part of speech and
     example, **all on by default**. The word and IPA are always shown when
     available, and the widget's size on the home screen decides how much of the
     rest fits (compact = word + IPA + actions, large = the full
     card, the 2x4 card = the full card without the example). Tapping the
     word/card opens detail; there is no duplicate Details action.
  7. **Voice** — a row linking to `TTSSettings`, with the note "The widget uses
     your Text to speech settings".
  8. **Status** — a footer showing the last snapshot time and the number of
     eligible words.
  9. **How much shows** — a short informational note (not a control) explaining
     that the widget automatically shows more as it is made bigger: compact =
     word + IPA + actions (+ definition on 3x1/4x1), large = full card.
- All settings apply immediately (save + sync + toast). No separate Apply button.
- testIDs: `widget-settings-preview`, `widget-settings-add`, `widget-settings-scope`,
  `widget-settings-scope-topic`, `widget-settings-topic-picker`,
  `widget-settings-refresh`, `widget-settings-unlock`, `widget-settings-show-definition`,
  `widget-settings-show-example`, `widget-settings-show-pos`, `widget-settings-voice`,
  `widget-settings-status`.
- Accessibility: every control has a label and a role; the preview is a single
  accessible summary; radio state is announced.

Add a **"Home screen widget"** row to `SettingsScreen`'s Word bank section
(serverless only), testID `settings-open-word-widget`.

## 2.13 File map (expected)

```text
mobile/src/widget/types.ts                         (scope, word, snapshot, constants)
mobile/src/widget/widgetSettings.ts                (AsyncStorage settings)
mobile/src/widget/widgetSnapshot.ts                (pure builder, selection, shuffle)
mobile/src/widget/nativeWidget.ts                  (lazy native module seam)
mobile/src/widget/widgetSync.ts                    (DB → snapshot → native)
mobile/src/widget/widgetEvents.ts                  (mutation event bus)
mobile/src/widget/WordWidgetSync.tsx               (AppState/event sync component)
mobile/src/widget/WidgetLaunchHandler.tsx          (one-shot widget navigation)
mobile/src/navigation/navigationRef.ts             (shared navigation ref)
mobile/src/navigation/types.ts                     (WordWidgetSettings route)
mobile/src/navigation/MainNavigator.tsx            (register route)
mobile/src/screens/WordWidgetSettingsScreen.tsx    (settings UI)
mobile/src/screens/SettingsScreen.tsx              (row + mode switch sync)
mobile/src/screens/TTSSettingsScreen.tsx           (speech prefs sync)
mobile/src/screens/WordTopicsScreen.tsx            (mutation notify)
mobile/src/screens/WordTopicScreen.tsx             (mutation notify)
mobile/src/screens/WordDetailScreen.tsx            (mutation notify)
mobile/src/screens/WordReviewModal.tsx             (mutation notify)
mobile/src/hooks/CapturedWordSync.tsx              (notify after capture drain)
mobile/src/db/clearLocalData.ts                    (clear native snapshot)
mobile/src/guide/types.ts, guideContent.ts         (guide entry)
mobile/src/components/Icon.tsx                     (new `widget` icon if used)
mobile/App.tsx                                     (mount sync + launch handler)
mobile/android/app/src/main/AndroidManifest.xml    (receiver, service, permission)
mobile/android/app/src/main/java/com/elearningmobile/MainActivity.kt
mobile/android/app/src/main/java/com/elearningmobile/MainApplication.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetProvider.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetStore.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetRenderer.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetScheduler.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetSystemReceiver.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetTtsService.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetLaunch.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetModule.kt
mobile/android/app/src/main/java/com/elearningmobile/wordwidget/WordWidgetPackage.kt
mobile/android/app/src/main/res/layout/word_widget.xml
mobile/android/app/src/main/res/layout/word_widget_small.xml
mobile/android/app/src/main/res/xml/word_widget_info.xml
mobile/android/app/src/main/res/drawable/widget_background.xml
mobile/android/app/src/main/res/drawable/widget_button_ripple.xml
mobile/android/app/src/main/res/drawable/ic_widget_speaker.xml
mobile/android/app/src/main/res/drawable/ic_widget_shuffle.xml
mobile/android/app/src/main/res/drawable/ic_widget_settings.xml
mobile/android/app/src/main/res/values/colors.xml
mobile/android/app/src/main/res/values-night/colors.xml
mobile/android/app/src/main/res/values/strings.xml
mobile/android/app/src/test/java/com/elearningmobile/wordwidget/... (JVM tests)
mobile/__tests__/widget*.test.ts(x)
```

## 2.14 Out of scope for V1

- iOS WidgetKit / App Group data sharing (later phase; the JS snapshot model is
  deliberately platform-neutral).
- True lock-screen widgets (not supported by modern Android launchers).
- Running React Native inside the widget.
- Writing FSRS reviews from the widget (mark known / grade from home screen).
- Per-widget scope or multiple independent widget configurations.
- Network calls, AI enrichment, dictionary fetches from the widget.
- Notifications, background services other than periodic alarms and the
  short-lived TTS service.
- Analytics.

---

# 3. Rules

## Rule 1 — Native widget, JS data only

The widget must render without React Native. Native code owns RemoteViews,
rotation, scheduling and TTS. JS only builds the snapshot and the settings UI.

## Rule 2 — No new database schema

The widget is a derived view. Do not add tables or columns. Rebuild the snapshot
from `words`, `word_topics`, `word_review_log` and the existing settings stores.

## Rule 3 — Offline, no secrets, no backend

No network request is added. No API key, token or server data enters the
snapshot. Do not modify `backend/`.

## Rule 4 — Serverless only

The widget is part of the word bank. In server mode it shows an unavailable
state, the Settings row is hidden and the alarm is cancelled.

## Rule 5 — Battery-friendly scheduling

Use inexact alarms with a 15-minute floor. No exact-alarm permission, no wake
locks, no polling loop. Unlock refresh is cheap because it only re-renders a
stored snapshot.

## Rule 6 — The snapshot is small and safe

Cap words at 300, cap text lengths, strip newlines, reject a snapshot over
512 KiB, and parse every native-side JSON access defensively. A corrupt
snapshot must produce the empty state, never a crash.

## Rule 7 — One source of truth

JS settings (AsyncStorage) are the source of truth. Native stores the last
snapshot/cursor only. The widget never edits words. Any future widget action that
must write data (mark known, grade) goes through a JS queue on the next app
open, never by opening SQLite natively.

## Rule 8 — UI consistency and accessibility

Use `ui-ux-pro-max` before designing any UI, `ScreenTitleBar` for every new
React Native screen, the theme tokens for colors, and Android resources for
widget colors. Every actionable widget control has a content description and a
touch target near 48dp. Support light/dark, large font scale and TalkBack.

## Rule 9 — Tests accompany every task

Jest covers the JS snapshot, settings, sync, screen and triggers. JVM unit
tests cover pure Kotlin parsing/selection/cursor logic. Device-only behaviour
(widget listing, RemoteViews, TTS, unlock) is verified manually with the `adb`
steps in the relevant task.

## Rule 10 — No Vietnamese, no secrets in logs

All widget copy is English. Never log word text, snapshot content or user data.

## Rule 11 — Content follows the widget size

The widget shows more as it gets bigger: compact cards (≤ 2 rows) put the word,
IPA and actions on one row (the definition follows on 3x1/4x1), large cards (3+ rows)
show the full reading card, the two-column 2x4 card omits the example, and only a
four-column card with five or more rows adds the topic footer. The size tier is
the primary content control; the content switches can only hide a field, never
add one the tier does not allow. Recompute the tier on every render and on
`onAppWidgetOptionsChanged`.

---

# 4. Tasks

Priority does not override dependencies: always take the first incomplete
dependency-safe task.

## TASK-WW-001 — Widget domain types and settings persistence

Status: `[x]`

Priority: `P1`

Depends on: none.

### Requirements

- Create `mobile/src/widget/types.ts` with the constants and types from §2.2:
  `WidgetScope`, `WidgetWord`, `WidgetTopicRef`, `WidgetUnavailableReason`,
  `WidgetSnapshot`, `WidgetSettings`, and the shared constants.
- Create `mobile/src/widget/widgetSettings.ts` with `DEFAULT_WIDGET_SETTINGS`,
  `normalizeWidgetSettings`, `loadWidgetSettings`, `saveWidgetSettings`,
  `clearWidgetSettings`, using AsyncStorage key `app.wordWidgetSettings`.
- Invalid JSON, an invalid scope, a missing topic id, an unsupported interval and
  non-boolean flags all normalize deterministically (defaults, never throw).
- Add a JSDoc block explaining the derived-snapshot policy and that no schema
  migration is involved.
- Do not add React or native imports to these modules.

### Acceptance criteria

- Defaults are Collected words, 30 minutes, unlock refresh on, and **all three
  content switches on** (definition, part of speech and example).
- Save/load round-trips a topic scope, manual-only (`0`), and disabled content
  switches.
- Invalid persisted values fall back to defaults; a topic scope without a
  positive id becomes Collected words.
- An unsupported interval (for example `17`) normalizes to the nearest allowed
  value (15) or the documented default.
- No storage function throws on malformed input.
- Tests cover defaults, round-trip, every invalid branch and clearing.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-002 — Snapshot builder, primary-sense selection and shuffled deck

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-001.

### Requirements

- Create `mobile/src/widget/widgetSnapshot.ts` per §2.3:
  `sanitizeWidgetText`, `buildWidgetWord`, `eligibleWidgetWords`,
  `resolveWidgetScope`, `shuffleWidgetDeck`, `buildWidgetSnapshot`.
- The module is pure: no storage, no network, no clock (accept `generatedAt`),
  no React.
- Include only complete, non-suspended words with at least one non-empty
  definition. Skip `data_status='missing'`.
- Select the definition/example/IPA exactly as §2.3 describes.
- Resolve Collected words through the supplied system-topic id; fall back to
  Collected words when the selected topic no longer exists, then to all eligible
  words when the system topic is absent.
- Shuffle with an injected RNG and avoid repeating `previousWordId` first when
  more than one word exists.
- Apply `WIDGET_MAX_WORDS` after shuffling and keep `eligibleWordCount` equal to
  the pre-cap count.
- Server mode produces an unavailable snapshot with the reason and no words,
  but still includes the topic references.
- Copy the content switches into `display` and the rotation settings into
  `refresh` so native needs no second settings channel.

### Acceptance criteria

- A word with multiple sense groups selects the first group that has a
  definition, uses its first definition, and finds an example from that group
  before falling back to later groups.
- A word with no definitions or only blank definitions is excluded.
- Missing-data and suspended words never appear.
- Collected scope uses only the system topic; topic scope uses only that topic;
  all scope mixes every eligible word.
- A deleted topic falls back to Collected words; a missing system topic falls
  back to all words.
- Sanitization collapses newlines/extra spaces and caps at the documented
  lengths.
- `shuffleWidgetDeck` is deterministic for a seeded RNG, preserves every id, and
  does not put `previousWordId` first when alternatives exist.
- Server mode yields `available=false`, `unavailableReason='server-mode'`,
  `words=[]`, and a populated `topics` list.
- An empty bank yields `available=false`, `unavailableReason='no-words'`.
- `display` mirrors the three content switches and `refresh` mirrors the
  interval and unlock flag exactly.
- The display cap keeps at most `WIDGET_MAX_WORDS` words while
  `eligibleWordCount` stays truthful.
- Tests cover every branch, including a topic with zero words and a word whose
  IPA is absent.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-003 — Native snapshot bridge and SharedPreferences store

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-002.

### Requirements

- Create `WordWidgetStore.kt`: safe read/write of the keys in §2.5
  (`snapshot_json`, `snapshot_updated_at`, `cursor_<appWidgetId>`,
  `last_advance_at`, `speech_json`, `pending_launch_json`); malformed JSON is
  treated as absent.
- Create `WordWidgetModule.kt` and `WordWidgetPackage.kt`; register the package
  in `MainApplication.kt`.
- Implement `syncSnapshot`, `clearSnapshot`, `refresh`, `syncSpeechPreferences`,
  `requestPinWidget` and `consumeLaunchRequest` per §2.5. `syncSnapshot`
  validates size (`WIDGET_MAX_SNAPSHOT_BYTES`) and shape, writes, updates
  widgets (a safe no-op until the provider exists), and reschedules the alarm.
- Create `mobile/src/widget/nativeWidget.ts` with the lazy, typed seam from
  §2.5. It resolves the native module on each call, returns
  `native-unavailable` when absent, and never throws into React.
- Add JVM unit tests for the pure store helpers using a real `org.json` test
  dependency (or an equivalent pure parser); do not require an emulator.
- Add Jest tests for the JS seam with a fake `NativeModules.WordWidget`.

### Acceptance criteria

- `syncSnapshot` stores the exact snapshot string, records the update time,
  applies `display`/`refresh`/`speech`, and returns `{ ok: true, bytes }`.
- A payload larger than 512 KiB or one that is not a JSON object with
  `version === 1` returns `{ ok: false, reason: 'too-large' | 'invalid' }` and
  does not overwrite the previous snapshot.
- `clearSnapshot` removes the snapshot and every cursor key but keeps speech
  preferences.
- `syncSpeechPreferences` round-trips rate/pitch/voice id.
- Missing/malformed `display`, `refresh` or `speech` sections fall back to safe
  defaults (all content switches on, 30 minutes, unlock on, default voice)
  without rejecting a valid snapshot.
- On Jest (no native module), every JS function resolves to a safe no-op/false
  and no exception escapes.
- A native rejection is converted into `{ ok: false }` (or a resolved no-op),
  never an unhandled rejection.
- Gradle builds and the JVM unit tests pass.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-004 — Widget layouts, provider and RemoteViews rendering

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-003.

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the layouts. Widget typography, spacing, hierarchy, empty
states and accessibility are part of the design work.**

### Requirements

- Create the layouts, drawables and resources from §2.6:
  `word_widget.xml`, `word_widget_small.xml`, `word_widget_info.xml`,
  widget colors (light + `values-night`), background/ripple drawables, action
  icons and strings. Prefer vector drawables; if a RemoteViews/launcher
  combination renders them blank, fall back to small PNG assets or text
  actions. Verify the chosen assets on a device.
- Create `WordWidgetRenderer.kt`:
  - implements `pickTier(options)` / `tierForSize(width, height)` per §2.6
    ("Size tiers") and renders the content for the widget's current size;
  - compact tier (≤ 2 rows) puts word + IPA + speaker + shuffle on one row
    (+ part of speech on 4x1), with the definition on 3x1/4x1;
  - large tier (3+ rows) adds further definitions and the example;
  - the two-column 2x4 card renders the large card without the example, and the
    full card (4 columns, ≥ 5 rows) adds the topic footer;
  - respects both the tier and the content switches (a field shows only when the
    tier allows it **and** its switch is on), hides empty fields, and truncates
    to the layout's `maxLines`/`ellipsize`;
  - renders the empty state (`no-words`/`cleared`/missing snapshot), the
    server-mode state and the not-configured state;
  - wires `ACTION_CHANGE_WORD`, `ACTION_REFRESH`, `ACTION_OPEN_WORD` (word/card
    tap), `ACTION_OPEN_SETTINGS` and `ACTION_SPEAK`
    PendingIntents with unique request codes and immutable flags;
  - sets content descriptions for every button and the word.
- Create `WordWidgetProvider.kt` and `WordWidgetStore` cursor logic per §2.7:
  - `onUpdate`, `onReceive`, `onEnabled`, `onDisabled`, `onDeleted`,
    `onAppWidgetOptionsChanged`;
  - each widget instance advances its own cursor;
  - a new snapshot keeps the current word when it still exists.
- Register the provider receiver in `AndroidManifest.xml` with
  `android.appwidget.action.APPWIDGET_UPDATE` and the widget metadata.
- Use `word_widget_small.xml` for 2x1/2x2, `word_widget_compact.xml` for
  3x1/4x1, `word_widget_large.xml` for the large/narrow/full cards, and
  `word_widget.xml` for the Medium fallback, switching fields with
  `setViewVisibility`; the full layout must degrade gracefully while being
  resized.
- Handle `onAppWidgetOptionsChanged` by recomputing the tier and re-rendering
  that widget only.
- The widget must survive a null snapshot, a malformed snapshot and an unknown
  `version` (empty state, no crash).
- Add JVM tests for the cursor/selection helpers and the safe snapshot mapping.

### Acceptance criteria

- The widget appears in the launcher's widget picker with a preview.
- With a seeded snapshot, a **large** widget shows the full card (word, IPA,
  POS, multiple definitions, example, topic); a **medium** widget shows word,
  actions, IPA, POS and definition; a **short** widget shows word, IPA, one
  definition and both actions. Fields with no data are hidden instead of
  leaving blank gaps.
- Resizing a widget from small to large (and back) changes the amount of detail
  without leaving a blank widget or a crash; the action row stays reachable in
  every tier.
- The word/card opens Word detail for the displayed word; no duplicate Details
  icon is shown.
- **Change word** advances to a different deck word (never the current one when
  more than one exists) and wraps; refresh re-renders; the
  currently displayed word survives an app sync when it still exists.
- The empty state appears when there is no snapshot or no eligible word and
  offers a way to open the Word bank.
- The server-mode state appears when the snapshot is unavailable and offers a
  way to open Settings.
- Dark mode and a large system font scale remain readable; no text overlaps.
- TalkBack reads the word, the definition summary and each button label.
- The provider can be resized without a crash; the short layout is used at the
  smallest size.
- Gradle builds and the JVM unit tests pass; manual verification on a device or
  emulator includes adding, resizing and removing the widget.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-005 — Periodic refresh, unlock refresh and boot rescheduling

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-004.

### Requirements

- Create `WordWidgetScheduler.kt`:
  - `schedule(context, refreshMinutes)` uses an inexact repeating alarm at the
    selected interval and a dedicated explicit broadcast;
  - `cancel(context)` removes it;
  - `refreshNow(context)` triggers an immediate update;
  - reschedule after every snapshot sync so a settings change takes effect.
- Create `WordWidgetSystemReceiver.kt` handling:
  - `ACTION_USER_PRESENT`: advance when unlock refresh is on and the dedupe
    interval has elapsed;
  - `ACTION_BOOT_COMPLETED`: reschedule and re-render;
  - `ACTION_MY_PACKAGE_REPLACED`: reschedule and re-render.
- Register the receiver in the manifest, add `RECEIVE_BOOT_COMPLETED`, and keep
  the receiver non-exported except for the system broadcasts it needs.
- `refreshMinutes = 0` means manual only: cancel the alarm but keep unlock
  refresh if enabled.
- Do not request exact-alarm permissions and do not hold wake locks. Document
  that Doze may delay periodic updates and unlock is the catch-up path.
- Treat unlock delivery as **best effort**: `ACTION_USER_PRESENT` is the
  standard path, but an OEM may suppress a manifest receiver. The periodic
  alarm remains the fallback; do not add a polling service to compensate.
- Provide `adb` verification commands in the task/summary for a manual refresh
  and an unlock test.

### Acceptance criteria

- Changing the interval from 30 to 15 minutes reschedules the alarm to the new
  interval; switching to Manual cancels it.
- Locking and unlocking the phone advances the word (when enabled) and does not
  advance twice within the dedupe window.
- Rebooting the emulator/device preserves the widget and reschedules the alarm.
- Disabling unlock refresh leaves the word unchanged across an unlock.
- No `SCHEDULE_EXACT_ALARM` or wake-lock permission is added.
- Manual verification with `adb shell am broadcast` shows an immediate refresh.
- Gradle builds and any scheduler helper tests pass.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-006 — Widget TTS service and speech-preference sync

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-004.

### Requirements

- Create `WordWidgetTtsService.kt` per §2.8:
  - a single `TextToSpeech` instance with English (US) initialization;
  - apply `speech_json` rate/pitch and the saved voice when it exists;
  - request and abandon transient audio focus (`AudioFocusRequest` on API 26+,
    the deprecated overload on API 24–25);
  - speak the word with `QUEUE_FLUSH`, stop on a new request, stop on
    `ACTION_STOP_TTS`, and stop after completion/error/timeout;
  - release resources in `onDestroy`; never crash when initialization fails.
- Declare the service in the manifest with `android:exported="false"`.
- Wire the speaker button to the service with the current word text and a unique
  PendingIntent. If a target OS blocks the background-service start, use a
  transparent `WordWidgetTtsActivity` (`Theme.Translucent.NoTitleBar`,
  `noHistory`, `excludeFromRecents`) with the same one-playback contract; do not
  add a notification or a permanent foreground service.
- Implement `syncSpeechPreferences` on the native module (already scaffolded in
  TASK-WW-003) and call it:
  - inside every `syncNativeWidgetSnapshot` (speech is part of the snapshot),
  - after `TTSSettingsScreen` saves preferences.
- Stop TTS on Change word/refresh and when the widget is disabled or cleared.
- Add a JS test asserting that saving TTS settings triggers the native speech
  sync; add Kotlin tests for preference parsing and the English-only fallback.

### Acceptance criteria

- Tapping Read aloud speaks the displayed word without opening the app.
- Rate and pitch match the app's TTS settings; a saved voice is used when it
  still exists and the default English voice is used when it does not.
- Starting a second utterance stops the first; Change word/refresh stops speech.
- Missing voice data or a failed engine initialization is silent and does not
  crash the app or the widget.
- The service works after the app process has been killed (the widget is still
  on the home screen).
- No network permission is added for TTS; the service uses the installed engine.
- Gradle builds and the Kotlin helper tests pass.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-007 — Snapshot sync service, triggers, mode gating and clearing

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-002, TASK-WW-003, TASK-WW-006.

### Requirements

- Create `mobile/src/widget/widgetSync.ts` per §2.9. It reads the mode,
  settings, speech preferences, topics, the system topic and all words, builds
  the snapshot and calls the native bridge. Concurrent calls are serialized.
- Create `mobile/src/widget/widgetEvents.ts` with
  `notifyWordWidgetDataChanged` / `subscribeWordWidgetDataChanged`.
- Create `mobile/src/widget/WordWidgetSync.tsx` (renders null), mount it in
  `App.tsx` beside `CapturedWordSync`, and run it on mount, on `AppState`
  active and on a debounced event.
- Add `notifyWordWidgetDataChanged()` to every mutation site listed in §2.9.
- Use `loadApplicationMode()`: server mode produces an unavailable snapshot and
  cancels the alarm; serverless rebuilds normally.
- Call `clearWidgetSettings()` and `clearNativeWidgetSnapshot()` from
  `clearServerlessLocalData` after the database transaction succeeds; do not
  clear the widget when the wipe fails.
- Keep the widget out of the server API path entirely.
- Tests use the in-memory SQLite driver and a fake widget bridge.

### Acceptance criteria

- On app start and on foreground, a serverless snapshot is written with the
  Collected-words default when the learner has collected words.
- Adding/deleting/enriching/fetching a word or editing/deleting a topic triggers
  a debounced snapshot refresh (assert the fake bridge receives a new snapshot).
- The snapshot never contains a deleted word after the debounce settles.
- Switching to server mode pushes `available=false` with
  `unavailableReason='server-mode'`, requests alarm cancellation and performs
  zero word-database reads.
- Switching back to serverless pushes the current words again.
- `clearServerlessLocalData` clears the native snapshot and resets widget
  settings on success, and does neither when the database transaction throws.
- A failure in the bridge or DB is swallowed by `syncWordWidget`; the app does
  not crash and the previous widget data remains.
- Burst mutations produce at most one additional sync (coalescing), not one per
  event.
- Tests cover scope resolution through the sync path, empty bank, server mode,
  clear-data success/failure and bridge failure.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-008 — Widget settings screen and Settings row

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-007.

**UI task — use the `ui-ux-pro-max` skill at `~/.agents/skills/ui-ux-pro-max`
before designing the screen, and use `ScreenTitleBar` for the header.**

### Requirements

- Add route `WordWidgetSettings: { focus?: 'scope' } | undefined` to
  `navigation/types.ts` and register `WordWidgetSettingsScreen` in
  `MainNavigator.tsx`.
- Create `mobile/src/screens/WordWidgetSettingsScreen.tsx` per §2.12 with:
  preview card, add-to-home action, scope selector + topic picker, refresh
  interval, unlock switch, content switches, TTS link and status footer.
- The scope selector offers exactly three sources: **Collected words** (default),
  **a single topic**, and **All topics**. The topic picker lists every topic and
  includes an **All topics** entry so the third source is reachable from the
  picker as well.
- Apply every change immediately: save settings, sync the snapshot, show a
  short confirmation. Never leave the widget stale after a settings change.
- Serverless-only guard: in server mode show the word-bank mode notice and do
  not read local data.
- Empty state: no eligible words shows a preview placeholder and a link to
  `WordTopics`; saving a scope that has no eligible words is allowed but the
  widget shows its empty state.
- Add the Settings row (serverless only) with testID
  `settings-open-word-widget` and navigate to the new screen.
- Use `ScreenTitleBar`, theme tokens, the existing icon seam (add a semantic
  `widget` icon if the row needs one), and accessible roles/labels/testIDs from
  §2.12.
- `focus: 'scope'` opens the screen with the scope section prominent (for the
  widget's one-tap settings entry).
- Tests with RTL + in-memory DB + fake bridge: preview, scope change, topic
  picker, interval, unlock, content switches, empty state, server-mode guard,
  immediate sync and accessibility.

### Acceptance criteria

- The Settings row appears only in serverless mode and opens the screen.
- Collected words is selected by default; changing to a topic or all topics
  saves and immediately pushes a new snapshot.
- A topic picker lists every topic with its word count plus an **All topics**
  entry; the system topic is marked as the default and cannot be deleted from
  this screen.
- Interval options are exactly 15/30/60/180/Manual; the default is 30.
- Definition, part of speech and example switches are all **on by default**, and
  toggling one updates the preview and the large-widget layout.
- The screen explains (see §2.12 item 9) that the home-screen widget shows more
  detail as it is made bigger.
- Changing scope/interval/content or toggling unlock calls save + sync exactly
  once per change (debounced where appropriate).
- The preview shows the first word from the selected scope; with no eligible
  words it shows the empty state and the Word bank link.
- Server mode shows the notice and performs no local reads.
- Add-to-home calls the pin request and shows fallback instructions when
  unsupported.
- `ScreenTitleBar` is used with testID-bearing back button; every control has an
  accessibility label/role.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-009 — Widget actions, launch requests and deep links

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-004, TASK-WW-008.

### Requirements

- Create `WordWidgetLaunch.kt` and update `MainActivity.kt`:
  - `onCreate` and `onNewIntent` store a one-shot request (`word id` or
    `open settings`) for the module;
  - the activity stays `singleTask`; handle both cold and warm starts.
- Implement `consumeLaunchRequest` in `WordWidgetModule` (scaffolded in
  TASK-WW-003) and `consumeWidgetLaunchRequest` in the JS seam.
- Add `mobile/src/navigation/navigationRef.ts` and attach it to
  `NavigationContainer` in `App.tsx`.
- Create `WidgetLaunchHandler.tsx`; mount it under the container. On a request:
  - `word id` → navigate to `WordDetail: { wordId }`;
  - a missing/deleted word → show a short toast and navigate to `WordTopics`;
  - settings → navigate to `WordWidgetSettings`.
- Wire the widget renderer's word/card tap, topic footer and settings button to
  the corresponding PendingIntents.
- Implement `requestPinWordWidget` in the Settings screen flow (already stubbed
  in TASK-WW-003) and show the unsupported-platform instructions.
- Ensure a launch request is consumed once; a second app foreground must not
  re-navigate.
- Tests: JS launch handler with a fake native module and a mocked navigation
  ref; Kotlin helper tests for request encoding/decoding.

### Acceptance criteria

- Tapping the widget word/card opens Word detail for that exact word, from a cold
  start and from an already-running app.
- Tapping the topic/settings control opens the widget settings screen.
- A word deleted between snapshot and tap lands on the word topic list with a
  readable message instead of a crash or a blank screen.
- The request is consumed once and does not replay on the next foreground.
- Add-to-home works on Android 8+ and shows instructions when the launcher does
  not support pinning.
- No URL scheme or extra navigation dependency is required.
- Gradle builds and the helper tests pass.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-010 — One-tap scope shortcut from the widget

Status: `[x]`

Priority: `P1`

Depends on: TASK-WW-008, TASK-WW-009.

**CONFIRMED.** The product owner chose "app settings, one tap from the widget".
V1 uses a one-tap path from the widget to the scope section of the settings
screen. A true native topic picker that writes settings without opening the app
would duplicate the AsyncStorage settings source of truth and is deliberately
deferred (see §2.14).

**UI task — use the `ui-ux-pro-max` skill before adding the widget entry point
and the focused settings state.**

### Requirements

- Make the widget's topic footer a labelled **"Change topic"** control (not just
  a decorative label) that launches `WordWidgetSettings: { focus: 'scope' }`.
- On that screen, scroll to and visually emphasise the scope section; the topic
  picker opens directly when `focus === 'scope'` and the learner taps it, or
  after a short delay with a clear focus ring. Do not auto-open a modal that
  traps Back.
- Keep the existing settings route parameterless-compatible so deep links and
  guide links still work.
- Add an accessibility label that names the current scope
  ("Change topic, currently Collected words").
- Document in the widget settings footer that changing the topic here updates
  the home-screen widget.
- Tests: the footer action navigates with the focus param; the screen focuses
  the scope section; Back returns to the home screen/app without a modal trap.

### Acceptance criteria

- From the home screen, tapping the topic footer opens the settings screen with
  the scope section in view.
- Choosing a topic there updates the widget on return.
- The control is accessible and labelled with the current scope.
- No duplicate settings store is introduced.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-011 — Widget polish: sizes, dark mode, accessibility, status

Status: `[x]`

Priority: `P2`

Depends on: TASK-WW-004, TASK-WW-008.

**UI task — use the `ui-ux-pro-max` skill for the final visual/accessibility
pass.**

### Requirements

- Review the compact, large, 2x4 and full cards; make sure no text
  overlaps at any size and the actions (speaker / shuffle / settings) remain
  reachable.
- Verify the size-adaptive content: ≤ 2 rows uses the compact card, 3+ rows the
  large card with the example, the two-column 2x4 card the large card without
  the example, and 4 columns × 5+ rows the full card with the topic footer.
- Verify light/dark resources and a large font scale.
- Add a speaking indicator if cheap to implement (a short "Speaking…" label
  updated by the TTS service); otherwise document the decision and keep the
  button state accessible.
- Empty/unavailable copy review: no-words, cleared, server-mode and
  not-configured states each have one clear next action.
- Add a widget preview image/layout for the launcher picker.
- Check contrast with the app palette; ensure touch targets and content
  descriptions; add TalkBack labels that read a useful summary rather than six
  separate fragments.
- Add/adjust RTL-safe padding if the app supports RTL (`android:supportsRtl` is
  already true).
- Tests for any pure status helper; manual screenshot review on a device.

### Acceptance criteria

- Every tier is legible in light and dark mode and at 1.3x font scale
  without clipping the primary action, and each tier shows the documented
  fields.
- Every empty/unavailable state has exactly one obvious next action.
- TalkBack reads a coherent word summary and distinct button labels.
- The launcher preview is not blank.
- No hard-coded colors are introduced outside the widget color resources.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

---

## TASK-WW-012 — Regression suite, device matrix and quality gates

Status: `[x]`

Priority: `P1`

Depends on: all implementation tasks (WW-001 … WW-011 as applicable).

### Requirements

- Consolidate Jest coverage:
  - settings defaults/normalization/persistence;
  - snapshot scope, eligibility, primary sense/example, shuffle, cap, empty and
    server-mode reasons;
  - native seam no-op and error handling;
  - sync triggers, debounce/coalescing, mode switch, clear-data success/failure;
  - settings screen and launch handler;
  - guide invariants if a guide entry is added.
- Add JVM unit tests for the native pure helpers (JSON mapping, cursor,
  preference parsing, and `pickTier` at boundary sizes such as 110x40, 250x110
  and 250x180 dp).
- Run the mobile gates: `pnpm check`, `pnpm typecheck`, `pnpm test`.
- Run the Android build and unit tests:
  `cd mobile/android && ./gradlew :app:assembleDebug :app:testDebugUnitTest`.
- Manual device matrix (document the device/emulator and Android version for
  each):
  1. Add the widget from the launcher picker; verify preview.
  2. Verify the size-adaptive content: a large widget shows the full card
     (word, IPA, POS, definition, example, topic); resizing to 3x2/4x2 keeps the
     POS and definition but drops the example and topic; resizing to 2x1 leaves
     the word and IPA only. Resize back up and verify the fields return without a
     blank widget or a crash.
  3. Tap Read aloud; verify one utterance at a time and that Change word stops speech.
  4. Tap Details and the word itself; verify both open that word's detail.
  5. Tap Change word repeatedly; verify each tap shows a different word and there is no crash or immediate repeat at wraparound.
  6. Set 15 minutes and Manual; use `adb` refresh to verify immediate updates.
  7. Lock/unlock with unlock refresh on and off.
  8. Reboot; verify the widget survives and updates.
  9. Switch to server mode; verify the unavailable state and no local reads.
  10. Switch back; verify words return.
  11. Clear local data; verify the empty state and no stale word.
  12. Delete the chosen topic; verify fallback to Collected words.
  13. Dark mode, font scale, TalkBack, and every size tier.
  14. Kill the app process; verify the widget and TTS still work.
  15. Verify no network calls are made on widget update (inspect logs/proxy).
- Assert `git status --porcelain backend/` is empty.

### Acceptance criteria

- All Jest suites pass and include the cases above.
- Gradle `assembleDebug` and `testDebugUnitTest` pass.
- The manual matrix is recorded with pass/fail notes; any limitation is written
  down (for example Doze delays, missing dictionary example, launcher-specific
  pin support).
- The widget never crashes on a missing/malformed snapshot, a missing word, a
  missing voice or a deleted topic.
- `backend/` has no diff.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass.

### Manual device matrix (verification run, 2026-11-22)

Device/emulator: Android emulator AVD `elearning`, x86_64 with KVM,
1080x2400 @ 420 dpi, **Android 15 (API 35)**. App: debug build of
`com.elearningmobile` connected to Metro. Seed data: 13 words in *Collected
words* plus two empty custom topics. The provider is intentionally
`android:exported="false"`, so the matrix is driven by tapping the widget and
by the app's launch intents rather than by `adb shell am broadcast`.

> This matrix records the original release candidate and predates the later
> layout refinement (short-tier definition, shuffle icon, removed Details icon,
> 3x4 large threshold and height cap). Its observations remain historical; the
> refined layout is covered by the updated renderer/snapshot tests and follow-up
> device screenshots.

| # | Check | Result | Notes |
| - | ----- | ------ | ----- |
| 1 | Add from the launcher picker; preview renders | PASS | Launcher preview shows the word card, not a blank rectangle. |
| 2 | Size-adaptive content; resize up/down | PARTIAL | 2x1 shows word + IPA; 4x2 adds POS + definition and drops example/topic; resizing back re-renders with no blank/crash. The **large** RemoteViews tier was not reachable on this launcher (see limitation 1); the large card is confirmed in the in-app preview and by unit tests. |
| 3 | Read aloud (one utterance); Change word stops speech | PASS | Tap sends `ACTION_SPEAK`; the transparent TTS activity binds `com.google.android.tts`, acquires audio focus for ~0.3 s, then releases. Change word invokes the stop path. |
| 4 | Details and the word itself open that word | PASS | Both controls in the original candidate opened the displayed word (`learn`); the refined card retains the word/card tap and removes the duplicate icon. |
| 5 | Repeated Change word shows different words, no crash/repeat | PASS | `project -> research -> seperate -> information -> group -> learn`, each tap a new word. |
| 6 | 15 min and Manual; refresh applies immediately | PARTIAL | Selecting 15 min then Manual persists to the native snapshot (`minutes=15`, then `minutes=0`) and re-renders the widget at once; Manual leaves Change word as the only advance. See limitation 2 for the `adb` refresh. |
| 7 | Lock/unlock with unlock refresh on/off | NOT CONFIRMED | The headless AVD has no keyguard; `ACTION_USER_PRESENT` was delivered to the system but the app's stored `last_advance_at` did not move. The pure rule is unit-tested (`WordWidgetRotationTest`) and the receiver is registered/enabled. See limitation 3. |
| 8 | Reboot; widget survives and updates | PASS | After `adb reboot` the widget re-rendered the stored word from the snapshot with no blank/crash. |
| 9 | Server mode -> unavailable state, no local reads | NOT RUN here | Requires switching the app's data mode (server configuration). Covered by the WW-007 Jest tests (server-mode returns `available=false` with zero word-DB reads) and the settings notice test. |
| 10 | Switch back; words return | NOT RUN here | Paired with 9; covered by the same tests. |
| 11 | Clear local data -> empty state, no stale word | NOT RUN here | Destructive flow; covered by `clearLocalDataWidget` and the renderer/`WordWidgetStatus` empty-state tests. |
| 12 | Delete the chosen topic -> falls back to Collected words | NOT RUN here | Covered by `widgetSnapshot` eligibility/fallback tests and the settings-screen "deleted topic" test. |
| 13 | Dark mode, font scale, TalkBack, every tier | PARTIAL | Dark mode switches the widget to the dark palette (verified). TalkBack: the word node carries one coherent summary and the fragment views/card root are excluded from the tree (verified via `uiautomator`). Font scale not separately tested. Every tier: compact + medium on device, large via preview/tests. |
| 14 | Kill the app process; widget and TTS still work | PASS | After `am force-stop`, Change word advanced the widget from the stored snapshot with the app dead; TTS is a native one-shot service. |
| 15 | No network on widget update | PASS | Rendering uses only the stored snapshot and worked with the app process dead, so no app or network call is involved. Not proxy-inspected (see limitation 4). |

`git status --porcelain backend/` is empty.

Recorded limitations:

1. **Large RemoteViews tier not reached on device.** In this Pixel-style
   launcher's 5-row grid, the placed widget could grow to at most ~2 rows
   before the icon row above it, so `pickTier` reported compact/medium only.
   The large rule and its fields are covered by `WordWidgetRendererTest` and
   shown by the in-app large preview.
2. **No `adb`-triggered provider refresh.** The provider is non-exported by
   design, so `adb shell am broadcast` cannot reach it; the app and the
   periodic alarm drive refresh. Interval changes were verified end to end
   through the app instead.
3. **Unlock refresh unconfirmed on the headless AVD.** No keyguard was
   configured, so a true dismiss-to-user transition could not be reproduced;
   the pure rule and the receiver registration were verified separately.
4. **No proxy capture.** Network-freedom is established from the provider
   source (no network APIs) and by rendering with the app process killed, not
   by a packet capture.

Known device-level constraints already noted in the spec still apply: Doze may
delay the periodic refresh, dictionary examples may be missing, and pinning
support is launcher-specific.

---

## TASK-WW-013 — Guide, documentation and final state

Status: `[x]`

Priority: `P2`

Depends on: TASK-WW-012.

### Requirements

- Add `wordWidget` to `GUIDE_IDS` (`guide/types.ts`), `guideEntries` and the
  Practice/Word bank section of `guideSections` (`guideContent.ts`).
- The entry explains the size-adaptive card (compact = word + IPA + actions,
  large = further definitions + example, 2x4 = no
  example, full = topic footer), card-to-detail navigation, Collected-words
  default, topic/all scope,
  15/30/60/180/Manual rotation, unlock refresh, TTS using app speech settings,
  offline/serverless-only behavior, and how to add, resize and remove the
  widget. Include a `tryIt` deep link to `WordWidgetSettings`
  (parameterless-compatible).
- Update `mobile/README.md` with a "Home screen widget" section.
- Update `docs/ARCHITECTURE.md` with the snapshot bridge and native widget
  components.
- Update `docs/MODE_CAPABILITY_MATRIX.md` with the widget row and its
  server-mode behavior.
- Update root `README.md` and `README.vi.md` feature lists (keep the bilingual
  pairing intact).
- Update `docs/tasks/STATE.md` with the completed feature and leave the
  next-task fields empty.
- List known limitations explicitly: Android-only, no lock-screen widget, Doze
  may delay periodic refresh, no per-widget scope, no writing grades from the
  widget, dictionary examples may be missing.

### Acceptance criteria

- The guide invariant test passes (one entry per id; deep links resolve).
- The guide entry states the serverless-only and offline behavior accurately.
- Every new file path referenced in the docs exists.
- README/architecture/mode matrix match the implementation (no aspirational
  statements).
- All tasks in this file are marked complete only when their acceptance criteria
  are met.
- `pnpm check`, `pnpm typecheck`, `pnpm test` pass; `backend/` has no diff.

---

# 5. Decisions and remaining questions

## 5.1 Confirmed (2026-11-22)

1. **Platform:** Android only for V1; iOS WidgetKit is a later phase.
2. **Phone awake:** refresh the home-screen widget when the phone is unlocked.
   No custom lock-screen widget.
3. **Topic changes:** change in the app's widget settings, reachable in one tap
   from the widget. No native in-widget picker in V1.
4. **Multiple widgets:** one shared scope/interval for all instances; each
   instance keeps its own word cursor.
5. **Defaults:** 30-minute rotation, unlock refresh on, 15-minute minimum.
6. **Content:** size-adaptive — compact cards (≤ 2 rows) put the word, IPA and
   actions on one row (with the definition on 3x1/4x1); large cards (3+ rows) add further
   definitions and an example; the two-column 2x4 card omits the example; and a
   four-column card with five or more rows adds the topic footer. The content
   switches default to on and can hide a field even on a large widget. Tapping
   the word/card opens Word detail directly.
7. **TTS scope:** Read aloud speaks **only the word**. No definition/example
   narration.
8. **Word source:** the source is selectable — **Collected words** (default),
   **a single topic**, or **All topics** (every topic mixed). In every case the
   widget draws from **all complete words** in that source; it is not restricted
   to due, learning or new words.
9. **Server mode:** the widget stays **unavailable in server mode** with a
   notice and a Settings action.
10. **Change word:** the widget has an explicit **Change word** button that
    immediately moves to another random word (never the current word when more
    than one exists), in addition to the timer and unlock rotation.

## 5.2 Remaining questions

None are blocking. The add-to-home button, preview card and size-adaptive
content remain in the task list as planned. The widget deliberately shows **no
due/learning indicator**, because its word source is not tied to review state.
In-widget mark-known/star/grade actions are explicitly **not needed now** and
stay out of V1.

---

# 6. Completion condition

The feature is complete when a learner can:

1. Add the eLearning word widget to the Android home screen and see a word from
   **Collected words** by default. The widget shows the word, IPA and actions on
   one row when compact (≤ 2 rows, with the definition on 3x1/4x1), the full
   reading card when large (3+ rows), the same card without the example on the
   two-column 2x4 card (2x5 shows it), and the topic footer at 4 columns × 5+
   rows.
2. Change the source to any word-bank topic or all topics, choose a rotation
   period and toggle unlock refresh, from the app's widget settings.
3. Tap **Read aloud** and hear the current word with the app's saved TTS
   voice/rate/pitch, without opening the app.
4. Tap **Change word** to move to another random word immediately, and see it change on the timer
   and after unlocking the phone.
5. Tap the word/card to open that word's detail screen directly.
6. See a clear empty state before there are words and a clear server-mode state
   when the word bank is unavailable.
7. Keep the widget working after the app is killed and after a reboot, with no
   network request from the widget itself.
8. Clear local data and see the widget reset instead of showing stale words.
