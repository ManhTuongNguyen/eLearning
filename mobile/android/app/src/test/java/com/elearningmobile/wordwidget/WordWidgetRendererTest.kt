package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Size-tier tests (TASK-WW-004) plus the content-visibility and TalkBack-summary
 * helpers used by the final accessibility pass (TASK-WW-011). The renderer
 * derives the tier from the dp size reported by the launcher, defaulting to
 * Medium when no size is known.
 */
class WordWidgetRendererTest {

  private fun word(
    text: String = "serendipity",
    ipa: String? = "/ˌserənˈdɪpəti/",
    partOfSpeech: String? = "noun",
    definition: String = "A happy accident.",
    example: String? = "A serendipity of timing.",
  ) = WidgetWordData(
    id = 1L,
    text = text,
    ipa = ipa,
    partOfSpeech = partOfSpeech,
    definition = definition,
    example = example,
    topicId = 1L,
    topicTitle = "Collected words",
    senseCount = 2,
  )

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

  @Test
  fun `visibility helpers match the size tiers`() {
    val w = word()
    val display = WidgetDisplay()

    assertTrue(WordWidgetRenderer.showIpa(w))
    assertFalse(WordWidgetRenderer.showPartOfSpeech(true, display, w))
    assertTrue(WordWidgetRenderer.showPartOfSpeech(false, display, w))
    assertFalse(WordWidgetRenderer.showDefinition(true, display, w))
    assertTrue(WordWidgetRenderer.showDefinition(false, display, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.MEDIUM, display, w))
    assertTrue(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE, display, w))
  }

  @Test
  fun `a content switch hides its field`() {
    val w = word()
    val off = WidgetDisplay(showDefinition = false, showExample = false, showPartOfSpeech = false)

    assertFalse(WordWidgetRenderer.showPartOfSpeech(false, off, w))
    assertFalse(WordWidgetRenderer.showDefinition(false, off, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE, off, w))
  }

  @Test
  fun `the summary joins only the fields the tier shows`() {
    val w = word()

    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/",
      WordWidgetRenderer.wordSummary(w, true, false, false, false),
    )
    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/. noun. A happy accident",
      WordWidgetRenderer.wordSummary(w, true, true, true, false),
    )
    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/. noun. A happy accident. A serendipity of timing",
      WordWidgetRenderer.wordSummary(w, true, true, true, true),
    )
  }

  @Test
  fun `the summary drops blank optional fields`() {
    val w = word(ipa = null, partOfSpeech = null, definition = "", example = null)

    assertEquals("serendipity", WordWidgetRenderer.wordSummary(w, true, true, true, true))
  }
}
