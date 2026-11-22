package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Cursor/selection tests (TASK-WW-004): each widget keeps its own position,
 * the displayed word survives a sync when it still exists, and advancing wraps
 * without ever repeating the current word while the deck has more than one.
 */
class WordWidgetSelectionTest {

  private fun word(id: Long, text: String = "word-$id") =
    WidgetWordData(
      id = id,
      text = text,
      ipa = null,
      partOfSpeech = null,
      definition = "",
      example = null,
      topicId = 1,
      topicTitle = "",
      senseCount = 1,
    )

  private val deck = listOf(word(10), word(20), word(30))

  @Test
  fun `empty deck has no index`() {
    assertEquals(-1, WordWidgetSelection.resolveIndex(emptyList(), 0, null))
    assertEquals(-1, WordWidgetSelection.nextIndex(emptyList(), 0))
  }

  @Test
  fun `displayed word is preserved across a sync`() {
    assertEquals(2, WordWidgetSelection.resolveIndex(deck, 0, 30))
    assertEquals(1, WordWidgetSelection.resolveIndex(deck, 2, 20))
  }

  @Test
  fun `missing displayed word falls back to the wrapped cursor`() {
    assertEquals(0, WordWidgetSelection.resolveIndex(deck, 0, 99))
    assertEquals(1, WordWidgetSelection.resolveIndex(deck, 4, null))
    assertEquals(2, WordWidgetSelection.resolveIndex(deck, 5, null))
  }

  @Test
  fun `negative cursors wrap into range`() {
    assertEquals(2, WordWidgetSelection.resolveIndex(deck, -1, null))
    assertEquals(1, WordWidgetSelection.resolveIndex(deck, -2, null))
  }

  @Test
  fun `advance moves to the next word and wraps`() {
    assertEquals(1, WordWidgetSelection.nextIndex(deck, 0))
    assertEquals(2, WordWidgetSelection.nextIndex(deck, 1))
    assertEquals(0, WordWidgetSelection.nextIndex(deck, 2))
  }

  @Test
  fun `advance from an unknown position starts at the first word`() {
    assertEquals(0, WordWidgetSelection.nextIndex(deck, -1))
  }
}
