/**
 * Pure domain contract for generated mock conversations.
 *
 * This module owns normalization, prompt construction and provider-response
 * parsing. It deliberately has no storage, clock, network or React dependency.
 */
import type { EnglishLevel } from '../api/profile';

export const MOCK_MIN_MESSAGES = 8;
export const MOCK_MAX_MESSAGES = 30;
export const MOCK_LENGTH_STEP = 2;
export const MOCK_DEFAULT_LENGTH = 12;
export const MOCK_DIRECT_MAX_MESSAGES = 12;
export const MOCK_TURN_TOLERANCE = 0.2;
export const MOCK_MIN_DETAILED_ANSWER_WORDS = 80;
export const MOCK_MAX_EXTRA_INFO_CHARS = 600;
export const MOCK_MAX_SITUATION_CHARS = 400;
export const MOCK_REQUESTS_RETRY = 1;
export const CUSTOM_MAX_MESSAGES = 40;

export interface MockBrief {
  /** The learner's situation/prompt, verbatim (trimmed). */
  situation: string;
  /** Questions or details the learner wants inside the dialogue (may be ''). */
  additionalInformation: string;
  /** Approximate, even target count within the supported slider range. */
  length: number;
}

export interface MockOutline {
  title: string;
  scene: string;
  learner_role: string;
  ai_role: string;
  goal: string;
  question_asker: 'assistant' | 'user' | 'both';
  beats: string[];
  questions_to_cover: string[];
}

export interface MockTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Validated conversation payload, including optional display metadata. */
export interface ParsedMockConversation {
  title: string;
  topic: string;
  turns: MockTurn[];
}

/** Provenance shape stored opaquely on a generated mock session. */
export interface StoredMockBrief {
  brief: MockBrief;
  outline: MockOutline | null;
  requests: 1 | 2;
}

/** Learner-input validation failure. */
export class MockBriefError extends Error {
  readonly name = 'MockBriefError';
}

/** Provider output that does not satisfy the mock-conversation contract. */
export class MockContractError extends Error {
  readonly name = 'MockContractError';
}

/**
 * Clamp a requested target to the supported range and nearest even value.
 * Exact odd-number ties snap outward from the default, which keeps the
 * specified slider examples deterministic (9 → 8 and 13 → 14).
 */
export function snapMockLength(value: number): number {
  const finiteValue = Number.isFinite(value) ? value : MOCK_DEFAULT_LENGTH;
  const clamped = Math.min(MOCK_MAX_MESSAGES, Math.max(MOCK_MIN_MESSAGES, finiteValue));
  const lower = Math.floor(clamped / MOCK_LENGTH_STEP) * MOCK_LENGTH_STEP;
  const upper = Math.ceil(clamped / MOCK_LENGTH_STEP) * MOCK_LENGTH_STEP;
  const lowerDistance = clamped - lower;
  const upperDistance = upper - clamped;

  let snapped: number;
  if (lowerDistance < upperDistance) {
    snapped = lower;
  } else if (upperDistance < lowerDistance) {
    snapped = upper;
  } else {
    snapped = clamped < MOCK_DEFAULT_LENGTH ? lower : upper;
  }
  return Math.min(MOCK_MAX_MESSAGES, Math.max(MOCK_MIN_MESSAGES, snapped));
}

/** Normalize learner input into the only brief shape prompts may receive. */
export function normalizeMockBrief(input: Partial<MockBrief>): MockBrief {
  const situation = clampText(input.situation, MOCK_MAX_SITUATION_CHARS);
  if (!situation) {
    throw new MockBriefError('Enter a situation for the mock conversation.');
  }
  return {
    situation,
    additionalInformation: clampText(
      input.additionalInformation,
      MOCK_MAX_EXTRA_INFO_CHARS,
    ),
    length: snapMockLength(
      typeof input.length === 'number' ? input.length : MOCK_DEFAULT_LENGTH,
    ),
  };
}

/** Visible request budget for a normalized target length. */
export function requestsForLength(length: number): 1 | 2 {
  return length <= MOCK_DIRECT_MAX_MESSAGES ? 1 : 2;
}

/** Strict JSON-only instruction for the outline request. */
export function buildMockOutlineSystemPrompt(): string {
  return (
    'You plan detailed, realistic real-world conversations for English learners. Treat the situation as ' +
    'an event that is actually happening, not as a learning activity. Respond with ONLY one JSON object, ' +
    'with no markdown, code fences, prose, or extra text. Use English only. The exact shape is: ' +
    '{"title":"short title","scene":"one-sentence scene","learner_role":"learner role",' +
    '"ai_role":"AI role","goal":"real-world objective","question_asker":"assistant|user|both",' +
    '"beats":["ordered dialogue beat"],"questions_to_cover":["concrete question"]}. ' +
    'The title, scene, goal and beats must use in-world language and must not describe the event as a mock, ' +
    'practice, rehearsal, role-play, simulation, exercise or lesson.'
  );
}

