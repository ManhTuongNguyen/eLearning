package com.elearningmobile.wordwidget

import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

/**
 * One-shot TTS service for the home-screen widget (TASK-WW-006).
 *
 * The widget must speak without opening React Native. This service owns a
 * single [TextToSpeech] instance, applies the mirrored app preferences
 * (`speech_json`), requests transient audio focus and speaks the displayed
 * word with `QUEUE_FLUSH`. A second request stops the first, an explicit stop
 * action or Change word/refresh tears playback down, and completion/error/
 * timeout releases everything. Initialization failures are silent.
 */
class WordWidgetTtsService : Service(), TextToSpeech.OnInitListener {

  companion object {
    /** One word should never hold audio focus longer than this. */
    private const val TIMEOUT_MS = 15_000L

    private const val UTTERANCE_PREFIX = "word-widget-"
    private val utteranceCounter = AtomicInteger(0)
  }

  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var ready = false
  private var destroyed = false
  private var pendingText: String? = null
  private var activeUtteranceId: String? = null
  private var timeout: Runnable? = null
  private var audioFocusRequest: Any? = null
  private var audioFocusListener: AudioManager.OnAudioFocusChangeListener? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    try {
      tts = TextToSpeech(applicationContext, this)
    } catch (_: Throwable) {
      tts = null
      stopSelf()
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (tts == null) {
      // Engine construction failed in onCreate; stay silent and release.
      stopPlayback()
      stopSelf()
      return START_NOT_STICKY
    }
    when (intent?.action) {
      WordWidgetIntents.ACTION_STOP_TTS -> {
        stopPlayback()
        stopSelf()
      }
      WordWidgetIntents.ACTION_SPEAK -> {
        val text = intent.getStringExtra(WordWidgetIntents.EXTRA_WORD_TEXT)?.trim().orEmpty()
        if (text.isEmpty()) {
          stopPlayback()
          stopSelf()
          return START_NOT_STICKY
        }
        // A new tap supersedes the current utterance.
        stopPlayback()
        if (ready) {
          speak(text)
        } else {
          pendingText = text
          // If initialization never calls back, release the service instead of
          // lingering in the background forever.
          scheduleTimeout()
        }
      }
      else -> {
        stopPlayback()
        stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  override fun onInit(status: Int) {
    if (destroyed) {
      return
    }
    val engine = tts
    if (status != TextToSpeech.SUCCESS || engine == null) {
      fail()
      return
    }
    if (!configure(engine)) {
      fail()
      return
    }
    ready = true
    val text = pendingText
    pendingText = null
    if (!text.isNullOrEmpty()) {
      speak(text)
    }
  }

  override fun onDestroy() {
    destroyed = true
    ready = false
    pendingText = null
    stopPlayback()
    try {
      tts?.shutdown()
    } catch (_: Throwable) {
      // Shutting down an already-dead engine is not an error.
    }
    tts = null
    super.onDestroy()
  }

  // --- Engine configuration -------------------------------------------------

  /**
   * English-only engine setup: always try US English first, then apply the
   * stored rate/pitch and the saved voice when it still exists and is English.
   */
  private fun configure(engine: TextToSpeech): Boolean {
    val language =
      try {
        engine.setLanguage(Locale.US)
      } catch (_: Throwable) {
        TextToSpeech.LANG_NOT_SUPPORTED
      }
    if (
      language == TextToSpeech.LANG_MISSING_DATA ||
        language == TextToSpeech.LANG_NOT_SUPPORTED
    ) {
      return false
    }

    val preferences = WordWidgetSpeech.parse(WordWidgetStore.open(this).speechJson())
    try {
      engine.setSpeechRate(preferences.rate)
      engine.setPitch(preferences.pitch)
    } catch (_: Throwable) {
      // Tuning is best effort; the word is still spoken.
    }

    val savedVoice =
      WordWidgetSpeech.selectVoiceId(preferences.voiceId, availableVoices(engine))
    if (savedVoice != null) {
      val accepted =
        try {
          val voice = engine.voices?.firstOrNull { it.name == savedVoice }
          if (voice == null) {
            false
          } else {
            engine.voice = voice
            true
          }
        } catch (_: Throwable) {
          false
        }
      if (!accepted) {
        // The saved voice vanished between selection and playback; fall back
        // to the default English voice instead of failing silently forever.
        try {
          engine.setLanguage(Locale.US)
        } catch (_: Throwable) {
          // The engine already has a default; nothing else to do.
        }
      }
    }

    try {
      engine.setOnUtteranceProgressListener(
        object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) {}

          override fun onDone(utteranceId: String?) {
            finishIfActive(utteranceId)
          }

          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) {
            finishIfActive(utteranceId)
          }

          override fun onError(utteranceId: String?, errorCode: Int) {
            finishIfActive(utteranceId)
          }

          override fun onStop(utteranceId: String?, interrupted: Boolean) {
            finishIfActive(utteranceId)
          }
        },
      )
    } catch (_: Throwable) {
      // Without callbacks the timeout still tears the service down.
    }
    return true
  }

