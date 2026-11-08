/**
 * Overall writing review service tests (TASK-WJ-008).
 *
 * The injected `complete` seam is a fake: these pin the §2.5 parser, the
 * contract violations, the tolerant JSON extraction, the reach-level ladder and
 * the grounding data carried by the user prompt.
 */
import { OpenRouterResponseError } from '../src/serverless/errors';
import type { CompletionRequest, CompletionResult, LLMClient } from '../src/serverless/types';
import {
  buildOverallReviewUserPrompt,
  nextCefrLevel,
  OVERALL_REVIEW_SYSTEM_PROMPT,
  parseOverallReview,
  reviewWritingOverall,
} from '../src/serverless/writingOverallReview';
import type { WritingSentenceReview } from '../src/writing/types';

const OVERALL = {
  estimated_level: 'B1',
  level_confidence: 'medium',
  level_rationale: 'Connected sentences with mostly accurate past tense.',
  summary: 'Clear and easy to follow.',
  strengths: ['Clear structure'],
  weaknesses: ['Tense consistency'],
  recurring_errors: [
    { type: 'articles', note: "Missing 'the' before specific nouns", example: 'I go to school' },
  ],
  grammar_notes: ['Past simple needs irregular forms.'],
  vocabulary_notes: ['Try more precise verbs.'],
  coherence_notes: ['Link ideas with time markers.'],
  next_steps: ['Write five past-tense sentences.'],
  encouragement: 'You are making steady progress.',
  level_plus_paragraph: 'Yesterday, I made my way to school as I usually do.',
  level_plus_explanation: 'Same idea with a richer verb and connector.',
  suggested_prompts: ['Describe a memorable journey.'],
};

const SENTENCE_REVIEW: WritingSentenceReview = {
  index: 0,
  corrected: 'I went to school yesterday.',
  rewrite: 'Yesterday I headed to school as usual.',
  issues: [
    {
      type: 'tense',
      wrong: 'go',
      suggestion: 'went',
      explanation: 'The action happened yesterday.',
      rule: 'past simple for finished actions',
    },
  ],
  vocabulary_upgrades: [{ from: 'go', to: 'head to', reason: 'more natural' }],
  naturalness: { level: 'slightly_unnatural', note: 'Wrong tense.' },
  coherence: { note: 'Good link.' },
  register: 'neutral',
  rewrite_reason: 'Keeps the meaning.',
  major_change: false,
};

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
      throw new Error('streamCompletion is not used by the overall review service');
    },
    async listModels() {
      return [];
    },
  };
}

describe('OVERALL_REVIEW_SYSTEM_PROMPT (TASK-WJ-008)', () => {
  test('is JSON-only and carries the §2.5 shape', () => {
    expect(OVERALL_REVIEW_SYSTEM_PROMPT).toContain('ONLY one JSON object');
    for (const field of [
      'estimated_level',
      'level_confidence',
      'level_rationale',
      'summary',
      'strengths',
      'weaknesses',
      'recurring_errors',
      'grammar_notes',
      'vocabulary_notes',
      'coherence_notes',
      'next_steps',
      'encouragement',
      'level_plus_paragraph',
      'level_plus_explanation',
      'suggested_prompts',
    ]) {
      expect(OVERALL_REVIEW_SYSTEM_PROMPT).toContain(`"${field}"`);
    }
  });

  test('targets one sub-level above the estimate, capped at C2', () => {
    expect(OVERALL_REVIEW_SYSTEM_PROMPT).toContain('one sub-level ABOVE that estimate');
    expect(OVERALL_REVIEW_SYSTEM_PROMPT).toContain('C2→C2');
    expect(nextCefrLevel('A1')).toBe('A2');
    expect(nextCefrLevel('A2')).toBe('B1');
    expect(nextCefrLevel('B1')).toBe('B2');
    expect(nextCefrLevel('B2')).toBe('C1');
    expect(nextCefrLevel('C1')).toBe('C2');
    expect(nextCefrLevel('C2')).toBe('C2');
  });
});

