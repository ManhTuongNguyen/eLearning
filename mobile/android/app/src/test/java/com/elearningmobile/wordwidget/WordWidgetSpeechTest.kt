package com.elearningmobile.wordwidget

import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Widget speech-preference tests (TASK-WW-006): malformed stores fall back to
 * normal rate/pitch, out-of-range values are clamped, and only an existing
 * English voice may override the default English voice.
 */
class WordWidgetSpeechTest {

  @Test
  fun `parses rate, pitch and voice`() {
    val parsed = WordWidgetSpeech.parse("""{"rate":1.25,"pitch":0.9,"voiceId":"en-us-x-iol-local"}""")

    assertEquals(1.25f, parsed.rate)
    assertEquals(0.9f, parsed.pitch)
    assertEquals("en-us-x-iol-local", parsed.voiceId)
  }

  @Test
  fun `missing or malformed input falls back to defaults`() {
    assertEquals(WordWidgetSpeech.Preferences(), WordWidgetSpeech.parse(null))
    assertEquals(WordWidgetSpeech.Preferences(), WordWidgetSpeech.parse("{not json"))
    assertEquals(
      WordWidgetSpeech.Preferences(),
      WordWidgetSpeech.parse("""{"rate":"fast","pitch":-1,"voiceId":42}"""),
    )
    assertEquals(
      WordWidgetSpeech.Preferences(),
      WordWidgetSpeech.parse("""{"rate":0,"pitch":null,"voiceId":"   "}"""),
    )
  }

  @Test
  fun `rate and pitch are clamped to the app bounds`() {
    val fast = WordWidgetSpeech.parse("""{"rate":9,"pitch":0.1}""")
    assertEquals(WordWidgetSpeech.MAX_RATE, fast.rate)
    assertEquals(WordWidgetSpeech.MIN_PITCH, fast.pitch)

    val slow = WordWidgetSpeech.parse("""{"rate":0.1,"pitch":9}""")
    assertEquals(WordWidgetSpeech.MIN_RATE, slow.rate)
    assertEquals(WordWidgetSpeech.MAX_PITCH, slow.pitch)
  }

  @Test
  fun `english detection accepts every english variant`() {
    assertTrue(WordWidgetSpeech.isEnglish(Locale.US))
    assertTrue(WordWidgetSpeech.isEnglish(Locale.UK))
    assertTrue(WordWidgetSpeech.isEnglish(Locale.forLanguageTag("en-AU")))
    assertTrue(WordWidgetSpeech.isEnglish(Locale.forLanguageTag("en")))
    assertFalse(WordWidgetSpeech.isEnglish(Locale.FRANCE))
    assertFalse(WordWidgetSpeech.isEnglish(null))
  }

  @Test
  fun `saved voice is used only when it exists and is english`() {
    val available =
      mapOf(
        "en-us-x-iol-local" to Locale.US,
        "en-gb-x-gba-local" to Locale.UK,
        "fr-fr-x-frd-local" to Locale.FRANCE,
      )

    assertEquals(
      "en-us-x-iol-local",
      WordWidgetSpeech.selectVoiceId("en-us-x-iol-local", available),
    )
    assertEquals(
      "en-gb-x-gba-local",
      WordWidgetSpeech.selectVoiceId("en-gb-x-gba-local", available),
    )
    assertNull(WordWidgetSpeech.selectVoiceId("fr-fr-x-frd-local", available))
    assertNull(WordWidgetSpeech.selectVoiceId("deleted-voice", available))
    assertNull(WordWidgetSpeech.selectVoiceId(null, available))
    assertNull(WordWidgetSpeech.selectVoiceId("  ", available))
  }
}
