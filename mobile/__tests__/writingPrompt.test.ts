/**
 * Daily/topic writing prompt service tests (TASK-WJ-009).
 *
 * The injected `complete` seam is a fake: these pin the level/topic/recent
 * context carried by the prompt, the bare-string and JSON response forms, and
 * the response errors for empty or unusable payloads.
 */
import { OpenRouterResponseError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult, LLMClient } from '../src/serverless/types';
import {
  buildPromptSystemPrompt,
  buildPromptUserPrompt,
  generateDailyPrompt,
  parseGeneratedPrompt,
} from '../src/serverless/writingPrompt';

interface FakeClient extends LLMClient {
  requests: CompletionRequest[];
}

function fakeClient(text: string, model = 'fake-model'): FakeClient {
  const requests: CompletionRequest[] = [];
  return {
    requests,
    async complete(request: CompletionRequest): Promise<CompletionResult> {
      requests.push(request);
      return { text, model, finishReason: 'stop', requestId: null };
    },
    streamCompletion() {
      throw new Error('streamCompletion is not used by the prompt service');
    },
    async listModels() {
      return [];
    },
  };
}

describe('buildPromptSystemPrompt (TASK-WJ-009)', () => {
  test('demands JSON only with a prompt field', () => {
    const prompt = buildPromptSystemPrompt();
    expect(prompt).toContain('ONLY one JSON object');
    expect(prompt).toContain('{"prompt":');
    expect(prompt).toContain('Never repeat');
  });
});

describe('buildPromptUserPrompt (TASK-WJ-009)', () => {
  test('no topic lets the AI choose a situation at the learner level', () => {
    const prompt = buildPromptUserPrompt({ level: 'A2', recentPrompts: [], topic: null });
    expect(prompt).toContain('level is A2');
    expect(prompt).toContain('No situation was chosen');
    expect(prompt).not.toContain('<learner_context>');
  });

  test('an unknown level is described safely', () => {
    expect(buildPromptUserPrompt({ level: 'AUTO' })).toContain('level is unknown');
  });

  test('a topic scopes the prompt with its title, description and extra prompt', () => {
    const prompt = buildPromptUserPrompt({
      level: 'B1',
      topic: {
        title: 'A memorable journey',
        description: 'A trip that did not go as planned.',
        extra_prompt: 'Use the past simple.',
      },
    });
    expect(prompt).toContain('A memorable journey');
    expect(prompt).toContain('A trip that did not go as planned.');
    expect(prompt).toContain('Use the past simple.');
    expect(prompt).toContain('<learner_context>');
  });

  test('recent prompts are passed so the model avoids repeating them', () => {
    const prompt = buildPromptUserPrompt({
      level: 'B2',
      recentPrompts: ['Describe your morning routine.', 'A meal you will never forget.'],
    });
    expect(prompt).toContain('Do not repeat');
    expect(prompt).toContain('Describe your morning routine.');
    expect(prompt).toContain('A meal you will never forget.');
  });
});

describe('parseGeneratedPrompt (TASK-WJ-009)', () => {
  test('accepts a JSON object with a prompt field', () => {
    expect(parseGeneratedPrompt('{"prompt":"Describe your morning."}')).toBe(
      'Describe your morning.',
    );
  });

  test('accepts a bare prompt string', () => {
    expect(parseGeneratedPrompt('  Describe a market you visited.  ')).toBe(
      'Describe a market you visited.',
    );
  });

  test('accepts fenced JSON and fenced bare text', () => {
    expect(parseGeneratedPrompt('```json\n{"prompt":"Write about the sea."}\n```')).toBe(
      'Write about the sea.',
    );
    expect(parseGeneratedPrompt('```text\nWrite about a busy street.\n```')).toBe(
      'Write about a busy street.',
    );
  });

  test('tolerates JSON surrounded by prose', () => {
    expect(parseGeneratedPrompt('Here you go: {"prompt":"Describe a rainy day."} Enjoy!')).toBe(
      'Describe a rainy day.',
    );
  });

  test('an empty or unusable response raises a response error', () => {
    for (const raw of [
      '',
      '   ',
      '{}',
      '{"prompt":""}',
      '{"prompt":42}',
      '[1,2]',
      'null',
      '{bad',
    ]) {
      expect(() => parseGeneratedPrompt(raw)).toThrow(OpenRouterResponseError);
    }
  });
});

describe('generateDailyPrompt (TASK-WJ-009)', () => {
  test('sends the system/user prompts and returns the prompt plus audit data', async () => {
    const client = fakeClient('{"prompt":"Describe your morning routine."}');
    const input = {
      level: 'A2' as const,
      recentPrompts: ['A meal you will never forget.'],
      topic: { title: 'Morning routines' },
    };

    const result = await generateDailyPrompt(client, input);

    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]?.messages[0]).toEqual({
      role: 'system',
      content: buildPromptSystemPrompt(),
    });
    const user = client.requests[0]?.messages[1]?.content ?? '';
    expect(user).toContain('Morning routines');
    expect(user).toContain('A meal you will never forget.');
    expect(result).toEqual({
      prompt: 'Describe your morning routine.',
      rawText: '{"prompt":"Describe your morning routine."}',
      model: 'fake-model',
    });
  });
});
