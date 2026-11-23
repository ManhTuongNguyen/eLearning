package com.elearningmobile.wordwidget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import com.elearningmobile.R

/**
 * RemoteViews renderer for the home-screen word widget (TASK-WW-004).
 *
 * Content is chosen by the reported cell size and then trimmed by the
 * learner's content switches. [tierForSize] is the single size rule:
 *
 * - **Compact (≤ 2 rows)** — the word, IPA, speaker and shuffle on one row
 *   (2x1/2x2, `word_widget_small.xml`); 3x1/4x1 add the definition, plus part
 *   of speech on 4x1 (`word_widget_compact.xml`).
 * - **Large (3+ rows)** — larger typography and the full reading card: further
 *   definitions, the example (when enabled) and no topic footer.
 * - **Large narrow (2 columns, 4 rows)** — the same large card but without the
 *   example: at four rows a narrow card has no room for a sentence. A 2x5 card
 *   has the vertical room, so it uses the regular large card.
 * - **Full (4 columns, 5+ rows)** — the full card plus the Change topic footer.
 *
 * Missing bounds fall back to [Tier.MEDIUM], which uses `word_widget.xml`.
 *
 * Empty, server-mode and not-configured states replace the card with a short
 * message and one actionable control.
 *
 * Only RemoteViews-supported views are used (LinearLayout, RelativeLayout,
 * TextView, ImageButton), and every actionable control has a content
 * description plus a PendingIntent.
 *
 * Accessibility (TASK-WW-011): the word node carries one coherent TalkBack
 * summary; the other text fragments are excluded from the accessibility tree
 * in the layouts. The unavailable states are mapped by [WordWidgetStatus] so
 * each offers exactly one next action. A live "Speaking…" indicator is
 * deliberately not implemented: RemoteViews cannot be updated off the main
 * render path without re-rendering the whole widget from the TTS service,
 * which risks a stuck state; the speaker button keeps a stable label instead.
 */
object WordWidgetRenderer {

  /**
   * Home-screen size tiers. One-row widths are separate because 2x1, 3x1 and
   * 4x1 intentionally expose different fields. MEDIUM is only the fallback for
   * missing launcher bounds; LARGE_TALL is the two-column four-row card (no
   * example) and FULL is the only card with the topic footer.
   */
  enum class Tier {
    TWO_BY_ONE,
    THREE_BY_ONE,
    FOUR_BY_ONE,
    MEDIUM,
    LARGE,
    LARGE_TALL,
    FULL,
  }

  private const val REQUEST_SPEAK = 1
  private const val REQUEST_CHANGE = 2
  private const val REQUEST_WORD = 4
  private const val REQUEST_SETTINGS = 5
  private const val REQUEST_STATE_ACTION = 7
  private const val REQUEST_STATE_ROOT = 8

  /** Convert a reported height to home-screen rows: `round((dp + 30) / 70)`. */
  fun cells(dp: Int): Int {
    if (dp <= 0) {
      return 0
    }
    return Math.round((dp + WordWidgetConstants.TIER_GUTTER_DP).toFloat() /
      WordWidgetConstants.TIER_CELL_DP.toFloat())
  }

  /**
   * Convert a reported width to launcher columns. The widget's minimum span is
   * two columns, so a very small reported width never downgrades it to one.
   */
  fun columns(widthDp: Int): Int {
    if (widthDp <= 0) {
      return 0
    }
    val measured =
      Math.round((widthDp + WordWidgetConstants.TIER_GUTTER_DP).toFloat() /
        WordWidgetConstants.TIER_CELL_WIDTH_DP.toFloat())
    return maxOf(WordWidgetConstants.TIER_MIN_COLS, measured)
  }

  /**
   * Pick the tier from launcher bounds. Width uses the smaller portrait bound,
   * while height uses the larger portrait bound: Android's minimum height can
   * describe the same span in landscape and otherwise makes every wide card
   * look like a one-row Short card. Missing options default to Medium.
   */
  fun pickTier(options: Bundle?): Tier {
    if (options == null) {
      return Tier.MEDIUM
    }
    val width =
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
    val minHeight =
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    val maxHeight =
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
    return tierForBounds(width, minHeight, maxHeight)
  }

