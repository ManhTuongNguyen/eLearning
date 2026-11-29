package com.elearningmobile

import android.content.Intent
import android.os.Bundle
import com.elearningmobile.wordwidget.WordWidgetLaunch
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "elearningmobile"

  /**
   * Returns the instance of the [ReactActivityDelegate]. The New Architecture is
   * enabled project-wide via `newArchEnabled=true`, so the flag-less constructor
   * is used.
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // One-shot widget navigation (TASK-WW-004/WW-009): store the request for
    // the JS bridge instead of trying to navigate before React is mounted.
    WordWidgetLaunch.capture(this, intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    WordWidgetLaunch.capture(this, intent)
  }
}
