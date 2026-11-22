/**
 * Widget settings persistence tests (TASK-WW-001): defaults, round-trips,
 * every invalid normalization branch and clearing. The settings are the JS
 * source of truth copied into the native snapshot, so a corrupt preference
 * must never throw or leave the widget pointing at a dead topic.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WidgetSettings } from '../src/widget/types';
import {
  clearWidgetSettings,
  DEFAULT_WIDGET_SETTINGS,
  loadWidgetSettings,
  normalizeWidgetSettings,
  saveWidgetSettings,
} from '../src/widget/widgetSettings';

const asyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage> & {
  __resetAsyncStorageStore: () => void;
};

describe('widget settings defaults', () => {
  beforeEach(() => {
    asyncStorage.__resetAsyncStorageStore();
  });

  it('defaults to Collected words, 30 minutes, unlock on and all content switches on', () => {
    expect(DEFAULT_WIDGET_SETTINGS).toEqual({
      scope: { kind: 'collected' },
      refreshMinutes: 30,
      refreshOnUnlock: true,
      showDefinition: true,
      showExample: true,
      showPartOfSpeech: true,
    });
  });

  it('resolves defaults when nothing was stored', async () => {
    await expect(loadWidgetSettings()).resolves.toEqual(DEFAULT_WIDGET_SETTINGS);
  });

  it('normalizes a non-object payload to defaults', () => {
    expect(normalizeWidgetSettings(null)).toEqual(DEFAULT_WIDGET_SETTINGS);
    expect(normalizeWidgetSettings('oops')).toEqual(DEFAULT_WIDGET_SETTINGS);
    expect(normalizeWidgetSettings([1, 2, 3])).toEqual(DEFAULT_WIDGET_SETTINGS);
  });
});

describe('widget settings round-trip', () => {
  beforeEach(() => {
    asyncStorage.__resetAsyncStorageStore();
  });

  it('round-trips a topic scope, manual-only rotation and disabled switches', async () => {
    const saved: WidgetSettings = {
      scope: { kind: 'topic', topicId: 7 },
      refreshMinutes: 0,
      refreshOnUnlock: false,
      showDefinition: false,
      showExample: false,
      showPartOfSpeech: false,
    };
    await saveWidgetSettings(saved);
    await expect(loadWidgetSettings()).resolves.toEqual(saved);
  });

  it('round-trips an all-topics scope and a longer interval', async () => {
    const saved: WidgetSettings = {
      ...DEFAULT_WIDGET_SETTINGS,
      scope: { kind: 'all' },
      refreshMinutes: 180,
    };
    await saveWidgetSettings(saved);
    await expect(loadWidgetSettings()).resolves.toEqual(saved);
  });
});

describe('widget settings normalization branches', () => {
  beforeEach(() => {
    asyncStorage.__resetAsyncStorageStore();
  });

  it('falls back to defaults for corrupted JSON', async () => {
    await AsyncStorage.setItem('app.wordWidgetSettings', '{not json');
    await expect(loadWidgetSettings()).resolves.toEqual(DEFAULT_WIDGET_SETTINGS);
  });

  it('turns an unknown scope into Collected words', () => {
    expect(normalizeWidgetSettings({ scope: { kind: 'hologram' } }).scope).toEqual({
      kind: 'collected',
    });
    expect(normalizeWidgetSettings({ scope: 'collected' }).scope).toEqual({ kind: 'collected' });
  });

  it('turns a topic scope without a positive id into Collected words', () => {
    expect(normalizeWidgetSettings({ scope: { kind: 'topic' } }).scope).toEqual({
      kind: 'collected',
    });
    expect(normalizeWidgetSettings({ scope: { kind: 'topic', topicId: 0 } }).scope).toEqual({
      kind: 'collected',
    });
    expect(normalizeWidgetSettings({ scope: { kind: 'topic', topicId: -3 } }).scope).toEqual({
      kind: 'collected',
    });
    expect(normalizeWidgetSettings({ scope: { kind: 'topic', topicId: '7' } }).scope).toEqual({
      kind: 'collected',
    });
  });

  it('snaps an unsupported interval to the nearest allowed value', () => {
    expect(normalizeWidgetSettings({ refreshMinutes: 17 }).refreshMinutes).toBe(15);
    expect(normalizeWidgetSettings({ refreshMinutes: 45 }).refreshMinutes).toBe(30);
    expect(normalizeWidgetSettings({ refreshMinutes: 1000 }).refreshMinutes).toBe(180);
    expect(normalizeWidgetSettings({ refreshMinutes: 60 }).refreshMinutes).toBe(60);
    expect(normalizeWidgetSettings({ refreshMinutes: 0 }).refreshMinutes).toBe(0);
  });

  it('falls back to the default interval for non-numeric values', () => {
    expect(normalizeWidgetSettings({ refreshMinutes: '30' }).refreshMinutes).toBe(30);
    expect(normalizeWidgetSettings({ refreshMinutes: Number.NaN }).refreshMinutes).toBe(30);
    expect(normalizeWidgetSettings({ refreshMinutes: null }).refreshMinutes).toBe(30);
  });

  it('requires literal booleans and otherwise restores defaults', () => {
    const normalized = normalizeWidgetSettings({
      refreshOnUnlock: 'false',
      showDefinition: 0,
      showExample: null,
      showPartOfSpeech: 'yes',
    });
    expect(normalized.refreshOnUnlock).toBe(true);
    expect(normalized.showDefinition).toBe(true);
    expect(normalized.showExample).toBe(true);
    expect(normalized.showPartOfSpeech).toBe(true);
  });

  it('normalizes a corrupt stored record field by field without throwing', async () => {
    await AsyncStorage.setItem(
      'app.wordWidgetSettings',
      JSON.stringify({
        scope: { kind: 'topic', topicId: -1 },
        refreshMinutes: 17,
        refreshOnUnlock: 'on',
        showDefinition: false,
        showExample: 'off',
        showPartOfSpeech: 1,
      }),
    );
    await expect(loadWidgetSettings()).resolves.toEqual({
      scope: { kind: 'collected' },
      refreshMinutes: 15,
      refreshOnUnlock: true,
      showDefinition: false,
      showExample: true,
      showPartOfSpeech: true,
    });
  });
});

describe('clearing widget settings', () => {
  beforeEach(() => {
    asyncStorage.__resetAsyncStorageStore();
  });

  it('removes the stored entry and restores defaults', async () => {
    await saveWidgetSettings({
      ...DEFAULT_WIDGET_SETTINGS,
      scope: { kind: 'topic', topicId: 3 },
      refreshMinutes: 0,
    });
    await clearWidgetSettings();
    await expect(loadWidgetSettings()).resolves.toEqual(DEFAULT_WIDGET_SETTINGS);
  });
});
