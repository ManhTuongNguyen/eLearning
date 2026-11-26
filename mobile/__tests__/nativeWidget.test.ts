/**
 * Native widget seam tests (TASK-WW-003). The JS wrapper must resolve
 * `NativeModules.WordWidget` lazily on every call, pass the snapshot through
 * untouched, normalize native results and never let a rejection escape.
 */
import { NativeModules } from 'react-native';
import { DEFAULT_SPEECH_PREFERENCES } from '../src/tts/types';
import {
  clearNativeWidgetSnapshot,
  consumeWidgetLaunchRequest,
  isWordWidgetAvailable,
  openAccessibilitySettings,
  refreshNativeWidget,
  requestPinWordWidget,
  syncNativeSpeechPreferences,
  syncNativeWidgetSnapshot,
} from '../src/widget/nativeWidget';
import type { WidgetSnapshot } from '../src/widget/types';
import { WIDGET_SNAPSHOT_VERSION } from '../src/widget/types';

type NativeMock = {
  syncSnapshot: jest.Mock;
  clearSnapshot: jest.Mock;
  refresh: jest.Mock;
  syncSpeechPreferences: jest.Mock;
  requestPinWidget: jest.Mock;
  openAccessibilitySettings: jest.Mock;
  consumeLaunchRequest: jest.Mock;
};

function nativeMock(overrides: Partial<NativeMock> = {}): NativeMock {
  return {
    syncSnapshot: jest.fn(async () => ({ ok: true, bytes: 42 })),
    clearSnapshot: jest.fn(async () => undefined),
    refresh: jest.fn(async () => undefined),
    syncSpeechPreferences: jest.fn(async () => undefined),
    requestPinWidget: jest.fn(async () => true),
    openAccessibilitySettings: jest.fn(async () => true),
    consumeLaunchRequest: jest.fn(async () => null),
    ...overrides,
  };
}

function installNative(mock: NativeMock | null): void {
  (NativeModules as Record<string, unknown>).WordWidget = mock;
}

function snapshot(): WidgetSnapshot {
  return {
    version: WIDGET_SNAPSHOT_VERSION,
    generatedAt: '2026-11-22T10:00:00.000Z',
    available: true,
    unavailableReason: null,
    scope: { kind: 'collected', topicId: 1, label: 'Collected words' },
    words: [
      {
        id: 5,
        text: 'travel',
        ipa: '/ˈtrævəl/',
        partOfSpeech: 'verb',
        definition: 'make a journey',
        extraDefinitions: ['go from one place to another'],
        example: 'They travel often.',
        topicId: 1,
        topicTitle: 'Collected words',
        senseCount: 1,
      },
    ],
    topics: [{ id: 1, title: 'Collected words', isSystem: true, wordCount: 1 }],
    display: { showDefinition: true, showExample: true, showPartOfSpeech: true },
    refresh: { minutes: 30, onUnlock: true },
    speech: { rate: 1, pitch: 1, voiceId: null },
    eligibleWordCount: 1,
  };
}

describe('native widget seam without the native module', () => {
  afterEach(() => installNative(null));

  it('reports unavailability and resolves every call safely', async () => {
    installNative(null);
    expect(isWordWidgetAvailable()).toBe(false);

    const result = await syncNativeWidgetSnapshot(snapshot());
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('native-unavailable');
    expect(result.bytes).toBeGreaterThan(0);

    await expect(clearNativeWidgetSnapshot()).resolves.toBeUndefined();
    await expect(refreshNativeWidget()).resolves.toBeUndefined();
    await expect(syncNativeSpeechPreferences(DEFAULT_SPEECH_PREFERENCES)).resolves.toBeUndefined();
    await expect(requestPinWordWidget()).resolves.toBe(false);
    await expect(openAccessibilitySettings()).resolves.toBe(false);
    await expect(consumeWidgetLaunchRequest()).resolves.toBeNull();
  });
});

describe('native widget snapshot sync', () => {
  afterEach(() => installNative(null));

  it('passes the serialized snapshot through and returns the native result', async () => {
    const mock = nativeMock({ syncSnapshot: jest.fn(async () => ({ ok: true, bytes: 7 })) });
    installNative(mock);
    const value = snapshot();

    const result = await syncNativeWidgetSnapshot(value);

    expect(result).toEqual({ ok: true, bytes: 7 });
    expect(mock.syncSnapshot).toHaveBeenCalledTimes(1);
    expect(mock.syncSnapshot.mock.calls[0][0]).toBe(JSON.stringify(value));
  });

  it('mirrors the snapshot speech preferences for the native TTS service', async () => {
    const mock = nativeMock();
    installNative(mock);
    const value = snapshot();

    await syncNativeWidgetSnapshot(value);

    expect(mock.syncSpeechPreferences).toHaveBeenCalledTimes(1);
    expect(mock.syncSpeechPreferences).toHaveBeenCalledWith(JSON.stringify(value.speech));
  });

  it('treats a failed result without a reason as invalid', async () => {
    installNative(nativeMock({ syncSnapshot: jest.fn(async () => ({ ok: false, bytes: 999 })) }));
    const result = await syncNativeWidgetSnapshot(snapshot());
    expect(result).toEqual({ ok: false, bytes: 999, reason: 'invalid' });
  });

  it('turns a native rejection into a failed result', async () => {
    installNative(
      nativeMock({
        syncSnapshot: jest.fn(async () => {
          throw new Error('native boom');
        }),
      }),
    );
    await expect(syncNativeWidgetSnapshot(snapshot())).resolves.toMatchObject({
      ok: false,
      reason: 'invalid',
    });
  });

  it('treats a malformed native result as invalid', async () => {
    installNative(nativeMock({ syncSnapshot: jest.fn(async () => 'nope') }));
    await expect(syncNativeWidgetSnapshot(snapshot())).resolves.toMatchObject({
      ok: false,
      reason: 'invalid',
    });
  });

  it('reports too-large from native and keeps its byte count', async () => {
    installNative(
      nativeMock({
        syncSnapshot: jest.fn(async () => ({ ok: false, bytes: 600000, reason: 'too-large' })),
      }),
    );
    await expect(syncNativeWidgetSnapshot(snapshot())).resolves.toEqual({
      ok: false,
      bytes: 600000,
      reason: 'too-large',
    });
  });
});

