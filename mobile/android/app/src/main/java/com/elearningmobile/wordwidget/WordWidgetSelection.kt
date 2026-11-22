package com.elearningmobile.wordwidget

/**
 * Pure cursor/selection helpers for the widget (TASK-WW-004).
 *
 * The deck order comes from JS; native only owns the cursor. Keeping this
 * logic pure makes wrap-around and "keep the current word across a sync"
 * testable on the JVM.
 */
object WordWidgetSelection {

  /**
   * Resolve which deck entry a widget should show. When the previously
   * displayed word still exists in the new deck it wins, so an app sync does
   * not randomly change a healthy word; otherwise the cursor is wrapped into
   * range. Returns -1 for an empty deck.
   */
  fun resolveIndex(words: List<WidgetWordData>, cursor: Int, lastWordId: Long?): Int {
    if (words.isEmpty()) {
      return -1
    }
    if (lastWordId != null) {
      val preserved = words.indexOfFirst { it.id == lastWordId }
      if (preserved >= 0) {
        return preserved
      }
    }
    val size = words.size
    val wrapped = cursor % size
    return if (wrapped < 0) wrapped + size else wrapped
  }

  /** The next deck position, wrapping at the end; -1 for an empty deck. */
  fun nextIndex(words: List<WidgetWordData>, currentIndex: Int): Int {
    if (words.isEmpty()) {
      return -1
    }
    if (currentIndex < 0) {
      return 0
    }
    return (currentIndex + 1) % words.size
  }
}
