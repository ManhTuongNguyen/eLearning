package com.elearningmobile.wordwidget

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
}
