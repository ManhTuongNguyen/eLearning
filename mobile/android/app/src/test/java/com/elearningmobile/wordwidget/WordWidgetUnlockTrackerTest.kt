package com.elearningmobile.wordwidget

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Unlock-edge tests for the opt-in accessibility helper (TASK-WW-005).
 *
 * The tracker must fire exactly once per locked -> unlocked transition, must
 * not fire when the service connects while already unlocked, and must never
 * fire while unlock refresh is off.
 */
class WordWidgetUnlockTrackerTest {

  @Test
  fun `the first observation only primes the state`() {
    assertFalse(WordWidgetUnlockTracker().onKeyguardState(isLockedNow = false, onUnlock = true))
    assertFalse(WordWidgetUnlockTracker().onKeyguardState(isLockedNow = true, onUnlock = true))
  }

  @Test
  fun `a locked to unlocked edge advances once`() {
    val tracker = WordWidgetUnlockTracker()
    tracker.onKeyguardState(isLockedNow = true, onUnlock = true)

    assertTrue(tracker.onKeyguardState(isLockedNow = false, onUnlock = true))
    // Repeated unlocked events are not new unlocks.
    assertFalse(tracker.onKeyguardState(isLockedNow = false, onUnlock = true))
  }

  @Test
  fun `staying locked never advances`() {
    val tracker = WordWidgetUnlockTracker()
    tracker.onKeyguardState(isLockedNow = true, onUnlock = true)

    assertFalse(tracker.onKeyguardState(isLockedNow = true, onUnlock = true))
    assertFalse(tracker.onKeyguardState(isLockedNow = true, onUnlock = true))
  }

  @Test
  fun `unlock refresh off never advances`() {
    val tracker = WordWidgetUnlockTracker()
    tracker.onKeyguardState(isLockedNow = true, onUnlock = false)

    assertFalse(tracker.onKeyguardState(isLockedNow = false, onUnlock = false))
  }

  @Test
  fun `turning unlock refresh on mid session advances on the next edge`() {
    val tracker = WordWidgetUnlockTracker()
    tracker.onKeyguardState(isLockedNow = true, onUnlock = false)
    // The edge is ignored while off, but the locked state is still tracked.
    assertFalse(tracker.onKeyguardState(isLockedNow = false, onUnlock = false))

    tracker.onKeyguardState(isLockedNow = true, onUnlock = true)
    assertTrue(tracker.onKeyguardState(isLockedNow = false, onUnlock = true))
  }

  @Test
  fun `every lock unlock cycle advances once`() {
    val tracker = WordWidgetUnlockTracker()
    tracker.onKeyguardState(isLockedNow = false, onUnlock = true)

    repeat(3) {
      assertFalse(tracker.onKeyguardState(isLockedNow = true, onUnlock = true))
      assertTrue(tracker.onKeyguardState(isLockedNow = false, onUnlock = true))
    }
  }
}
