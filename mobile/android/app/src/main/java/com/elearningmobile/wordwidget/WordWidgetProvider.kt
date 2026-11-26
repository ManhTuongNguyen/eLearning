package com.elearningmobile.wordwidget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock

/**
 * AppWidgetProvider for the home-screen word widget (TASK-WW-004).
 *
 * Native code owns rendering, the per-instance cursor and the action routing;
 * React Native only supplies the snapshot. Every entry point is defensive so
 * a null/malformed snapshot or a launcher quirk renders the empty state
 * instead of crashing the widget host.
 */
class WordWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    val store = WordWidgetStore.open(context)
    appWidgetIds.forEach { id -> renderWidget(context, appWidgetManager, store, id) }
    WordWidgetScheduler.rescheduleFromSnapshot(context)
  }

  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action
    if (action == null || action == AppWidgetManager.ACTION_APPWIDGET_UPDATE) {
      super.onReceive(context, intent)
      return
    }
    when (action) {
      WordWidgetIntents.ACTION_CHANGE_WORD -> {
        val appWidgetId = intent.getIntExtra(WordWidgetIntents.EXTRA_APPWIDGET_ID, -1)
        if (appWidgetId >= 0) {
          advanceWidget(context, appWidgetId)
        }
      }
      WordWidgetScheduler.ACTION_TICK -> advanceAll(context)
      WordWidgetScheduler.ACTION_UNLOCK_CATCH_UP -> catchUpOnWake(context)
      WordWidgetScheduler.ACTION_REFRESH -> {
        stopTts(context)
        renderAll(context)
      }
      WordWidgetIntents.ACTION_OPEN_WORD -> {
        val wordId = intent.getLongExtra(WordWidgetIntents.EXTRA_WORD_ID, -1L)
        if (wordId > 0L) {
          startActivitySafely(context, WordWidgetLaunch.wordIntent(context, wordId))
        }
      }
      WordWidgetIntents.ACTION_OPEN_SETTINGS -> {
        startActivitySafely(context, WordWidgetLaunch.settingsIntent(context))
      }
      WordWidgetIntents.ACTION_OPEN_SETTINGS_SCOPE -> {
        startActivitySafely(context, WordWidgetLaunch.scopeSettingsIntent(context))
      }
      WordWidgetIntents.ACTION_OPEN_WORD_BANK -> {
        startActivitySafely(context, WordWidgetLaunch.wordBankIntent(context))
      }
      WordWidgetIntents.ACTION_SPEAK -> {
        val text = intent.getStringExtra(WordWidgetIntents.EXTRA_WORD_TEXT)
        if (!text.isNullOrBlank()) {
          speak(context, text)
        }
      }
      WordWidgetIntents.ACTION_STOP_TTS -> stopTts(context)
      else -> super.onReceive(context, intent)
    }
  }

  override fun onEnabled(context: Context) {
    WordWidgetScheduler.rescheduleFromSnapshot(context)
  }

  override fun onDisabled(context: Context) {
    WordWidgetScheduler.cancel(context)
    stopTts(context)
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    val store = WordWidgetStore.open(context)
    appWidgetIds.forEach { id ->
      store.removeCursor(id)
      store.removeLastWordId(id)
    }
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    // Recompute the tier for this widget only; the full layout degrades
    // gracefully because every field is hidden/shown independently.
    val store = WordWidgetStore.open(context)
    renderWidget(context, appWidgetManager, store, appWidgetId, newOptions)
  }

  // --- Rendering ------------------------------------------------------------

  private fun renderAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val ids =
      manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
    val store = WordWidgetStore.open(context)
    ids.forEach { id -> renderWidget(context, manager, store, id) }
  }

  private fun renderWidget(
    context: Context,
    manager: AppWidgetManager,
    store: WordWidgetStore,
    appWidgetId: Int,
    options: Bundle? = null,
  ) {
    try {
      val snapshot = store.snapshot()
      val words = if (snapshot?.available == true) snapshot.words else emptyList()
      val index =
        if (words.isEmpty()) {
          -1
        } else {
          WordWidgetSelection.resolveIndex(words, store.cursor(appWidgetId), store.lastWordId(appWidgetId))
        }
      if (index >= 0) {
        // Keep the cursor aligned with the displayed word so "Change word"
        // advances from what the learner actually sees.
        store.setCursor(appWidgetId, index)
        store.setLastWordId(appWidgetId, words[index].id)
      }
      val tier =
        WordWidgetRenderer.pickTier(options ?: manager.getAppWidgetOptions(appWidgetId))
      manager.updateAppWidget(
        appWidgetId,
        WordWidgetRenderer.render(context, appWidgetId, snapshot, tier, index),
      )
    } catch (_: Throwable) {
      // A corrupt snapshot or a launcher error must never crash the host.
    }
  }

  private fun advanceWidget(context: Context, appWidgetId: Int) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val store = WordWidgetStore.open(context)
    val snapshot = store.snapshot()
    val words = if (snapshot?.available == true) snapshot.words else emptyList()
    if (words.isNotEmpty()) {
      val current =
        WordWidgetSelection.resolveIndex(words, store.cursor(appWidgetId), store.lastWordId(appWidgetId))
      val next = WordWidgetSelection.nextIndex(words, current)
      if (next >= 0) {
        store.setCursor(appWidgetId, next)
        store.setLastWordId(appWidgetId, words[next].id)
        store.setLastAdvanceAt(System.currentTimeMillis())
        store.setObservedClocks(SystemClock.elapsedRealtime(), SystemClock.uptimeMillis())
      }
    }
    stopTts(context)
    renderWidget(context, manager, store, appWidgetId)
  }

  /** Periodic/unlock rotation: advance every placed widget by one deck entry. */
  private fun advanceAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val ids = manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
    if (ids.isEmpty()) {
      return
    }
    val store = WordWidgetStore.open(context)
    val snapshot = store.snapshot()
    val words = if (snapshot?.available == true) snapshot.words else emptyList()
    if (words.isEmpty()) {
      renderAll(context)
      return
    }
    ids.forEach { id ->
      val current =
        WordWidgetSelection.resolveIndex(words, store.cursor(id), store.lastWordId(id))
      val next = WordWidgetSelection.nextIndex(words, current)
      if (next >= 0) {
        store.setCursor(id, next)
        store.setLastWordId(id, words[next].id)
      }
    }
    store.setLastAdvanceAt(System.currentTimeMillis())
    // We know the device is awake right now; anchor the sleep-gap measurement.
    store.setObservedClocks(SystemClock.elapsedRealtime(), SystemClock.uptimeMillis())
    stopTts(context)
    ids.forEach { id -> renderWidget(context, manager, store, id) }
  }

  /**
   * Catch up an unlock the process was not alive for.
   *
   * `ACTION_USER_PRESENT` is not an implicit-broadcast exception on Android 8+,
   * so a killed process never sees the phone being unlocked. This alarm ping
   * (see [WordWidgetScheduler.scheduleUnlockCatchUp]) measures how long the
   * device was in deep sleep since the last observation — deep sleep only
   * happens with the screen off, i.e. after locking — and advances once. The
   * observation is consumed either way so one sleep never advances twice.
   */
  private fun catchUpOnWake(context: Context) {
    val manager = AppWidgetManager.getInstance(context) ?: return
    val ids = manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
    if (ids.isEmpty()) {
      return
    }
    val store = WordWidgetStore.open(context)
    val snapshot = store.snapshot() ?: return
    if (!snapshot.available || !snapshot.refresh.onUnlock) {
      return
    }
    val nowElapsed = SystemClock.elapsedRealtime()
    val nowUptime = SystemClock.uptimeMillis()
    val (lastElapsed, lastUptime) = store.observedClocks()
    val suspended =
      WordWidgetRotation.suspendedMillis(nowElapsed, nowUptime, lastElapsed, lastUptime)
    val advance =
      WordWidgetRotation.shouldAdvanceOnWake(
        System.currentTimeMillis(),
        store.lastAdvanceAt(),
        suspended,
        true,
      )
    store.setObservedClocks(nowElapsed, nowUptime)
    if (advance) {
      advanceAll(context)
    } else {
      // Nothing to catch up: keep the palette and word current for free.
      renderAll(context)
    }
  }

  // --- TTS bridge -----------------------------------------------------------

  /**
   * Start the one-shot TTS service. Android 8+ can reject a background service
   * start from a receiver; in that case the transparent activity starts the
   * same service while briefly foregrounded.
   */
  private fun speak(context: Context, text: String) {
    val serviceIntent =
      Intent(context, WordWidgetTtsService::class.java)
        .setAction(WordWidgetIntents.ACTION_SPEAK)
        .putExtra(WordWidgetIntents.EXTRA_WORD_TEXT, text)
    try {
      context.startService(serviceIntent)
    } catch (_: Throwable) {
      try {
        context.startActivity(
          Intent(context, WordWidgetTtsActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            action = WordWidgetIntents.ACTION_SPEAK
            putExtra(WordWidgetIntents.EXTRA_WORD_TEXT, text)
          },
        )
      } catch (_: Throwable) {
        // A blocked background start is silent; the widget stays usable.
      }
    }
  }

  private fun stopTts(context: Context) {
    try {
      val intent =
        Intent(context, WordWidgetTtsService::class.java)
          .setAction(WordWidgetIntents.ACTION_STOP_TTS)
      context.startService(intent)
    } catch (_: Throwable) {
      // A background start can be blocked; stopping the service directly still
      // tears the engine down in onDestroy.
      try {
        context.stopService(Intent(context, WordWidgetTtsService::class.java))
      } catch (_: Throwable) {
        // Nothing to stop; no crash.
      }
    }
  }

  private fun startActivitySafely(context: Context, intent: Intent) {
    try {
      context.startActivity(intent)
    } catch (_: Throwable) {
      // The app may be unavailable while updating; never crash the widget.
    }
  }
}
