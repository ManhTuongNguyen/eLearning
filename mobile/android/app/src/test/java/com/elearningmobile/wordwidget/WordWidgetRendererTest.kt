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
    extraDefinitions: List<String> = listOf("Good luck in making discoveries."),
    example: String? = "A serendipity of timing.",
    topicTitle: String = "Collected words",
  ) = WidgetWordData(
    id = 1L,
    text = text,
    ipa = ipa,
    partOfSpeech = partOfSpeech,
    definition = definition,
    extraDefinitions = extraDefinitions,
    example = example,
    topicId = 1L,
    topicTitle = topicTitle,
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
  fun `columns use the launcher grid width`() {
    assertEquals(0, WordWidgetRenderer.columns(0))
    // Two columns report 172dp on a four-column home screen; the minimum span
    // is two columns, so a small standard 110dp width still means two.
    assertEquals(2, WordWidgetRenderer.columns(110))
    assertEquals(2, WordWidgetRenderer.columns(172))
    assertEquals(3, WordWidgetRenderer.columns(266))
    assertEquals(4, WordWidgetRenderer.columns(360))
  }

  @Test
  fun `two rows or fewer use the compact card split by width`() {
    assertEquals(WordWidgetRenderer.Tier.TWO_BY_ONE, WordWidgetRenderer.tierForSize(110, 40))
    assertEquals(WordWidgetRenderer.Tier.TWO_BY_ONE, WordWidgetRenderer.tierForSize(172, 40))
    assertEquals(WordWidgetRenderer.Tier.THREE_BY_ONE, WordWidgetRenderer.tierForSize(266, 40))
    assertEquals(WordWidgetRenderer.Tier.FOUR_BY_ONE, WordWidgetRenderer.tierForSize(360, 40))
    // A two-row card is still the compact card, not a separate short tier.
    assertEquals(WordWidgetRenderer.Tier.TWO_BY_ONE, WordWidgetRenderer.tierForSize(172, 137))
    assertEquals(WordWidgetRenderer.Tier.THREE_BY_ONE, WordWidgetRenderer.tierForSize(266, 137))
    assertEquals(WordWidgetRenderer.Tier.FOUR_BY_ONE, WordWidgetRenderer.tierForSize(360, 137))
  }

  @Test
  fun `three or more rows use the large card`() {
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(360, 180))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(266, 210))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(172, 210))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(360, 250))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(266, 284))
  }

  @Test
  fun `a narrow four-row card is the large card without the example`() {
    assertEquals(WordWidgetRenderer.Tier.LARGE_TALL, WordWidgetRenderer.tierForSize(172, 284))
    assertEquals(WordWidgetRenderer.Tier.LARGE_TALL, WordWidgetRenderer.tierForSize(110, 250))
    assertEquals(
      com.elearningmobile.R.layout.word_widget_large,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.LARGE_TALL),
    )
    assertFalse(
      WordWidgetRenderer.showExample(
        WordWidgetRenderer.Tier.LARGE_TALL,
        WidgetDisplay(),
        word(),
      ),
    )
  }

  @Test
  fun `a two-column five-row card shows the example`() {
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(172, 320))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(172, 354))
    assertEquals(
      com.elearningmobile.R.layout.word_widget_large,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.LARGE),
    )
    assertTrue(
      WordWidgetRenderer.showExample(
        WordWidgetRenderer.Tier.LARGE,
        WidgetDisplay(),
        word(),
      ),
    )
  }

  @Test
  fun `only four columns and five rows reach the full card`() {
    assertEquals(WordWidgetRenderer.Tier.FULL, WordWidgetRenderer.tierForSize(360, 320))
    assertEquals(WordWidgetRenderer.Tier.FULL, WordWidgetRenderer.tierForSize(320, 320))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(266, 320))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForSize(172, 320))
  }

  @Test
  fun `launcher bounds use portrait height instead of the one-row landscape minimum`() {
    assertEquals(WordWidgetRenderer.Tier.FOUR_BY_ONE, WordWidgetRenderer.tierForBounds(360, 40, 64))
    assertEquals(WordWidgetRenderer.Tier.FOUR_BY_ONE, WordWidgetRenderer.tierForBounds(360, 40, 137))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForBounds(360, 40, 210))
    assertEquals(WordWidgetRenderer.Tier.LARGE, WordWidgetRenderer.tierForBounds(360, 40, 284))
    assertEquals(WordWidgetRenderer.Tier.FULL, WordWidgetRenderer.tierForBounds(360, 40, 354))
  }

  @Test
  fun `each tier maps to the layout that carries its fields`() {
    assertEquals(
      com.elearningmobile.R.layout.word_widget_small,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.TWO_BY_ONE),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget_compact,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.THREE_BY_ONE),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget_compact,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.FOUR_BY_ONE),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.MEDIUM),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget_large,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.LARGE),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget_large,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.LARGE_TALL),
    )
    assertEquals(
      com.elearningmobile.R.layout.word_widget_large,
      WordWidgetRenderer.layoutFor(WordWidgetRenderer.Tier.FULL),
    )
  }

  @Test
  fun `only the medium and large layouts carry the extra field ids`() {
    assertFalse(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.TWO_BY_ONE))
    assertFalse(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.THREE_BY_ONE))
    assertFalse(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.FOUR_BY_ONE))
    assertTrue(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.MEDIUM))
    assertTrue(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.LARGE))
    assertTrue(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.LARGE_TALL))
    assertTrue(WordWidgetRenderer.hasExtras(WordWidgetRenderer.Tier.FULL))

    assertFalse(WordWidgetRenderer.hasMeta(WordWidgetRenderer.Tier.TWO_BY_ONE))
    assertTrue(WordWidgetRenderer.hasMeta(WordWidgetRenderer.Tier.THREE_BY_ONE))
    assertTrue(WordWidgetRenderer.hasMeta(WordWidgetRenderer.Tier.FOUR_BY_ONE))
    assertTrue(WordWidgetRenderer.hasMeta(WordWidgetRenderer.Tier.MEDIUM))
    assertTrue(WordWidgetRenderer.hasMeta(WordWidgetRenderer.Tier.FULL))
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
    assertFalse(
      WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.THREE_BY_ONE, display, w),
    )
    assertTrue(
      WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.FOUR_BY_ONE, display, w),
    )
    assertTrue(WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.MEDIUM, display, w))
    assertTrue(WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.LARGE, display, w))
    assertTrue(WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.LARGE_TALL, display, w))
    // The definition shows on every card that has the view; the small
    // 2x1/2x2 card has none.
    assertTrue(WordWidgetRenderer.showDefinition(WordWidgetRenderer.Tier.MEDIUM, display, w))
    assertTrue(WordWidgetRenderer.showDefinition(WordWidgetRenderer.Tier.FOUR_BY_ONE, display, w))
    assertFalse(WordWidgetRenderer.showDefinition(WordWidgetRenderer.Tier.TWO_BY_ONE, display, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.MEDIUM, display, w))
    assertTrue(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE, display, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE_TALL, display, w))
    assertTrue(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.FULL, display, w))
    assertFalse(WordWidgetRenderer.showExtraDefinitions(WordWidgetRenderer.Tier.MEDIUM, display, w))
    assertTrue(WordWidgetRenderer.showExtraDefinitions(WordWidgetRenderer.Tier.LARGE, display, w))
    assertTrue(
      WordWidgetRenderer.showExtraDefinitions(WordWidgetRenderer.Tier.LARGE_TALL, display, w),
    )
    assertFalse(
      WordWidgetRenderer.showExtraDefinitions(
        WordWidgetRenderer.Tier.LARGE,
        display,
        word(extraDefinitions = emptyList()),
      ),
    )
  }

  @Test
  fun `the topic footer is exclusive to the full card`() {
    assertFalse(WordWidgetRenderer.showFooter(WordWidgetRenderer.Tier.LARGE))
    assertFalse(WordWidgetRenderer.showFooter(WordWidgetRenderer.Tier.LARGE_TALL))
    assertTrue(WordWidgetRenderer.showFooter(WordWidgetRenderer.Tier.FULL))
  }

  @Test
  fun `a content switch hides its field`() {
    val w = word()
    val off = WidgetDisplay(showDefinition = false, showExample = false, showPartOfSpeech = false)

    assertFalse(WordWidgetRenderer.showPartOfSpeech(WordWidgetRenderer.Tier.MEDIUM, off, w))
    assertFalse(WordWidgetRenderer.showDefinition(WordWidgetRenderer.Tier.MEDIUM, off, w))
    assertFalse(WordWidgetRenderer.showExtraDefinitions(WordWidgetRenderer.Tier.LARGE, off, w))
    assertFalse(WordWidgetRenderer.showExtraDefinitions(WordWidgetRenderer.Tier.LARGE_TALL, off, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE, off, w))
    assertFalse(WordWidgetRenderer.showExample(WordWidgetRenderer.Tier.LARGE_TALL, off, w))
  }

  @Test
  fun `the summary joins only the fields the tier shows`() {
    val w = word()

    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/",
      WordWidgetRenderer.wordSummary(w, true, false, false, false, false),
    )
    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/. noun. A happy accident",
      WordWidgetRenderer.wordSummary(w, true, true, true, false, false),
    )
    assertEquals(
      "serendipity. /ˌserənˈdɪpəti/. noun. A happy accident. " +
        "Good luck in making discoveries. A serendipity of timing",
      WordWidgetRenderer.wordSummary(w, true, true, true, true, true),
    )
  }

  @Test
  fun `the summary drops blank optional fields`() {
    val w =
      word(
        ipa = null,
        partOfSpeech = null,
        definition = "",
        extraDefinitions = emptyList(),
        example = null,
      )

    assertEquals("serendipity", WordWidgetRenderer.wordSummary(w, true, true, true, true, true))
  }
}