describe('buildOverallReviewUserPrompt (TASK-WJ-008)', () => {
  test('quotes the writing verbatim and includes the level and findings', () => {
    const prompt = buildOverallReviewUserPrompt({
      content: 'I go to school yesterday. It was fun.',
      level: 'A2',
      sentenceReviews: [SENTENCE_REVIEW],
    });

    expect(prompt).toContain('I go to school yesterday. It was fun.');
    expect(prompt).toContain('level is A2');
    expect(prompt).toContain('Sentence 0');
    expect(prompt).toContain('"go" → "went"');
    expect(prompt).toContain('past simple for finished actions');
    expect(prompt).toContain('"head to"');
    expect(prompt).toContain('<learner_writing>');
  });

  test('handles an unknown level and no findings', () => {
    const prompt = buildOverallReviewUserPrompt({
      content: 'Short text.',
      level: 'AUTO',
      sentenceReviews: [],
    });
    expect(prompt).toContain('level is unknown');
    expect(prompt).toContain('No per-sentence findings were recorded.');
  });
});

describe('parseOverallReview (TASK-WJ-008)', () => {
  test('parses every field of a valid response', () => {
    expect(parseOverallReview(JSON.stringify(OVERALL))).toEqual(OVERALL);
  });

  test('tolerates JSON in fences and surrounded by prose', () => {
    expect(parseOverallReview(`\`\`\`json\n${JSON.stringify(OVERALL)}\n\`\`\``)).toEqual(OVERALL);
    expect(parseOverallReview(`Here it is:\n${JSON.stringify(OVERALL)}\nEnjoy!`)).toEqual(OVERALL);
  });

  test('ignores unknown extra fields', () => {
    const parsed = parseOverallReview(
      JSON.stringify({ ...OVERALL, internal_score: 99, model_note: 'ignore me' }),
    );
    expect(parsed).toEqual(OVERALL);
    expect('internal_score' in parsed).toBe(false);
  });

  test('defaults suggested_prompts and other optional lists to empty', () => {
    const parsed = parseOverallReview(
      JSON.stringify({ estimated_level: 'A2', summary: 'Good start.' }),
    );
    expect(parsed.suggested_prompts).toEqual([]);
    expect(parsed.strengths).toEqual([]);
    expect(parsed.recurring_errors).toEqual([]);
    expect(parsed.level_confidence).toBe('medium');
  });

  test('a missing or invalid estimated_level is a contract violation', () => {
    expect(() => parseOverallReview(JSON.stringify({ summary: 'Fine.' }))).toThrow(
      OpenRouterResponseError,
    );
    expect(() =>
      parseOverallReview(JSON.stringify({ estimated_level: 'Z9', summary: 'Fine.' })),
    ).toThrow(OpenRouterResponseError);
  });

  test('a missing or empty summary is a contract violation', () => {
    expect(() => parseOverallReview(JSON.stringify({ estimated_level: 'B1' }))).toThrow(
      OpenRouterResponseError,
    );
    expect(() =>
      parseOverallReview(JSON.stringify({ estimated_level: 'B1', summary: '   ' })),
    ).toThrow(OpenRouterResponseError);
  });

  test('a non-object payload is a contract violation', () => {
    expect(() => parseOverallReview('not json')).toThrow(OpenRouterResponseError);
    expect(() => parseOverallReview('[1, 2, 3]')).toThrow(OpenRouterResponseError);
  });
});

describe('reviewWritingOverall (TASK-WJ-008)', () => {
  test('sends the system and user prompts and returns the review plus audit data', async () => {
    const client = fakeClient(JSON.stringify(OVERALL));
    const input = {
      content: 'I go to school yesterday.',
      level: 'A2' as const,
      sentenceReviews: [SENTENCE_REVIEW],
    };

    const result = await reviewWritingOverall(client, input);

    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]?.messages[0]).toEqual({
      role: 'system',
      content: OVERALL_REVIEW_SYSTEM_PROMPT,
    });
    const user = client.requests[0]?.messages[1]?.content ?? '';
    expect(user).toContain('I go to school yesterday.');
    expect(result.review).toEqual(OVERALL);
    expect(result.model).toBe('fake-model');
    expect(result.rawText).toBe(JSON.stringify(OVERALL));
  });
});