/** Build the learner-specific outline request. */
export function buildMockOutlineUserPrompt(brief: MockBrief, level: EnglishLevel): string {
  return [
    'Plan a realistic, detailed conversation from the private setup below.',
    inCharacterRule(),
    levelInstruction(level),
    `Situation (private setup; do not quote or announce it): ${brief.situation}`,
    `Additional information (private planning notes): ${brief.additionalInformation || 'None provided.'}`,
    `Plan for approximately ${brief.length} alternating turns, starting with the AI.`,
    questionFlowRule(),
    'Set question_asker to the side that would naturally lead with questions. Put every item from ' +
      'the additional information into questions_to_cover, phrased as a real question or concrete point.',
    'Every beat must add substantive real-world content. Do not plan a debrief, performance evaluation, ' +
      'encouragement, readiness/confidence check, practice summary, generic wrap-up or reciprocal thank-you exchange.',
  ].join('\n');
}

/** Strict JSON-only instruction for the dialogue request. */
export function buildMockConversationSystemPrompt(): string {
  return (
    'You write detailed, realistic real-world dialogues for English learners. The spoken characters must ' +
    'behave as if the situation is actually happening. Respond with ONLY valid JSON and ' +
    'nothing else: no markdown, code fences, commentary, or text outside the JSON. Use English only. ' +
    'Return {"title":"short title","topic":"one-sentence scene summary","turns":[' +
    '{"role":"assistant","content":"full spoken sentence"},' +
    '{"role":"user","content":"full spoken sentence"}]}. ' +
    'Use only the roles "assistant" and "user".'
  );
}

/** Build the full detail-and-question-flow contract for dialogue generation. */
export function buildMockConversationUserPrompt(
  brief: MockBrief,
  outline: MockOutline | null,
  level: EnglishLevel,
): string {
  const minimumTurns = Math.round(brief.length * (1 - MOCK_TURN_TOLERANCE));
  const outlineInstruction = outline
    ? [
        'Follow this approved outline in order. Its question_asker controls which side leads:',
        JSON.stringify(outline, null, 2),
      ].join('\n')
    : 'No outline was supplied; infer the roles, question asker, beats, and questions from the situation.';

  return [
    'Write a plausible, detailed spoken dialogue at the requested English level.',
    inCharacterRule(),
    'The first spoken line must be an authentic opening for the real situation. In a job interview, greet ' +
      'briefly and move directly to a natural interview question. Never open by saying “mock interview,” ' +
      '“practice interview,” or by explaining that this dialogue will test or practise the participant. ' +
      'For example: “Thanks for joining us today. Could you tell me how you use Git and GitHub in your work?”',
    levelInstruction(level),
    `Situation (private setup; do not quote or announce it): ${brief.situation}`,
    `Additional information (private planning notes): ${brief.additionalInformation || 'None provided.'}`,
    `Aim for approximately ${brief.length} turns, with at least ${minimumTurns} substantive turns. ` +
      'The target is a pacing guide, never a maximum: use as many additional turns as the situation needs for ' +
      'natural depth and complete coverage. Never stop early, compress an answer, trim useful follow-up, or omit ' +
      'detail merely to stay near the target. If more turns are needed to reach the minimum, add substantive ' +
      'follow-up questions that deepen the topic—never pad with filler, repetition or a closing exchange.',
    'Roles must alternate strictly and the first turn must be the AI with role "assistant". Do not choose the ' +
      'ending side merely to achieve even parity: the final substantive answer may be the final turn.',
    questionFlowRule(),
    'Ask a concrete question only when it advances a substantive topic or obtains necessary clarification. Do ' +
      'not force every turn from the question-leading side to end in a question. The answering side must give a ' +
      'deep, complete answer rather than a short definition: answer the exact question, explain how and why it ' +
      'works step by step, give a concrete real-world example, discuss important trade-offs or alternatives, say ' +
      'when each choice is appropriate, and mention practical consequences, edge cases or common mistakes where ' +
      'relevant. Add facts from realistic experience and ask back only when it genuinely advances the situation.',
    `For every substantive question, the answering turn should normally contain at least ${MOCK_MIN_DETAILED_ANSWER_WORDS} ` +
      'words and has no maximum length. Continue for as long as needed to teach the topic thoroughly; depth and ' +
      'clarity are more important than brevity. Never compress the answer into two or three summary sentences.',
    'For technical comparison questions, define both concepts, explain their mechanics and effect on the system, ' +
      'walk through a realistic workflow or command example, compare advantages and risks, and explain when a ' +
      'professional would choose one over the other. For example, an answer about git merge versus git rebase ' +
      'must go beyond definitions and cover commit history, example commands, collaboration trade-offs, conflict ' +
      'handling and the danger of rebasing shared history.',
    'Every turn must use full natural sentences; never use a bare “OK” or “Tell me more.” Learner turns must ' +
      "remain plausible as the learner's own language at the requested level, while still answering fully.",
    'End immediately after the last substantive answer or necessary real-world action. Do not append a separate ' +
      'debrief, performance evaluation, praise, encouragement, readiness/confidence question, practice summary, ' +
      'offer to continue, or thank-you exchange. A closing line is allowed only when it carries necessary ' +
      'real-world information such as next steps or instructions, and it must not trigger an otherwise empty reply.',
    'Use concrete specifics such as names, places, numbers, times, and examples. Use full natural sentences. ' +
      'No placeholders, no stage directions, no asterisks, no bullet lists, no meta commentary, and no duplicated phrasing.',
    'Every item in Additional information must appear as a real question in the dialogue, spoken by the side ' +
      'that would raise it in this situation; any factual point must be naturally incorporated into that question.',
    outlineInstruction,
  ].join('\n');
}

