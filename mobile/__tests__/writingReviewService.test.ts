/**
 * Sentence-block review service tests (TASK-WJ-007).
 *
 * The injected `complete` seam is a fake: these pin the prompt contents, the
 * adaptive split-and-retry on contract violations, the merged per-sentence
 * coverage and the propagation of provider failures.
 */
import { LLMRequestError, OpenRouterResponseError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult, LLMClient } from '../src/serverless/types';
import {
  buildSentenceBlockUserPrompt,
  MAX_BLOCK_SPLIT_DEPTH,
  reviewAllSentenceBlocks,
  reviewSentenceBlock,
} from '../src/serverless/writingReview';
import { SENTENCE_REVIEW_SYSTEM_PROMPT } from '../src/writing/reviewParsing';

type Handler = (
  request: CompletionRequest,
  callIndex: number,
) => string | CompletionResult | Promise<string | CompletionResult>;

interface FakeClient extends LLMClient {
  requests: CompletionRequest[];
}

function fakeClient(handler: Handler): FakeClient {
  const requests: CompletionRequest[] = [];
  return {
    requests,
    async complete(request: CompletionRequest): Promise<CompletionResult> {
      const callIndex = requests.length;
      requests.push(request);
      const outcome = await handler(request, callIndex);
      if (typeof outcome === 'string') {
        return { text: outcome, model: 'fake-model', finishReason: 'stop', requestId: null };
      }
      return outcome;
    },
    streamCompletion() {
      throw new Error('streamCompletion is not used by the writing review service');
    },
    async listModels() {
      return [];
    },
  };
}

function userText(request: CompletionRequest): string {
  return request.messages.find(message => message.role === 'user')?.content ?? '';
}

function ownIndices(request: CompletionRequest): number[] {
  const indices: number[] = [];
  for (const match of userText(request).matchAll(/\[REVIEW\] #(\d+):/g)) {
    indices.push(Number(match[1]));
  }
  return indices;
}

function sentencePayload(indices: readonly number[], corrected = true): string {
  return JSON.stringify({
    sentences: indices.map(index => ({
      index,
      corrected: corrected ? `Corrected ${index}.` : '',
      rewrite: `Rewritten ${index}.`,
      issues: [],
    })),
  });
}

function narrate(count: number): string {
  return Array.from({ length: count }, (_, index) => `S${index}.`).join(' ');
}

describe('buildSentenceBlockUserPrompt (TASK-WJ-007)', () => {
  test('quotes the own sentences verbatim, adds neighbour context and the level', () => {
    const prompt = buildSentenceBlockUserPrompt({
      content: 'One. Two. Three. Four. Five.',
      block: {
        blockIndex: 0,
        ownStartIndex: 1,
        ownEndIndex: 2,
        startIndex: 0,
        endIndex: 3,
      },
      level: 'B1',
      topic: {
        title: 'A trip abroad',
        description: 'Describe a journey.',
        extra_prompt: 'Use the past tense.',
      },
    });

    expect(prompt).toContain('[REVIEW] #1: Two.');
    expect(prompt).toContain('[REVIEW] #2: Three.');
    expect(prompt).toContain('[CONTEXT] #0: One.');
    expect(prompt).toContain('[CONTEXT] #3: Four.');
    expect(prompt).not.toContain('#4: Five.');
    expect(prompt).toContain('level is B1');
    expect(prompt).toContain('A trip abroad');
    expect(prompt).toContain('Describe a journey.');
    expect(prompt).toContain('Use the past tense.');
    expect(prompt).toContain('<learner_context>');
  });

  test('an unknown level and no topic are described safely', () => {
    const prompt = buildSentenceBlockUserPrompt({
      content: 'One. Two.',
      block: {
        blockIndex: 0,
        ownStartIndex: 0,
        ownEndIndex: 1,
        startIndex: 0,
        endIndex: 1,
      },
      level: 'AUTO',
      topic: null,
    });
    expect(prompt).toContain('level is unknown');
    expect(prompt).not.toContain('<learner_context>');
  });
});

describe('reviewSentenceBlock (TASK-WJ-007)', () => {
  test('sends the JSON-only system prompt and returns the parsed reviews, raw text and model', async () => {
    const client = fakeClient(() =>
      JSON.stringify({
        sentences: [
          {
            index: 0,
            corrected: 'I went home.',
            rewrite: 'I headed home.',
            issues: [],
          },
        ],
      }),
    );

    const result = await reviewSentenceBlock(client, {
      content: 'I go home.',
      block: {
        blockIndex: 0,
        ownStartIndex: 0,
        ownEndIndex: 0,
        startIndex: 0,
        endIndex: 0,
      },
      level: 'A2',
    });

    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]?.messages[0]).toEqual({
      role: 'system',
      content: SENTENCE_REVIEW_SYSTEM_PROMPT,
    });
    expect(result.reviews.map(review => review.index)).toEqual([0]);
    expect(result.model).toBe('fake-model');
    expect(result.rawText).toContain('"I went home."');
  });
});

