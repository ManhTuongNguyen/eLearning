/**
 * Jest setup: provide stable mocks for libraries that depend on native modules
 * unavailable in the Node test environment.
 */
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');

  const fallbackInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let insets = { ...fallbackInsets };
  const frame = { x: 0, y: 0, width: 0, height: 0 };

  const PassThrough = ({ children }) => React.createElement(View, null, children);
  const SafeAreaInsetsContext = React.createContext(insets);
  const SafeAreaFrameContext = React.createContext(frame);

  return {
    SafeAreaProvider: PassThrough,
    SafeAreaConsumer: ({ children }) => children(insets),
    SafeAreaView: PassThrough,
    SafeAreaInsetsContext,
    SafeAreaFrameContext,
    initialWindowMetrics: { frame, insets },
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    /**
     * Test seam: pretend the device reports different bar geometry, e.g. to
     * regression-test keyboard-avoidance offsets (TASK-IMPROVEMENT-002).
     */
    __setSafeAreaInsets: patch => {
      insets = { ...insets, ...patch };
    },
    __resetSafeAreaInsets: () => {
      insets = { ...fallbackInsets };
    },
  };
});

/**
 * react-native-screens mock: native-stack navigators render through plain
 * views so navigation state/logic is exercised without native modules.
 */
jest.mock('react-native-screens', () => {
  const React = require('react');
  const { View } = require('react-native');

  const PassThrough = ({ children }) => React.createElement(View, null, children);
  const Nothing = () => null;

  return {
    Screen: PassThrough,
    ScreenContainer: PassThrough,
    ScreenFooter: PassThrough,
    ScreenStack: PassThrough,
    ScreenStackItem: PassThrough,
    ScreenStackHeaderBackButtonImage: Nothing,
    ScreenStackHeaderCenterView: PassThrough,
    ScreenStackHeaderLeftView: PassThrough,
    ScreenStackHeaderRightView: PassThrough,
    ScreenStackHeaderSearchBarView: Nothing,
    SearchBar: Nothing,
    isSearchBarAvailableForCurrentPlatform: false,
    compatibilityFlags: {},
    enableScreens: jest.fn(),
    enableFreeze: jest.fn(),
    screensEnabled: () => false,
  };
});

/**
 * react-native-blob-util mock: exposes just the fs surface used by the Anki
 * CSV share seam (TASK-075) so tests can assert the file write without
 * native modules.
 */
jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {
    fs: {
      dirs: { CacheDir: '/mock-cache' },
      writeFile: jest.fn(async (path, _contents) => path),
    },
  },
}));

/**
 * react-native-share mock: records the options of every open() call.
 */
jest.mock('react-native-share', () => ({
  __esModule: true,
  default: {
    open: jest.fn(async () => ({ message: 'shared' })),
  },
}));

/**
 * @react-native-community/slider mock: renders a plain View carrying ALL
 * slider props on its own props object (value, minimumValue, maximumValue,
 * step, onValueChange, onSlidingComplete, testID) so screens can exercise
 * slider-driven state flows and tests can assert the configured bounds.
 */
jest.mock('@react-native-community/slider', () => {
  const React = require('react');
  const { View } = require('react-native');

  const Slider = props =>
    React.createElement(View, { ...props, testID: props.testID ?? 'slider' }, null);

  return {
    __esModule: true,
    default: Slider,
  };
});

/**
 * @op-engineering/op-sqlite mock (local database, TASK-081).
 *
 * Records every executed statement against a shared statement log so tests can
 * assert calls made through the native driver seam. Tests that need real SQL
 * semantics inject the sql.js-backed driver instead
 * (testing/sqlJsDriver.ts) and never rely on this mock's results.
 *
 * Device preferences now live in SQLite (src/db/keyValueStore.ts, table
 * `app_key_values`) instead of AsyncStorage, so this mock also gives that one
 * table real in-memory semantics. That keeps the many tests that merely save
 * and restore the application mode or theme working without wiring a sql.js
 * database per file; tests that need the full schema still inject sql.js.
 */
const mockSqliteStatements = [];
const mockKeyValueRows = new Map();

