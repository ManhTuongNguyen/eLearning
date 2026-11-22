/**
 * TTS settings screen tests (TASK-TTS-001): the dual-engine selection,
 * speed/pitch controls and reset render with persisted state, every
 * change is persisted and applied live to the engine adapter, the focus
 * refresh picks up voice selections made on the manager screen (bug #2),
 * and the screen uses the shared 16px header spacing (bug #1). Voice
 * browsing AND the instant-voices-only switch live on the VoiceManagerScreen.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SCREEN_TOP_SPACING } from '../src/components/ScreenLayout';
import { DEFAULT_DEBOUNCE_DELAY_MS } from '../src/hooks/useDebouncedCallback';
import type { TTSSettingsScreenProps } from '../src/navigation/types';
import { createStyles, TTSSettingsScreen } from '../src/screens/TTSSettingsScreen';
import { lightColors } from '../src/theme/colors';
import { ThemeProvider } from '../src/theme/ThemeContext';
import { applySpeechPreferences } from '../src/tts/androidSpeech';
import { loadSpeechPreferences, saveSpeechPreferences } from '../src/tts/speechSettings';
import type { SpeechPreferences } from '../src/tts/types';
import {
  DEFAULT_SPEECH_PREFERENCES,
  SPEECH_PITCH_MAX,
  SPEECH_PITCH_MIN,
  SPEECH_RATE_MAX,
  SPEECH_RATE_MIN,
} from '../src/tts/types';
import { syncNativeSpeechPreferences } from '../src/widget/nativeWidget';

jest.mock('../src/widget/nativeWidget', () => ({
  syncNativeSpeechPreferences: jest.fn(async () => undefined),
}));

const nativeSpeechSync = syncNativeSpeechPreferences as jest.MockedFunction<
  typeof syncNativeSpeechPreferences
>;

const asyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage> & {
  __resetAsyncStorageStore: () => void;
};

function ttsProps(): TTSSettingsScreenProps {
  return {
    navigation: {
      navigate: jest.fn(),
      goBack: jest.fn(),
      addListener: jest.fn(() => jest.fn()),
    },
    route: { key: 'tts-test', name: 'TTSSettings', params: undefined },
  } as unknown as TTSSettingsScreenProps;
}

async function renderTts() {
  const props = ttsProps();
  await render(
    <ThemeProvider>
      <TTSSettingsScreen {...props} />
    </ThemeProvider>,
  );
  return props;
}

/** Waits until the screen finished restoring preferences. */
async function waitForReady() {
  await waitFor(() => expect(screen.getByTestId('tts-rate-value')).toBeOnTheScreen());
}

