package com.elearningmobile.wordwidget

/**
 * Pure mapping from a snapshot's unavailable reason to the widget's state
 * copy and its single next action (TASK-WW-011).
 *
 * Keeping this decision out of RemoteViews makes the "exactly one obvious
 * next action" rule testable on the JVM: server mode must lead back to the
 * widget settings screen, while every word-bank state leads to the word bank.
 * The renderer owns only resource lookup.
 */
object WordWidgetStatus {

  /** Which unavailable-state card to show. */
  enum class State {
    SERVER_MODE,
    NOT_CONFIGURED,
    EMPTY,
  }

  /** The one action offered by an unavailable-state card. */
  enum class Action {
    OPEN_SETTINGS,
    OPEN_WORD_BANK,
  }

  /** Map a snapshot reason (or an absent snapshot) to its state card. */
  fun stateFor(unavailableReason: String?): State =
    when (unavailableReason) {
      "server-mode" -> State.SERVER_MODE
      "not-configured" -> State.NOT_CONFIGURED
      // "no-words", "cleared", a corrupt/absent snapshot and any future
      // reason all fall back to the same actionable empty state.
      else -> State.EMPTY
    }

  /** The single next action for a state; settings for server mode, bank otherwise. */
  fun actionFor(state: State): Action =
    if (state == State.SERVER_MODE) Action.OPEN_SETTINGS else Action.OPEN_WORD_BANK
}