package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Defensive snapshot-parsing tests (TASK-WW-003): a valid snapshot is accepted,
 * while malformed sections fall back to safe defaults and a corrupt or
 * version-mismatched payload is rejected without throwing.
 */
class WordWidgetSnapshotParserTest {

  @Test
  fun `parses a complete snapshot`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """
        {
          "version": 1,
          "available": true,
          "unavailableReason": null,
          "scope": { "kind": "collected", "topicId": 1, "label": "Collected words" },
          "display": {
            "showDefinition": false,
            "showExample": false,
            "showPartOfSpeech": true
          },
          "refresh": { "minutes": 15, "onUnlock": false },
          "speech": { "rate": 1.25, "pitch": 0.9, "voiceId": "en-us-voice" }
        }
        """.trimIndent()
      )

    requireNotNull(parsed)
    assertEquals(1, parsed.version)
    assertTrue(parsed.available)
    assertNull(parsed.unavailableReason)
    assertEquals("Collected words", parsed.scopeLabel)
    assertEquals(WidgetDisplay(false, false, true), parsed.display)
    assertEquals(WidgetRefresh(15, false), parsed.refresh)
    assertEquals(WidgetSpeech(1.25f, 0.9f, "en-us-voice"), parsed.speech)
  }

  @Test
  fun `missing sections fall back to safe defaults`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """{"version":1,"available":false,"unavailableReason":"no-words"}"""
      )

    requireNotNull(parsed)
    assertFalse(parsed.available)
    assertEquals("no-words", parsed.unavailableReason)
    assertEquals(WidgetDisplay(), parsed.display)
    assertEquals(WidgetRefresh(), parsed.refresh)
    assertEquals(WidgetSpeech(), parsed.speech)
    assertEquals("", parsed.scopeLabel)
  }

  @Test
  fun `malformed sections fall back to safe defaults without rejecting the snapshot`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """
        {
          "version": 1,
          "available": true,
          "display": "not-an-object",
          "refresh": { "minutes": "soon", "onUnlock": "yes" },
          "speech": { "rate": "fast", "pitch": -2, "voiceId": 42 }
        }
        """.trimIndent()
      )

    requireNotNull(parsed)
    assertEquals(WidgetDisplay(), parsed.display)
    assertEquals(WidgetRefresh(), parsed.refresh)
    assertEquals(WidgetSpeech(), parsed.speech)
  }

  @Test
  fun `unsupported refresh intervals normalize to the default`() {
    assertEquals(
      30,
      WordWidgetSnapshotParser.parse("""{"version":1,"refresh":{"minutes":17}}""")!!.refresh.minutes,
    )
    assertEquals(
      30,
      WordWidgetSnapshotParser.parse("""{"version":1,"refresh":{"minutes":-15}}""")!!.refresh.minutes,
    )
    assertEquals(
      0,
      WordWidgetSnapshotParser.parse("""{"version":1,"refresh":{"minutes":0}}""")!!.refresh.minutes,
    )
    assertEquals(
      180,
      WordWidgetSnapshotParser.parse("""{"version":1,"refresh":{"minutes":180}}""")!!.refresh.minutes,
    )
  }

  @Test
  fun `non-boolean switches fall back to on`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """{"version":1,"display":{"showDefinition":0,"showExample":null,"showPartOfSpeech":"no"}}"""
      )!!

    assertEquals(WidgetDisplay(true, true, true), parsed.display)
    assertTrue(parsed.refresh.onUnlock)
  }

  @Test
  fun `rejects malformed JSON, arrays and version mismatches`() {
    assertNull(WordWidgetSnapshotParser.parse(null))
    assertNull(WordWidgetSnapshotParser.parse(""))
    assertNull(WordWidgetSnapshotParser.parse("{not json"))
    assertNull(WordWidgetSnapshotParser.parse("[1,2,3]"))
    assertNull(WordWidgetSnapshotParser.parse("""{"version":2,"available":true}"""))
    assertNull(WordWidgetSnapshotParser.parse("""{"available":true}"""))
  }

  @Test
  fun `optional strings treat JSON null and blank values as absent`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """{"version":1,"unavailableReason":"   ","speech":{"voiceId":null}}"""
      )!!

    assertNull(parsed.unavailableReason)
    assertNull(parsed.speech.voiceId)
  }

  @Test
  fun `parses the shuffled deck with every rendered field`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """
        {
          "version": 1,
          "available": true,
          "words": [
            {
              "id": 7,
              "text": "serendipity",
              "ipa": "/ˌserənˈdɪpəti/",
              "partOfSpeech": "noun",
              "definition": "A happy accident.",
              "extraDefinitions": ["Good luck in making discoveries.", "An aptitude for discovery."],
              "example": "Finding it was pure serendipity.",
              "topicId": 3,
              "topicTitle": "Advanced",
              "senseCount": 2
            }
          ]
        }
        """.trimIndent()
      )!!

    assertEquals(
      listOf(
        WidgetWordData(
          id = 7,
          text = "serendipity",
          ipa = "/ˌserənˈdɪpəti/",
          partOfSpeech = "noun",
          definition = "A happy accident.",
          extraDefinitions = listOf("Good luck in making discoveries.", "An aptitude for discovery."),
          example = "Finding it was pure serendipity.",
          topicId = 3,
          topicTitle = "Advanced",
          senseCount = 2,
        )
      ),
      parsed.words,
    )
  }

  @Test
  fun `drops malformed deck entries instead of failing the snapshot`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """
        {
          "version": 1,
          "available": true,
          "words": [
            "not-an-object",
            { "id": 0, "text": "zero" },
            { "id": 2 },
            { "id": 3, "text": "   " },
            { "id": 4, "text": "kept" },
            { "id": "5", "text": "string-id" }
          ]
        }
        """.trimIndent()
      )!!

    assertEquals(listOf(4L), parsed.words.map { it.id })
    assertEquals("kept", parsed.words.single().text)
    assertNull(parsed.words.single().ipa)
    assertEquals("", parsed.words.single().definition)
    assertEquals(emptyList<String>(), parsed.words.single().extraDefinitions)
    assertEquals(0, parsed.words.single().senseCount)
  }

  @Test
  fun `drops non-string and blank extra definitions`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """
        {
          "version": 1,
          "available": true,
          "words": [
            {
              "id": 9,
              "text": "word",
              "definition": "primary",
              "extraDefinitions": ["", "  ", 5, null, "kept", "also kept", "capped"]
            }
          ]
        }
        """.trimIndent()
      )!!

    assertEquals(listOf("kept", "also kept"), parsed.words.single().extraDefinitions)
  }

  @Test
  fun `non-array words section yields an empty deck`() {
    val parsed =
      WordWidgetSnapshotParser.parse(
        """{"version":1,"available":true,"words":"not-an-array"}"""
      )!!

    assertTrue(parsed.words.isEmpty())
  }
}
