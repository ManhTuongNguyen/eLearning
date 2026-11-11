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

/** Generate a validated mock dialogue through the caller-provided completion seam. */
export async function generateMockConversation(
  complete: CompleteFn,
  input: { brief: MockBrief; level: EnglishLevel },
): Promise<GeneratedMockConversation> {
  const requests = requestsForLength(input.brief.length);
  let outline: MockOutline | null = null;

  if (requests === 2) {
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