  /** Pure launcher-bound rule, split out so cross-orientation sizes are tested. */
  fun tierForBounds(widthDp: Int, minHeightDp: Int, maxHeightDp: Int): Tier {
    val portraitHeight = maxOf(minHeightDp, maxHeightDp)
    if (widthDp <= 0 || portraitHeight <= 0) {
      return Tier.MEDIUM
    }
    return tierForSize(widthDp, portraitHeight)
  }

  /**
   * Unified tier rule used by [pickTier] and the JVM tests:
   *
   * - **≤ 2 rows** — the compact card, split by width into 2x1, 3x1 and 4x1.
   * - **4 columns and ≥ 5 rows** — the full card, the only one with the topic
   *   footer.
   * - **2 columns and 4 rows** — the large card without the example
   *   ([Tier.LARGE_TALL]): a narrow card at four rows has no room for a
   *   sentence; from five rows it does, so 2x5 uses the regular large card.
   * - **everything else** — the large card, with the example.
   *
   * Missing bounds still fall back to [Tier.MEDIUM] so a first render is never
   * blank.
   */
  fun tierForSize(widthDp: Int, heightDp: Int): Tier {
    if (widthDp <= 0 && heightDp <= 0) {
      return Tier.MEDIUM
    }
    val columnCount = columns(widthDp)
    val rows = cells(heightDp)
    return when {
      rows <= WordWidgetConstants.TIER_COMPACT_MAX_ROWS ->
        when {
          columnCount >= 4 -> Tier.FOUR_BY_ONE
          columnCount >= 3 -> Tier.THREE_BY_ONE
          else -> Tier.TWO_BY_ONE
        }
      columnCount >= WordWidgetConstants.TIER_FULL_MIN_COLS &&
        rows >= WordWidgetConstants.TIER_FULL_MIN_ROWS -> Tier.FULL
      columnCount <= WordWidgetConstants.TIER_NARROW_MAX_COLS &&
        rows >= WordWidgetConstants.TIER_NARROW_LARGE_MIN_ROWS &&
        rows <= WordWidgetConstants.TIER_NARROW_LARGE_MAX_ROWS -> Tier.LARGE_TALL
      else -> Tier.LARGE
    }
  }

  // --- Content visibility (shared by rendering and the TalkBack summary) ----

  /** IPA shows whenever the dictionary has one. */
  fun showIpa(word: WidgetWordData): Boolean = !word.ipa.isNullOrBlank()

  /** Part of speech is a medium/large field and follows its content switch. */
  fun showPartOfSpeech(
    tier: Tier,
    display: WidgetDisplay,
    word: WidgetWordData,
  ): Boolean {
    val tierAllowsPartOfSpeech =
      when (tier) {
        Tier.FOUR_BY_ONE,
        Tier.MEDIUM,
        Tier.LARGE,
        Tier.LARGE_TALL,
        Tier.FULL -> true
        Tier.TWO_BY_ONE, Tier.THREE_BY_ONE -> false
      }
    return tierAllowsPartOfSpeech &&
      display.showPartOfSpeech &&
      !word.partOfSpeech.isNullOrBlank()
  }

  /**
   * The small 2x1/2x2 card has no definition view; every other card shows the
   * definition when its switch is on.
   */
  fun showDefinition(
    tier: Tier,
    display: WidgetDisplay,
    word: WidgetWordData,
  ): Boolean =
    tier != Tier.TWO_BY_ONE && display.showDefinition && word.definition.isNotBlank()

  /**
   * Large and Full cards show the example. The two-column four-row card
   * ([Tier.LARGE_TALL]) deliberately does not: a sentence needs vertical room,
   * and 2x5 already uses the regular large card.
   */
  fun showExample(
    tier: Tier,
    display: WidgetDisplay,
    word: WidgetWordData,
  ): Boolean {
    val tierAllowsExample =
      tier == Tier.LARGE ||
        tier == Tier.FULL
    return tierAllowsExample && display.showExample && !word.example.isNullOrBlank()
  }

  /** Large cards show further definitions when enabled. */
  fun showExtraDefinitions(
    tier: Tier,
    display: WidgetDisplay,
    word: WidgetWordData,
  ): Boolean {
    val tierAllowsExtras =
      tier == Tier.LARGE ||
        tier == Tier.LARGE_TALL ||
        tier == Tier.FULL
    return tierAllowsExtras && display.showDefinition && word.extraDefinitions.isNotEmpty()
  }