/**
 * Apply the tiny SQL subset the key/value store issues. Returns null for any
 * other statement so the generic empty-result path handles it.
 */
function mockRunKeyValueStatement(sql, params) {
  const normalized = String(sql).replace(/\s+/g, ' ').trim().toLowerCase();
  const key = params && params.length > 0 ? String(params[0]) : '';

  if (normalized.startsWith('select value from app_key_values where key')) {
    return {
      rows: mockKeyValueRows.has(key) ? [{ value: mockKeyValueRows.get(key) }] : [],
      rowsAffected: 0,
      insertId: null,
    };
  }
  if (normalized.startsWith('insert or replace into app_key_values')) {
    mockKeyValueRows.set(key, String(params[1]));
    return { rows: [], rowsAffected: 1, insertId: null };
  }
  if (normalized.startsWith('delete from app_key_values')) {
    const removed = mockKeyValueRows.delete(key);
    return { rows: [], rowsAffected: removed ? 1 : 0, insertId: null };
  }
  return null;
}

jest.mock('@op-engineering/op-sqlite', () => {
  const makeResult = (sql, params) =>
    mockRunKeyValueStatement(sql, params) ?? { rows: [], rowsAffected: 0, insertId: null };

  const makeExecutor = () => ({
    execute: jest.fn(async (sql, params) => {
      mockSqliteStatements.push({ sql, params });
      return makeResult(sql, params);
    }),
  });

  const makeDatabase = () => ({
    ...makeExecutor(),
    transaction: jest.fn(async work => {
      await work({
        ...makeExecutor(),
        commit: jest.fn(),
        rollback: jest.fn(),
      });
    }),
    close: jest.fn(),
    closeAsync: jest.fn(async () => undefined),
  });

  return {
    open: jest.fn(() => makeDatabase()),
    IOS_DOCUMENT_PATH: '/mock-ios-documents',
    IOS_LIBRARY_PATH: '/mock-ios-library',
    ANDROID_DATABASE_PATH: '/mock-android-databases',
    ANDROID_FILES_PATH: '/mock-android-files',
    ANDROID_EXTERNAL_FILES_PATH: null,
    __resetSqliteStatementLog: () => {
      mockSqliteStatements.length = 0;
    },
    __resetKeyValueStore: () => {
      mockKeyValueRows.clear();
    },
  };
});

/**
 * Global in-memory mock of `src/db/keyValueStore` (device preferences).
 *
 * Preferences are cross-cutting: the application-mode and theme providers read
 * them on every mount, so tests focused on other database seams should not have
 * to stub them. Defining the mock here keeps individual test files free of a
 * repeated `jest.mock('../src/db/keyValueStore', ...)` block while preserving
 * the production contract (get/set/remove). Tests that exercise the real SQL
 * store call `jest.unmock('../src/db/keyValueStore')`.
 *
 * The backing Map lives outside the factory (babel allows `mock`-prefixed
 * out-of-scope references) so it survives jest.resetModules(), mirroring device
 * storage across an application restart. __resetKeyValueStore() clears it
 * between tests (see jest.afterEnv.js).
 */
const mockPreferenceRows = new Map();

jest.mock('./src/db/keyValueStore', () => {
  const actual = jest.requireActual('./src/db/keyValueStore');
  const read = key =>
    mockPreferenceRows.has(String(key)) ? mockPreferenceRows.get(String(key)) : null;

  return {
    // Keep the real low-level SQL helpers (`readKeyValue` & co.) available for
    // the explicit SQL tests; only the database-backed accessors are faked.
    ...actual,
    getStoredValue: jest.fn(async key => read(key)),
    setStoredValue: jest.fn(async (key, value) => {
      mockPreferenceRows.set(String(key), String(value));
    }),
    removeStoredValue: jest.fn(async key => {
      mockPreferenceRows.delete(String(key));
    }),
    __resetKeyValueStore: () => {
      mockPreferenceRows.clear();
    },
  };
});

/**
 * In-memory react-native-keychain mock so tests exercise the same code paths
 * as secure device storage without native modules.
 *
 * The backing store deliberately lives OUTSIDE the mock factory (babel
 * allows `mock`-prefixed out-of-scope references): jest.resetModules()
 * recreates the JS modules but keeps this Map, mirroring how device storage
 * outlives an application process. __resetKeychainStore() clears it between
 * tests.
 */
