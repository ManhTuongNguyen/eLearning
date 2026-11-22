/**
 * Widget mutation event-bus tests (TASK-WW-007): notify fans out to every
 * listener, unsubscribe detaches, and one throwing listener never blocks the
 * others.
 */
import {
  __resetWordWidgetDataListenersForTests,
  notifyWordWidgetDataChanged,
  subscribeWordWidgetDataChanged,
} from '../src/widget/widgetEvents';

beforeEach(() => {
  __resetWordWidgetDataListenersForTests();
});

describe('word widget data event bus', () => {
  test('notifies every subscriber', () => {
    const first = jest.fn();
    const second = jest.fn();
    subscribeWordWidgetDataChanged(first);
    subscribeWordWidgetDataChanged(second);

    notifyWordWidgetDataChanged();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('unsubscribe stops further notifications', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeWordWidgetDataChanged(listener);

    unsubscribe();
    notifyWordWidgetDataChanged();

    expect(listener).not.toHaveBeenCalled();
  });

  test('a throwing listener does not block the others', () => {
    const good = jest.fn();
    subscribeWordWidgetDataChanged(() => {
      throw new Error('bad listener');
    });
    subscribeWordWidgetDataChanged(good);

    expect(() => notifyWordWidgetDataChanged()).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
  });
});
