import type { MockBrief, MockOutline, MockTurn } from '../src/conversation/mockBrief';
import { LLMAvailabilityError } from '../src/serverless/errors';
import {
  generateMockConversation,
  MockGenerationError,
} from '../src/serverless/mockConversation';
import type { CompletionRequest, CompletionResult } from '../src/serverless/types';

const SHORT_BRIEF: MockBrief = {
  situation: 'I have a job interview for a frontend developer role.',
  additionalInformation: 'Discuss my recent React project.',
  length: 8,
};

const OUTLINE: MockOutline = {
  title: 'Frontend Developer Interview',
  scene: 'A candidate interviews for a frontend role at Northstar Labs.',
  learner_role: 'candidate',
  ai_role: 'interviewer',
  goal: 'Explain relevant experience clearly.',
  question_asker: 'assistant',
  beats: ['Introductions', 'React project', 'Technical challenge'],
  questions_to_cover: ['What did you build?', 'What technical challenge did you solve?'],
};

function makeTurns(count: number): MockTurn[] {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? 'assistant' : 'user',
    content: `Full spoken turn ${index + 1}.`,
  }));
}

function conversationJson(
  count: number,
  metadata: { title?: string; topic?: string } = {
    title: 'Payload title',
    topic: 'Payload topic',
  },
): string {
  return JSON.stringify({ ...metadata, turns: makeTurns(count) });
}

function result(text: string): CompletionResult {
  return {
    text,
    model: 'vendor/model-a',
    finishReason: 'stop',
    requestId: null,
  };
}

function scriptedComplete(...outcomes: Array<CompletionResult | Error>) {
  const queue = [...outcomes];
  return jest.fn(async (_request: CompletionRequest): Promise<CompletionResult> => {
    const outcome = queue.shift();
    if (!outcome) {
      throw new Error('No scripted completion remains.');
    }
    if (outcome instanceof Error) {
      throw outcome;
    }
    return outcome;
  });
}

describe('generateMockConversation', () => {
  test('short path makes one request and returns parsed turns', async () => {
    const complete = scriptedComplete(result(conversationJson(8)));

    const generated = await generateMockConversation(complete, {
      brief: SHORT_BRIEF,
      level: 'B1',
    });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(generated).toEqual({
      title: 'Payload title',
      topic: 'Payload topic',
      turns: makeTurns(8),
      outline: null,
      requests: 1,
    });
    const request = complete.mock.calls[0]?.[0];
    expect(request?.messages[0]?.role).toBe('system');
    expect(request?.messages[1]?.content).toContain(SHORT_BRIEF.situation);
  });

  test('long path makes an outline request then embeds it in generation', async () => {
    const brief = { ...SHORT_BRIEF, length: 20 };
    const complete = scriptedComplete(
      result(JSON.stringify(OUTLINE)),
      result(conversationJson(17, {})),
    );

    const generated = await generateMockConversation(complete, { brief, level: 'B2' });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(generated.requests).toBe(2);
    expect(generated.outline).toEqual(OUTLINE);
    expect(generated.title).toBe(OUTLINE.title);
    expect(generated.topic).toBe(OUTLINE.scene);
    expect(generated.turns).toHaveLength(17);
    const generationPrompt = complete.mock.calls[1]?.[0].messages[1]?.content;
    expect(generationPrompt).toContain(OUTLINE.title);
    expect(generationPrompt).toContain('React project');
    expect(generationPrompt).toContain('"question_asker": "assistant"');
  });

  test.each([
    [8, 1],
    [10, 1],
    [12, 1],
    [14, 2],
    [16, 2],
    [30, 2],
  ] as const)('length %s reports a %s-request generation path', async (length, requests) => {
    const outcomes =
      requests === 1
        ? [result(conversationJson(length))]
        : [result(JSON.stringify(OUTLINE)), result(conversationJson(length))];
    const complete = scriptedComplete(...outcomes);

    await expect(
      generateMockConversation(complete, {
        brief: { ...SHORT_BRIEF, length },
        level: 'A2',
      }),
    ).resolves.toMatchObject({ requests });
  });

  test('retries one contract-violating conversation response and returns the retry', async () => {
    const complete = scriptedComplete(
      result(JSON.stringify({ turns: [{ role: 'user', content: 'Wrong start.' }] })),
      result(conversationJson(8)),
    );

    await expect(
      generateMockConversation(complete, { brief: SHORT_BRIEF, level: 'B1' }),
    ).resolves.toMatchObject({ turns: makeTurns(8) });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  test('retries a bad outline before continuing to generation', async () => {
    const complete = scriptedComplete(
      result('{"title":"Missing lists"}'),
      result(JSON.stringify(OUTLINE)),
      result(conversationJson(20)),
    );

    await expect(
      generateMockConversation(complete, {
        brief: { ...SHORT_BRIEF, length: 20 },
        level: 'B2',
      }),
    ).resolves.toMatchObject({ outline: OUTLINE, turns: makeTurns(20) });
    expect(complete).toHaveBeenCalledTimes(3);
  });

  test('two contract failures raise MockGenerationError without a partial result', async () => {
    const complete = scriptedComplete(result('not json'), result('{"turns":[]}'));

    await expect(
      generateMockConversation(complete, { brief: SHORT_BRIEF, level: 'B1' }),
    ).rejects.toMatchObject({
      name: 'MockGenerationError',
      message: expect.stringContaining('Please try again'),
    });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  test('provider errors retain their normalized identity and are not swallowed', async () => {
    const providerError = new LLMAvailabilityError('Provider is overloaded.', 'vendor/model-a');
    const complete = scriptedComplete(providerError);

    await expect(
      generateMockConversation(complete, { brief: SHORT_BRIEF, level: 'B1' }),
    ).rejects.toBe(providerError);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test('returned turns preserve an in-band odd count and satisfy the dialogue contract', async () => {
    const complete = scriptedComplete(
      result(JSON.stringify(OUTLINE)),
      result(conversationJson(17)),
    );

    const generated = await generateMockConversation(complete, {
      brief: { ...SHORT_BRIEF, length: 20 },
      level: 'B2',
    });

    expect(generated.turns).toHaveLength(17);
    expect(generated.turns[0]?.role).toBe('assistant');
    expect(generated.turns.every(turn => turn.content.length > 0)).toBe(true);
    expect(
      generated.turns.every(
        (turn, index) => index === 0 || turn.role !== generated.turns[index - 1]?.role,
      ),
    ).toBe(true);
  });

  test('payload title and topic take priority over outline fallbacks', async () => {
    const complete = scriptedComplete(
      result(JSON.stringify(OUTLINE)),
      result(conversationJson(20, { title: 'Specific title', topic: 'Specific scene' })),
    );

    await expect(
      generateMockConversation(complete, {
        brief: { ...SHORT_BRIEF, length: 20 },
        level: 'B2',
      }),
    ).resolves.toMatchObject({ title: 'Specific title', topic: 'Specific scene' });
  });

  test('MockGenerationError is a typed error', () => {
    const contractError = new Error('bad output');
    expect(
      new MockGenerationError('Readable failure', contractError as never),
    ).toBeInstanceOf(MockGenerationError);
  });
});
