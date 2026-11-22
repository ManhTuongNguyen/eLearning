/**
 * Startup/foreground widget sync (TASK-WW-007, spec §2.9).
 *
 * A null-rendering component mounted once beside `CapturedWordSync`: it pushes
 * a fresh snapshot on mount, whenever the app becomes active, and after a
 * debounced burst of word-bank mutation events. The sync itself is silent and
 * never throws; a failure leaves the widget showing its previous data.
 */

import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { getLocalDatabase } from '../db/database';
import { subscribeWordWidgetDataChanged } from './widgetEvents';
import { nativeWidgetBridge, syncWordWidget } from './widgetSync';

/** Burst window: many mutations in quick succession produce one sync. */
export const WORD_WIDGET_EVENT_DEBOUNCE_MS = 500;

/** Run one sync; a database-open failure keeps the previous widget data. */
async function runWidgetSync(isCancelled: () => boolean): Promise<void> {
  try {
    const db = await getLocalDatabase();
    if (isCancelled()) {
      return;
    }
    await syncWordWidget(db, nativeWidgetBridge);
  } catch {
    // Nothing to do: syncWordWidget already swallows its own failures, and a
    // database that cannot open leaves the widget with its previous snapshot.
  }
}

/** Mount once inside the providers; renders nothing. */
export function WordWidgetSync(): null {
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    const sync = () => {
      void runWidgetSync(isCancelled);
    };

    sync();

    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        sync();
      }
    });

    const unsubscribe = subscribeWordWidgetDataChanged(() => {
      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
      }
      debounceTimer.current = setTimeout(() => {
        debounceTimer.current = null;
        sync();
      }, WORD_WIDGET_EVENT_DEBOUNCE_MS);
    });

    return () => {
      cancelled = true;
      appStateSubscription.remove();
      unsubscribe();
      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
    };
  }, []);

  return null;
}
