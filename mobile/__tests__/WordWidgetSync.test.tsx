/**
 * Word-widget sync component tests (TASK-WW-007).
 *
 * The component is the app-level wiring: it must push a snapshot on mount, on
 * every foreground transition and on a *debounced* word-bank mutation event.
 */
import { act, render, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { getLocalDatabase } from '../src/db/database';
import { WORD_WIDGET_EVENT_DEBOUNCE_MS, WordWidgetSync } from '../src/widget/WordWidgetSync';
import {
  __resetWordWidgetDataListenersForTests,
  notifyWordWidgetDataChanged,
} from '../src/widget/widgetEvents';
import { syncWordWidget } from '../src/widget/widgetSync';

jest.mock('../src/db/database', () => ({
  getLocalDatabase: jest.fn(async () => ({})),
}));

jest.mock('../src/widget/widgetSync', () => ({
  nativeWidgetBridge: { syncSnapshot: jest.fn() },
  syncWordWidget: jest.fn(async () => ({ available: true })),
}));

const mockedGetLocalDatabase = getLocalDatabase as jest.MockedFunction<typeof getLocalDatabase>;
const mockedSync = syncWordWidget as jest.MockedFunction<typeof syncWordWidget>;
const addEventListener = AppState.addEventListener as unknown as jest.Mock;

/** Read the handler the component registered for an AppState event. */
function appStateHandler(event: string): (state: string) => void {
  const call = addEventListener.mock.calls.find(entry => entry[0] === event);
  return call?.[1] as (state: string) => void;
}

beforeEach(() => {
  __resetWordWidgetDataListenersForTests();
  jest.clearAllMocks();
  mockedGetLocalDatabase.mockResolvedValue({} as never);
  mockedSync.mockResolvedValue({ available: true } as never);
});

describe('WordWidgetSync', () => {
  test('syncs once when mounted', async () => {
    render(<WordWidgetSync />);

    await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(1));
  });

  test('syncs again when the app becomes active', async () => {
    render(<WordWidgetSync />);
    await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(1));

    const handler = appStateHandler('change');
    expect(handler).toBeDefined();
    await act(async () => {
      handler('active');
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(2));
  });

  test('ignores AppState transitions that are not active', async () => {
    render(<WordWidgetSync />);
    await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(1));

    await act(async () => {
      appStateHandler('change')('background');
      await Promise.resolve();
    });

    expect(mockedSync).toHaveBeenCalledTimes(1);
  });

  test('debounces a burst of mutation events into one extra sync', async () => {
    render(<WordWidgetSync />);
    await waitFor(() => expect(mockedSync).toHaveBeenCalledTimes(1));

    await act(async () => {
      notifyWordWidgetDataChanged();
      notifyWordWidgetDataChanged();
      notifyWordWidgetDataChanged();
      await new Promise<void>(resolve =>
        setTimeout(() => resolve(), WORD_WIDGET_EVENT_DEBOUNCE_MS + 100),
      );
    });

    expect(mockedSync).toHaveBeenCalledTimes(2);
  });
});