  /** The existing Change topic footer is exclusive to the full 4x4 card. */
  fun showFooter(tier: Tier): Boolean = tier == Tier.FULL

  /** One-row cards can only show the state message, not a second control. */
  private fun isOneRow(tier: Tier): Boolean =
    tier == Tier.TWO_BY_ONE || tier == Tier.THREE_BY_ONE || tier == Tier.FOUR_BY_ONE

  /**
   * One coherent TalkBack summary for the word card (TASK-WW-011): the word
   * followed by only the fields the current tier actually shows, joined into a
   * single announcement instead of six separate fragments. Pure so the exact
   * spoken text is covered by JVM tests.
   */
  fun wordSummary(
    word: WidgetWordData,
    includeIpa: Boolean,
    includePartOfSpeech: Boolean,
    includeDefinition: Boolean,
    includeExtraDefinitions: Boolean,
    includeExample: Boolean,
  ): String {
    val parts = mutableListOf<String>()

    // Drop a trailing period from each fragment so a definition that already
    // ends in "." does not produce a doubled sentence break when joined.
    fun add(value: String?) {
      val cleaned = value?.trim()?.trimEnd('.')?.trim()
      if (!cleaned.isNullOrEmpty()) {
        parts.add(cleaned)
      }
    }

    add(word.text)
    if (includeIpa) {
      add(word.ipa)
    }
    if (includePartOfSpeech) {
      add(word.partOfSpeech)
    }
    if (includeDefinition) {
      add(word.definition)
    }
    if (includeExtraDefinitions) {
      word.extraDefinitions.forEach(::add)
    }
    if (includeExample) {
      add(word.example)
    }
    return parts.joinToString(". ")
  }

  /** The layout that carries the fields available on a tier. */
  fun layoutFor(tier: Tier): Int =
    when (tier) {
      Tier.TWO_BY_ONE -> R.layout.word_widget_small
      Tier.THREE_BY_ONE, Tier.FOUR_BY_ONE -> R.layout.word_widget_compact
      Tier.MEDIUM -> R.layout.word_widget
      Tier.LARGE, Tier.LARGE_TALL, Tier.FULL -> R.layout.word_widget_large
    }

  /**
   * Layouts that carry the primary definition. The small 2x1/2x2 card has no
   * definition view, so RemoteViews must never be handed that id for
   * [Tier.TWO_BY_ONE].
   */
  fun hasDefinition(tier: Tier): Boolean = tier != Tier.TWO_BY_ONE

  /**
   * Layouts with the `/IPA/ [pos]` meta row: every card except the small
   * 2x1/2x2 layout, which has no `widget_pos` view to address.
   */
  fun hasMeta(tier: Tier): Boolean = tier != Tier.TWO_BY_ONE

  /**
   * Layouts with the further-definition, example and topic-footer block: the
   * medium fallback and every large card. The compact cards must never be
   * handed those view ids or RemoteViews fails when the action is applied.
   */
  fun hasExtras(tier: Tier): Boolean =
    when (tier) {
      Tier.TWO_BY_ONE,
      Tier.THREE_BY_ONE,
      Tier.FOUR_BY_ONE,
      -> false
      Tier.MEDIUM,
      Tier.LARGE,
      Tier.LARGE_TALL,
      Tier.FULL,
      -> true
    }

  /** Build the RemoteViews for one widget and its resolved deck position. */
  fun render(
    context: Context,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData?,
    tier: Tier,
    wordIndex: Int,
  ): RemoteViews {
    val availableSnapshot = snapshot?.takeIf { it.available }
    val views = RemoteViews(context.packageName, layoutFor(tier))
    val palette = WordWidgetPalette.resolve(context)
    val word = availableSnapshot?.words?.getOrNull(wordIndex)
    if (availableSnapshot == null || word == null) {
      renderState(context, views, appWidgetId, snapshot, tier)
    } else {
      renderWord(context, views, appWidgetId, availableSnapshot, word, tier)
    }
    applyPalette(views, tier, palette)
    return views
  }

