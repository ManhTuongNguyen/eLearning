package com.elearningmobile.wordwidget

import android.content.Context
import android.content.Intent
import com.elearningmobile.MainActivity
import org.json.JSONObject

/**
 * One-shot navigation requests from the widget to [MainActivity] (TASK-WW-004;
 * completed by TASK-WW-009).
 *
 * The activity stores the request in the widget store; the JS bridge consumes
 * it exactly once. Encoding/decoding is pure so the wire format is covered by
 * JVM tests without an emulator.
 */
object WordWidgetLaunch {
  const val EXTRA_WIDGET_WORD_ID = "com.elearningmobile.widget.EXTRA_WORD_ID"
  const val EXTRA_WIDGET_OPEN_SETTINGS = "com.elearningmobile.widget.EXTRA_OPEN_SETTINGS"
  const val EXTRA_WIDGET_OPEN_WORD_BANK = "com.elearningmobile.widget.EXTRA_OPEN_WORD_BANK"
  const val EXTRA_WIDGET_FOCUS_SCOPE = "com.elearningmobile.widget.EXTRA_FOCUS_SCOPE"

  /** The three navigation targets the widget can request. */
  enum class Kind(val wireValue: String) {
    WORD("word"),
    SETTINGS("settings"),
    WORD_BANK("word-bank"),
  }

  /** A validated launch request; [wordId] is set only for [Kind.WORD]. */
  data class Request(
    val kind: Kind,
    val wordId: Long? = null,
    /** `"scope"` when the settings screen should jump to Words to show. */
    val focus: String? = null,
  )

  private fun baseIntent(context: Context): Intent =
    Intent(context, MainActivity::class.java).addFlags(
      Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP,
    )

  /** Open the Word detail screen for one word. */
  fun wordIntent(context: Context, wordId: Long): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_WORD_ID, wordId)

  /** Open the widget settings screen. */
  fun settingsIntent(context: Context): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_OPEN_SETTINGS, true)

  /** Open the word-bank topic list (empty-state action). */
  fun wordBankIntent(context: Context): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_OPEN_WORD_BANK, true)

  /** Open the widget settings screen with the scope section in focus. */
  fun scopeSettingsIntent(context: Context): Intent =
    settingsIntent(context).putExtra(EXTRA_WIDGET_FOCUS_SCOPE, true)

  /** Serialize a request for the app-private store and the JS bridge. */
  fun encode(request: Request): String {
    val json = JSONObject().put("kind", request.kind.wireValue)
    if (request.kind == Kind.WORD && request.wordId != null && request.wordId > 0L) {
      json.put("wordId", request.wordId)
    }
    if (request.kind == Kind.SETTINGS && request.focus != null) {
      json.put("focus", request.focus)
    }
    return json.toString()
  }

  fun encodeWordRequest(wordId: Long): String = encode(Request(Kind.WORD, wordId))

  fun encodeSettingsRequest(): String = encode(Request(Kind.SETTINGS))

  fun encodeScopeSettingsRequest(): String =
    encode(Request(Kind.SETTINGS, focus = FOCUS_SCOPE))

  fun encodeWordBankRequest(): String = encode(Request(Kind.WORD_BANK))

  /**
   * Parse a stored request. Unknown kinds, malformed JSON and a word request
   * without a positive id all resolve to null so a corrupt entry is ignored
   * instead of navigating somewhere arbitrary.
   */
  fun decode(raw: String?): Request? {
    if (raw == null) {
      return null
    }
    val json =
      try {
        JSONObject(raw)
      } catch (_: Throwable) {
        return null
      }
    return when (json.optString("kind")) {
      Kind.WORD.wireValue -> {
        val wordId = json.optLong("wordId", -1L)
        if (wordId > 0L) Request(Kind.WORD, wordId) else null
      }
      Kind.SETTINGS.wireValue -> {
        val focus = json.optString("focus")
        Request(Kind.SETTINGS, focus = if (focus == FOCUS_SCOPE) FOCUS_SCOPE else null)
      }
      Kind.WORD_BANK.wireValue -> Request(Kind.WORD_BANK)
      else -> null
    }
  }

  /** The request carried by an activity intent, or null for an ordinary start. */
  fun requestFrom(intent: Intent?): Request? {
    if (intent == null) {
      return null
    }
    val wordId = intent.getLongExtra(EXTRA_WIDGET_WORD_ID, -1L)
    if (wordId > 0L) {
      return Request(Kind.WORD, wordId)
    }
    if (intent.getBooleanExtra(EXTRA_WIDGET_OPEN_SETTINGS, false)) {
      val focus =
        if (intent.getBooleanExtra(EXTRA_WIDGET_FOCUS_SCOPE, false)) FOCUS_SCOPE else null
      return Request(Kind.SETTINGS, focus = focus)
    }
    if (intent.getBooleanExtra(EXTRA_WIDGET_OPEN_WORD_BANK, false)) {
      return Request(Kind.WORD_BANK)
    }
    return null
  }

  /** Store a launch request from the activity's intent; true when handled. */
  fun capture(context: Context, intent: Intent?): Boolean {
    val request = requestFrom(intent) ?: return false
    WordWidgetStore.open(context).writePendingLaunchJson(encode(request))
    // Consume the extras immediately so activity recreation cannot replay it.
    intent?.removeExtra(EXTRA_WIDGET_WORD_ID)
    intent?.removeExtra(EXTRA_WIDGET_OPEN_SETTINGS)
    intent?.removeExtra(EXTRA_WIDGET_OPEN_WORD_BANK)
    intent?.removeExtra(EXTRA_WIDGET_FOCUS_SCOPE)
    return true
  }

  /** The `focus` value the settings screen understands. */
  const val FOCUS_SCOPE = "scope"
}