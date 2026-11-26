package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Unlock-dedupe tests (TASK-WW-005): unlock refresh advances at most once per
 * window, is disabled by the setting, and tolerates a clock that moved back.
 */
class WordWidgetRotationTest {

  @Test
  fun `disabled unlock refresh never advances`() {
    assertFalse(WordWidgetRotation.shouldAdvance(10_000L, 0L, false))
    assertFalse(WordWidgetRotation.shouldAdvance(10_000L, 1_000L, false))
  }

  @Test
  fun `the first unlock always advances`() {
    assertTrue(WordWidgetRotation.shouldAdvance(10_000L, 0L, true))
    assertTrue(WordWidgetRotation.shouldAdvance(10_000L, -5L, true))
  }

  @Test
  fun `a second unlock inside the dedupe window is ignored`() {
    val last = 10_000L
    assertFalse(WordWidgetRotation.shouldAdvance(last + 1L, last, true))
    assertFalse(
      WordWidgetRotation.shouldAdvance(
        last + WordWidgetRotation.DEDUPE_MILLIS - 1L,
        last,
        true,
      ),
    )
  }

  @Test
  fun `an unlock at or after the dedupe boundary advances`() {
    val last = 10_000L
    assertTrue(WordWidgetRotation.shouldAdvance(last + WordWidgetRotation.DEDUPE_MILLIS, last, true))
    assertTrue(
      WordWidgetRotation.shouldAdvance(
        last + WordWidgetRotation.DEDUPE_MILLIS + 60_000L,
        last,
        true,
      ),
    )
  }

  @Test
  fun `a backwards clock does not advance twice`() {
    assertFalse(WordWidgetRotation.shouldAdvance(9_000L, 10_000L, true))
  }

  // --- Wake-up catch-up (the app process was dead during the unlock) --------

  @Test
  fun `suspend time is the growth difference of the two clocks`() {
    // Ten minutes elapsed, only two of them awake: eight minutes of deep sleep.
    assertEquals(
      8 * 60_000L,
      WordWidgetRotation.suspendedMillis(601_000L, 121_000L, 1_000L, 1_000L),
    )
    assertEquals(
      0L,
      WordWidgetRotation.suspendedMillis(601_000L, 601_000L, 1_000L, 1_000L),
    )
  }

  @Test
  fun `suspend time is unknown until the widget has observed the clocks`() {
    assertEquals(0L, WordWidgetRotation.suspendedMillis(600_000L, 300_000L, 0L, 0L))
    assertEquals(0L, WordWidgetRotation.suspendedMillis(600_000L, 300_000L, 500L, 0L))
  }

  @Test
  fun `a backwards clock reports no suspend time`() {
    // Both clocks jumped backwards; the negative difference must clamp to 0.
    assertEquals(0L, WordWidgetRotation.suspendedMillis(900L, 1_000L, 5_000L, 5_000L))
    // uptime grew more than elapsed, so the gap is negative and must clamp to 0.
    assertEquals(0L, WordWidgetRotation.suspendedMillis(10_000L, 12_000L, 1_000L, 1_000L))
  }

  @Test
  fun `wake catch-up needs unlock refresh`() {
    assertFalse(WordWidgetRotation.shouldAdvanceOnWake(60_000L, 0L, 600_000L, false))
  }

  @Test
  fun `wake catch-up ignores a short screen-off blip`() {
    assertFalse(
      WordWidgetRotation.shouldAdvanceOnWake(
        60_000L,
        0L,
        WordWidgetRotation.WAKE_SUSPEND_MILLIS - 1L,
        true,
      ),
    )
  }

  @Test
  fun `wake catch-up advances once after a real sleep`() {
    assertTrue(
      WordWidgetRotation.shouldAdvanceOnWake(
        60_000L,
        0L,
        WordWidgetRotation.WAKE_SUSPEND_MILLIS,
        true,
      ),
    )
    assertTrue(WordWidgetRotation.shouldAdvanceOnWake(60_000L, 0L, 3 * 3_600_000L, true))
  }

  @Test
  fun `a wake catch-up just after a rotation stays inside the dedupe window`() {
    val lastAdvance = 100_000L

    assertFalse(
      WordWidgetRotation.shouldAdvanceOnWake(lastAdvance + 1_000L, lastAdvance, 600_000L, true),
    )
    assertTrue(
      WordWidgetRotation.shouldAdvanceOnWake(
        lastAdvance + WordWidgetRotation.DEDUPE_MILLIS,
        lastAdvance,
        600_000L,
        true,
      ),
    )
  }
}
