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
 * Content is capped by the widget's size tier first and then trimmed by the
 * learner's content switches: compact = word + IPA + actions, medium = adds
 * part of speech + definition, large = full card (+ example + topic). Empty,
 * server-mode and not-configured states replace the card with a short message
 * and one actionable control.
 *
 * Only RemoteViews-supported views are used (LinearLayout, RelativeLayout,
 * TextView, ImageButton), and every actionable control has a content
 * description plus a PendingIntent.
 */
object WordWidgetRenderer {

  /** The three home-screen size tiers (§2.6). */
  enum class Tier { COMPACT, MEDIUM, LARGE }

  private const val REQUEST_SPEAK = 1
  private const val REQUEST_CHANGE = 2
  private const val REQUEST_DETAILS = 3
  private const val REQUEST_WORD = 4
  private const val REQUEST_SETTINGS = 5
  private const val REQUEST_STATE_ACTION = 7
  private const val REQUEST_STATE_ROOT = 8

  /** Convert a dp size to home-screen cells: `round((dp + 30) / 70)`. */
  fun cells(dp: Int): Int {
    if (dp <= 0) {
      return 0
    }
    return Math.round((dp + WordWidgetConstants.TIER_GUTTER_DP).toFloat() /
      WordWidgetConstants.TIER_CELL_DP.toFloat())
  }