describe('reviewAllSentenceBlocks (TASK-WJ-007)', () => {
  test('a clean single-block writing needs exactly one request', async () => {
    const client = fakeClient(request => sentencePayload(ownIndices(request)));
    const onBlock = jest.fn();

    const result = await reviewAllSentenceBlocks(client, {
      content: narrate(4),
      level: 'B1',
      onBlock,
    });

    expect(client.requests).toHaveLength(1);
    expect(result.blocks).toHaveLength(1);
    expect(result.reviews.map(review => review.index)).toEqual([0, 1, 2, 3]);
    expect(onBlock).toHaveBeenCalledTimes(1);
    expect(onBlock.mock.calls[0]?.[0]).toMatchObject({
      blockIndex: 0,
      ownStartIndex: 0,
      ownEndIndex: 3,
    });
  });

  test('a multi-block writing covers every sentence exactly once after merge', async () => {
    const client = fakeClient(request => sentencePayload(ownIndices(request)));

    const result = await reviewAllSentenceBlocks(client, {
      content: narrate(12),
      level: 'B2',
    });

    expect(result.blocks).toHaveLength(3);
    expect(client.requests).toHaveLength(3);
    expect(result.reviews.map(review => review.index)).toEqual(
      Array.from({ length: 12 }, (_, index) => index),
    );
    expect(new Set(result.reviews.map(review => review.index)).size).toBe(12);
    expect(result.blocks.flatMap(block => block.calls)).toHaveLength(3);
  });

  test('a block whose first response is missing data is split and retried', async () => {
    const client = fakeClient((request, callIndex) => {
      const indices = ownIndices(request);
      // The first top-level block (0–2) answers only its first sentence.
      if (callIndex === 0) {
        return sentencePayload(indices.slice(0, 1));
      }
      return sentencePayload(indices);
    });
    const onBlock = jest.fn();

    const result = await reviewAllSentenceBlocks(client, {
      content: narrate(6),
      level: 'B1',
      onBlock,
    });

    expect(client.requests).toHaveLength(4);
    const [firstBlock, secondBlock] = result.blocks;
    expect(firstBlock?.calls).toHaveLength(3);
    expect(firstBlock?.calls.map(call => [call.ownStartIndex, call.ownEndIndex])).toEqual([
      [0, 2],
      [0, 1],
      [2, 2],
    ]);
    expect(secondBlock?.calls).toHaveLength(1);
    expect(result.reviews.map(review => review.index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(onBlock).toHaveBeenCalledTimes(2);
  });

  test('the split depth is bounded and a still-incomplete block raises a response error', async () => {
    const client = fakeClient(() => {
      // Every reply echoes an index outside the requested own range, so no
      // block can ever validate and the adaptive split must eventually stop.
      return sentencePayload([999]);
    });

    await expect(
      reviewAllSentenceBlocks(client, { content: narrate(3), level: 'B1' }),
    ).rejects.toBeInstanceOf(OpenRouterResponseError);
    expect(MAX_BLOCK_SPLIT_DEPTH).toBe(2);
    expect(client.requests.length).toBeLessThanOrEqual(2 ** (MAX_BLOCK_SPLIT_DEPTH + 1));
  });

  test('an unparseable reply is also retried by splitting', async () => {
    const client = fakeClient((request, callIndex) =>
      callIndex === 0 ? 'not JSON at all' : sentencePayload(ownIndices(request)),
    );

    const result = await reviewAllSentenceBlocks(client, {
      content: narrate(3),
      level: 'B1',
    });

    expect(client.requests).toHaveLength(3);
    expect(result.reviews.map(review => review.index)).toEqual([0, 1, 2]);
    // The failed top-level request produced no usable call; both halves did.
    expect(result.blocks[0]?.calls).toHaveLength(2);
  });

  test('a single incomplete sentence cannot split and raises a response error', async () => {
    const client = fakeClient(() => sentencePayload([0], false));

    await expect(
      reviewAllSentenceBlocks(client, { content: 'Only one.', level: 'A1' }),
    ).rejects.toBeInstanceOf(OpenRouterResponseError);
    expect(client.requests).toHaveLength(1);
  });

  test('a provider failure propagates unchanged instead of splitting', async () => {
    const failure = new LLMRequestError('network down');
    const client = fakeClient(() => {
      throw failure;
    });

    await expect(
      reviewAllSentenceBlocks(client, { content: narrate(3), level: 'B1' }),
    ).rejects.toBe(failure);
    expect(client.requests).toHaveLength(1);
  });

  test('empty content makes no request', async () => {
    const client = fakeClient(() => sentencePayload([0]));
    const result = await reviewAllSentenceBlocks(client, { content: '   ', level: 'B1' });
    expect(client.requests).toHaveLength(0);
    expect(result).toEqual({ reviews: [], blocks: [] });
  });
});
