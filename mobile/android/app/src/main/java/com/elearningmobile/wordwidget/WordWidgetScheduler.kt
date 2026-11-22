package com.elearningmobile.wordwidget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock

/**
 * Alarm and widget-refresh helpers for the home-screen widget (TASK-WW-003,
 * TASK-WW-005).
 *
 * Scheduling is deliberately inexact: the app never requests the exact-alarm
 * permission, never takes a wake lock and tolerates Doze delays. Unlock is the
 * best-effort catch-up path when Doze holds back a periodic update. A missing
 * provider or launcher is always a safe no-op.
 */
object WordWidgetScheduler {

  /** Fully-qualified provider class; kept as a string so WW-003 compiles first. */
  const val PROVIDER_CLASS = "com.elearningmobile.wordwidget.WordWidgetProvider"

  /** Explicit refresh action handled by the provider (no rotation). */
  const val ACTION_REFRESH = "com.elearningmobile.wordwidget.ACTION_REFRESH"

  /** Periodic/unlock rotation action: advances every placed widget. */
  const val ACTION_TICK = "com.elearningmobile.wordwidget.ACTION_TICK"

  private const val ALARM_REQUEST_CODE = 0x5757

  /** ComponentName of the widget provider without a compile-time dependency. */
  fun providerComponent(context: Context): ComponentName =
    ComponentName(context.packageName, PROVIDER_CLASS)

  /**
   * Ask every placed widget to re-render from the stored snapshot. Used after
   * a snapshot write/clear, where the stored data is already up to date.
   */
  fun refreshAll(context: Context) {
    try {
      val manager = AppWidgetManager.getInstance(context) ?: return
      val ids = manager.getAppWidgetIds(providerComponent(context))
      if (ids.isEmpty()) {
        return
      }
      val intent =
        Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
          component = providerComponent(context)
          putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        }
      context.sendBroadcast(intent)
    } catch (_: Throwable) {
      // A missing provider or a launcher quirk must never crash the bridge.
    }
  }

  /**
   * Immediate manual refresh: the provider re-renders every widget and stops
   * any in-flight speech. Used by the Change word/refresh path and the adb
   * verification broadcast.
   */
  fun refreshNow(context: Context) {
    try {
      val intent =
        Intent(ACTION_REFRESH).apply {
          component = providerComponent(context)
        }
      context.sendBroadcast(intent)
    } catch (_: Throwable) {
      // Best effort; the next alarm or app sync retries.
    }
  }

  /**
   * Apply the stored snapshot's interval. A missing or unavailable snapshot
   * (server mode/cleared) cancels the alarm. Manual only (`0`) cancels the
   * alarm while leaving unlock refresh untouched.
   */
  fun rescheduleFromSnapshot(context: Context) {
    val snapshot = WordWidgetStore.open(context).snapshot()
    if (snapshot == null || !snapshot.available) {
      cancel(context)
      return
    }
    schedule(context, snapshot.refresh.minutes)
  }

  /**
   * Reschedule the periodic rotation alarm. `minutes <= 0` means manual only,
   * so the alarm is cancelled. The first fire happens one interval from now.
   */
  fun schedule(context: Context, minutes: Int) {
    if (minutes <= 0) {
      cancel(context)
      return
    }
    try {
      val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      val intervalMillis = minutes.toLong() * 60_000L
      val pendingIntent = alarmPendingIntent(context)
      manager.cancel(pendingIntent)
      manager.setInexactRepeating(
        AlarmManager.ELAPSED_REALTIME,
        SystemClock.elapsedRealtime() + intervalMillis,
        intervalMillis,
        pendingIntent,
      )
    } catch (_: Throwable) {
      // Scheduling is best effort; the snapshot still renders on the next open.
    }
  }

  /** Cancel the periodic rotation alarm (server mode, clear, manual only). */
  fun cancel(context: Context) {
    try {
      val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
      manager.cancel(alarmPendingIntent(context))
    } catch (_: Throwable) {
      // Cancelling an absent alarm is not an error.
    }
  }

  private fun alarmPendingIntent(context: Context): PendingIntent {
    val intent =
      Intent(ACTION_TICK).apply {
        component = providerComponent(context)
      }
    return PendingIntent.getBroadcast(
      context,
      ALARM_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
