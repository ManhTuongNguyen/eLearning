/**
 * AI-chosen writing situation service.
 *
 * One completion invents a brand-new situation as a single piece of text: a
 * "title" that describes a concrete situation to write about. It has the same
 * one-section shape as the daily situation, so an AI situation is used directly
 * as the writing prompt without a separate situation field. The service
 * deliberately sees nothing about the learner's past situations: every call must
 * propose a fresh one. Storage (the topic row) and the AI-call audit belong to
 * the caller, and `client.complete` is the only seam.
 */
import type { EnglishLevel } from '../api/profile';
import { extractJsonObject } from '../writing/reviewParsing';
import { OpenRouterResponseError } from './errors';
import type { LLMClient } from './types';

/**
 * System instruction: one fresh situation as JSON only. The learner's level
 * arrives in the user turn.
 */
export function buildTopicSystemPrompt(): string {
  return [
    'You invent one writing situation for a learner of English in an',
    'English-learning application. The situation must describe a concrete, everyday',
    'setting and invite the learner to write a few sentences about it. Match the',
    "vocabulary and grammar to the learner's stated CEFR level.",
    'Respond with ONLY one JSON object and nothing else, using exactly this shape:',
    '{"title": "<one or two sentences describing what to write about>"}',
    'Keep the title under 40 words. Do not include instructions about length,',
    'grammar or scoring — only the situation to write about. Use English only.',
  ].join('\n');
}

/** Inputs for one generated situation. */
export interface GenerateWritingTopicInput {
  level: EnglishLevel;
}

/** One generated situation plus the audit data the caller can persist. */
export interface GeneratedWritingTopic {
  /** The single visible section: a prompt-style situation title. */
  title: string;
  rawText: string;
  model: string;
}

/** Compose the user turn: the learner level and the fresh-situation instruction. */
export function buildTopicUserPrompt(input: GenerateWritingTopicInput): string {
  const parts: string[] = [];

  if (input.level === 'AUTO') {
    parts.push("The learner's English level is unknown; pick a broadly accessible level.");
  } else {
    parts.push(
      `The learner's English level is ${input.level} (CEFR). Pitch the situation at that level.`,
    );
  }

  parts.push(
    'Invent a brand-new situation the learner has never seen before. Do not assume ' +
      'anything about situations or prompts they have used in the past.',
  );

  return parts.join('\n\n');
}

function stripCodeFence(text: string): string {
  const match = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n```$/.exec(text);
  return match?.[1] ? match[1].trim() : text;
}

function titleFromValue(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const title = (value as Record<string, unknown>).title;
  if (typeof title !== 'string') {
    return null;
  }
  return title.trim() || null;
}

/**
 * Decode a generated topic from a JSON object with a non-empty `title`
 * (fenced or prose-wrapped JSON is tolerated). Older payloads may also carry a
 * `description`; it is ignored because an AI topic has exactly one section. A
 * bare non-JSON string is accepted as a title-only topic; anything else —
 * empty text, a JSON object without a usable title, a truncated JSON
 * container — raises {@link OpenRouterResponseError}.
 */
export function parseGeneratedTopic(raw: string): { title: string } {
  const text = raw.trim();
  if (!text) {
    throw new OpenRouterResponseError('Topic response was empty.', null);
  }

  let parsed: unknown;
  let hasJson = false;
  try {
    parsed = JSON.parse(text);
    hasJson = true;
  } catch {
    parsed = extractJsonObject(text);
    hasJson = parsed !== null;
  }

  if (hasJson) {
    const title = titleFromValue(parsed);
    if (!title) {
      throw new OpenRouterResponseError(
        "Topic response is not a JSON object with a non-empty 'title' string.",
        null,
      );
    }
    return { title };
  }

  // A bare topic string that is not JSON. Reject a truncated JSON container
  // (models sometimes cut off mid-object) instead of showing it as the title.
  const bare = stripCodeFence(text);
  if (!bare || bare.startsWith('{') || bare.startsWith('[')) {
    throw new OpenRouterResponseError('Topic response was not a usable topic.', null);
  }
  return { title: bare };
}

/**
 * Generate one writing situation through the injected client and return it with
 * the raw text and responding model.
 */
export async function generateWritingTopic(
  client: LLMClient,
  input: GenerateWritingTopicInput,
): Promise<GeneratedWritingTopic> {
  const response = await client.complete({
    messages: [
      { role: 'system', content: buildTopicSystemPrompt() },
      { role: 'user', content: buildTopicUserPrompt(input) },
    ],
  });

  const parsed = parseGeneratedTopic(response.text);
  return { ...parsed, rawText: response.text, model: response.model };
}
