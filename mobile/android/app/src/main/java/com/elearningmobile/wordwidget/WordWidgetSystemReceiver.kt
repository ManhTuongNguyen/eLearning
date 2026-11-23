package com.elearningmobile.wordwidget

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build

/**
 * System-broadcast receiver for the word widget (TASK-WW-005).
 *
 * - Unlock: advance every placed widget when the snapshot enables unlock
 *   refresh and the dedupe window has elapsed. Delivery is best effort — some
 *   OEMs suppress receivers — so the periodic alarm remains the fallback and
 *   no polling service is added.
 * - Boot / app update: reschedule the inexact alarm and re-render from the
 *   stored snapshot.
 *
 * `ACTION_USER_PRESENT` is **not** one of the implicit broadcasts that still
 * reach manifest receivers on Android 8+, so the manifest filter above only
 * works on API 24–25. [register] adds a runtime registration, which restores
 * unlock rotation on Android 8–13.
 *
 * The runtime registration only lives as long as the app process. Android 14+
 * may queue runtime broadcasts for a cached process, so delivery is best
 * effort; the periodic alarm and the next app launch remain the fallback when
 * the process was killed. The receiver must be EXPORTED because the broadcast
 * comes from the system, not from this app.
 */
class WordWidgetSystemReceiver : BroadcastReceiver() {

  companion object {
    /**
     * Register the unlock receiver at runtime (manifest filters for this
     * implicit broadcast are ignored on Android 8+).
     */
    fun register(context: Context) {
      try {
        val filter = IntentFilter(Intent.ACTION_USER_PRESENT)
        val receiver = WordWidgetSystemReceiver()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          // System broadcasts come from another UID, so NOT_EXPORTED would drop
          // them; the action check in onReceive keeps this safe.
          context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        } else {
          context.registerReceiver(receiver, filter)
        }
      } catch (_: Throwable) {
        // A locked-down build may reject the registration; the periodic alarm
        // still rotates the word.
      }
    }
  }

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
