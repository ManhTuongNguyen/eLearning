package com.elearningmobile.wordwidget

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/**
 * App-private storage for the widget snapshot and cursor state (TASK-WW-003).
 *
 * The snapshot is the **only** bridge from React Native to the native widget:
 * this store never opens SQLite and never fetches anything from the network.
 * Reads are defensive — malformed JSON is treated as absent so a corrupt
 * snapshot produces the widget's empty state instead of a crash.
 *
 * The SharedPreferences file is `word_widget` and holds only the keys listed
 * in WORD_WIDGET_V1 §2.5. Word content never appears in logs.
 */
class WordWidgetStore(private val preferences: SharedPreferences) {

  companion object {
    const val PREFERENCES_NAME = "word_widget"

    const val KEY_SNAPSHOT_JSON = "snapshot_json"
    const val KEY_SNAPSHOT_UPDATED_AT = "snapshot_updated_at"
    const val KEY_LAST_ADVANCE_AT = "last_advance_at"

  /**
   * Clock observation used to detect a deep-sleep gap. `elapsedRealtime` and
   * `uptimeMillis` are stored together; their growth difference is the suspend
   * time the widget missed while its process was dead.
   */
  const val KEY_OBSERVED_ELAPSED = "observed_elapsed"
  const val KEY_OBSERVED_UPTIME = "observed_uptime"
    const val KEY_SPEECH_JSON = "speech_json"
    const val KEY_PENDING_LAUNCH_JSON = "pending_launch_json"

    private const val CURSOR_PREFIX = "cursor_"
    private const val LAST_WORD_PREFIX = "last_word_"

    /** Open the app-private widget store. */
    fun open(context: Context): WordWidgetStore {
      val prefs =
        context.applicationContext.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
      return WordWidgetStore(prefs)
    }

    /** Stable key for one widget instance's deck position. */
    fun cursorKey(appWidgetId: Int): String = "$CURSOR_PREFIX$appWidgetId"

    /** Stable key for the word a widget currently displays. */
    fun lastWordKey(appWidgetId: Int): String = "$LAST_WORD_PREFIX$appWidgetId"
  }

  // --- Snapshot -------------------------------------------------------------

  /** The stored snapshot string, or null when absent/malformed. */
  fun snapshotJson(): String? {
    val raw = preferences.getString(KEY_SNAPSHOT_JSON, null)
    return if (WordWidgetSnapshotParser.parseObject(raw) != null) raw else null
  }

  /** Parsed snapshot, or null when absent/malformed/version-mismatched. */
  fun snapshot(): WidgetSnapshotData? = WordWidgetSnapshotParser.parse(snapshotJson())

  /** ISO instant of the last successful snapshot write. */
  fun snapshotUpdatedAt(): String? = preferences.getString(KEY_SNAPSHOT_UPDATED_AT, null)

  /** Store the snapshot verbatim and record when it arrived. */
  fun writeSnapshot(snapshotJson: String, updatedAt: String) {
    preferences
      .edit()
      .putString(KEY_SNAPSHOT_JSON, snapshotJson)
      .putString(KEY_SNAPSHOT_UPDATED_AT, updatedAt)
      .apply()
  }

  /**
   * Remove the snapshot, its timestamp and every widget cursor/displayed-word
   * key. Speech preferences are deliberately kept so TTS keeps the learner's
   * voice.
   */
  fun clearSnapshot() {
    val editor =
      preferences
        .edit()
        .remove(KEY_SNAPSHOT_JSON)
        .remove(KEY_SNAPSHOT_UPDATED_AT)
        .remove(KEY_LAST_ADVANCE_AT)
        .remove(KEY_OBSERVED_ELAPSED)
        .remove(KEY_OBSERVED_UPTIME)
    for (key in preferences.all.keys) {
      if (key.startsWith(CURSOR_PREFIX) || key.startsWith(LAST_WORD_PREFIX)) {
        editor.remove(key)
      }
    }
    editor.apply()
  }

  // --- Cursors --------------------------------------------------------------

  /** Current deck position for one widget; missing/invalid values become 0. */
  fun cursor(appWidgetId: Int): Int =
    try {
      preferences.getInt(cursorKey(appWidgetId), 0).coerceAtLeast(0)
    } catch (_: ClassCastException) {
      0
    }

