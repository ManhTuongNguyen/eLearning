package com.elearningmobile.wordwidget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * SharedPreferences store tests (TASK-WW-003): snapshot/cursor/speech/launch
 * round-trips, malformed JSON treated as absent, and clearing that keeps the
 * learner's speech preferences.
 */
class WordWidgetStoreTest {

  private fun store(): Pair<WordWidgetStore, FakeSharedPreferences> {
    val prefs = FakeSharedPreferences()
    return WordWidgetStore(prefs) to prefs
  }

  @Test
  fun `stores the snapshot verbatim and records the update time`() {
    val (store, _) = store()
    val json = """{"version":1,"available":true,"scope":{"label":"Collected words"}}"""

    store.writeSnapshot(json, "2026-11-22T10:00:00.000Z")

    assertEquals(json, store.snapshotJson())
    assertEquals("2026-11-22T10:00:00.000Z", store.snapshotUpdatedAt())
    assertTrue(store.snapshot()?.available == true)
  }

  @Test
  fun `treats malformed snapshot JSON as absent`() {
    val (store, prefs) = store()
    prefs.edit().putString(WordWidgetStore.KEY_SNAPSHOT_JSON, "{not json").apply()

    assertNull(store.snapshotJson())
    assertNull(store.snapshot())
  }

  @Test
  fun `rejects a version-mismatched snapshot when parsing`() {
    val (store, _) = store()
    store.writeSnapshot("""{"version":9,"available":true}""", "now")

    assertEquals("""{"version":9,"available":true}""", store.snapshotJson())
    assertNull(store.snapshot())
  }

  @Test
  fun `cursor defaults to zero, round-trips and clamps negatives`() {
    val (store, _) = store()

    assertEquals(0, store.cursor(7))
    store.setCursor(7, 3)
    assertEquals(3, store.cursor(7))
    store.setCursor(7, -4)
    assertEquals(0, store.cursor(7))
    store.setCursor(8, 1)
    store.removeCursor(7)
    assertEquals(0, store.cursor(7))
    assertEquals(1, store.cursor(8))
  }

  @Test
  fun `clearSnapshot removes the snapshot, timestamp and every cursor but keeps speech`() {
    val (store, prefs) = store()
    store.writeSnapshot("""{"version":1,"available":true}""", "now")
    store.setCursor(1, 2)
    store.setCursor(2, 5)
    store.writeSpeech(WidgetSpeech(1.1f, 0.8f, "voice"))

    store.clearSnapshot()

    assertNull(store.snapshotJson())
    assertNull(store.snapshotUpdatedAt())
    assertEquals(0, store.cursor(1))
    assertEquals(0, store.cursor(2))
    assertFalse(prefs.contains(WordWidgetStore.cursorKey(1)))
    assertFalse(prefs.contains(WordWidgetStore.cursorKey(2)))
    assertTrue(store.speechJson()!!.contains("voice"))
  }

  @Test
  fun `round-trips last advance time`() {
    val (store, _) = store()

    assertEquals(0L, store.lastAdvanceAt())
    store.setLastAdvanceAt(1_700_000_000_000L)
    assertEquals(1_700_000_000_000L, store.lastAdvanceAt())
  }

  @Test
  fun `round-trips the clock observation used for wake catch-up`() {
    val (store, _) = store()

    assertEquals(0L to 0L, store.observedClocks())
    store.setObservedClocks(123_456L, 78_900L)
    assertEquals(123_456L to 78_900L, store.observedClocks())
  }

  @Test
  fun `clearSnapshot resets the advance dedupe and the clock observation`() {
    val (store, prefs) = store()
    store.writeSnapshot("""{"version":1,"available":true}""", "now")
    store.setLastAdvanceAt(1_700_000_000_000L)
    store.setObservedClocks(5_000L, 4_000L)

    store.clearSnapshot()

    assertEquals(0L, store.lastAdvanceAt())
    assertEquals(0L to 0L, store.observedClocks())
    assertFalse(prefs.contains(WordWidgetStore.KEY_OBSERVED_ELAPSED))
    assertFalse(prefs.contains(WordWidgetStore.KEY_OBSERVED_UPTIME))
  }

  @Test
  fun `round-trips speech preferences including a null voice`() {
    val (store, _) = store()

    store.writeSpeech(WidgetSpeech(1.3f, 1.1f, "en-us-x-iol-local"))
    val parsed = WordWidgetSnapshotParser.parseObject(store.speechJson()!!)!!
    assertEquals(1.3, parsed.getDouble("rate"), 0.0001)
    assertEquals(1.1, parsed.getDouble("pitch"), 0.0001)
    assertEquals("en-us-x-iol-local", parsed.getString("voiceId"))

    store.writeSpeech(WidgetSpeech())
    val defaults = WordWidgetSnapshotParser.parseObject(store.speechJson()!!)!!
    assertTrue(defaults.isNull("voiceId"))
  }

  @Test
  fun `treats malformed speech JSON as absent`() {
    val (store, prefs) = store()
    prefs.edit().putString(WordWidgetStore.KEY_SPEECH_JSON, "[]").apply()

    assertNull(store.speechJson())
  }

  @Test
  fun `consumes a pending launch request exactly once`() {
    val (store, _) = store()
    store.writePendingLaunchJson("""{"kind":"word","wordId":12}""")

    assertEquals("""{"kind":"word","wordId":12}""", store.consumePendingLaunchJson())
    assertNull(store.consumePendingLaunchJson())
  }

  @Test
  fun `treats a malformed pending launch request as absent`() {
    val (store, prefs) = store()
    prefs.edit().putString(WordWidgetStore.KEY_PENDING_LAUNCH_JSON, "{oops").apply()

    assertNull(store.pendingLaunchJson())
    assertNull(store.consumePendingLaunchJson())
  }
}
