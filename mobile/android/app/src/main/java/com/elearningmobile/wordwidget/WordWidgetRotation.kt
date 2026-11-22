package com.elearningmobile.wordwidget

/**
 * Pure unlock-rotation rules (TASK-WW-005).
 *
 * `ACTION_USER_PRESENT` can arrive more than once for a single unlock on some
 * OEM builds, so advances are deduped by a short window. Keeping the rule pure
 * makes the boundary testable without an Android runtime.
 */
object WordWidgetRotation {

  /** Dedupe window in millis derived from the shared constant. */
  const val DEDUPE_MILLIS = WordWidgetConstants.UNLOCK_DEDUPE_SECONDS * 1000L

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
}