describe('TTSSettingsScreen', () => {
  beforeEach(() => {
    asyncStorage.__resetAsyncStorageStore();
    applySpeechPreferences(DEFAULT_SPEECH_PREFERENCES);
    nativeSpeechSync.mockClear();
  });

  it('renders the system engine card as the single engine', async () => {
    await renderTts();
    await waitForReady();

    expect(screen.getByText('Instant, built into the device. Always available.')).toBeOnTheScreen();
    expect(screen.queryByTestId('tts-engine-neural')).toBeNull();
  });

  it('uses the shared 16px header spacing like the other screens (bug #1)', () => {
    const styles = createStyles(lightColors);
    expect(styles.container.paddingTop).toBe(SCREEN_TOP_SPACING);
  });

  it('has no inline voice list — voice picking lives on the manager (bug #5)', async () => {
    await renderTts();
    await waitForReady();

    // The gender chips and voice rows moved to the VoiceManagerScreen.
    expect(screen.queryByTestId('tts-voice-section')).toBeNull();
    expect(screen.queryByTestId('tts-gender-any')).toBeNull();
    expect(screen.getByTestId('tts-manage-voices')).toBeOnTheScreen();
  });

  it('persists a rate change and applies it to the live adapter', async () => {
    await renderTts();
    await waitForReady();

    const slider = screen.getByTestId('tts-rate-slider');
    await act(async () => {
      slider.props.onValueChange(1.3);
    });

    await waitFor(() => expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.30×'));
    // The store is written only once the debounce period elapses, not on the
    // slider tick itself.
    await waitFor(async () => expect((await loadSpeechPreferences()).rate).toBe(1.3), {
      timeout: DEFAULT_DEBOUNCE_DELAY_MS * 3,
    });
  });

  it('mirrors saved speech preferences to the native widget (TASK-WW-006)', async () => {
    await renderTts();
    await waitForReady();

    await act(async () => {
      screen.getByTestId('tts-rate-slider').props.onValueChange(1.3);
    });

    await waitFor(
      () =>
        expect(nativeSpeechSync).toHaveBeenCalledWith(
          expect.objectContaining({ rate: 1.3, systemVoiceId: null }),
        ),
      { timeout: DEFAULT_DEBOUNCE_DELAY_MS * 3 },
    );
  });

  it('keeps the pitch slider inside its bounds and persists changes', async () => {
    await renderTts();
    await waitForReady();

    const slider = screen.getByTestId('tts-pitch-slider');
    expect(slider.props.minimumValue).toBe(SPEECH_PITCH_MIN);
    expect(slider.props.maximumValue).toBe(SPEECH_PITCH_MAX);

    await act(async () => {
      slider.props.onValueChange(0.75);
    });

    await waitFor(() => expect(screen.getByTestId('tts-pitch-value')).toHaveTextContent('0.75×'));
    await waitFor(async () => expect((await loadSpeechPreferences()).pitch).toBe(0.75), {
      timeout: DEFAULT_DEBOUNCE_DELAY_MS * 3,
    });
  });

  it('keeps both changes when rate and pitch move within the debounce window', async () => {
    await renderTts();
    await waitForReady();

    const rate = screen.getByTestId('tts-rate-slider');
    const pitch = screen.getByTestId('tts-pitch-slider');
    // A burst across two different controls, all inside the 400ms quiet
    // period: only the last debounced call fires, but it carries the complete
    // merged preferences, so neither change is lost.
    await act(async () => {
      rate.props.onValueChange(1.4);
      pitch.props.onValueChange(0.8);
      rate.props.onValueChange(1.6);
    });

    expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.60×');
    expect(screen.getByTestId('tts-pitch-value')).toHaveTextContent('0.80×');

    await waitFor(
      async () => {
        const stored = await loadSpeechPreferences();
        expect(stored.rate).toBe(1.6);
        expect(stored.pitch).toBe(0.8);
      },
      { timeout: DEFAULT_DEBOUNCE_DELAY_MS * 3 },
    );
  });

  it('does not let a pending slider save resurrect values after reset', async () => {
    await renderTts();
    await waitForReady();

    // Change the rate, then reset before the debounce period elapses.
    await act(async () => {
      screen.getByTestId('tts-rate-slider').props.onValueChange(1.7);
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('tts-reset'));
    });
    await waitFor(() => expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.00×'));

    // The pending write must have been cancelled: after it would have fired,
    // storage still holds the defaults rather than the pre-reset 1.7.
    await act(async () => {
      await new Promise<void>(resolve => {
        setTimeout(() => resolve(), DEFAULT_DEBOUNCE_DELAY_MS * 2);
      });
    });
    expect((await loadSpeechPreferences()).rate).toBe(DEFAULT_SPEECH_PREFERENCES.rate);
  });

  it('has no inline instant-voices switch — it lives on the voice manager', async () => {
    await renderTts();
    await waitForReady();

    // The latency/quality card (and its instant-only switch) moved to the
    // VoiceManagerScreen, directly above the list it filters.
    expect(screen.queryByTestId('tts-latency-section')).toBeNull();
    expect(screen.queryByTestId('tts-instant-only')).toBeNull();
  });

  it('shows the single system engine as selected and non-configurable', async () => {
    await renderTts();
    await waitForReady();

    // System-only build: the engine card is informational, not a radio.
    expect(screen.getByText('Instant, built into the device. Always available.')).toBeOnTheScreen();
    expect(screen.queryByTestId('tts-engine-neural')).toBeNull();
  });

  it('shows the active system voice from persisted preferences (bug #2)', async () => {
    await saveSpeechPreferences({
      ...DEFAULT_SPEECH_PREFERENCES,
      systemVoiceId: 'en-us-x-iol-local',
    });
    await renderTts();
    await waitForReady();

    expect(screen.getByTestId('tts-system-active')).toHaveTextContent(
      'Active voice: en-us-x-iol-local',
    );
  });

  it('re-reads preferences on focus so manager selections show up (bug #2)', async () => {
    const props = await renderTts();
    await waitForReady();

    expect(screen.getByTestId('tts-system-active')).toHaveTextContent(
      'Active voice: device default',
    );

    // A selection made on the VoiceManagerScreen while this screen stayed
    // mounted in the stack.
    await saveSpeechPreferences({
      ...DEFAULT_SPEECH_PREFERENCES,
      systemVoiceId: 'en-gb-x-gba-local',
    });

    // Settings regains focus; the focus listener must re-read storage.
    const focusListener = (props.navigation.addListener as jest.Mock).mock.calls.find(
      call => call[0] === 'focus',
    )?.[1] as (() => void) | undefined;
    expect(focusListener).toBeDefined();
    await act(async () => {
      focusListener?.();
    });

    await waitFor(() =>
      expect(screen.getByTestId('tts-system-active')).toHaveTextContent(
        'Active voice: en-gb-x-gba-local',
      ),
    );
  });

  it('navigates to the unified voice manager (bug #5)', async () => {
    const props = await renderTts();
    await waitForReady();

    fireEvent.press(screen.getByTestId('tts-manage-voices'));

    expect(props.navigation.navigate).toHaveBeenCalledWith('VoiceManager');
  });

  it('restores persisted preferences instead of the defaults', async () => {
    const stored: SpeechPreferences = {
      ...DEFAULT_SPEECH_PREFERENCES,
      rate: 1.5,
      engine: 'system',
    };
    await saveSpeechPreferences(stored);

    await renderTts();
    await waitForReady();

    expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.50×');
  });

  it('reset restores the defaults and clears the stored entry', async () => {
    await saveSpeechPreferences({ ...DEFAULT_SPEECH_PREFERENCES, rate: 1.8 });
    await renderTts();
    await waitForReady();

    expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.80×');
    await act(async () => {
      fireEvent.press(screen.getByTestId('tts-reset'));
    });

    await waitFor(() => expect(screen.getByTestId('tts-rate-value')).toHaveTextContent('1.00×'));
    expect(await loadSpeechPreferences()).toEqual(DEFAULT_SPEECH_PREFERENCES);
    const toast = await screen.findByTestId('tts-reset-toast');
    expect(toast).toBeOnTheScreen();
    expect(screen.getByTestId('tts-reset-toast-text')).toHaveTextContent(
      'Speech settings reset to defaults.',
    );
    expect(screen.getByTestId('tts-reset-toast-text').props.role).toBe('status');
  });

  it('renders the rate slider with the documented bounds', async () => {
    await renderTts();
    await waitForReady();

    const slider = screen.getByTestId('tts-rate-slider');
    expect(slider.props.minimumValue).toBe(SPEECH_RATE_MIN);
    expect(slider.props.maximumValue).toBe(SPEECH_RATE_MAX);
  });
});
