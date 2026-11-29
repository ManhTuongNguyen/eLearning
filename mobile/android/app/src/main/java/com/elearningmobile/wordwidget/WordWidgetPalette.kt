package com.elearningmobile.wordwidget

import android.app.WallpaperColors
import android.app.WallpaperManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import androidx.annotation.ColorInt
import com.elearningmobile.R

/**
 * Wallpaper-derived widget palette (TASK-WW-004).
 *
 * The widget surface is transparent and borderless, so day/night resources
 * cannot know whether the text sits on a light or a dark area of the launcher.
 * Weather-style widgets solve this by reading the background: Android has no
 * per-widget background sample, and [WallpaperManager.getDrawable] is no longer
 * available to apps (Android 14+ throws), but
 * [WallpaperManager.getWallpaperColors] reports the wallpaper's dominant colours
 * without any permission on API 27+.
 *
 * The system's hints win over any colour heuristic because they are computed
 * over the whole wallpaper:
 *
 * - [WallpaperColors.HINT_SUPPORTS_DARK_TEXT] (API 31+) means black text is
 *   readable, so it always selects [DARK_TEXT].
 * - [WallpaperColors.HINT_SUPPORTS_DARK_THEME] (API 27+) means the wallpaper's
 *   mean luminance is below 0.3 — it is genuinely dark — so it selects
 *   [LIGHT_TEXT]. This is the hint launchers and weather widgets use. Checking
 *   only the dominant colour (the old behaviour) misreads a dark photo whose
 *   most frequent colour is a bright subject and leaves black text on a dark
 *   wallpaper.
 *
 * Only when neither hint is present does the dominant colour's
 * [Color.luminance] decide. Black and white text reach the same WCAG contrast
 * at `sqrt(1.05 * 0.05) - 0.05 ≈ 0.179`, so that is the switch-over point: it
 * keeps whichever colour is chosen readable regardless of how mid-toned the
 * wallpaper is. When the colours are unavailable (API 24–26, live wallpapers,
 * or a locked-down OEM build), the day/night resource palette is used instead.
 */
object WordWidgetPalette {

  /**
   * Luminance where black and white text have the same contrast ratio
   * (`sqrt(1.05 * 0.05) - 0.05`). Below it, white text wins; above it, black.
   */
  const val CONTRAST_SWITCH_LUMINANCE = 0.179

  /**
   * Last colours reported by the wallpaper listener. `getWallpaperColors` can
   * return null while a newly selected wallpaper is still being processed, so
   * the listener's copy bridges that gap instead of falling back to the
   * day/night theme (which would leave black text on a dark wallpaper in light
   * mode).
   */
  @Volatile
  private var lastKnownColors: WallpaperColors? = null

  /** Palette for a light wallpaper: pure black primary text. */
  val DARK_TEXT: WidgetPalette =
    WidgetPalette(
      primary = 0xFF000000.toInt(),
      secondary = 0xFF111827.toInt(),
      muted = 0xFF1F2937.toInt(),
      useLightText = false,
    )

  /** Palette for a dark wallpaper: pure white primary text. */
  val LIGHT_TEXT: WidgetPalette =
    WidgetPalette(
      primary = 0xFFFFFFFF.toInt(),
      secondary = 0xFFF9FAFB.toInt(),
      muted = 0xFFE5E7EB.toInt(),
      useLightText = true,
    )

  /** Remember the colours handed to [WallpaperManager.OnColorsChangedListener]. */
  fun onColorsChanged(colors: WallpaperColors?, which: Int) {
    if (which and WallpaperManager.FLAG_SYSTEM != 0) {
      lastKnownColors = colors
    }
  }

  /** The palette for the wallpaper currently behind the launcher. */
  fun resolve(context: Context): WidgetPalette {
    val colors =
      wallpaperColors(context) ?: lastKnownColors ?: return themePalette(context)
    return paletteFor(colors)
  }

  /** Pure hint + contrast rule, split out so every branch is covered by tests. */
  fun paletteFor(colors: WallpaperColors): WidgetPalette =
    paletteFor(
      colors.colorHints,
      Color.luminance(colors.primaryColor.toArgb()).toDouble(),
    )

  /**
   * The system hints describe the whole wallpaper, so they beat the dominant
   * colour:
   *
   * - dark text supported → black text is safe;
   * - dark theme supported → the wallpaper is dark (mean luminance < 0.3), so
   *   white text is required;
   * - neither hint → fall back to the dominant colour's contrast.
   */
  fun paletteFor(hints: Int, primaryLuminance: Double): WidgetPalette {
    if (supportsDarkText(hints)) {
      return DARK_TEXT
    }
    if (supportsDarkTheme(hints)) {
      return LIGHT_TEXT
    }
    return paletteForLuminance(primaryLuminance)
  }

  /** Pure contrast rule, split out so the switch point is covered by tests. */
  fun paletteForLuminance(luminance: Double): WidgetPalette =
    if (luminance >= CONTRAST_SWITCH_LUMINANCE) DARK_TEXT else LIGHT_TEXT

  private fun wallpaperColors(context: Context): WallpaperColors? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) {
      return null
    }
    return try {
      WallpaperManager.getInstance(context)
        .getWallpaperColors(WallpaperManager.FLAG_SYSTEM)
    } catch (_: Throwable) {
      // Live wallpapers, OEM locks or a missing service: fall back to the
      // listener's colours or the day/night resources instead of failing the
      // widget update.
      null
    }
  }

  /**
   * HINT_SUPPORTS_DARK_TEXT is only produced on Android 12+, but the bit is a
   * compile-time constant so older releases simply never report it.
   */
  private fun supportsDarkText(hints: Int): Boolean =
    (hints and WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0

  /** HINT_SUPPORTS_DARK_THEME exists from Android 8.1 (the API colours are read on). */
  private fun supportsDarkTheme(hints: Int): Boolean =
    (hints and WallpaperColors.HINT_SUPPORTS_DARK_THEME) != 0

  private fun themePalette(context: Context): WidgetPalette {
    val primary = context.getColor(R.color.widget_text_primary)
    val darkMode =
      context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
        Configuration.UI_MODE_NIGHT_YES
    return WidgetPalette(
      primary = primary,
      secondary = context.getColor(R.color.widget_text_secondary),
      muted = context.getColor(R.color.widget_text_muted),
      useLightText = darkMode,
    )
  }
}

/** Text/icon colours for one widget render. */
data class WidgetPalette(
  @param:ColorInt val primary: Int,
  @param:ColorInt val secondary: Int,
  @param:ColorInt val muted: Int,
  /** True when the text is white, so button highlights need a dark scrim. */
  val useLightText: Boolean,
)
