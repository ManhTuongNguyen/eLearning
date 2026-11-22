package com.elearningmobile.wordwidget

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent

/**
 * System-broadcast receiver for the word widget (TASK-WW-005).
 *
 * - Unlock: advance every placed widget when the snapshot enables unlock
 *   refresh and the dedupe window has elapsed. Delivery is best effort — some
 *   OEMs suppress manifest receivers — so the periodic alarm remains the
 *   fallback and no polling service is added.
 * - Boot / app update: reschedule the inexact alarm and re-render from the
 *   stored snapshot.
 */
class WordWidgetSystemReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_USER_PRESENT -> advanceOnUnlock(context)
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED ->
        refreshAfterSystemEvent(context)
    }
  }

  /** Advance only when enabled and outside the dedupe window. */
  private fun advanceOnUnlock(context: Context) {
    try {
      val store = WordWidgetStore.open(context)
      val snapshot = store.snapshot() ?: return
      if (!snapshot.available || !snapshot.refresh.onUnlock) {
        return
      }
      val now = System.currentTimeMillis()
      if (!WordWidgetRotation.shouldAdvance(now, store.lastAdvanceAt(), true)) {
        return
      }
      val manager = AppWidgetManager.getInstance(context) ?: return
      val ids =
        manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
      if (ids.isEmpty()) {
        return
      }
      // Record the advance before dispatching so a burst of unlock broadcasts
      // cannot slip a second advance through the window.
      store.setLastAdvanceAt(now)
      context.sendBroadcast(
        Intent(context, WordWidgetProvider::class.java).apply {
          action = WordWidgetScheduler.ACTION_TICK
        },
      )
    } catch (_: Throwable) {
      // Unlock delivery is best effort; never crash the app or the widget host.
    }
  }

  /** Re-render and restore the alarm after a reboot or an app update. */
  private fun refreshAfterSystemEvent(context: Context) {
    try {
      WordWidgetScheduler.rescheduleFromSnapshot(context)
      WordWidgetScheduler.refreshNow(context)
    } catch (_: Throwable) {
      // The next app launch or periodic alarm retries.
    }
  }
}
