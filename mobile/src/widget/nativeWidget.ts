/**
 * Lazy, typed seam for the native home-screen widget bridge (TASK-WW-003).
 *
 * `NativeModules.WordWidget` is resolved on **every** call, so this module is
 * importable in Jest and on iOS, where it degrades to a silent no-op. No
 * function ever throws into React: native rejections become a structured
 * `{ ok: false }` result or a resolved no-op.
 */
import { NativeModules } from 'react-native';

import type { SpeechPreferences } from '../tts/types';
import type { WidgetSnapshot } from './types';

/** Result of pushing a snapshot to native storage. */
export interface WordWidgetSyncResult {
  ok: boolean;
  bytes: number;
  reason?: 'too-large' | 'native-unavailable' | 'invalid';
}

/** One-shot navigation request left by the widget for MainActivity. */
export type WidgetLaunchRequest =
  | { kind: 'word'; wordId: number }
  | { kind: 'settings'; focus?: 'scope' }
  | { kind: 'word-bank' };

/** Shape of the Kotlin module registered by WordWidgetPackage. */
interface NativeWordWidgetModule {
  syncSnapshot(snapshotJson: string): Promise<unknown>;
  clearSnapshot(): Promise<void>;
  refresh(): Promise<void>;
  syncSpeechPreferences(speechJson: string): Promise<void>;
  requestPinWidget(): Promise<boolean>;
  openAccessibilitySettings(): Promise<boolean>;
  consumeLaunchRequest(): Promise<unknown>;
}

/** Resolve the native module when it exposes the expected surface. */
function resolveNativeWidget(): NativeWordWidgetModule | null {
  const candidate = NativeModules.WordWidget as NativeWordWidgetModule | null | undefined;
  if (
    candidate &&
    typeof candidate.syncSnapshot === 'function' &&
    typeof candidate.clearSnapshot === 'function'
  ) {
    return candidate;
  }
  return null;
}

/** True when the Android widget bridge is present and usable. */
export function isWordWidgetAvailable(): boolean {
  return resolveNativeWidget() !== null;
}

/** UTF-8 byte length without relying on TextEncoder (absent on some Hermes builds). */
function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** Normalize the native result without trusting its shape. */
function normalizeSyncResult(result: unknown, fallbackBytes: number): WordWidgetSyncResult {
  if (typeof result !== 'object' || result === null) {
    return { ok: false, bytes: fallbackBytes, reason: 'invalid' };
  }
  const record = result as Record<string, unknown>;
  const bytes =
    typeof record.bytes === 'number' && Number.isFinite(record.bytes)
      ? Math.max(0, Math.trunc(record.bytes))
      : fallbackBytes;
  if (record.ok === true) {
    return { ok: true, bytes };
  }
  const reason =
    record.reason === 'too-large' || record.reason === 'invalid' ? record.reason : 'invalid';
  return { ok: false, bytes, reason };
}

/** Push one serialized speech record to native; a no-op without the module. */
async function pushSpeechJson(speechJson: string): Promise<void> {
  const native = resolveNativeWidget();
  if (!native || typeof native.syncSpeechPreferences !== 'function') {
    return;
  }
  try {
    await native.syncSpeechPreferences(speechJson);
  } catch {
    // Keep the previous native preferences on failure.
  }
}

/**
 * Push the snapshot to native storage. Serialization failures and native
 * rejections resolve to a failed result rather than rejecting. The snapshot's
 * speech section is mirrored separately so the native TTS service can speak
 * without React running.
 */
export async function syncNativeWidgetSnapshot(
  snapshot: WidgetSnapshot,
): Promise<WordWidgetSyncResult> {
  let json: string;
  try {
    json = JSON.stringify(snapshot);
  } catch {
    return { ok: false, bytes: 0, reason: 'invalid' };
  }
  const bytes = utf8ByteLength(json);
  const native = resolveNativeWidget();
  if (!native) {
    return { ok: false, bytes, reason: 'native-unavailable' };
  }
  try {
    const result = normalizeSyncResult(await native.syncSnapshot(json), bytes);
    await pushSpeechJson(JSON.stringify(snapshot.speech));
    return result;
  } catch {
    return { ok: false, bytes, reason: 'invalid' };
  }
}

/** Remove the native snapshot and cursors; a no-op without the module. */
export async function clearNativeWidgetSnapshot(): Promise<void> {
  const native = resolveNativeWidget();
  if (!native) {
    return;
  }
  try {
    await native.clearSnapshot();
  } catch {
    // Clearing is best effort; the next sync replaces the snapshot anyway.
  }
}

/** Ask native to re-render every placed widget. */
export async function refreshNativeWidget(): Promise<void> {
  const native = resolveNativeWidget();
  if (!native) {
    return;
  }
  try {
    await native.refresh();
  } catch {
    // Best effort.
  }
}

/** Mirror the app's TTS preferences for the native speech service. */
export async function syncNativeSpeechPreferences(speech: SpeechPreferences): Promise<void> {
  await pushSpeechJson(
    JSON.stringify({
      rate: speech.rate,
      pitch: speech.pitch,
      voiceId: speech.systemVoiceId,
    }),
  );
}

/** Request the Android 8+ pin dialog; false when unsupported or absent. */
export async function requestPinWordWidget(): Promise<boolean> {
  const native = resolveNativeWidget();
  if (!native || typeof native.requestPinWidget !== 'function') {
    return false;
  }
  try {
    return (await native.requestPinWidget()) === true;
  } catch {
    return false;
  }
}

/**
 * Open the system Accessibility settings, where the opt-in unlock helper is
 * switched on. False when the module or the settings screen is unavailable.
 */
export async function openAccessibilitySettings(): Promise<boolean> {
  const native = resolveNativeWidget();
  if (!native || typeof native.openAccessibilitySettings !== 'function') {
    return false;
  }
  try {
    return (await native.openAccessibilitySettings()) === true;
  } catch {
    return false;
  }
}

/** Read and clear the one-shot widget navigation request. */
export async function consumeWidgetLaunchRequest(): Promise<WidgetLaunchRequest | null> {
  const native = resolveNativeWidget();
  if (!native || typeof native.consumeLaunchRequest !== 'function') {
    return null;
  }
  try {
    const result = await native.consumeLaunchRequest();
    if (typeof result !== 'object' || result === null) {
      return null;
    }
    const record = result as Record<string, unknown>;
    if (record.kind === 'settings') {
      return record.focus === 'scope' ? { kind: 'settings', focus: 'scope' } : { kind: 'settings' };
    }
    if (record.kind === 'word-bank') {
      return { kind: 'word-bank' };
    }
    if (
      record.kind === 'word' &&
      typeof record.wordId === 'number' &&
      Number.isFinite(record.wordId) &&
      record.wordId > 0
    ) {
      return { kind: 'word', wordId: Math.trunc(record.wordId) };
    }
    return null;
  } catch {
    return null;
  }
}
