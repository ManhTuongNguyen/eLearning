package com.elearningmobile.wordwidget

/**
 * Pure unlock-rotation rules (TASK-WW-005).
 *
 * `ACTION_USER_PRESENT` can arrive more than once for a single unlock on some
 * OEM builds, so advances are deduped by a short window. Keeping the rule pure
 * makes the boundary testable without an Android runtime.
 *
 * `ACTION_USER_PRESENT` is **not** an implicit-broadcast exception on Android
 * 8+, so a locked phone whose app process has been killed can never observe the
 * unlock itself. [shouldAdvanceOnWake] closes that gap: the widget's next alarm
 * ping measures how long the device was suspended (deep sleep only happens
 * while the screen is off and the phone is locked) and advances once, so the
 * word still changes on the first unlock after the process died.
 */
object WordWidgetRotation {

  /** Dedupe window in millis derived from the shared constant. */
  const val DEDUPE_MILLIS = WordWidgetConstants.UNLOCK_DEDUPE_SECONDS * 1000L

  /** Minimum deep-sleep gap treated as a missed unlock. */
  const val WAKE_SUSPEND_MILLIS = WordWidgetConstants.WAKE_SUSPEND_MILLIS

  /**
   * True when an unlock may advance the word: unlock refresh is enabled and
   * the previous advance is outside the dedupe window. A zero/unknown last
   * advance always allows the first advance; a clock that moved backwards is
   * treated as a duplicate rather than advancing twice.
   */
  fun shouldAdvance(nowMillis: Long, lastAdvanceAt: Long, onUnlock: Boolean): Boolean {
    if (!onUnlock) {
      return false
    }
    if (lastAdvanceAt <= 0L) {
      return true
    }
    return nowMillis - lastAdvanceAt >= DEDUPE_MILLIS
  }

  /**
   * Deep sleep that happened between two clock observations, in millis.
   *
   * `elapsedRealtime` keeps counting while the device is suspended but
   * `uptimeMillis` does not, so the difference between their growth is the
   * suspend time. An unknown previous observation (0) or a clock that moved
   * backwards reports 0 rather than a bogus gap.
   */
  fun suspendedMillis(
    nowElapsed: Long,
    nowUptime: Long,
    lastElapsed: Long,
    lastUptime: Long,
  ): Long {
    if (lastElapsed <= 0L || lastUptime <= 0L) {
      return 0L
    }
    val suspended = (nowElapsed - lastElapsed) - (nowUptime - lastUptime)
    return if (suspended > 0L) suspended else 0L
  }

  /**
   * Decide whether an alarm ping should advance because the phone was locked
   * while this process was dead. Requires unlock refresh, a real suspend gap
   * (which only happens with the screen off) and the normal dedupe window, so
   * an ordinary awake rotation never advances twice.
   */
  fun shouldAdvanceOnWake(
    nowMillis: Long,
    lastAdvanceAt: Long,
    suspendedMillis: Long,
    onUnlock: Boolean,
  ): Boolean {
    if (!onUnlock) {
      return false
    }
    if (suspendedMillis < WAKE_SUSPEND_MILLIS) {
      return false
    }
    return shouldAdvance(nowMillis, lastAdvanceAt, true)
  }
}
