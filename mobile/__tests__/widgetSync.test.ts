/**
 * Widget sync pipeline tests (TASK-WW-007, spec §2.9).
 *
 * The sync reads the mode first, builds a derived snapshot from the real
 * word-bank tables (in-memory SQL) and pushes it through a fake bridge. These
 * tests pin the guarantees the feature depends on: server mode never touches
 * the word database, serverless rebuilding honours the configured scope, a
 * bridge or DB failure is swallowed, and a burst of calls coalesces.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { SqlDriver, SqlExecutor, SqlParam, SqlResult } from '../src/db/driver';
import { migrateDatabase } from '../src/db/migrations';
import type { NewWord } from '../src/db/types';
import { createWordTopic, getSystemWordTopic, insertWords } from '../src/db/wordRepository';
import { saveApplicationMode } from '../src/mode/modeStorage';
import { DEFAULT_SPEECH_PREFERENCES } from '../src/tts/types';
import type { WidgetSnapshot } from '../src/widget/types';
import { DEFAULT_WIDGET_SETTINGS, saveWidgetSettings } from '../src/widget/widgetSettings';
import {
  __resetWordWidgetSyncForTests,
  syncWordWidget,
  type WidgetBridge,
} from '../src/widget/widgetSync';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

type AnyAsyncStorage = typeof AsyncStorage & { __resetAsyncStorageStore: () => void };
const asyncStorage = AsyncStorage as AnyAsyncStorage;

function fakeBridge(): { bridge: WidgetBridge; snapshots: WidgetSnapshot[] } {
  const snapshots: WidgetSnapshot[] = [];
  return {
    snapshots,
    bridge: {
      syncSnapshot: jest.fn(async (snapshot: WidgetSnapshot) => {
        snapshots.push(snapshot);
        return { ok: true, bytes: JSON.stringify(snapshot).length };
      }),
    },
  };
}

async function freshDb(): Promise<SqlDriver> {
  const db = await openSqlJsDriver();
  await migrateDatabase(db);
  return db;
}

function word(text: string): NewWord {
  return {
    text,
    senses_json: [{ partOfSpeech: 'noun', definitions: [{ definition: `the ${text} thing` }] }],
    phonetics_json: ['/wɜːd/'],
  };
}

/** Count every SQL statement so a server-mode sync can prove it read nothing. */
function countingDriver(db: SqlDriver): { driver: SqlDriver; reads: () => number } {
  let reads = 0;
  const driver: SqlDriver = {
    execute: (sql: string, params?: readonly SqlParam[]): Promise<SqlResult> => {
      reads += 1;
      return db.execute(sql, params);
    },
    transaction: <T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> => db.transaction(work),
    close: () => db.close(),
  };
  return { driver, reads: () => reads };
}

beforeEach(() => {
  asyncStorage.__resetAsyncStorageStore();
  __resetWordWidgetSyncForTests();
  jest.clearAllMocks();
});

describe('syncWordWidget serverless rebuilding', () => {
  test('writes a Collected-words snapshot for the default scope', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    expect(system).not.toBeNull();
    await insertWords(db, system?.id ?? 0, [word('bank'), word('simmer')]);
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, { mode: 'serverless' });

    expect(snapshots).toHaveLength(1);
    const snapshot = snapshots[0];
    expect(snapshot.available).toBe(true);
    expect(snapshot.scope.kind).toBe('collected');
    expect(snapshot.words.map(w => w.text).sort()).toEqual(['bank', 'simmer']);
  });

  test('resolves a topic scope through the sync path', async () => {
    const db = await freshDb();
    const travel = await createWordTopic(db, { title: 'Travel' });
    await insertWords(db, travel.id, [word('passport'), word('itinerary')]);
    await saveWidgetSettings({
      ...DEFAULT_WIDGET_SETTINGS,
      scope: { kind: 'topic', topicId: travel.id },
    });
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, { mode: 'serverless' });

    const snapshot = snapshots[0];
    expect(snapshot.scope.kind).toBe('topic');
    expect(snapshot.scope.topicId).toBe(travel.id);
    expect(snapshot.scope.label).toBe('Travel');
    expect(snapshot.words.map(w => w.text).sort()).toEqual(['itinerary', 'passport']);
  });

  test('an empty bank produces the no-words unavailable state', async () => {
    const db = await freshDb();
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, { mode: 'serverless' });

    expect(snapshots[0].available).toBe(false);
    expect(snapshots[0].unavailableReason).toBe('no-words');
    expect(snapshots[0].words).toEqual([]);
  });

  test('falls back to Collected words when the configured topic was deleted', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, {
      mode: 'serverless',
      settings: {
        scope: { kind: 'topic', topicId: 9999 },
        refreshMinutes: 30,
        refreshOnUnlock: true,
        showDefinition: true,
        showExample: true,
        showPartOfSpeech: true,
      },
    });

    expect(snapshots[0].available).toBe(true);
    expect(snapshots[0].scope.kind).toBe('collected');
    expect(snapshots[0].words.map(w => w.text)).toEqual(['bank']);
  });
});

