/**
 * Key/value store SQL tests.
 *
 * Device preferences live in the dedicated `app_key_values` table. The rest of
 * the suite mocks this module globally (see jest.setup.js) so feature tests can
 * ignore cross-cutting preference reads; this file deliberately loads the real
 * store and asserts the actual SQL round-trip against an in-memory sql.js
 * database.
 */
import type { SqlDriver } from '../src/db/driver';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

jest.mock('../src/db/database', () =>
  require('../testing/mockLocalDatabase').createDatabaseModuleMock(),
);

const database = jest.mocked(require('../src/db/database'));
const keyValueStore = jest.requireActual(
  '../src/db/keyValueStore',
) as typeof import('../src/db/keyValueStore');

let db: SqlDriver;

beforeEach(async () => {
  db = await openSqlJsDriver();
  database.__setDriver(db);
});

afterEach(() => {
  db?.close();
});

describe('keyValueStore', () => {
  test('a missing key resolves to null', async () => {
    await expect(keyValueStore.getStoredValue('app.missing')).resolves.toBeNull();
  });

  test('round-trips values and overwrites in place', async () => {
    await keyValueStore.setStoredValue('app.themeMode', 'dark');
    await expect(keyValueStore.getStoredValue('app.themeMode')).resolves.toBe('dark');

    await keyValueStore.setStoredValue('app.themeMode', 'light');
    await expect(keyValueStore.getStoredValue('app.themeMode')).resolves.toBe('light');
  });

  test('persists a row in app_key_values with an updated_at timestamp', async () => {
    await keyValueStore.setStoredValue('app.applicationMode', 'serverless');

    const result = await db.execute(
      'SELECT key, value, updated_at FROM app_key_values WHERE key = ?',
      ['app.applicationMode'],
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      key: 'app.applicationMode',
      value: 'serverless',
    });
    expect(typeof result.rows[0].updated_at).toBe('string');
    expect(String(result.rows[0].updated_at)).not.toBe('');
  });

  test('removing a key deletes its row, and removing an absent key is a no-op', async () => {
    await keyValueStore.setStoredValue('app.themeMode', 'dark');
    await keyValueStore.removeStoredValue('app.themeMode');
    await expect(keyValueStore.getStoredValue('app.themeMode')).resolves.toBeNull();

    const rows = await db.execute('SELECT key FROM app_key_values');
    expect(rows.rows).toHaveLength(0);

    await expect(keyValueStore.removeStoredValue('app.themeMode')).resolves.toBeUndefined();
  });
});
