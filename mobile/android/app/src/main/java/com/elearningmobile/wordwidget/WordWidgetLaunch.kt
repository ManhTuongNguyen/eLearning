package com.elearningmobile.wordwidget

import android.content.Context
import android.content.Intent
import com.elearningmobile.MainActivity

/**
 * One-shot navigation requests from the widget to [MainActivity] (TASK-WW-004;
 * completed by TASK-WW-009). The activity stores the request in the widget
 * store; the JS bridge consumes it exactly once.
 */
object WordWidgetLaunch {
  const val EXTRA_WIDGET_WORD_ID = "com.elearningmobile.widget.EXTRA_WORD_ID"
  const val EXTRA_WIDGET_OPEN_SETTINGS = "com.elearningmobile.widget.EXTRA_OPEN_SETTINGS"
  const val EXTRA_WIDGET_OPEN_WORD_BANK = "com.elearningmobile.widget.EXTRA_OPEN_WORD_BANK"

  private fun baseIntent(context: Context): Intent =
    Intent(context, MainActivity::class.java).addFlags(
      Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP,
    )

  /** Open the Word detail screen for one word. */
  fun wordIntent(context: Context, wordId: Long): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_WORD_ID, wordId)

  /** Open the app settings (widget settings once TASK-WW-008 lands). */
  fun settingsIntent(context: Context): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_OPEN_SETTINGS, true)

  /** Open the word-bank topic list (empty-state action). */
  fun wordBankIntent(context: Context): Intent =
    baseIntent(context).putExtra(EXTRA_WIDGET_OPEN_WORD_BANK, true)

  /** Store a launch request from the activity's intent; true when handled. */
  fun capture(context: Context, intent: Intent?): Boolean {
    if (intent == null) {
      return false
    }
    val store = WordWidgetStore.open(context)
    val wordId = intent.getLongExtra(EXTRA_WIDGET_WORD_ID, -1L)
    if (wordId > 0L) {
      store.writePendingLaunchJson("""{"kind":"word","wordId":$wordId}""")
      return true
    }
    if (intent.getBooleanExtra(EXTRA_WIDGET_OPEN_SETTINGS, false)) {
      store.writePendingLaunchJson("""{"kind":"settings"}""")
      return true
    }
    if (intent.getBooleanExtra(EXTRA_WIDGET_OPEN_WORD_BANK, false)) {
      store.writePendingLaunchJson("""{"kind":"word-bank"}""")
      return true
    }
    return false
  }
}
