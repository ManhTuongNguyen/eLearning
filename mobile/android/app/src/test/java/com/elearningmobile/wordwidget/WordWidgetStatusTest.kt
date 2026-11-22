package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Unavailable-state mapping tests (TASK-WW-011): every snapshot reason resolves
 * to exactly one card and one next action, and an absent/unknown reason falls
 * back to the actionable empty state.
 */
class WordWidgetStatusTest {

  @Test
  fun `server mode maps to the server card with the settings action`() {
    assertEquals(WordWidgetStatus.State.SERVER_MODE, WordWidgetStatus.stateFor("server-mode"))
    assertEquals(
      WordWidgetStatus.Action.OPEN_SETTINGS,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.SERVER_MODE),
    )
  }

  @Test
  fun `not-configured maps to its own card but opens the word bank`() {
    assertEquals(WordWidgetStatus.State.NOT_CONFIGURED, WordWidgetStatus.stateFor("not-configured"))
    assertEquals(
      WordWidgetStatus.Action.OPEN_WORD_BANK,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.NOT_CONFIGURED),
    )
  }

  @Test
  fun `no-words and cleared share the empty card`() {
    for (reason in listOf("no-words", "cleared")) {
      assertEquals(WordWidgetStatus.State.EMPTY, WordWidgetStatus.stateFor(reason))
    }
    assertEquals(
      WordWidgetStatus.Action.OPEN_WORD_BANK,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.EMPTY),
    )
  }

  @Test
  fun `an absent or unknown reason falls back to the empty card`() {
    assertEquals(WordWidgetStatus.State.EMPTY, WordWidgetStatus.stateFor(null))
    assertEquals(WordWidgetStatus.State.EMPTY, WordWidgetStatus.stateFor("something-new"))
  }

  @Test
  fun `every state has exactly one action`() {
    assertEquals(
      WordWidgetStatus.Action.OPEN_SETTINGS,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.SERVER_MODE),
    )
    assertEquals(
      WordWidgetStatus.Action.OPEN_WORD_BANK,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.EMPTY),
    )
    assertEquals(
      WordWidgetStatus.Action.OPEN_WORD_BANK,
      WordWidgetStatus.actionFor(WordWidgetStatus.State.NOT_CONFIGURED),
    )
  }
}