const mockKeychainStore = new Map();

jest.mock('react-native-keychain', () => {
  const store = mockKeychainStore;

  const serviceOf = options =>
    options && typeof options.service === 'string' ? options.service : 'default';

  return {
    __esModule: true,
    default: {},
    setGenericPassword: jest.fn(async (username, password, options) => {
      store.set(serviceOf(options), JSON.stringify({ username, password }));
      return { service: serviceOf(options), storage: 'none' };
    }),
    getGenericPassword: jest.fn(async options => {
      const entry = store.get(serviceOf(options));
      if (!entry) {
        return false;
      }
      return {
        ...JSON.parse(entry),
        service: serviceOf(options),
        storage: 'none',
      };
    }),
    resetGenericPassword: jest.fn(async options => store.delete(serviceOf(options))),
    SECURITY_LEVEL: { SECURE_SOFTWARE: 'SECURE_SOFTWARE', ANY: 'ANY' },
    STORAGE_TYPE: { AES: 'AES' },
    ACCESSIBLE: {
      WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WhenUnlockedThisDeviceOnly',
    },
    __resetKeychainStore: () => {
      store.clear();
    },
  };
});

/**
 * @react-native-clipboard/clipboard mock: the library resolves its native
 * TurboModule at import time, which throws in the Node test environment.
 * copyText() in src/utils/clipboard.ts is the only seam consumers use, so this
 * records writes without touching a native binary.
 */
jest.mock('@react-native-clipboard/clipboard', () => {
  const clipboard = {
    setString: jest.fn(),
    getString: jest.fn(async () => ''),
    hasString: jest.fn(async () => false),
    setStrings: jest.fn(),
    getStrings: jest.fn(async () => []),
    hasStrings: jest.fn(async () => false),
  };

  return {
    __esModule: true,
    default: clipboard,
  };
});

/**
 * VirtualizedList batch-update shim.
 *
 * Every committed list schedules a batched cell update through a raw
 * `setTimeout(..., updateCellsBatchingPeriod ?? 50)` (see
 * @react-native/virtualized-lists Lists/VirtualizedList.js
 * `_scheduleCellsToRenderUpdate`). When that timer fires while a test is merely
 * awaiting something (e.g. React Native Testing Library's real-timer `waitFor`
 * polls, which run outside `act`), React reports "An update to VirtualizedList
 * inside a test was not wrapped in act(...)". The update itself is legitimate,
 * so instead of unmounting/faking timers per suite we run the batched update
 * inside `act` whenever it lands outside one.
 */
jest.mock('@react-native/virtualized-lists/Lists/VirtualizedList', () => {
  const Actual = jest.requireActual(
    '@react-native/virtualized-lists/Lists/VirtualizedList',
  ).default;
  const React = require('react');
  const { act } = require('@testing-library/react-native');
  // `actQueue` is non-null while an act scope is open; then the update is
  // already wrapped and must be applied synchronously.
  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

  const wrapInstance = instance => {
    const original = instance._updateCellsToRender;
    if (typeof original !== 'function' || original.__actAware) {
      return;
    }

    const wrapped = function (...args) {
      if (internals.actQueue !== null) {
        return original.apply(this, args);
      }
      const result = act(() => original.apply(this, args));
      // Mark the act scope as awaited (React warns about un-awaited act calls
      // otherwise) while keeping the timer callback synchronous.
      if (result && typeof result.then === 'function') {
        result.then(
          () => {},
          () => {},
        );
      }
      return result;
    };
    wrapped.__actAware = true;
    instance._updateCellsToRender = wrapped;
  };

  let ActAwareVirtualizedList;
  ActAwareVirtualizedList = new Proxy(Actual, {
    construct(target, args, newTarget) {
      const instance = Reflect.construct(
        target,
        args,
        newTarget === ActAwareVirtualizedList ? target : newTarget,
      );
      wrapInstance(instance);
      return instance;
    },
  });

  return { __esModule: true, default: ActAwareVirtualizedList };
});