  /**
   * Pick the tier from a reported size. Missing options default to Medium so
   * the widget is never blank or stuck at the smallest tier.
   */
  fun pickTier(options: Bundle?): Tier {
    if (options == null) {
      return Tier.MEDIUM
    }
    val width =
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
    val height =
      options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)
    if (width <= 0 || height <= 0) {
      return Tier.MEDIUM
    }
    return tierForSize(width, height)
  }

  /** Pure tier rule used by [pickTier] and the JVM tests. */
  fun tierForSize(widthDp: Int, heightDp: Int): Tier {
    if (widthDp <= 0 && heightDp <= 0) {
      return Tier.MEDIUM
    }
    val columns = cells(widthDp)
    val rows = cells(heightDp)
    if (
      columns <= WordWidgetConstants.TIER_COMPACT_MAX_COLS ||
        rows <= 1
    ) {
      return Tier.COMPACT
    }
    if (
      columns >= WordWidgetConstants.TIER_LARGE_MIN_COLS &&
        rows >= WordWidgetConstants.TIER_LARGE_MIN_ROWS
    ) {
      return Tier.LARGE
    }
    return Tier.MEDIUM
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
    val compact = tier == Tier.COMPACT
    val layoutId = if (compact) R.layout.word_widget_small else R.layout.word_widget
    val views = RemoteViews(context.packageName, layoutId)
    val word = availableSnapshot?.words?.getOrNull(wordIndex)
    if (availableSnapshot == null || word == null) {
      renderState(context, views, appWidgetId, snapshot, compact)
    } else {
      renderWord(context, views, appWidgetId, availableSnapshot, word, tier, compact)
    }
    return views
  }

  private fun renderState(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData?,
    compact: Boolean,
  ) {
    views.setViewVisibility(R.id.widget_content, View.GONE)
    views.setViewVisibility(R.id.widget_actions, View.GONE)
    if (!compact) {
      views.setViewVisibility(R.id.widget_footer, View.GONE)
    }

    val serverMode = snapshot?.unavailableReason == "server-mode"
    val message = when {
      serverMode -> context.getString(R.string.widget_server_message)
      snapshot?.unavailableReason == "not-configured" ->
        context.getString(R.string.widget_not_configured_message)
      else -> context.getString(R.string.widget_empty_message)
    }
    val actionLabel =
      if (serverMode) {
        context.getString(R.string.widget_state_open_settings)
      } else {
        context.getString(R.string.widget_state_open_bank)
      }
    val actionIntent =
      if (serverMode) {
        settingsIntent(context, appWidgetId, REQUEST_STATE_ACTION)
      } else {
        wordBankIntent(context, appWidgetId, REQUEST_STATE_ACTION)
      }
    val rootIntent =
      if (serverMode) {
        settingsIntent(context, appWidgetId, REQUEST_STATE_ROOT)
      } else {
        wordBankIntent(context, appWidgetId, REQUEST_STATE_ROOT)
      }

    views.setViewVisibility(R.id.widget_message, View.VISIBLE)
    views.setTextViewText(R.id.widget_message, message)
    views.setContentDescription(R.id.widget_message, message)
    views.setOnClickPendingIntent(R.id.widget_root, rootIntent)

    views.setViewVisibility(R.id.widget_state_action, View.VISIBLE)
    views.setTextViewText(R.id.widget_state_action, actionLabel)
    views.setContentDescription(R.id.widget_state_action, actionLabel)
    views.setOnClickPendingIntent(R.id.widget_state_action, actionIntent)
  }

  private fun renderWord(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData,
    word: WidgetWordData,
    tier: Tier,
    compact: Boolean,
  ) {
    views.setViewVisibility(R.id.widget_message, View.GONE)
    views.setViewVisibility(R.id.widget_state_action, View.GONE)
    views.setViewVisibility(R.id.widget_content, View.VISIBLE)
    views.setViewVisibility(R.id.widget_actions, View.VISIBLE)

    val summary = word.definition.ifBlank { word.ipa.orEmpty() }
    val spokenSummary =
      if (summary.isBlank()) {
        word.text
      } else {
        context.getString(R.string.widget_word_content_description, word.text, summary)
      }
    views.setTextViewText(R.id.widget_word, word.text)
    views.setContentDescription(R.id.widget_word, spokenSummary)
    val wordIntent = openWordIntent(context, appWidgetId, word.id, REQUEST_WORD)
    views.setOnClickPendingIntent(R.id.widget_word, wordIntent)
    views.setOnClickPendingIntent(R.id.widget_root, wordIntent)

    if (word.ipa.isNullOrBlank()) {
      views.setViewVisibility(R.id.widget_ipa, View.GONE)
    } else {
      views.setViewVisibility(R.id.widget_ipa, View.VISIBLE)
      views.setTextViewText(R.id.widget_ipa, word.ipa)
    }

    if (!compact) {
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
    views.setOnClickPendingIntent(
      R.id.widget_details,
      openWordIntent(context, appWidgetId, word.id, REQUEST_DETAILS),
    )
  }

  /** Medium/large-only fields; each is capped by tier and then by its switch. */
  private fun renderFullFields(
    context: Context,
    views: RemoteViews,
    appWidgetId: Int,
    snapshot: WidgetSnapshotData,
    word: WidgetWordData,
    tier: Tier,
  ) {
    if (snapshot.display.showPartOfSpeech && !word.partOfSpeech.isNullOrBlank()) {
      views.setViewVisibility(R.id.widget_pos, View.VISIBLE)
      views.setTextViewText(R.id.widget_pos, word.partOfSpeech)
    } else {
      views.setViewVisibility(R.id.widget_pos, View.GONE)
    }

    if (snapshot.display.showDefinition && word.definition.isNotBlank()) {
      views.setViewVisibility(R.id.widget_definition, View.VISIBLE)
      views.setTextViewText(R.id.widget_definition, word.definition)
    } else {
      views.setViewVisibility(R.id.widget_definition, View.GONE)
    }

    if (
      tier == Tier.LARGE &&
        snapshot.display.showExample &&
        !word.example.isNullOrBlank()
    ) {
      views.setViewVisibility(R.id.widget_example, View.VISIBLE)
      views.setTextViewText(R.id.widget_example, word.example)
    } else {
      views.setViewVisibility(R.id.widget_example, View.GONE)
    }

    val showFooter = tier == Tier.LARGE && word.topicTitle.isNotBlank()
    if (!showFooter) {
      views.setViewVisibility(R.id.widget_footer, View.GONE)
      return
    }
    views.setViewVisibility(R.id.widget_footer, View.VISIBLE)
    views.setTextViewText(
      R.id.widget_topic,
      context.getString(R.string.widget_change_topic, word.topicTitle),
    )
    views.setContentDescription(
      R.id.widget_topic,
      context.getString(R.string.widget_change_topic_description, word.topicTitle),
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
    views.setOnClickPendingIntent(
      R.id.widget_topic,
      openSettingsScopeIntent(context, appWidgetId, REQUEST_SETTINGS),
    )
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
