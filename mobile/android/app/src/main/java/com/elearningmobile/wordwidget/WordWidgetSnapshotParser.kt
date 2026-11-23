package com.elearningmobile.wordwidget

import org.json.JSONObject

/** Content switches the native renderer must respect (the size tier caps these). */
data class WidgetDisplay(
  val showDefinition: Boolean = true,
  val showExample: Boolean = true,
  val showPartOfSpeech: Boolean = true,
)

/** Rotation schedule the native scheduler applies. */
data class WidgetRefresh(
  val minutes: Int = WordWidgetConstants.DEFAULT_REFRESH_MINUTES,
  val onUnlock: Boolean = true,
)

/** TTS preferences mirrored from the app so native speech matches it. */
data class WidgetSpeech(
  val rate: Float = 1.0f,
  val pitch: Float = 1.0f,
  val voiceId: String? = null,
)

/** One word as the native renderer consumes it (already sanitized by JS). */
data class WidgetWordData(
  val id: Long,
  val text: String,
  val ipa: String?,
  val partOfSpeech: String?,
  val definition: String,
  /** Further definitions (primary sense first), shown by the large tier only. */
  val extraDefinitions: List<String> = emptyList(),
  val example: String?,
  val topicId: Long,
  val topicTitle: String,
  val senseCount: Int,
)

/** The subset of the JS snapshot the native side needs, parsed defensively. */
data class WidgetSnapshotData(
  val version: Int,
  val available: Boolean,
  val unavailableReason: String?,
  val scopeLabel: String,
  val display: WidgetDisplay,
  val refresh: WidgetRefresh,
  val speech: WidgetSpeech,
  /** The exact snapshot string received from JS (stored verbatim). */
  val rawJson: String,
  /** The shuffled deck; malformed entries are dropped. */
  val words: List<WidgetWordData> = emptyList(),
)

/**
 * Defensive parser for the JS widget snapshot (TASK-WW-003).
 *
 * Native code treats the snapshot as untrusted input: a non-object payload or
 * a mismatched `version` is rejected, while a valid snapshot with missing or
 * malformed `display`, `refresh` or `speech` sections keeps working with safe
 * defaults. A corrupt snapshot therefore produces the widget's empty state
 * instead of a crash.
 */
object WordWidgetSnapshotParser {

  /** Parse a JSON object string; null when absent, malformed or an array. */
  fun parseObject(raw: String?): JSONObject? {
    if (raw == null) {
      return null
    }
    return try {
      JSONObject(raw)
    } catch (_: Throwable) {
      null
    }
  }

  /** Parse a snapshot string; null unless it is a version-1 JSON object. */
  fun parse(raw: String?): WidgetSnapshotData? {
    val json = parseObject(raw) ?: return null
    val rawJson = raw ?: return null
    val version = when (val value = json.opt("version")) {
      is Int -> value
      is Number -> value.toInt()
      else -> -1
    }
    if (version != WordWidgetConstants.SNAPSHOT_VERSION) {
      return null
    }
    val scope = json.optJSONObject("scope")
    return WidgetSnapshotData(
      version = version,
      available = json.optBoolean("available", false),
      unavailableReason = optionalString(json, "unavailableReason"),
      scopeLabel = scope?.let { optionalString(it, "label") } ?: "",
      display = parseDisplay(json.optJSONObject("display")),
      refresh = parseRefresh(json.optJSONObject("refresh")),
      speech = parseSpeech(json.optJSONObject("speech")),
      rawJson = rawJson,
      words = parseWords(json),
    )
  }

  /** A non-blank string, or null; non-string/JSON null/absent/blank all become null. */
  fun optionalString(json: JSONObject, key: String): String? {
    if (json.isNull(key)) {
      return null
    }
    val value = json.opt(key)
    if (value !is String) {
      return null
    }
    return value.trim().ifEmpty { null }
  }

  /** Missing or malformed switches default to on, as the product requires. */
  private fun parseDisplay(json: JSONObject?): WidgetDisplay {
    if (json == null) {
      return WidgetDisplay()
    }
    return WidgetDisplay(
      showDefinition = json.optBoolean("showDefinition", true),
      showExample = json.optBoolean("showExample", true),
      showPartOfSpeech = json.optBoolean("showPartOfSpeech", true),
    )
  }

  /** Missing/malformed intervals fall back to 30 minutes and unlock on. */
  private fun parseRefresh(json: JSONObject?): WidgetRefresh {
    if (json == null) {
      return WidgetRefresh()
    }
    val rawMinutes = json.opt("minutes")
    val minutes = if (rawMinutes is Number) rawMinutes.toInt() else -1
    val normalized =
      if (WordWidgetConstants.ALLOWED_REFRESH_MINUTES.contains(minutes)) {
        minutes
      } else {
        WordWidgetConstants.DEFAULT_REFRESH_MINUTES
      }
    return WidgetRefresh(
      minutes = normalized,
      onUnlock = json.optBoolean("onUnlock", true),
    )
  }

  /** Missing/malformed speech falls back to the engine default voice. */
  private fun parseSpeech(json: JSONObject?): WidgetSpeech {
    if (json == null) {
      return WidgetSpeech()
    }
    return WidgetSpeech(
      rate = positiveNumber(json.opt("rate"), 1.0f),
      pitch = positiveNumber(json.opt("pitch"), 1.0f),
      voiceId = optionalString(json, "voiceId"),
    )
  }

  /** A finite positive number, or the fallback for anything else. */
  private fun positiveNumber(value: Any?, fallback: Float): Float {
    if (value !is Number) {
      return fallback
    }
    val number = value.toDouble()
    if (!number.isFinite() || number <= 0.0) {
      return fallback
    }
    return number.toFloat()
  }

  /** A non-blank string list for `key`, dropping malformed/blank entries. */
  private fun parseStringList(json: JSONObject, key: String): List<String> {
    val array = json.optJSONArray(key) ?: return emptyList()
    val values = mutableListOf<String>()
    for (index in 0 until array.length()) {
      val value = array.opt(index)
      if (value is String) {
        val trimmed = value.trim()
        if (trimmed.isNotEmpty()) {
          values.add(trimmed)
          if (values.size >= WordWidgetConstants.EXTRA_DEFINITION_MAX) {
            break
          }
        }
      }
    }
    return values
  }

  /**
   * Parse the shuffled deck defensively: entries without a positive id or a
   * non-blank word are dropped, and every optional field falls back to null
   * or an empty string. A corrupt deck therefore renders the empty state.
   */
  private fun parseWords(json: JSONObject): List<WidgetWordData> {
    val array = json.optJSONArray("words") ?: return emptyList()
    val words = mutableListOf<WidgetWordData>()
    for (index in 0 until array.length()) {
      val entry = array.optJSONObject(index) ?: continue
      val id = when (val value = entry.opt("id")) {
        is Number -> value.toLong()
        else -> -1L
      }
      val text = optionalString(entry, "text") ?: continue
      if (id <= 0L) {
        continue
      }
      words.add(
        WidgetWordData(
          id = id,
          text = text,
          ipa = optionalString(entry, "ipa"),
          partOfSpeech = optionalString(entry, "partOfSpeech"),
          definition = optionalString(entry, "definition") ?: "",
          extraDefinitions = parseStringList(entry, "extraDefinitions"),
          example = optionalString(entry, "example"),
          topicId = (entry.opt("topicId") as? Number)?.toLong() ?: 0L,
          topicTitle = optionalString(entry, "topicTitle") ?: "",
          senseCount = (entry.opt("senseCount") as? Number)?.toInt() ?: 0,
        ),
      )
    }
    return words
  }
}
