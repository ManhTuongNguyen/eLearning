package com.elearningmobile.wordwidget

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Transparent fallback for widget speech on Android versions that block a
 * background `startService` from a broadcast receiver (TASK-WW-006).
 *
 * It performs the same one-playback contract as the provider's direct service
 * start, then finishes immediately: no UI, no notification, no foreground
 * service. The activity is only used when the direct start is rejected.
 */
class WordWidgetTtsActivity : Activity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      val action = intent?.action
      val serviceIntent = Intent(this, WordWidgetTtsService::class.java)
      if (action == WordWidgetIntents.ACTION_STOP_TTS) {
        serviceIntent.action = WordWidgetIntents.ACTION_STOP_TTS
      } else {
        val text = intent?.getStringExtra(WordWidgetIntents.EXTRA_WORD_TEXT)?.trim().orEmpty()
        if (text.isNotEmpty()) {
          serviceIntent.action = WordWidgetIntents.ACTION_SPEAK
          serviceIntent.putExtra(WordWidgetIntents.EXTRA_WORD_TEXT, text)
        }
      }
      if (serviceIntent.action != null) {
        startService(serviceIntent)
      }
    } catch (_: Throwable) {
      // Speech is best effort; the widget itself stays usable.
    }
    finish()
  }
}
