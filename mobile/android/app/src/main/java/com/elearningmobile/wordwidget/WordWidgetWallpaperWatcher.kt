package com.elearningmobile.wordwidget

import android.app.WallpaperManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Re-renders placed widgets when the launcher wallpaper's colours change
 * (TASK-WW-004).
 *
 * RemoteViews are static once the launcher applies them, so the wallpaper
 * palette is only re-read when a widget is rendered. The periodic alarm and
 * unlock path are too slow (and absent for manual rotation), which leaves the
 * old text colour on screen after the wallpaper changes. While the app process
 * is alive this listener refreshes the widgets as soon as the wallpaper
 * changes.
 *
 * A listener cannot outlive the process: after the app is killed the next
 * periodic refresh, unlock or widget tap picks the new palette up instead.
 */
object WordWidgetWallpaperWatcher {

  private var listener: WallpaperManager.OnColorsChangedListener? = null

  /** Register once per process; harmless to call on every app start. */
  fun start(context: Context) {
    if (listener != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) {
      return
    }
    try {
      val appContext = context.applicationContext
      val manager = WallpaperManager.getInstance(appContext) ?: return
      val colorsListener =
        WallpaperManager.OnColorsChangedListener { colors, which ->
          // Hand the freshly computed colours to the palette: a re-read can
          // return null while the system is still processing the new image.
          WordWidgetPalette.onColorsChanged(colors, which)
          WordWidgetScheduler.refreshNow(appContext)
        }
      manager.addOnColorsChangedListener(colorsListener, Handler(Looper.getMainLooper()))
      listener = colorsListener
    } catch (_: Throwable) {
      // No wallpaper service or a locked-down build: the widget keeps the
      // palette it rendered with until the next scheduled refresh.
    }
  }
}