  /**
   * Recolour the inflated views from the wallpaper-derived palette. Only view
   * ids that exist in the tier's layout are touched: a RemoteViews action that
   * targets a missing id throws when the launcher applies it, and the compact
   * and short layouts are a strict subset of the reading cards.
   */
  private fun applyPalette(views: RemoteViews, tier: Tier, palette: WidgetPalette) {
    views.setInt(R.id.widget_word, "setTextColor", palette.primary)
    views.setInt(R.id.widget_ipa, "setTextColor", palette.secondary)
    views.setInt(R.id.widget_speak, "setColorFilter", palette.secondary)
    views.setInt(R.id.widget_change, "setColorFilter", palette.secondary)

    // A soft, frosted chip keeps the text buttons visible as buttons without
    // painting an opaque card over the wallpaper. It flips with the text so the
    // fill and the label always contrast.
    val softButton =
      if (palette.useLightText) {
        R.drawable.widget_action_soft_light_text
      } else {
        R.drawable.widget_action_soft_dark_text
      }

    // Every layout except the small 2x1/2x2 card carries the message/state
    // controls and the primary definition; the tier decides whether they are
    // shown.
    views.setInt(R.id.widget_message, "setTextColor", palette.secondary)
    views.setInt(R.id.widget_state_action, "setTextColor", palette.primary)
    views.setInt(R.id.widget_state_action, "setBackgroundResource", softButton)
    if (hasDefinition(tier)) {
      views.setInt(R.id.widget_definition, "setTextColor", palette.secondary)
    }
    if (hasMeta(tier)) {
      views.setInt(R.id.widget_pos, "setTextColor", palette.primary)
    }
    if (hasExtras(tier)) {
      views.setInt(R.id.widget_definition_extra, "setTextColor", palette.secondary)
      views.setInt(R.id.widget_example, "setTextColor", palette.muted)
      views.setInt(R.id.widget_settings, "setColorFilter", palette.secondary)
      views.setInt(R.id.widget_topic, "setTextColor", palette.primary)
      views.setInt(R.id.widget_senses, "setTextColor", palette.muted)
      views.setInt(R.id.widget_footer, "setBackgroundResource", softButton)
    }
  }

  private fun renderState(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData?,
    tier: Tier,
  ) {
    views.setViewVisibility(R.id.widget_content, View.GONE)
    views.setViewVisibility(R.id.widget_actions, View.GONE)
    if (hasExtras(tier)) {
      views.setViewVisibility(R.id.widget_footer, View.GONE)
    }

    val state = WordWidgetStatus.stateFor(snapshot?.unavailableReason)
    val message =
      when (state) {
        WordWidgetStatus.State.SERVER_MODE -> context.getString(R.string.widget_server_message)
        WordWidgetStatus.State.NOT_CONFIGURED ->
          context.getString(R.string.widget_not_configured_message)
        WordWidgetStatus.State.EMPTY -> context.getString(R.string.widget_empty_message)
      }
    val action = WordWidgetStatus.actionFor(state)
    val actionLabel =
      if (action == WordWidgetStatus.Action.OPEN_SETTINGS) {
        context.getString(R.string.widget_state_open_settings)
      } else {
        context.getString(R.string.widget_state_open_bank)
      }
    val actionIntent =
      if (action == WordWidgetStatus.Action.OPEN_SETTINGS) {
        settingsIntent(context, appWidgetId, REQUEST_STATE_ACTION)
      } else {
        wordBankIntent(context, appWidgetId, REQUEST_STATE_ACTION)
      }
    val rootIntent =
      if (action == WordWidgetStatus.Action.OPEN_SETTINGS) {
        settingsIntent(context, appWidgetId, REQUEST_STATE_ROOT)
      } else {
        wordBankIntent(context, appWidgetId, REQUEST_STATE_ROOT)
      }

    views.setViewVisibility(R.id.widget_message, View.VISIBLE)
    views.setTextViewText(R.id.widget_message, message)
    // The card root is a touch target only; it stays out of the accessibility
    // tree so TalkBack announces the message once (TASK-WW-011).
    views.setOnClickPendingIntent(R.id.widget_root, rootIntent)

    if (isOneRow(tier)) {
      // A one-row card has no vertical room for a second control, so the
      // message itself is the button and its description names the action.
      views.setViewVisibility(R.id.widget_state_action, View.GONE)
      views.setContentDescription(R.id.widget_message, "$message $actionLabel")
      views.setOnClickPendingIntent(R.id.widget_message, actionIntent)
    } else {
      views.setContentDescription(R.id.widget_message, message)
      views.setViewVisibility(R.id.widget_state_action, View.VISIBLE)
      views.setTextViewText(R.id.widget_state_action, actionLabel)
      views.setContentDescription(R.id.widget_state_action, actionLabel)
      views.setOnClickPendingIntent(R.id.widget_state_action, actionIntent)
    }
  }

