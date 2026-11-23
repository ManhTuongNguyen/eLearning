package com.elearningmobile.wordwidget

import android.app.WallpaperColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wallpaper-palette tests (TASK-WW-004): light wallpapers get dark text, dark
 * wallpapers get light text, and the switch-over sits where black and white
 * text have the same WCAG contrast.
 */
class WordWidgetPaletteTest {

  @Test
  fun `dark wallpaper gets light text`() {
    assertEquals(WordWidgetPalette.LIGHT_TEXT, WordWidgetPalette.paletteForLuminance(0.0))
    assertEquals(WordWidgetPalette.LIGHT_TEXT, WordWidgetPalette.paletteForLuminance(0.05))
    assertEquals(WordWidgetPalette.LIGHT_TEXT, WordWidgetPalette.paletteForLuminance(0.17))
  }

  @Test
  fun `light wallpaper gets dark text`() {
    assertEquals(WordWidgetPalette.DARK_TEXT, WordWidgetPalette.paletteForLuminance(0.18))
    assertEquals(WordWidgetPalette.DARK_TEXT, WordWidgetPalette.paletteForLuminance(0.5))
    assertEquals(WordWidgetPalette.DARK_TEXT, WordWidgetPalette.paletteForLuminance(1.0))
  }

  @Test
  fun `the switch point is the equal-contrast luminance`() {
    // sqrt(1.05 * 0.05) - 0.05 = 0.1791: at this luminance white and black
    // text both sit at about 4.58:1 against the wallpaper.
    assertEquals(0.179, WordWidgetPalette.CONTRAST_SWITCH_LUMINANCE, 0.001)
    assertEquals(
      WordWidgetPalette.LIGHT_TEXT,
      WordWidgetPalette.paletteForLuminance(
        WordWidgetPalette.CONTRAST_SWITCH_LUMINANCE - 0.001,
      ),
    )
    assertEquals(
      WordWidgetPalette.DARK_TEXT,
      WordWidgetPalette.paletteForLuminance(
        WordWidgetPalette.CONTRAST_SWITCH_LUMINANCE,
      ),
    )
  }

  @Test
  fun `dark text hint wins over the dominant colour`() {
    assertEquals(
      WordWidgetPalette.DARK_TEXT,
      WordWidgetPalette.paletteFor(WallpaperColors.HINT_SUPPORTS_DARK_TEXT, 0.0),
    )
  }

  @Test
  fun `dark theme hint selects light text even when the dominant colour is bright`() {
    // A dark photo whose most frequent colour is a bright subject used to pick
    // black text here; the system's dark-theme hint proves the wallpaper is
    // dark, matching what launchers and weather widgets do.
    assertEquals(
      WordWidgetPalette.LIGHT_TEXT,
      WordWidgetPalette.paletteFor(WallpaperColors.HINT_SUPPORTS_DARK_THEME, 0.95),
    )
  }

  @Test
  fun `both hints prefer dark text`() {
    assertEquals(
      WordWidgetPalette.DARK_TEXT,
      WordWidgetPalette.paletteFor(
        WallpaperColors.HINT_SUPPORTS_DARK_TEXT or
          WallpaperColors.HINT_SUPPORTS_DARK_THEME,
        0.5,
      ),
    )
  }

  @Test
  fun `without hints the dominant colour decides`() {
    assertEquals(WordWidgetPalette.LIGHT_TEXT, WordWidgetPalette.paletteFor(0, 0.05))
    assertEquals(WordWidgetPalette.DARK_TEXT, WordWidgetPalette.paletteFor(0, 0.5))
  }

  @Test
  fun `palettes use pure black and white primary text`() {
    assertEquals(0xFF000000.toInt(), WordWidgetPalette.DARK_TEXT.primary)
    assertEquals(0xFFFFFFFF.toInt(), WordWidgetPalette.LIGHT_TEXT.primary)
  }

  @Test
  fun `the button highlight follows the text tone`() {
    assertTrue(WordWidgetPalette.LIGHT_TEXT.useLightText)
    assertFalse(WordWidgetPalette.DARK_TEXT.useLightText)
  }
}
