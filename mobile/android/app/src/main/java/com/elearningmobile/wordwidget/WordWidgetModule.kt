package com.elearningmobile.wordwidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * React Native bridge for the home-screen word widget (TASK-WW-003).
 *
 * JS builds and pushes the snapshot; this module validates it, stores it in
 * app-private SharedPreferences, mirrors speech preferences for the TTS
 * service and asks the placed widgets to re-render. It never opens SQLite and
 * never throws into JS: every failure resolves to a structured result or a
 * safe no-op.
 */
class WordWidgetModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val NAME = "WordWidget"

    private const val REASON_TOO_LARGE = "too-large"
    private const val REASON_INVALID = "invalid"
  }

  private val store: WordWidgetStore by lazy { WordWidgetStore.open(reactApplicationContext) }

  override fun getName(): String = NAME

  /**
   * Validate, store and apply a snapshot. Resolves
   * `{ ok, bytes, reason? }`; a too-large or invalid payload never overwrites
   * the previous snapshot.
   */
  @ReactMethod
  fun syncSnapshot(snapshotJson: String, promise: Promise) {
    try {
      val bytes = snapshotJson.toByteArray(Charsets.UTF_8).size
      if (bytes > WordWidgetConstants.MAX_SNAPSHOT_BYTES) {
        promise.resolve(syncResult(false, bytes, REASON_TOO_LARGE))
        return
      }
      val snapshot = WordWidgetSnapshotParser.parse(snapshotJson)
      if (snapshot == null) {
        promise.resolve(syncResult(false, bytes, REASON_INVALID))
        return
      }
      store.writeSnapshot(snapshotJson, nowIso())
      store.writeSpeech(snapshot.speech)
      WordWidgetScheduler.refreshNow(reactApplicationContext)
      // Arms the rotation alarm and the unlock catch-up ping, or cancels both
      // when the snapshot is unavailable.
      WordWidgetScheduler.rescheduleFromSnapshot(reactApplicationContext)
      promise.resolve(syncResult(true, bytes))
    } catch (_: Throwable) {
      promise.resolve(syncResult(false, byteLength(snapshotJson), REASON_INVALID))
    }
  }

  /** Remove the snapshot and every cursor, then show the empty state. */
  @ReactMethod
  fun clearSnapshot(promise: Promise) {
    try {
      store.clearSnapshot()
      WordWidgetScheduler.cancel(reactApplicationContext)
      WordWidgetScheduler.refreshNow(reactApplicationContext)
    } catch (_: Throwable) {
      // A storage failure must not reject into React.
    }
    promise.resolve(null)
  }

  /** Re-render every placed widget from the stored snapshot. */
  @ReactMethod
  fun refresh(promise: Promise) {
    try {
      WordWidgetScheduler.refreshNow(reactApplicationContext)
    } catch (_: Throwable) {
      // Best effort.
    }
    promise.resolve(null)
  }

  /** Mirror the app's TTS preferences for the native speech service. */
  @ReactMethod
  fun syncSpeechPreferences(speechJson: String, promise: Promise) {
    try {
      if (WordWidgetSnapshotParser.parseObject(speechJson) != null) {
        store.writeSpeechJson(speechJson)
      }
    } catch (_: Throwable) {
      // Keep the previous preferences on malformed input.
    }
    promise.resolve(null)
  }

  /** Pin the widget to the home screen on Android 8+; false when unsupported. */
  @ReactMethod
  fun requestPinWidget(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(false)
      return
    }
    try {
      val manager = AppWidgetManager.getInstance(reactApplicationContext)
      val provider =
        ComponentName(reactApplicationContext.packageName, WordWidgetScheduler.PROVIDER_CLASS)
      promise.resolve(manager.requestPinAppWidget(provider, null, null))
    } catch (_: Throwable) {
      // No provider yet, or the launcher does not support pinning.
      promise.resolve(false)
    }
  }

  /**
   * Open the system Accessibility settings so the opt-in unlock helper
   * (`WordWidgetUnlockService`) can be switched on without hunting through
   * Settings. Resolves false when the device has no such screen.
   */
  @ReactMethod
  fun openAccessibilitySettings(promise: Promise) {
    try {
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactApplicationContext.startActivity(intent)
      promise.resolve(true)
    } catch (_: Throwable) {
      promise.resolve(false)
    }
  }

  /** Return and clear the one-shot navigation request left by MainActivity. */
  @ReactMethod
  fun consumeLaunchRequest(promise: Promise) {
    try {
      val raw = store.consumePendingLaunchJson()
      if (raw == null) {
        promise.resolve(null)
        return
      }
      promise.resolve(toWritableMap(JSONObject(raw)))
    } catch (_: Throwable) {
      promise.resolve(null)
    }
  }

  private fun syncResult(ok: Boolean, bytes: Int, reason: String? = null): WritableMap {
    val map = Arguments.createMap()
    map.putBoolean("ok", ok)
    map.putInt("bytes", bytes)
    if (reason != null) {
      map.putString("reason", reason)
    }
    return map
  }

  private fun byteLength(value: String): Int =
    try {
      value.toByteArray(Charsets.UTF_8).size
    } catch (_: Throwable) {
      0
    }

  /** Current UTC time in the ISO-8601 format stored alongside the snapshot. */
  private fun nowIso(): String {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    return format.format(Date())
  }

  /** Convert the small launch-request object into a React Native map. */
  private fun toWritableMap(json: JSONObject): WritableMap {
    val map = Arguments.createMap()
    val keys = json.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      when (val value = json.opt(key)) {
        null, JSONObject.NULL -> map.putNull(key)
        is String -> map.putString(key, value)
        is Boolean -> map.putBoolean(key, value)
        is Int -> map.putInt(key, value)
        is Long -> map.putDouble(key, value.toDouble())
        is Double -> map.putDouble(key, value)
        is Float -> map.putDouble(key, value.toDouble())
        is JSONObject -> map.putMap(key, toWritableMap(value))
        is JSONArray -> map.putString(key, value.toString())
      }
    }
    return map
  }
}
