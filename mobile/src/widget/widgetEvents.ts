/**
 * Tiny in-process event bus for word-widget data mutations (TASK-WW-007).
 *
 * Word-bank screens, capture sync and the mode switch announce that the widget's
 * derived deck may be stale; a single mounted `WordWidgetSync` listener
 * coalesces those bursts into a debounced snapshot refresh. Deliberately
 * dependency-free and React-free so both screens and tests can drive it.
 */

type WordWidgetDataListener = () => void;

const listeners = new Set<WordWidgetDataListener>();

/**
 * Announce that word-bank data (or the application mode) changed. Listeners run
 * synchronously; a throwing listener never prevents the others from running.
 */
export function notifyWordWidgetDataChanged(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // A broken listener must not break the mutation that announced it.
    }
  }
}

/** Subscribe to mutation notifications; returns an unsubscribe function. */
export function subscribeWordWidgetDataChanged(listener: WordWidgetDataListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper: drop every listener so suites do not leak into each other. */
export function __resetWordWidgetDataListenersForTests(): void {
  listeners.clear();
}
