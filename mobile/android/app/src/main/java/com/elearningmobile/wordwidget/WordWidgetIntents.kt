package com.elearningmobile.wordwidget

/** Broadcast actions and extras used by the widget (TASK-WW-004). */
object WordWidgetIntents {
  const val ACTION_CHANGE_WORD = "com.elearningmobile.wordwidget.ACTION_CHANGE_WORD"
  const val ACTION_OPEN_WORD = "com.elearningmobile.wordwidget.ACTION_OPEN_WORD"
  const val ACTION_OPEN_SETTINGS = "com.elearningmobile.wordwidget.ACTION_OPEN_SETTINGS"
  const val ACTION_OPEN_SETTINGS_SCOPE = "com.elearningmobile.wordwidget.ACTION_OPEN_SETTINGS_SCOPE"
  const val ACTION_OPEN_WORD_BANK = "com.elearningmobile.wordwidget.ACTION_OPEN_WORD_BANK"
  const val ACTION_SPEAK = "com.elearningmobile.wordwidget.ACTION_SPEAK"
  const val ACTION_STOP_TTS = "com.elearningmobile.wordwidget.ACTION_STOP_TTS"

  /** Widget instance id attached to every broadcast. */
  const val EXTRA_APPWIDGET_ID = "com.elearningmobile.wordwidget.EXTRA_APPWIDGET_ID"

  /** Word id for the Details/word tap deep link. */
  const val EXTRA_WORD_ID = "com.elearningmobile.wordwidget.EXTRA_WORD_ID"

  /** Word text for the speaker action. */
  const val EXTRA_WORD_TEXT = "com.elearningmobile.wordwidget.EXTRA_WORD_TEXT"
}
