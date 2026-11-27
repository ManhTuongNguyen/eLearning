/**
 * TEST-ONLY factory for mocking `src/db/database`.
 *
 * Two usage styles are supported:
 *
 * - Lazy: tests that only need the accessor to behave like production call
 *   `createDatabaseModuleMock()` and let it open an in-memory sql.js database
 *   on first use:
 *
 *     jest.mock('../src/db/database', () =>
 *       require('../testing/mockLocalDatabase').createDatabaseModuleMock(),
 *     );
 *
 * - Explicit: tests that seed data with their own driver call
 *   `database.__setDriver(db)`; the next `getLocalDatabase()` migrates it once.
 *
 * `resetLocalTestDatabase()` closes and forgets the shared database so the next
 * access starts fresh, just like a fresh install. Never import this module from
 * application code.
 */
import type { SqlDriver } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import { openSqlJsDriver } from './sqlJsDriver';

const handle: { db: SqlDriver | null; migrated: boolean } = { db: null, migrated: false };

/**
 * Return (and lazily open) the shared in-memory database, migrating it once per
 * driver. Migrating once matches the real connection's startup migration and
 * keeps parallel reads from racing their transactions.
 */
export async function openLocalTestDatabase(): Promise<SqlDriver> {
  if (!handle.db) {
    handle.db = await openSqlJsDriver();
    handle.migrated = false;
  }
  if (!handle.migrated) {
    await migrateDatabase(handle.db);
    handle.migrated = true;
  }
  return handle.db;
}

/** Use a caller-provided driver, migrating it on the next access. */
export function setLocalTestDriver(driver: SqlDriver): void {
  handle.db = driver;
  handle.migrated = false;
}

/** Close and forget the shared database so the next access starts fresh. */
export function resetLocalTestDatabase(): void {
  handle.db?.close();
  handle.db = null;
  handle.migrated = false;
}

/** Build the `src/db/database` module surface backed by the shared database. */
export function createDatabaseModuleMock() {
  return {
    getLocalDatabase: jest.fn(() => openLocalTestDatabase()),
    openLocalDatabase: jest.fn(() => openLocalTestDatabase()),
    resetLocalDatabase: jest.fn(() => resetLocalTestDatabase()),
    __setDriver: jest.fn((driver: SqlDriver) => setLocalTestDriver(driver)),
  };
}
