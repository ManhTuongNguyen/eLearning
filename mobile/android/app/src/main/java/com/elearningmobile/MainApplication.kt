package com.elearningmobile

import android.app.Application
import android.content.res.Configuration
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import com.elearningmobile.wordwidget.WordWidgetPackage
import com.elearningmobile.wordwidget.WordWidgetScheduler
import com.elearningmobile.wordwidget.WordWidgetSystemReceiver
import com.elearningmobile.wordwidget.WordWidgetWallpaperWatcher

class MainApplication : Application(), ReactApplication {

  private var lastNightMode = Configuration.UI_MODE_NIGHT_UNDEFINED

  override val reactNativeHost: ReactNativeHost =
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here, for example:
              // add(MyReactNativePackage())
              add(SpeechPackage())
              add(WordCapturePackage())
              add(WordWidgetPackage())
            }

        override fun getJSMainModuleName(): String = "index"

        override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG

        override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
        override val isHermesEnabled: Boolean = BuildConfig.IS_HERMES_ENABLED
      }

  override val reactHost: ReactHost
    get() = getDefaultReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
    lastNightMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    // The widget palette follows the wallpaper; re-render the placed widgets
    // as soon as the wallpaper changes while this process is alive.
    WordWidgetWallpaperWatcher.start(this)
    // ACTION_USER_PRESENT is not an implicit-broadcast exception, so the
    // manifest receiver never fires on Android 8+; register it at runtime.
    // Android 14+ still queues runtime broadcasts until the process is active.
    WordWidgetSystemReceiver.register(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // The palette is wallpaper-derived, but its fallback (and the picker
    // preview) use the day/night resources, so a mode flip still re-renders.
    val nightMode = newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK
    if (nightMode != lastNightMode) {
      lastNightMode = nightMode
      WordWidgetScheduler.refreshNow(this)
    }
  }
}