  /** Persist a widget's deck position; negative values clamp to 0. */
  fun setCursor(appWidgetId: Int, position: Int) {
    preferences.edit().putInt(cursorKey(appWidgetId), position.coerceAtLeast(0)).apply()
  }

  /** Forget one widget's cursor (called when the widget is deleted). */
  fun removeCursor(appWidgetId: Int) {
    preferences.edit().remove(cursorKey(appWidgetId)).apply()
  }

  /**
   * The word id a widget currently displays, or null when it has never
   * rendered one. Used to keep the displayed word across an app sync.
   */
  fun lastWordId(appWidgetId: Int): Long? =
    try {
      val value = preferences.getLong(lastWordKey(appWidgetId), 0L)
      if (value > 0L) value else null
    } catch (_: ClassCastException) {
      null
    }

  /** Record the word a widget currently displays. */
  fun setLastWordId(appWidgetId: Int, wordId: Long) {
    preferences.edit().putLong(lastWordKey(appWidgetId), wordId).apply()
  }

  /** Forget the displayed word for one widget. */
  fun removeLastWordId(appWidgetId: Int) {
    preferences.edit().remove(lastWordKey(appWidgetId)).apply()
  }

  // --- Rotation dedupe ------------------------------------------------------

  /** Last time a rotation advanced a word (epoch millis); 0 when never. */
  fun lastAdvanceAt(): Long =
    try {
      preferences.getLong(KEY_LAST_ADVANCE_AT, 0L)
    } catch (_: ClassCastException) {
      0L
    }

  /** Record the last rotation advance for unlock dedupe. */
  fun setLastAdvanceAt(at: Long) {
    preferences.edit().putLong(KEY_LAST_ADVANCE_AT, at).apply()
  }

  /**
   * Last clock observation (elapsedRealtime/uptimeMillis); both 0 when the
   * widget has never run. Used to detect sleep the widget was not alive for.
   */
  fun observedClocks(): Pair<Long, Long> =
    try {
      preferences.getLong(KEY_OBSERVED_ELAPSED, 0L) to
        preferences.getLong(KEY_OBSERVED_UPTIME, 0L)
    } catch (_: ClassCastException) {
      0L to 0L
    }

  /** Record the current clock observation after a tick/advance. */
  fun setObservedClocks(elapsedRealtime: Long, uptimeMillis: Long) {
    preferences
      .edit()
      .putLong(KEY_OBSERVED_ELAPSED, elapsedRealtime)
      .putLong(KEY_OBSERVED_UPTIME, uptimeMillis)
      .apply()
  }

  // --- Speech preferences ---------------------------------------------------

  /** The mirrored TTS preferences, or null when absent/malformed. */
  fun speechJson(): String? {
    val raw = preferences.getString(KEY_SPEECH_JSON, null)
    return if (WordWidgetSnapshotParser.parseObject(raw) != null) raw else null
  }

  /** Store TTS preferences exactly as the app serialized them. */
  fun writeSpeechJson(speechJson: String) {
    preferences.edit().putString(KEY_SPEECH_JSON, speechJson).apply()
  }

  /** Store the snapshot's mirrored speech section for the TTS service. */
  fun writeSpeech(speech: WidgetSpeech) {
    val json =
      JSONObject()
        .put("rate", speech.rate.toDouble())
        .put("pitch", speech.pitch.toDouble())
    if (speech.voiceId != null) {
      json.put("voiceId", speech.voiceId)
    } else {
      json.put("voiceId", JSONObject.NULL)
    }
    writeSpeechJson(json.toString())
  }

  // --- One-shot launch request ---------------------------------------------

  /** The pending MainActivity navigation request, or null when absent/malformed. */
  fun pendingLaunchJson(): String? {
    val raw = preferences.getString(KEY_PENDING_LAUNCH_JSON, null)
    return if (WordWidgetSnapshotParser.parseObject(raw) != null) raw else null
  }

  /** Record a one-shot launch request (word id or settings). */
  fun writePendingLaunchJson(requestJson: String) {
    preferences.edit().putString(KEY_PENDING_LAUNCH_JSON, requestJson).apply()
  }

  /** Return the pending launch request once and clear it. */
  fun consumePendingLaunchJson(): String? {
    val raw = pendingLaunchJson() ?: return null
    preferences.edit().remove(KEY_PENDING_LAUNCH_JSON).apply()
    return raw
  }
}