  private fun renderWord(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData,
    word: WidgetWordData,
    tier: Tier,
  ) {
    views.setViewVisibility(R.id.widget_message, View.GONE)
    views.setViewVisibility(R.id.widget_state_action, View.GONE)
    views.setViewVisibility(R.id.widget_content, View.VISIBLE)
    views.setViewVisibility(R.id.widget_actions, View.VISIBLE)

    val includeIpa = showIpa(word)
    val includePos = showPartOfSpeech(tier, snapshot.display, word)
    val includeDefinition = showDefinition(tier, snapshot.display, word)
    val includeExtraDefinitions = showExtraDefinitions(tier, snapshot.display, word)
    val includeExample = showExample(tier, snapshot.display, word)

    // TalkBack reads one coherent summary on the word node instead of the six
    // separate fragments below it (TASK-WW-011). The other text views are
    // excluded from the accessibility tree in the layouts.
    views.setTextViewText(R.id.widget_word, word.text)
    views.setContentDescription(
      R.id.widget_word,
      wordSummary(
        word,
        includeIpa,
        includePos,
        includeDefinition,
        includeExtraDefinitions,
        includeExample,
      ),
    )
    val wordIntent = openWordIntent(context, appWidgetId, word.id, REQUEST_WORD)
    views.setOnClickPendingIntent(R.id.widget_word, wordIntent)
    views.setOnClickPendingIntent(R.id.widget_root, wordIntent)

    if (includeIpa) {
      views.setViewVisibility(R.id.widget_ipa, View.VISIBLE)
      views.setTextViewText(R.id.widget_ipa, word.ipa.orEmpty())
    } else {
      views.setViewVisibility(R.id.widget_ipa, View.GONE)
    }

    // The small 2x1/2x2 layout has no definition view, so the id is addressed
    // only on layouts that carry it. The extra fields and the POS meta row are
    // likewise set only when the tier's layout provides those view ids.
    if (hasDefinition(tier)) {
      if (includeDefinition) {
        views.setViewVisibility(R.id.widget_definition, View.VISIBLE)
        views.setTextViewText(R.id.widget_definition, word.definition)
      } else {
        views.setViewVisibility(R.id.widget_definition, View.GONE)
      }
    }

    if (hasMeta(tier)) {
      if (includePos) {
        views.setViewVisibility(R.id.widget_pos, View.VISIBLE)
        views.setTextViewText(R.id.widget_pos, word.partOfSpeech.orEmpty())
      } else {
        views.setViewVisibility(R.id.widget_pos, View.GONE)
      }
    }

    if (hasExtras(tier)) {
      renderFullFields(context, views, appWidgetId, snapshot, word, tier)
    }

    views.setOnClickPendingIntent(
      R.id.widget_speak,
      speakIntent(context, appWidgetId, word.text, REQUEST_SPEAK),
    )
    views.setOnClickPendingIntent(
      R.id.widget_change,
      changeWordIntent(context, appWidgetId, REQUEST_CHANGE),
    )
  }

