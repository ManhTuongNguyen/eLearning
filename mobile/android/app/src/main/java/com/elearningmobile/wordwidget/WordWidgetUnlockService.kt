package com.elearningmobile.wordwidget

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.Context
import android.view.accessibility.AccessibilityEvent

/**
 * Opt-in unlock helper for the home-screen word widget (TASK-WW-005).
 *
 * Why this exists: `ACTION_USER_PRESENT` (and `ACTION_SCREEN_ON`) are **not**
 * implicit-broadcast exceptions on Android 8+, so no manifest receiver and no
 * battery/background-activity exemption can deliver an unlock to an app whose
 * process is dead. The only supported way to run code at unlock time without a
 * persistent notification is a service the system binds and restarts itself —
 * an accessibility service. Android starts and rebinds it even when the app was
 * killed, so the word can change the moment the phone is unlocked again.
 *
 * The service reads no window content (`canRetrieveWindowContent="false"` in
 * `res/xml/word_widget_unlock_service.xml`). It only maps "a window changed" to
 * `KeyguardManager.isKeyguardLocked` and asks [WordWidgetUnlockTracker] whether
 * that was a real locked -> unlocked edge; the word advance itself is the shared
 * [WordWidgetUnlock] path, deduped against the runtime `USER_PRESENT` receiver.
 *
 * Being enabled is entirely the user's choice in Settings > Accessibility. When
 * it is off, the periodic rotation and the wake-up catch-up ping still rotate
 * the word, just without the exact unlock moment.
 */
class WordWidgetUnlockService : AccessibilityService() {

  private val tracker = WordWidgetUnlockTracker()

  private var keyguardManager: KeyguardManager? = null

  override fun onServiceConnected() {
    super.onServiceConnected()
    try {
      keyguardManager = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
      // Prime the edge detector: connecting while already unlocked is not an
      // unlock and must not change the word.
      keyguardManager?.let { tracker.onKeyguardState(it.isKeyguardLocked, false) }
      // The system also restores this service after a reboot or an app update,
      // which is a good moment to make sure both widget alarms exist again.
      WordWidgetScheduler.rescheduleFromSnapshot(this)
      WordWidgetScheduler.refreshNow(this)
    } catch (_: Throwable) {
      // A missing keyguard manager or launcher is not an error; the alarms and
      // the runtime receiver still rotate the word.
    }
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    val manager = keyguardManager ?: return
    try {
      val onUnlock =
        WordWidgetStore.open(this).snapshot()?.refresh?.onUnlock == true
      if (tracker.onKeyguardState(manager.isKeyguardLocked, onUnlock)) {
        WordWidgetUnlock.advanceOnUnlock(this)
      }
    } catch (_: Throwable) {
      // Never crash the system's accessibility pipeline.
    }
  }

  override fun onInterrupt() {
    // No feedback or gesture handling; nothing to interrupt.
  }
}
