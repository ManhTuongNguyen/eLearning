package com.elearningmobile.wordwidget

/**
 * Constants shared by the native widget store, parser, scheduler and bridge
 * (WORD_WIDGET_V1, TASK-WW-003). They mirror the JS constants in
 * `mobile/src/widget/types.ts`; the JS builder is the source of truth and
 * native code only validates what it receives.
 */
object WordWidgetConstants {
  /** Snapshot format version written by JS and validated by native. */
  const val SNAPSHOT_VERSION = 1

  /** Reject a runaway snapshot (512 KiB). */
  const val MAX_SNAPSHOT_BYTES = 524288

  /** Further definitions carried for the large tier. */
  const val EXTRA_DEFINITION_MAX = 2

  /** Default rotation period in minutes. */
  const val DEFAULT_REFRESH_MINUTES = 30

  /** Ignore duplicate unlock broadcasts within this many seconds. */
  const val UNLOCK_DEDUPE_SECONDS = 5

  /**
   * Deep-sleep gap that proves the phone was locked while this process was not
   * running. `ACTION_USER_PRESENT` is not an implicit-broadcast exception, so a
   * dead process never sees the unlock; the next wake-up catches it up instead.
   */
  const val WAKE_SUSPEND_MILLIS = 60_000L

  /**
   * Wake-up catch-up cadence while unlock refresh is on: the Android floor.
   * The ping only advances after a real sleep, so the configured rotation
   * interval still governs normal rotation.
   */
  const val UNLOCK_CATCH_UP_MINUTES = 15

  /** Every supported rotation period; `0` means manual only. */
  val ALLOWED_REFRESH_MINUTES = intArrayOf(0, 15, 30, 60, 180)

  /** Vertical home-screen cell size used to derive the size tier. */
  const val TIER_CELL_DP = 70

  /**
   * Horizontal cell size reported by the launcher grid: 2 columns report
   * 172dp, 3 report 266dp and 4 report 360dp (~94dp per column). Using the
   * vertical 70dp cell here would report one column too many on a four-column
   * home screen.
   */
  const val TIER_CELL_WIDTH_DP = 94

  /** Constant in the cell formula `cells = (dp + 30) / 70`. */
  const val TIER_GUTTER_DP = 30

  /** Two columns is the narrowest span the widget accepts. */
  const val TIER_MIN_COLS = 2

  /** One-row and two-row cards share the compact card (word, IPA, actions). */
  const val TIER_COMPACT_MAX_ROWS = 2

  /** The full card (large card plus topic footer) needs four columns and five rows. */
  const val TIER_FULL_MIN_COLS = 4
  const val TIER_FULL_MIN_ROWS = 5

  /**
   * Narrow cards (two columns) at four rows use the large layout without the
   * example; a 2x5 card has the vertical room, so it shows the example.
   */
  const val TIER_NARROW_MAX_COLS = 2
  const val TIER_NARROW_LARGE_MIN_ROWS = 4
  const val TIER_NARROW_LARGE_MAX_ROWS = 4
}
