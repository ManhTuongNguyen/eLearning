/**
 * One-shot widget navigation handler (TASK-WW-009, spec §2.11).
 *
 * Mounted under the single `NavigationContainer` beside the root navigator.
 * On mount and whenever the app becomes active it asks native for the pending
 * launch request. Native clears the request as it is read, so the same tap can
 * never navigate twice; this component also guards overlapping reads.
 *
 * A word request is validated against the local word bank first. If the word
 * was deleted between the snapshot and the tap, the learner lands on the word
 * topic list with a readable toast instead of a blank detail screen.
 */

import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { Toast } from '../components/Toast';
import { getLocalDatabase } from '../db/database';
import { getWordById } from '../db/wordRepository';
import { useApplicationMode } from '../mode/ModeContext';
import { navigationRef } from '../navigation/navigationRef';
import type { WidgetLaunchRequest } from './nativeWidget';
import { consumeWidgetLaunchRequest } from './nativeWidget';

/** Shown when the snapshot pointed at a word that no longer exists. */
export const WIDGET_WORD_MISSING_MESSAGE = 'That word is no longer in your word bank.';

const TOAST_DURATION_MS = 3000;

/** Run a navigation action now, or as soon as the container is ready. */
function navigateWhenReady(action: () => void): void {
  if (navigationRef.isReady()) {
    action();
    return;
  }
  const unsubscribe = navigationRef.addListener('ready', () => {
    unsubscribe();
    action();
  });
}

/** Apply one consumed request. Returns a toast message when one is needed. */
async function applyRequest(request: WidgetLaunchRequest): Promise<string | null> {
  if (request.kind === 'settings') {
    if (request.focus === 'scope') {
      navigateWhenReady(() => navigationRef.navigate('WordWidgetSettings', { focus: 'scope' }));
    } else {
      navigateWhenReady(() => navigationRef.navigate('WordWidgetSettings'));
    }
    return null;
  }
  if (request.kind === 'word-bank') {
    navigateWhenReady(() => navigationRef.navigate('WordTopics'));
    return null;
  }

  let exists = false;
  try {
    const db = await getLocalDatabase();
    exists = (await getWordById(db, request.wordId)) !== null;
  } catch {
    // A database we cannot open is indistinguishable from a deleted word for
    // navigation purposes; landing on the topic list is the safe outcome.
    exists = false;
  }

  if (exists) {
    navigateWhenReady(() => navigationRef.navigate('WordDetail', { wordId: request.wordId }));
    return null;
  }
  navigateWhenReady(() => navigationRef.navigate('WordTopics'));
  return WIDGET_WORD_MISSING_MESSAGE;
}

/** Mount once inside the providers; renders only its transient toast. */
export function WidgetLaunchHandler(): ReactElement | null {
  const { status: modeStatus, mode } = useApplicationMode();
  const [toast, setToast] = useState<{ message: string; kind: 'success' | 'error' } | null>(null);
  const consuming = useRef(false);

  // The widget is a serverless word-bank feature. Waiting for the mode restore
  // also keeps the request in native storage until the main navigator (where
  // WordDetail/WordWidgetSettings live) is the active navigation tree.
  const canNavigate = modeStatus === 'ready' && mode === 'serverless';

  // The toast dismisses itself, matching the app's other transient feedback.
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = setTimeout(() => setToast(null), TOAST_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const consume = useCallback(async () => {
    if (consuming.current) {
      return;
    }
    consuming.current = true;
    try {
      const request = await consumeWidgetLaunchRequest();
      if (!request) {
        return;
      }
      const message = await applyRequest(request);
      if (message) {
        setToast({ message, kind: 'error' });
      }
    } catch {
      // A malformed request is ignored; the next foreground may try again.
    } finally {
      consuming.current = false;
    }
  }, []);

  useEffect(() => {
    if (!canNavigate) {
      return;
    }
    void consume();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void consume();
      }
    });
    return () => subscription.remove();
  }, [canNavigate, consume]);

  return <Toast message={toast?.message ?? null} kind={toast?.kind} testID="widget-launch-toast" />;
}