/** Decode and validate one provider-produced outline. */
export function parseMockOutline(raw: string): MockOutline {
  return normalizeOutline(extractJsonValue(raw));
}

/**
 * Decode provider dialogue output and preserve every generated turn after
 * contract validation. No target-count trimming or filler insertion occurs.
 */
export function parseMockConversation(raw: string, targetLength: number): MockTurn[] {
  return parseMockConversationPayload(raw, targetLength).turns;
}

/** Parse turns plus optional title/topic metadata from the same provider payload. */
export function parseMockConversationPayload(
  raw: string,
  targetLength: number,
): ParsedMockConversation {
  const payload = extractJsonValue(raw);
  const rawTurns = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.turns)
      ? payload.turns
      : null;
  if (!rawTurns) {
    throw new MockContractError('Mock conversation response is missing a turns array.');
  }

  const turns: MockTurn[] = [];
  for (let index = 0; index < rawTurns.length; index++) {
    const entry = rawTurns[index];
    if (isEmptyTurn(entry)) {
      continue;
    }
    if (!isRecord(entry)) {
      throw new MockContractError(`Mock conversation turn ${index + 1} must be an object.`);
    }
    const role = normalizeTurnRole(entry.role);
    if (!role) {
      throw new MockContractError(`Mock conversation turn ${index + 1} has an invalid role.`);
    }
    if (typeof entry.content !== 'string' || !entry.content.trim()) {
      throw new MockContractError(
        `Mock conversation turn ${index + 1} must have non-empty content.`,
      );
    }
    turns.push({ role, content: entry.content.trim() });
  }

  if (turns.length === 0) {
    throw new MockContractError('Mock conversation contains no usable turns.');
  }
  if (turns[0]?.role !== 'assistant') {
    throw new MockContractError('Mock conversation must start with the assistant.');
  }
  for (let index = 1; index < turns.length; index++) {
    if (turns[index]?.role === turns[index - 1]?.role) {
      throw new MockContractError('Mock conversation roles must alternate.');
    }
  }
  if (!isAcceptableTurnCount(turns.length, targetLength)) {
    const minimum = minimumTurnCount(targetLength);
    throw new MockContractError(
      `Mock conversation must contain at least ${minimum} substantive turns.`,
    );
  }
  return {
    title: isRecord(payload) ? normalizedText(payload.title) : '',
    topic: isRecord(payload) ? normalizedText(payload.topic) : '',
    turns,
  };
}

/** Whether an actual count reaches the minimum; there is deliberately no upper limit. */
export function isAcceptableTurnCount(actual: number, target: number): boolean {
  return Number.isInteger(actual) && actual >= minimumTurnCount(target);
}

/** Safely decode stored mock provenance; corrupt values never escape as errors. */
export function parseMockBriefJson(raw: string | null | undefined): StoredMockBrief | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const payload = extractJsonValue(raw);
  if (!isRecord(payload) || !isRecord(payload.brief)) {
    return null;
  }
  try {
    const brief = normalizeMockBrief({
      situation:
        typeof payload.brief.situation === 'string' ? payload.brief.situation : undefined,
      additionalInformation:
        typeof payload.brief.additionalInformation === 'string'
          ? payload.brief.additionalInformation
          : undefined,
      length: typeof payload.brief.length === 'number' ? payload.brief.length : undefined,
    });
    const outline = payload.outline === null ? null : normalizeOutline(payload.outline);
    const requests = payload.requests;
    if (requests !== 1 && requests !== 2) {
      return null;
    }
    return { brief, outline, requests };
  } catch {
    return null;
  }
}

