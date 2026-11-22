package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Size-tier tests (TASK-WW-004): the renderer derives the tier from the dp
 * size reported by the launcher, defaulting to Medium when no size is known.
 */
class WordWidgetRendererTest {

  @Test
  fun `cells uses the Android cell formula`() {
    assertEquals(0, WordWidgetRenderer.cells(0))
    assertEquals(0, WordWidgetRenderer.cells(-10))
    assertEquals(1, WordWidgetRenderer.cells(40))
    assertEquals(2, WordWidgetRenderer.cells(110))
    assertEquals(3, WordWidgetRenderer.cells(180))
    assertEquals(4, WordWidgetRenderer.cells(250))
  }

  @Test
  fun `compact covers two columns or a single row`() {
    assertEquals(WordWidgetRenderer.Tier.COMPACT, WordWidgetRenderer.tierForSize(110, 40))
    assertEquals(WordWidgetRenderer.Tier.COMPACT, WordWidgetRenderer.tierForSize(110, 110))
    assertEquals(WordWidgetRenderer.Tier.COMPACT, WordWidgetRenderer.tierForSize(250, 40))
  }

  @Test
  fun `medium covers three or more columns with two rows`() {
    assertEquals(WordWidgetRenderer.Tier.MEDIUM, WordWidgetRenderer.tierForSize(250, 110))
  }

  @Test
  fun `large needs at least three columns and three rows`() {
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(250, 180))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(320, 250))
    assertEquals(WordWidgetRenderer.Tier.MEDIUM, WordWidgetRenderer.tierForSize(180, 110))
  }

  @Test
  fun `missing options default to medium`() {
    assertEquals(WordWidgetRenderer.Tier.MEDIUM, WordWidgetRenderer.pickTier(null))
    assertEquals(WordWidgetRenderer.Tier.MEDIUM, WordWidgetRenderer.tierForSize(0, 0))
  }
}
