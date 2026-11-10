/**
 * Speaking history screen tests: records render from the local repository,
 * and each record with a reading text is the entry point to practice it
 * again — the WHOLE row is pressable and pushes SpeakingPractice with the
 * stored text/material/minutes so the practice screen can reopen directly
 * in the reading phase. Each such record additionally offers a "Listen"
 * button at the row bottom that pushes the same text in TTS listen mode
 * (mode: 'listen'). Records without text expose neither affordance.
 *
 * Every row carries a ⋮ menu with Edit and Delete. Edit reuses the custom-topic
 * form to change the title/content, Delete keeps its immediate behaviour, and
 * the header + creates a user-written topic (no AI) that is saved to history
 * and opened in the practice screen.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { LocalPracticeHistoryRecord } from '../src/db/types';
import type { SpeakingHistoryScreenProps } from '../src/navigation/types';
import { SpeakingHistoryScreen } from '../src/screens/SpeakingHistoryScreen';
import { ThemeProvider } from '../src/theme/ThemeContext';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('../src/db/database', () => ({
  getLocalDatabase: jest.fn(async () => ({})),
}));

const mockList = jest.fn();
const mockDelete = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
jest.mock('../src/db/speakingPracticeRepository', () => ({
  listSpeakingPracticeRecords: (...args: unknown[]) => mockList(...args),
  deleteSpeakingPracticeRecord: (...args: unknown[]) => mockDelete(...args),
  createSpeakingPracticeRecord: (...args: unknown[]) => mockCreate(...args),
  updateSpeakingPracticeRecord: (...args: unknown[]) => mockUpdate(...args),
  estimateSpeakingMinutes: (wordCount: number) => Math.max(1, Math.ceil(wordCount / 140)),
}));

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

function makeRecord(overrides: Partial<LocalPracticeHistoryRecord>): LocalPracticeHistoryRecord {
  return {
    id: 1,
    user_id: 0,
    title: 'Morning routine',
    description: '',
    raw_prompt: '',
    english_level: 'B1',
    text: 'I wake up early.\n\nThen I drink coffee.',
    minutes: 3,
    word_count: 6,
    created_at: '2026-10-01T08:00:00.000Z',
    updated_at: '2026-10-01T08:00:00.000Z',
    ...overrides,
  };
}

function historyProps(): SpeakingHistoryScreenProps {
  return {
    navigation: { navigate: mockNavigate, goBack: mockGoBack },
    route: { key: 'speaking-history-test', name: 'SpeakingHistory', params: undefined },
  } as unknown as SpeakingHistoryScreenProps;
}

async function renderHistory(records: LocalPracticeHistoryRecord[]) {
  mockList.mockResolvedValue(records);
  // RNTL v14 render is async: awaiting binds `screen` and flushes effects.
  await render(
    <ThemeProvider>
      <SpeakingHistoryScreen {...historyProps()} />
    </ThemeProvider>,
  );
  await screen.findByTestId('speaking-history-list');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDelete.mockResolvedValue(undefined);
});

describe('SpeakingHistoryScreen', () => {
  it('renders saved records from the local repository', async () => {
    await renderHistory([makeRecord({}), makeRecord({ id: 2, title: 'At the market' })]);

    expect(screen.getByText('Morning routine')).toBeOnTheScreen();
    expect(screen.getByText('At the market')).toBeOnTheScreen();
    expect(mockList).toHaveBeenCalledTimes(1);
  });

  it('opens the practice screen when anywhere on the row is pressed', async () => {
    await renderHistory([makeRecord({ minutes: 5, title: 'Travel stories' })]);

    // The whole row is the press target — no separate button in the UI.
    await fireEvent.press(screen.getByTestId('history-practice-again'));

    expect(mockNavigate).toHaveBeenCalledWith('SpeakingPractice', {
      text: 'I wake up early.\n\nThen I drink coffee.',
      material: 'Travel stories',
      minutes: 5,
    });
  });

  it('offers no practice affordance for a record without text', async () => {
    await renderHistory([makeRecord({ text: '' })]);

    expect(screen.queryByTestId('history-practice-again')).toBeNull();
    // The TTS listen button is text-bound as well.
    expect(screen.queryByTestId('history-listen')).toBeNull();
    // The ⋮ actions are still available on every row.
    expect(screen.getByTestId('history-menu')).toBeOnTheScreen();
  });

  it('opens the practice screen in TTS listen mode when the Listen button is pressed', async () => {
    await renderHistory([makeRecord({ minutes: 2, title: 'Airport check-in' })]);

    await fireEvent.press(screen.getByTestId('history-listen'));

    expect(mockNavigate).toHaveBeenCalledWith('SpeakingPractice', {
      text: 'I wake up early.\n\nThen I drink coffee.',
      material: 'Airport check-in',
      minutes: 2,
      mode: 'listen',
    });
  });

  it('keeps delete working through the row context menu', async () => {
    await renderHistory([makeRecord({})]);

    await act(async () => {
      await fireEvent.press(screen.getByTestId('history-menu'));
    });
    expect(screen.getByTestId('speaking-history-row-menu')).toBeOnTheScreen();

    // act wraps the async handler so its setState lands inside act(...).
    await act(async () => {
      await fireEvent.press(screen.getByTestId('speaking-history-row-menu-delete'));
    });

    await waitFor(() => expect(mockDelete).toHaveBeenCalledTimes(1));
    expect(mockDelete).toHaveBeenCalledWith({}, 1);
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('Morning routine')).toBeNull());
  });

  it('edits a saved entry through the row context menu', async () => {
    await renderHistory([makeRecord({})]);
    mockUpdate.mockResolvedValue(
      makeRecord({
        id: 1,
        title: 'Updated routine',
        text: 'I wake up later now.',
        minutes: 1,
        word_count: 5,
      }),
    );

    await act(async () => {
      await fireEvent.press(screen.getByTestId('history-menu'));
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('speaking-history-row-menu-edit'));
    });

    expect(screen.getByTestId('speaking-form-heading')).toHaveTextContent('Edit practice');
    expect(screen.getByTestId('speaking-form-title-input')).toHaveDisplayValue('Morning routine');
    expect(screen.getByTestId('speaking-form-content-input')).toHaveDisplayValue(
      'I wake up early.\n\nThen I drink coffee.',
    );

    await act(async () => {
      await fireEvent.changeText(
        screen.getByTestId('speaking-form-title-input'),
        'Updated routine',
      );
      await fireEvent.changeText(
        screen.getByTestId('speaking-form-content-input'),
        'I wake up later now.',
      );
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('speaking-form-save'));
    });

    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith({}, 1, {
        title: 'Updated routine',
        text: 'I wake up later now.',
        minutes: 1,
        wordCount: 5,
      }),
    );
    expect(screen.getByText('Updated routine')).toBeOnTheScreen();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('creates a custom topic from the header and opens it for practice', async () => {
    await renderHistory([makeRecord({})]);
    mockCreate.mockResolvedValue(
      makeRecord({
        id: 9,
        title: 'My custom topic',
        text: 'Hello world. This is my own text.',
        minutes: 1,
        word_count: 6,
      }),
    );

    await act(async () => {
      await fireEvent.press(screen.getByTestId('speaking-history-new'));
    });

    expect(screen.getByTestId('speaking-form-heading')).toHaveTextContent('New custom topic');
    await act(async () => {
      await fireEvent.changeText(
        screen.getByTestId('speaking-form-title-input'),
        'My custom topic',
      );
      await fireEvent.changeText(
        screen.getByTestId('speaking-form-content-input'),
        'Hello world. This is my own text.',
      );
    });
    await act(async () => {
      await fireEvent.press(screen.getByTestId('speaking-form-save'));
    });

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        {},
        {
          userId: 0,
          title: 'My custom topic',
          description: '',
          rawPrompt: '',
          englishLevel: 'AUTO',
          text: 'Hello world. This is my own text.',
          minutes: 1,
          wordCount: 7,
        },
      ),
    );
    expect(mockNavigate).toHaveBeenCalledWith('SpeakingPractice', {
      text: 'Hello world. This is my own text.',
      material: 'My custom topic',
      minutes: 1,
    });
  });
});
