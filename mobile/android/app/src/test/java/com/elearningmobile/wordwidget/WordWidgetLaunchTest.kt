package com.elearningmobile.wordwidget

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Launch-request wire-format tests (TASK-WW-009). The activity stores one of
 * these JSON strings and the JS bridge parses it; encoding and decoding are
 * pure so both sides of the contract are covered on the JVM.
 */
class WordWidgetLaunchTest {

  @Test
  fun `round-trips a word request with its exact id`() {
    val raw = WordWidgetLaunch.encodeWordRequest(42L)

    assertEquals("word", JSONObject(raw).getString("kind"))
    assertEquals(42L, JSONObject(raw).getLong("wordId"))
    assertEquals(
      WordWidgetLaunch.Request(WordWidgetLaunch.Kind.WORD, 42L),
      WordWidgetLaunch.decode(raw),
    )
  }

  @Test
  fun `round-trips the settings request`() {
    val request = WordWidgetLaunch.decode(WordWidgetLaunch.encodeSettingsRequest())

    assertEquals(WordWidgetLaunch.Kind.SETTINGS, request?.kind)
    assertNull(request?.wordId)
    assertNull(request?.focus)
  }

  @Test
  fun `round-trips a scope-focused settings request`() {
    val raw = WordWidgetLaunch.encodeScopeSettingsRequest()
    val request = WordWidgetLaunch.decode(raw)

    assertEquals("scope", JSONObject(raw).getString("focus"))
    assertEquals(WordWidgetLaunch.Kind.SETTINGS, request?.kind)
    assertEquals(WordWidgetLaunch.FOCUS_SCOPE, request?.focus)
  }

  @Test
  fun `ignores an unknown settings focus value`() {
    val request = WordWidgetLaunch.decode("""{"kind":"settings","focus":"elsewhere"}""")

    assertEquals(WordWidgetLaunch.Kind.SETTINGS, request?.kind)
    assertNull(request?.focus)
  }

  @Test
  fun `round-trips the word-bank request`() {
    val request = WordWidgetLaunch.decode(WordWidgetLaunch.encodeWordBankRequest())

    assertEquals(WordWidgetLaunch.Kind.WORD_BANK, request?.kind)
  }

  @Test
  fun `rejects malformed, unknown and id-less requests`() {
    assertNull(WordWidgetLaunch.decode(null))
    assertNull(WordWidgetLaunch.decode(""))
    assertNull(WordWidgetLaunch.decode("{not json"))
    assertNull(WordWidgetLaunch.decode("""{"kind":"elsewhere"}"""))
    assertNull(WordWidgetLaunch.decode("""{"kind":"word"}"""))
    assertNull(WordWidgetLaunch.decode("""{"kind":"word","wordId":0}"""))
    assertNull(WordWidgetLaunch.decode("""{"kind":"word","wordId":-3}"""))
  }

  @Test
  fun `a word request never serializes a missing id`() {
    val raw = WordWidgetLaunch.encode(WordWidgetLaunch.Request(WordWidgetLaunch.Kind.WORD))

    assertEquals("word", JSONObject(raw).getString("kind"))
    assertEquals(false, JSONObject(raw).has("wordId"))
    assertNull(WordWidgetLaunch.decode(raw))
  }
}