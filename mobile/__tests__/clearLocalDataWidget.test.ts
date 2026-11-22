/**
 * Clear-local-data → widget reset tests (TASK-WW-007).
 *
 * The widget is a derived view of the word bank, so a successful wipe must also
 * drop the native snapshot and reset the widget settings; a wipe whose SQLite
 * transaction throws must leave both untouched.
 */
import { clearServerlessLocalData } from '../src/db/clearLocalData';
import type { SqlDriver, SqlExecutor } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import { clearNativeWidgetSnapshot } from '../src/widget/nativeWidget';
import { clearWidgetSettings } from '../src/widget/widgetSettings';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

jest.mock('../src/widget/nativeWidget', () => ({
  clearNativeWidgetSnapshot: jest.fn(async () => undefined),
}));

jest.mock('../src/widget/widgetSettings', () => ({
  clearWidgetSettings: jest.fn(async () => undefined),
}));

const mockedClearSnapshot = clearNativeWidgetSnapshot as jest.MockedFunction<
  typeof clearNativeWidgetSnapshot
>;
const mockedClearSettings = clearWidgetSettings as jest.MockedFunction<typeof clearWidgetSettings>;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('clearServerlessLocalData widget reset', () => {
  test('clears the native snapshot and the widget settings on success', async () => {
    const db = await openSqlJsDriver();
    await migrateDatabase(db);

    await clearServerlessLocalData(() => Promise.resolve(db));

    expect(mockedClearSnapshot).toHaveBeenCalledTimes(1);
    expect(mockedClearSettings).toHaveBeenCalledTimes(1);
  });

  test('leaves the widget untouched when the database transaction throws', async () => {
    const failing: SqlDriver = {
      execute: async () => {
        throw new Error('wipe failed');
      },
      transaction: async <T>(_work: (tx: SqlExecutor) => Promise<T>): Promise<T> => {
        throw new Error('wipe failed');
      },
      close: async () => undefined,
    };

    await expect(clearServerlessLocalData(() => Promise.resolve(failing))).rejects.toThrow(
      'wipe failed',
    );

    expect(mockedClearSnapshot).not.toHaveBeenCalled();
    expect(mockedClearSettings).not.toHaveBeenCalled();
  });
});