describe('native widget commands', () => {
  afterEach(() => installNative(null));

  it('clears and refreshes through the native module', async () => {
    const mock = nativeMock();
    installNative(mock);

    await clearNativeWidgetSnapshot();
    await refreshNativeWidget();

    expect(mock.clearSnapshot).toHaveBeenCalledTimes(1);
    expect(mock.refresh).toHaveBeenCalledTimes(1);
  });

  it('serializes speech preferences for native TTS', async () => {
    const mock = nativeMock();
    installNative(mock);

    await syncNativeSpeechPreferences({
      ...DEFAULT_SPEECH_PREFERENCES,
      rate: 1.25,
      pitch: 0.9,
      systemVoiceId: 'voice-en-us',
    });

    expect(mock.syncSpeechPreferences).toHaveBeenCalledWith(
      JSON.stringify({ rate: 1.25, pitch: 0.9, voiceId: 'voice-en-us' }),
    );
  });

  it('returns the pin result and false on rejection', async () => {
    installNative(nativeMock({ requestPinWidget: jest.fn(async () => true) }));
    await expect(requestPinWordWidget()).resolves.toBe(true);

    installNative(
      nativeMock({
        requestPinWidget: jest.fn(async () => {
          throw new Error('no launcher support');
        }),
      }),
    );
    await expect(requestPinWordWidget()).resolves.toBe(false);
  });

  it('opens the system Accessibility settings and reports the result', async () => {
    const mock = nativeMock();
    installNative(mock);
    await expect(openAccessibilitySettings()).resolves.toBe(true);
    expect(mock.openAccessibilitySettings).toHaveBeenCalledTimes(1);

    installNative(
      nativeMock({
        openAccessibilitySettings: jest.fn(async () => {
          throw new Error('no settings screen');
        }),
      }),
    );
    await expect(openAccessibilitySettings()).resolves.toBe(false);
  });

  it('normalizes a word launch request', async () => {
    installNative(
      nativeMock({ consumeLaunchRequest: jest.fn(async () => ({ kind: 'word', wordId: 12 })) }),
    );
    await expect(consumeWidgetLaunchRequest()).resolves.toEqual({ kind: 'word', wordId: 12 });
  });

  it('normalizes a settings launch request', async () => {
    installNative(
      nativeMock({ consumeLaunchRequest: jest.fn(async () => ({ kind: 'settings' })) }),
    );
    await expect(consumeWidgetLaunchRequest()).resolves.toEqual({ kind: 'settings' });
  });

  it('preserves the scope focus of a change-topic request', async () => {
    installNative(
      nativeMock({
        consumeLaunchRequest: jest.fn(async () => ({ kind: 'settings', focus: 'scope' })),
      }),
    );
    await expect(consumeWidgetLaunchRequest()).resolves.toEqual({
      kind: 'settings',
      focus: 'scope',
    });
  });

  it('normalizes the empty-state word-bank launch request', async () => {
    installNative(
      nativeMock({ consumeLaunchRequest: jest.fn(async () => ({ kind: 'word-bank' })) }),
    );
    await expect(consumeWidgetLaunchRequest()).resolves.toEqual({ kind: 'word-bank' });
  });

  it('drops invalid launch requests', async () => {
    installNative(
      nativeMock({ consumeLaunchRequest: jest.fn(async () => ({ kind: 'word', wordId: -1 })) }),
    );
    await expect(consumeWidgetLaunchRequest()).resolves.toBeNull();

    installNative(nativeMock({ consumeLaunchRequest: jest.fn(async () => ({ kind: 'other' })) }));
    await expect(consumeWidgetLaunchRequest()).resolves.toBeNull();
  });

  it('resolves the native module on every call', async () => {
    installNative(null);
    expect(isWordWidgetAvailable()).toBe(false);

    installNative(nativeMock());
    expect(isWordWidgetAvailable()).toBe(true);

    installNative(null);
    expect(isWordWidgetAvailable()).toBe(false);
  });
});