  /** Further definitions, example and footer; medium fallback and large layouts. */
  private fun renderFullFields(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData,
    word: WidgetWordData,
    tier: Tier,
  ) {
    if (showExtraDefinitions(tier, snapshot.display, word)) {
      views.setViewVisibility(R.id.widget_definition_extra, View.VISIBLE)
      views.setTextViewText(
        R.id.widget_definition_extra,
        word.extraDefinitions.joinToString("\n") { "• $it" },
      )
    } else {
      views.setViewVisibility(R.id.widget_definition_extra, View.GONE)
    }

    if (showExample(tier, snapshot.display, word)) {
      views.setViewVisibility(R.id.widget_example, View.VISIBLE)
      views.setTextViewText(R.id.widget_example, word.example.orEmpty())
    } else {
      views.setViewVisibility(R.id.widget_example, View.GONE)
    }

    if (!showFooter(tier)) {
      views.setViewVisibility(R.id.widget_footer, View.GONE)
      return
    }
    views.setViewVisibility(R.id.widget_footer, View.VISIBLE)
    val topicTitle = word.topicTitle.trim().ifEmpty { snapshot.scopeLabel.trim() }
    val topicText =
      if (topicTitle.isEmpty()) {
        context.getString(R.string.widget_action_settings)
      } else {
        context.getString(R.string.widget_change_topic, topicTitle)
      }
    val topicDescription =
      if (topicTitle.isEmpty()) {
        context.getString(R.string.widget_action_settings)
      } else {
        context.getString(R.string.widget_change_topic_description, topicTitle)
      }
    views.setTextViewText(
      R.id.widget_topic,
      topicText,
    )
    views.setContentDescription(
      R.id.widget_topic,
      topicDescription,
    )
    if (word.senseCount > 1) {
      views.setViewVisibility(R.id.widget_senses, View.VISIBLE)
      views.setTextViewText(
        R.id.widget_senses,
        context.getString(R.string.widget_senses_hint, word.senseCount - 1),
      )
    } else {
      views.setViewVisibility(R.id.widget_senses, View.GONE)
    }
    val settingsIntent = settingsIntent(context, appWidgetId, REQUEST_SETTINGS)
    val topicIntent = openSettingsScopeIntent(context, appWidgetId, REQUEST_SETTINGS)
    views.setOnClickPendingIntent(R.id.widget_topic, topicIntent)
    // The whole pill is the Change topic button, including its spare space.
    views.setOnClickPendingIntent(R.id.widget_footer, topicIntent)
    views.setOnClickPendingIntent(R.id.widget_settings, settingsIntent)
  }

  // --- PendingIntents -------------------------------------------------------

  private fun broadcast(
    context: Context,
    appWidgetId: Int,
    action: String,
    requestOffset: Int,
  ): PendingIntent {
    val intent =
      Intent(context, WordWidgetProvider::class.java).apply {
        this.action = action
        putExtra(WordWidgetIntents.EXTRA_APPWIDGET_ID, appWidgetId)
      }
    return PendingIntent.getBroadcast(
      context,
      appWidgetId * 100 + requestOffset,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun openWordIntent(
    context: Context,
    appWidgetId: Int,
    wordId: Long,
    requestOffset: Int,
  ): PendingIntent {
    val intent =
      Intent(context, WordWidgetProvider::class.java).apply {
        action = WordWidgetIntents.ACTION_OPEN_WORD
        putExtra(WordWidgetIntents.EXTRA_APPWIDGET_ID, appWidgetId)
        putExtra(WordWidgetIntents.EXTRA_WORD_ID, wordId)
      }
    return PendingIntent.getBroadcast(
      context,
      appWidgetId * 100 + requestOffset,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun speakIntent(
    context: Context,
    appWidgetId: Int,
    wordText: String,
    requestOffset: Int,
  ): PendingIntent {
    // User-initiated PendingIntents may start an activity from the widget even
    // when a background service start is blocked; the transparent activity
    // starts the TTS service and finishes immediately.
    val intent =
      Intent(context, WordWidgetTtsActivity::class.java).apply {
        action = WordWidgetIntents.ACTION_SPEAK
        putExtra(WordWidgetIntents.EXTRA_APPWIDGET_ID, appWidgetId)
        putExtra(WordWidgetIntents.EXTRA_WORD_TEXT, wordText)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
    return PendingIntent.getActivity(
      context,
      appWidgetId * 100 + requestOffset,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun changeWordIntent(
    context: Context,
    appWidgetId: Int,
    requestOffset: Int,
  ): PendingIntent = broadcast(context, appWidgetId, WordWidgetIntents.ACTION_CHANGE_WORD, requestOffset)

  private fun settingsIntent(
    context: Context,
    appWidgetId: Int,
    requestOffset: Int,
  ): PendingIntent = broadcast(context, appWidgetId, WordWidgetIntents.ACTION_OPEN_SETTINGS, requestOffset)

  private fun openSettingsScopeIntent(
    context: Context,
    appWidgetId: Int,
    requestOffset: Int,
  ): PendingIntent =
    broadcast(context, appWidgetId, WordWidgetIntents.ACTION_OPEN_SETTINGS_SCOPE, requestOffset)

  private fun wordBankIntent(
    context: Context,
    appWidgetId: Int,
    requestOffset: Int,
  ): PendingIntent = broadcast(context, appWidgetId, WordWidgetIntents.ACTION_OPEN_WORD_BANK, requestOffset)
}
