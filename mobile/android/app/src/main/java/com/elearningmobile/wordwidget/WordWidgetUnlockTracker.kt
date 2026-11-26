package com.elearningmobile.wordwidget

/**
 * Pure keyguard transition detector used by the opt-in unlock helper
 * (TASK-WW-005).
 *
 * The helper observes the keyguard state whenever a window state change is
 * reported and asks this class whether the phone went from locked to unlocked.
 * Keeping the edge detection free of Android types makes the "first observation
 * is not an unlock", "no advance while still locked" and "unlock refresh off"
 * rules testable without a device.
 *
 * The first observation only primes the state: a service that connects while
 * the phone is already unlocked must not change the word on connect.
 */
class WordWidgetUnlockTracker {

  private var hasState = false

  private var locked = false

  /**
   * Feed the current keyguard state. Returns true exactly once per
   * locked -> unlocked transition, and only while unlock refresh is enabled.
   */
  fun onKeyguardState(isLockedNow: Boolean, onUnlock: Boolean): Boolean {
    val wasLocked = if (hasState) locked else null
    hasState = true
    locked = isLockedNow
    if (!onUnlock) {
      return false
    }
    return wasLocked == true && !isLockedNow
  }
}
