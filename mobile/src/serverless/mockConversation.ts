/**
 * Completion-only service for generated mock conversations.
 *
 * Prompts and response contracts live in the pure mockBrief module. This
 * service chooses the one- or two-stage flow and retries contract failures;
 * it constructs no provider client and performs no persistence.
 */
import type { EnglishLevel } from '../api/profile';
import {
  buildMockConversationSystemPrompt,
  buildMockConversationUserPrompt,
  buildMockOutlineSystemPrompt,
  buildMockOutlineUserPrompt,
  MOCK_REQUESTS_RETRY,
  type MockBrief,
  MockContractError,
  type MockOutline,
  type MockTurn,
  parseMockConversationPayload,
  parseMockOutline,
  requestsForLength,
} from '../conversation/mockBrief';
import { LocalConversationRepository } from '../db/conversationRepository';
import type { SqlDriver } from '../db/driver';
import { getLearningProfile } from '../db/profileStore';
import type { LocalSession } from '../db/types';
import type { CompletionRequest, CompletionResult } from './types';

/** Narrow network seam injected by the caller. */
export type CompleteFn = (request: CompletionRequest) => Promise<CompletionResult>;

/** Repeated provider contract failure with a learner-readable message. */
export class MockGenerationError extends Error {
  readonly name = 'MockGenerationError';
  readonly contractError: MockContractError;

  constructor(message: string, contractError: MockContractError) {
    super(message);
    this.contractError = contractError;
  }
}

export interface GeneratedMockConversation {
  title: string;
  topic: string;
  turns: MockTurn[];
  outline: MockOutline | null;
  requests: 1 | 2;
}

export type MockGenerationStep = 'outline' | 'conversation';

/** Generate a validated mock dialogue through the caller-provided completion seam. */
export async function generateMockConversation(
  complete: CompleteFn,
  input: {
    brief: MockBrief;
    level: EnglishLevel;
    onProgress?: (step: MockGenerationStep) => void;
  },
): Promise<GeneratedMockConversation> {
  const requests = requestsForLength(input.brief.length);
  let outline: MockOutline | null = null;

  if (requests === 2) {
    input.onProgress?.('outline');
    outline = await requestWithContractRetry(
      complete,
      {
        messages: [
          { role: 'system', content: buildMockOutlineSystemPrompt() },
          {
            role: 'user',
            content: buildMockOutlineUserPrompt(input.brief, input.level),
          },
        ],
      },
      parseMockOutline,
      'The AI could not create a usable conversation plan. Please try again.',
    );
  }

  input.onProgress?.('conversation');
  const parsed = await requestWithContractRetry(
    complete,
    {
      messages: [
        { role: 'system', content: buildMockConversationSystemPrompt() },
        {
          role: 'user',
          content: buildMockConversationUserPrompt(input.brief, outline, input.level),
        },
      ],
    },
    raw => parseMockConversationPayload(raw, input.brief.length),
    'The AI could not create a valid mock conversation. Please try again.',
  );

  return {
    title: parsed.title || outline?.title || 'Mock conversation',
    topic: parsed.topic || outline?.scene || input.brief.situation,
    turns: parsed.turns,
    outline,
    requests,
  };
}

/**
 * Generate and atomically persist one mock session using the stored profile
 * level. Generation finishes before the transaction begins, so either the
 * complete dialogue is saved or the database remains unchanged.
 */
export async function createServerlessMockSession(
  db: SqlDriver,
  complete: CompleteFn,
  input: {
    brief: MockBrief;
    onProgress?: (step: MockGenerationStep) => void;
    /** Screen-lifecycle guard checked after generation and before persistence. */
    shouldPersist?: () => boolean;
  },
): Promise<{ session: LocalSession; turns: MockTurn[] }> {
  const profile = await getLearningProfile(db);
  const generated = await generateMockConversation(complete, {
    brief: input.brief,
    level: profile.level,
    onProgress: input.onProgress,
  });
  if (input.shouldPersist && !input.shouldPersist()) {
    throw new MockGenerationCancelledError();
  }
  const repository = new LocalConversationRepository(async () => db);
  const { session } = await repository.createConversationWithMessages(
    {
      kind: 'mock',
      title: generated.title,
      topic: generated.topic,
      topic_hint: input.brief.additionalInformation,
      learning_level: profile.level,
      mock_brief_json: JSON.stringify({
        brief: input.brief,
        outline: generated.outline,
        requests: generated.requests,
      }),
    },
    generated.turns,
  );
  return { session, turns: generated.turns };
}

/** Internal lifecycle cancellation; screens silently ignore it after blur/unmount. */
export class MockGenerationCancelledError extends Error {
  readonly name = 'MockGenerationCancelledError';

  constructor() {
    super('Mock conversation generation was cancelled.');
  }
}

/**
 * Retry only output-contract failures. Completion rejections already carry
 * the normalized provider error contract and must escape unchanged.
 */
async function requestWithContractRetry<T>(
  complete: CompleteFn,
  request: CompletionRequest,
  parse: (raw: string) => T,
  failureMessage: string,
): Promise<T> {
  for (let attempt = 0; attempt <= MOCK_REQUESTS_RETRY; attempt++) {
    const result = await complete(request);
    try {
      return parse(result.text);
    } catch (error) {
      if (!(error instanceof MockContractError)) {
        throw error;
      }
      if (attempt === MOCK_REQUESTS_RETRY) {
        throw new MockGenerationError(failureMessage, error);
      }
    }
  }

  // The bounded loop either returns or throws; this keeps TypeScript honest.
  throw new Error('requestWithContractRetry: retry loop ended unexpectedly');
}