describe('syncWordWidget mode gating', () => {
  test('server mode pushes unavailable=true with no database reads', async () => {
    const db = await freshDb();
    const { driver, reads } = countingDriver(db);
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(driver, bridge, { mode: 'server' });

    expect(reads()).toBe(0);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].available).toBe(false);
    expect(snapshots[0].unavailableReason).toBe('server-mode');
    expect(snapshots[0].words).toEqual([]);
  });

  test('reads the persisted mode and pushes server mode without a DB read', async () => {
    const db = await freshDb();
    const { driver, reads } = countingDriver(db);
    await saveApplicationMode('server');
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(driver, bridge);

    expect(reads()).toBe(0);
    expect(snapshots[0].unavailableReason).toBe('server-mode');
  });

  test('switching back to serverless pushes the current words again', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, { mode: 'server' });
    await syncWordWidget(db, bridge, { mode: 'serverless' });

    expect(snapshots).toHaveLength(2);
    expect(snapshots[0].available).toBe(false);
    expect(snapshots[1].available).toBe(true);
    expect(snapshots[1].words.map(w => w.text)).toEqual(['bank']);
  });
});

describe('syncWordWidget failure handling', () => {
  test('swallows a bridge failure and still reports the snapshot', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const bridge: WidgetBridge = {
      syncSnapshot: jest.fn(async () => {
        throw new Error('native exploded');
      }),
    };

    await expect(syncWordWidget(db, bridge, { mode: 'serverless' })).resolves.toMatchObject({
      available: true,
    });
  });

  test('swallows a database failure and keeps the previous snapshot un-pushed', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const { bridge, snapshots } = fakeBridge();
    await syncWordWidget(db, bridge, { mode: 'serverless' });
    expect(snapshots).toHaveLength(1);

    const broken: SqlDriver = {
      execute: async () => {
        throw new Error('disk gone');
      },
      transaction: async () => {
        throw new Error('disk gone');
      },
      close: async () => undefined,
    };

    const result = await syncWordWidget(broken, bridge, { mode: 'serverless' });

    // The bridge was not called again, and the last good snapshot is returned.
    expect(snapshots).toHaveLength(1);
    expect(result).toBe(snapshots[0]);
  });
});

describe('syncWordWidget serialization', () => {
  test('coalesces a burst into at most one follow-up run', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const { bridge, snapshots } = fakeBridge();

    const first = syncWordWidget(db, bridge, { mode: 'serverless' });
    const second = syncWordWidget(db, bridge, { mode: 'serverless' });
    const third = syncWordWidget(db, bridge, { mode: 'serverless' });
    const fourth = syncWordWidget(db, bridge, { mode: 'serverless' });
    await Promise.all([first, second, third, fourth]);

    expect(snapshots).toHaveLength(2);
  });
});

describe('syncWordWidget speech mirroring', () => {
  test('forwards the supplied speech preferences into the snapshot', async () => {
    const db = await freshDb();
    const system = await getSystemWordTopic(db);
    await insertWords(db, system?.id ?? 0, [word('bank')]);
    const { bridge, snapshots } = fakeBridge();

    await syncWordWidget(db, bridge, {
      mode: 'serverless',
      speech: { ...DEFAULT_SPEECH_PREFERENCES, rate: 1.4, systemVoiceId: 'en-us-x-iol-local' },
    });

    expect(snapshots[0].speech).toEqual({
      rate: 1.4,
      pitch: DEFAULT_SPEECH_PREFERENCES.pitch,
      voiceId: 'en-us-x-iol-local',
    });
  });
});
