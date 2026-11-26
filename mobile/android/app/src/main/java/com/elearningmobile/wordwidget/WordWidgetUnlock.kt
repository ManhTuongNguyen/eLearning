package com.elearningmobile.wordwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent

/**
 * The single "advance because the phone was unlocked" action (TASK-WW-005).
 *
 * Two entry points can observe an unlock:
 *
 * 1. [WordWidgetSystemReceiver] — the runtime `ACTION_USER_PRESENT`
 *    registration, which only lives as long as this process.
 * 2. [WordWidgetUnlockService] — the opt-in accessibility service, whose
 *    lifecycle the system owns, so it also sees unlocks after the app process
 *    was killed.
 *
 * Both funnel through here so the enabled flag, the dedupe window and the
 * "no placed widget, no advance" rule cannot drift apart. Everything is
 * defensive: an unlock is best effort and must never crash the app or the
 * widget host.
 */
object WordWidgetUnlock {

  /** True when an advance was dispatched. */
  fun advanceOnUnlock(context: Context): Boolean {
    try {
      val store = WordWidgetStore.open(context)
      val snapshot = store.snapshot() ?: return false
      if (!snapshot.available || !snapshot.refresh.onUnlock) {
        return false
      }
      val now = System.currentTimeMillis()
      if (!WordWidgetRotation.shouldAdvance(now, store.lastAdvanceAt(), true)) {
        return false
      }
      val manager = AppWidgetManager.getInstance(context) ?: return false
      val ids =
        manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
      if (ids.isEmpty()) {
        return false
      }
      // Record the advance before dispatching so a burst of unlock signals
      // cannot slip a second advance through the window.
      store.setLastAdvanceAt(now)
      context.sendBroadcast(
        Intent(context, WordWidgetProvider::class.java).apply {
          action = WordWidgetScheduler.ACTION_TICK
        },
      )
      return true
    } catch (_: Throwable) {
      return false
    }
  }
}
