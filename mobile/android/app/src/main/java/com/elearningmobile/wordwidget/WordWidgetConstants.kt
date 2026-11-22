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

  /** Default rotation period in minutes. */
  const val DEFAULT_REFRESH_MINUTES = 30

  /** Ignore duplicate unlock broadcasts within this many seconds. */
  const val UNLOCK_DEDUPE_SECONDS = 5

  /** Every supported rotation period; `0` means manual only. */
  val ALLOWED_REFRESH_MINUTES = intArrayOf(0, 15, 30, 60, 180)
}