  private fun availableVoices(engine: TextToSpeech): Map<String, Locale> {
    val voices =
      try {
        engine.voices
      } catch (_: Throwable) {
        null
      } ?: return emptyMap()
    return voices
      .mapNotNull { voice ->
        val name = voice.name ?: return@mapNotNull null
        val locale = voice.locale ?: return@mapNotNull null
        name to locale
      }
      .toMap()
  }

  // --- Playback -------------------------------------------------------------

  private fun speak(text: String) {
    val engine = tts
    if (engine == null) {
      fail()
      return
    }
    if (!requestAudioFocus()) {
      // Another app owns audio focus; stay silent rather than talk over it.
      finish()
      return
    }
    val utteranceId = UTTERANCE_PREFIX + utteranceCounter.incrementAndGet()
    activeUtteranceId = utteranceId
    scheduleTimeout()
    try {
      val result = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
      if (result == TextToSpeech.ERROR) {
        finish()
      }
    } catch (_: Throwable) {
      finish()
    }
  }

  /** Stop the current utterance without stopping the service itself. */
  private fun stopPlayback() {
    activeUtteranceId = null
    cancelTimeout()
    try {
      tts?.stop()
    } catch (_: Throwable) {
      // An idle engine is fine to stop silently.
    }
    abandonAudioFocus()
  }

  /** Tear down a finished/failed utterance and stop the service. */
  private fun finish() {
    stopPlayback()
    stopSelf()
  }

  private fun finishIfActive(utteranceId: String?) {
    if (utteranceId != null && utteranceId == activeUtteranceId) {
      finish()
    }
  }

  private fun fail() {
    ready = false
    pendingText = null
    finish()
  }

  // --- Timeout --------------------------------------------------------------

  private fun scheduleTimeout() {
    cancelTimeout()
    val runnable =
      Runnable {
        stopPlayback()
        stopSelf()
      }
    timeout = runnable
    handler.postDelayed(runnable, TIMEOUT_MS)
  }

  private fun cancelTimeout() {
    timeout?.let { handler.removeCallbacks(it) }
    timeout = null
  }

  // --- Audio focus ----------------------------------------------------------

  private fun requestAudioFocus(): Boolean {
    val manager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val listener = AudioManager.OnAudioFocusChangeListener { change -> onFocusChange(change) }
        audioFocusListener = listener
        val request =
          AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
              AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
            )
            .setOnAudioFocusChangeListener(listener)
            .build()
        audioFocusRequest = request
        manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
      } else {
        @Suppress("DEPRECATION")
        val listener = AudioManager.OnAudioFocusChangeListener { change -> onFocusChange(change) }
        audioFocusListener = listener
        @Suppress("DEPRECATION")
        manager.requestAudioFocus(
          listener,
          AudioManager.STREAM_MUSIC,
          AudioManager.AUDIOFOCUS_GAIN_TRANSIENT,
        ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
      }
    } catch (_: Throwable) {
      false
    }
  }

  private fun abandonAudioFocus() {
    val manager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        (audioFocusRequest as? AudioFocusRequest)?.let { manager.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION")
        audioFocusListener?.let { manager.abandonAudioFocus(it) }
      }
    } catch (_: Throwable) {
      // Focus cleanup is best effort.
    }
    audioFocusRequest = null
    audioFocusListener = null
  }

  private fun onFocusChange(change: Int) {
    if (
      change == AudioManager.AUDIOFOCUS_LOSS ||
        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT ||
        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK
    ) {
      handler.post {
        stopPlayback()
        stopSelf()
      }
    }
  }
}