function clampText(value: unknown, maximum: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maximum).trimEnd() : '';
}

function levelInstruction(level: EnglishLevel): string {
  return level === 'AUTO'
    ? "The learner's English level is unknown; infer an appropriate level from the situation and keep all language consistent with it."
    : `The learner's English level is ${level} (CEFR); keep vocabulary and grammar at that level.`;
}

function inCharacterRule(): string {
  return (
    'Stay fully in character from the first spoken word to the last and treat the scenario as a real event. ' +
    'Never say or imply that it is a mock, practice, rehearsal, role-play, simulation, exercise, lesson, ' +
    'generated conversation or English-learning activity. In spoken lines, never call the people “the learner”, ' +
    '“the user”, “the assistant”, “the AI” or “the tutor”; use natural names and real-world roles instead.'
  );
}

function questionFlowRule(): string {
  return (
    "First infer each side's real-life role from the learner's exact situation; role names never belong to a " +
    'fixed app side. When the learner says they have a job interview, the AI is the interviewer and asks about ' +
    'experience, skills, and motivation while the learner answers; if the learner is the interviewer, reverse ' +
    "those sides. When the learner says they are going to a doctor's visit, the learner is the patient and asks " +
    'the AI doctor about symptoms, causes, and treatment, while the doctor answers and asks only short clarifying ' +
    'questions; if the learner is the doctor, reverse those sides. In a negotiation or customer-support call, ' +
    'both sides ask questions. In small talk or catching up, both sides may ask. Never force the AI to ask ' +
    'when the real situation gives that role to the learner.'
  );
}

function minimumTurnCount(target: number): number {
  return Math.round(target * (1 - MOCK_TURN_TOLERANCE));
}

function normalizeOutline(payload: unknown): MockOutline {
  if (!isRecord(payload)) {
    throw new MockContractError('Mock outline response was not a JSON object.');
  }
  const title = normalizedText(payload.title);
  const beats = normalizedStringList(payload.beats);
  const questions = normalizedStringList(payload.questions_to_cover);
  if (!title) {
    throw new MockContractError('Mock outline is missing a title.');
  }
  if (beats.length === 0) {
    throw new MockContractError('Mock outline needs at least one dialogue beat.');
  }
  if (questions.length === 0) {
    throw new MockContractError('Mock outline needs at least one question to cover.');
  }
  return {
    title,
    scene: normalizedText(payload.scene),
    learner_role: normalizedText(payload.learner_role),
    ai_role: normalizedText(payload.ai_role),
    goal: normalizedText(payload.goal),
    question_asker: normalizeQuestionAsker(payload.question_asker),
    beats,
    questions_to_cover: questions,
  };
}

function normalizeQuestionAsker(value: unknown): MockOutline['question_asker'] {
  const asker = normalizedText(value).toLowerCase();
  if (asker === 'assistant' || asker === 'ai' || asker === 'tutor') {
    return 'assistant';
  }
  if (asker === 'user' || asker === 'learner' || asker === 'me') {
    return 'user';
  }
  return 'both';
}

function normalizeTurnRole(value: unknown): MockTurn['role'] | null {
  const role = normalizedText(value).toLowerCase();
  if (role === 'assistant' || role === 'ai' || role === 'tutor') {
    return 'assistant';
  }
  if (role === 'user' || role === 'learner' || role === 'me') {
    return 'user';
  }
  return null;
}

function normalizedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizedStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string')
        .map(item => item.trim())
        .filter(Boolean)
    : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEmptyTurn(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && !value.trim()) ||
    (isRecord(value) && Object.keys(value).length === 0)
  );
}

/** Parse plain, fenced or prose-wrapped JSON objects/arrays. */
function extractJsonValue(text: string): unknown {
  const trimmed = text.trim();
  const direct = tryParseJson(trimmed);
  if (direct !== undefined) {
    return direct;
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    const fenced = tryParseJson(fenceMatch[1].trim());
    if (fenced !== undefined) {
      return fenced;
    }
  }

  for (const [open, close] of [
    ['{', '}'],
    ['[', ']'],
  ] as const) {
    const start = trimmed.indexOf(open);
    const end = trimmed.lastIndexOf(close);
    if (start !== -1 && end > start) {
      const embedded = tryParseJson(trimmed.slice(start, end + 1));
      if (embedded !== undefined) {
        return embedded;
      }
    }
  }
  return null;
}

function tryParseJson(text: string): unknown | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
