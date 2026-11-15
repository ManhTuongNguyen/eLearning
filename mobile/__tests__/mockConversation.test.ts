import {
  type MockBrief,
  type MockOutline,
  type MockTurn,
  parseMockBriefJson,
} from '../src/conversation/mockBrief';
import { LocalConversationRepository } from '../src/db/conversationRepository';
import { openLocalDatabase } from '../src/db/database';
import type { SqlDriver } from '../src/db/driver';
import { saveLearningProfile } from '../src/db/profileStore';
import { LLMAvailabilityError } from '../src/serverless/errors';
import {
  createServerlessMockSession,
  generateMockConversation,
  MockGenerationError,
} from '../src/serverless/mockConversation';
import type { CompletionRequest, CompletionResult } from '../src/serverless/types';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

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
    [18, 2],
    [20, 2],
    [22, 2],
    [24, 2],
    [26, 2],
    [28, 2],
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
    expect(complete).toHaveBeenCalledTimes(requests);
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

describe('createServerlessMockSession', () => {
  let db: SqlDriver;
  let repository: LocalConversationRepository;

  beforeEach(async () => {
    db = await openLocalDatabase(() => openSqlJsDriver());
    repository = new LocalConversationRepository(async () => db);
  });

  afterEach(async () => {
    await db.close();
  });

  test('persists one mock session, its provenance and every generated turn', async () => {
    await saveLearningProfile(db, 'B2');
    const complete = scriptedComplete(
      result(
        conversationJson(8, {
          title: 'Northstar Interview',
          topic: 'A frontend candidate interviews at Northstar Labs.',
        }),
      ),
    );

    const created = await createServerlessMockSession(db, complete, { brief: SHORT_BRIEF });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(created.session).toMatchObject({
      kind: 'mock',
      title: 'Northstar Interview',
      topic: 'A frontend candidate interviews at Northstar Labs.',
      topic_hint: SHORT_BRIEF.additionalInformation,
      learning_level: 'B2',
    });
    expect(created.turns).toEqual(makeTurns(8));
    expect(await repository.listSessions()).toHaveLength(1);
    expect(
      (await repository.listMessages(created.session.id)).map(message => ({
        role: message.role,
        content: message.content,
      })),
    ).toEqual(makeTurns(8));
    expect(parseMockBriefJson(created.session.mock_brief_json)).toEqual({
      brief: SHORT_BRIEF,
      outline: null,
      requests: 1,
    });
  });

  test('generation failure leaves no session or message rows', async () => {
    const complete = scriptedComplete(result('not json'), result('{"turns":[]}'));

    await expect(
      createServerlessMockSession(db, complete, { brief: SHORT_BRIEF }),
    ).rejects.toBeInstanceOf(MockGenerationError);

    await expect(repository.listSessions()).resolves.toEqual([]);
    const messages = await db.execute('SELECT COUNT(*) AS n FROM messages');
    expect(Number(messages.rows[0]?.n)).toBe(0);
  });

  test('AUTO reaches the prompt inference branch and is stored on the session', async () => {
    await saveLearningProfile(db, 'AUTO');
    const complete = scriptedComplete(result(conversationJson(8)));

    const { session } = await createServerlessMockSession(db, complete, { brief: SHORT_BRIEF });

    expect(session.learning_level).toBe('AUTO');
    expect(complete.mock.calls[0]?.[0].messages[1]?.content).toContain(
      "The learner's English level is unknown; infer an appropriate level",
    );
  });

  test('long generation keeps the two-request budget and saving adds no provider call', async () => {
    const brief = { ...SHORT_BRIEF, length: 20 };
    const complete = scriptedComplete(
      result(JSON.stringify(OUTLINE)),
      result(conversationJson(20, {})),
    );

    const { session } = await createServerlessMockSession(db, complete, { brief });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(parseMockBriefJson(session.mock_brief_json)).toEqual({
      brief,
      outline: OUTLINE,
      requests: 2,
    });
  });

  test.each([11, 12, 14, 30])(
    'keeps and persists %s generated turns for an approximate target of 12',
    async actualCount => {
      const brief = { ...SHORT_BRIEF, length: 12 };
      const complete = scriptedComplete(result(conversationJson(actualCount)));

      const created = await createServerlessMockSession(db, complete, { brief });

      expect(complete).toHaveBeenCalledTimes(1);
      expect(created.turns).toHaveLength(actualCount);
      expect(await repository.listMessages(created.session.id)).toHaveLength(actualCount);
    },
  );
});
