/**
 * AI-chosen writing topic service tests.
 *
 * The injected `complete` seam is a fake: these pin the fresh-topic
 * instruction (no past-topic context), the single title section, the JSON and
 * bare-string response forms, and the response errors for empty or unusable
 * payloads.
 */
import { OpenRouterResponseError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult, LLMClient } from '../src/serverless/types';
import {
  buildTopicSystemPrompt,
  buildTopicUserPrompt,
  generateWritingTopic,
  parseGeneratedTopic,
} from '../src/serverless/writingTopic';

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
      throw new Error('streamCompletion is not used by the topic service');
    },
    async listModels() {
      return [];
    },
  };
}

describe('buildTopicSystemPrompt', () => {
  test('demands JSON only with one title section', () => {
    const prompt = buildTopicSystemPrompt();
    expect(prompt).toContain('ONLY one JSON object');
    expect(prompt).toContain('{"title":');
    expect(prompt).not.toContain('"description"');
  });
});

describe('buildTopicUserPrompt', () => {
  test('pitches the situation at the learner level and demands a fresh one', () => {
    const prompt = buildTopicUserPrompt({ level: 'B1' });
    expect(prompt).toContain('level is B1');
    expect(prompt).toContain('brand-new situation');
    expect(prompt).toContain('never seen before');
  });

  test('an unknown level is described safely', () => {
    expect(buildTopicUserPrompt({ level: 'AUTO' })).toContain('level is unknown');
  });
});

describe('parseGeneratedTopic', () => {
  test('accepts a JSON object with a title', () => {
    expect(parseGeneratedTopic('{"title":"A rainy walk"}')).toEqual({ title: 'A rainy walk' });
    expect(parseGeneratedTopic('{"title":"Weekend plans"}')).toEqual({ title: 'Weekend plans' });
  });

  test('ignores a legacy description and trims the title', () => {
    expect(
      parseGeneratedTopic('{"title":"  A busy market  ","description":"Describe the stalls."}'),
    ).toEqual({ title: 'A busy market' });
  });

  test('accepts fenced JSON and JSON wrapped in prose', () => {
    expect(parseGeneratedTopic('```json\n{"title":"A first job"}\n```')).toEqual({
      title: 'A first job',
    });
    expect(parseGeneratedTopic('Here you go: {"title":"A lost umbrella"} Enjoy!')).toEqual({
      title: 'A lost umbrella',
    });
  });

  test('accepts a bare title string', () => {
    expect(parseGeneratedTopic('  A memorable journey  ')).toEqual({
      title: 'A memorable journey',
    });
    expect(parseGeneratedTopic('```text\nA quiet morning\n```')).toEqual({
      title: 'A quiet morning',
    });
  });

  test('an empty or unusable response raises a response error', () => {
    for (const raw of ['', '   ', '{}', '{"title":""}', '{"title":42}', '[1,2]', '{"title":']) {
      expect(() => parseGeneratedTopic(raw)).toThrow(OpenRouterResponseError);
    }
  });
});

describe('generateWritingTopic', () => {
  test('sends the level in the user turn and returns the parsed topic with audit data', async () => {
    const client = fakeClient('{"title":"A late-night bus ride to the coast"}');

    const generated = await generateWritingTopic(client, { level: 'A2' });

    expect(generated).toEqual({
      title: 'A late-night bus ride to the coast',
      rawText: '{"title":"A late-night bus ride to the coast"}',
      model: 'fake-model',
    });
    expect(client.requests).toHaveLength(1);
    const [request] = client.requests;
    expect(request.messages[0]?.role).toBe('system');
    expect(request.messages[1]).toMatchObject({
      role: 'user',
      content: expect.stringContaining('level is A2'),
    });
  });

  test('propagates a response error for an unusable payload', async () => {
    const client = fakeClient('not a topic at all {}');
    await expect(generateWritingTopic(client, { level: 'B2' })).rejects.toThrow(
      OpenRouterResponseError,
    );
  });
});
