package com.elearningmobile.wordwidget

import org.json.JSONObject
import java.util.Locale

/**
 * Defensive speech-preference parsing and English-only voice selection for the
 * widget TTS service (TASK-WW-006).
 *
 * The app writes `speech_json` as `{ rate, pitch, voiceId }`. Anything missing
 * or malformed falls back to normal rate/pitch and the engine's default
 * English voice, so a corrupt store can never make the widget crash or speak
 * with a surprising voice.
 */
object WordWidgetSpeech {

  /** Matches the app's TTS bounds; native clamps again for defense in depth. */
  const val MIN_RATE = 0.5f
  const val MAX_RATE = 2.0f
  const val MIN_PITCH = 0.5f
  const val MAX_PITCH = 2.0f

  /** The subset of the app's TTS preferences the widget needs. */
  data class Preferences(
    val rate: Float = 1.0f,
    val pitch: Float = 1.0f,
    val voiceId: String? = null,
  )

  /** Parse `speech_json`; absent/corrupt input yields safe defaults. */
  fun parse(raw: String?): Preferences {
    if (raw == null) {
      return Preferences()
    }
    val json =
      try {
        JSONObject(raw)
      } catch (_: Throwable) {
        return Preferences()
      }
    return Preferences(
      rate = clamp(json.opt("rate"), MIN_RATE, MAX_RATE, 1.0f),
      pitch = clamp(json.opt("pitch"), MIN_PITCH, MAX_PITCH, 1.0f),
      voiceId = optionalString(json, "voiceId"),
    )
  }

  /** True for any English locale (`en`, `en_US`, `en-GB`, …). */
  fun isEnglish(locale: Locale?): Boolean =
    locale != null && locale.language.equals("en", ignoreCase = true)

  /**
   * Use the saved voice only when it still exists and is English; otherwise
   * return null so the caller keeps the default English voice.
   */
  fun selectVoiceId(savedId: String?, available: Map<String, Locale>): String? {
    if (savedId.isNullOrBlank()) {
      return null
    }
    val locale = available[savedId] ?: return null
    return if (isEnglish(locale)) savedId else null
  }

  /** Finite positive number clamped to [min, max], or the fallback. */
  private fun clamp(value: Any?, min: Float, max: Float, fallback: Float): Float {
    if (value !is Number) {
      return fallback
    }
    val number = value.toDouble()
    if (!number.isFinite() || number <= 0.0) {
      return fallback
    }
    return number.toFloat().coerceIn(min, max)
  }

  private fun optionalString(json: JSONObject, key: String): String? {
    if (json.isNull(key)) {
      return null
    }
    val value = json.opt(key)
    if (value !is String) {
      return null
    }
    return value.trim().ifEmpty { null }
  }
}
