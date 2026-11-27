/**
 * Runs after the test framework is installed (setupFilesAfterEnv), so the
 * per-test lifecycle hooks exist.
 *
 * Both in-memory stores keep their rows outside the module factories (so they
 * survive jest.resetModules(), mirroring device storage across an app restart).
 * This clears them before every test:
 * - `src/db/keyValueStore` — preferences (global mock, jest.setup.js)
 * - `@op-engineering/op-sqlite` — the `app_key_values` table used when a test
 *   unmocks the key/value store and exercises the real SQL
 */
beforeEach(() => {
  const preferences = require('./src/db/keyValueStore');
  if (typeof preferences.__resetKeyValueStore === 'function') {
    preferences.__resetKeyValueStore();
  }

  const sqlite = require('@op-engineering/op-sqlite');
  if (typeof sqlite.__resetKeyValueStore === 'function') {
    sqlite.__resetKeyValueStore();
  }
});
