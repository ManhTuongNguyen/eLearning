/**
 * Serverless speaking-practice text generation.
 *
 * The karaoke screen turns a learner input (a topic, a list of questions or
 * an already-written passage) plus a session length in minutes into a plain
 * reading-aloud text through ONE completion against the user's own provider
 * (same registry seam as topic generation — ROADMAP Rule 9: nothing touches
 * the backend). The response is plain prose, deliberately not JSON: the
 * display layer re-spaces it into short lines itself, so a malformed
 * response costs only a degraded experience, and only the empty case is
 * fatal.
 */
import type { EnglishLevel } from '../api/profile';
import type { SqlDriver } from '../db/driver';
import { getLearningProfile } from '../db/profileStore';
import { OpenRouterResponseError } from './errors';
import type { CompletionRequest, CompletionResult } from './types';

/**
 * System instruction demanding the practice text itself and nothing else.
 * Plain prose, no furniture: the text is read aloud while it scrolls, so
 * titles, markdown and stage directions would all end up spoken.
 */
export const SPEAKING_PRACTICE_SYSTEM_PROMPT =
  'You write reading-aloud practice material for an English-learning app. ' +
  'The learner reads the text aloud while it slowly scrolls on the screen. ' +
  'Respond with ONLY the practice text itself: plain prose, no title, no ' +
  'markdown, no numbering, no stage directions, no explanations. Separate ' +
  'paragraphs with one blank line.';

/** Words per minute of comfortable read-aloud speech (prompt sizing basis). */
export const WORDS_PER_MINUTE = 140;

/** Inputs for one speaking-text generation. */
export interface SpeakingPracticeInput {
  /** Topic idea, question list or the learner's own passage; may be blank. */
  material: string;
  /** Target session length in minutes; drives the generated word budget. */
  minutes: number;
}

/** A generated practice text split into centered display paragraphs. */
export interface SpeakingPracticeText {
  /** The full generated text, trimmed. */
  text: string;
  /** Display blocks split on blank lines, in order, ready for display. */
  paragraphs: string[];
}

/** Narrow seam over the client so tests can inject completions directly. */
export type CompleteFn = (request: CompletionRequest) => Promise<CompletionResult>;

/**
 * Compose the user-turn instruction from level, material and minutes. The
 * word budget scales linearly with the requested minutes; the material is
 * used either as the subject of the text (topic/questions) or, when it
 * already reads like a passage, as the practice text itself after a light
 * grammar smoothing.
 */
export function buildSpeakingPracticeUserPrompt(
  level: EnglishLevel,
  material: string,
  minutes: number,
): string {
  const parts = [
    `Write a text the learner will read aloud to fill about ${minutes} ` +
      `minutes of speaking. A comfortable reading-aloud pace is about ` +
      `${WORDS_PER_MINUTE} words per minute, so aim for roughly ` +
      `${minutes * WORDS_PER_MINUTE} words. Use a warm, everyday register.`,
  ];
  if (level === 'AUTO') {
    parts.push(
      "The learner's English level is unknown; infer an appropriate level " +
        'for the text you write.',
    );
  } else {
    parts.push(
      `The learner's English level is ${level} (CEFR); keep vocabulary and ` +
        'grammar at that level.',
    );
  }
  const trimmedMaterial = material.trim();
  if (trimmedMaterial) {
    parts.push(
      `The learner's input is:\n"${trimmedMaterial}"\nIf it is a topic or a ` +
        'list of questions, write the practice text about it; if it is ' +
        'already a passage, lightly smooth the grammar and use it as the ' +
        'practice text.',
    );
  } else {
    parts.push('The learner gave no preference; choose an engaging everyday topic.');
  }
  return parts.join('\n');
}

/**
 * Decode one completion into the practice text. Tolerates the response
 * wrapped in code fences or surrounding whitespace; only a completely empty
 * result is fatal (OpenRouterResponseError), because any non-empty prose is
 * readable practice material.
 */
export function parseGeneratedSpeechText(text: string, model: string | null = null): string {
  const unwrapped = text
    .replace(/^\s*```[^\n]*\n/, '')
    .replace(/\n?```\s*$/, '')
    .trim();
  if (!unwrapped) {
    throw new OpenRouterResponseError('Speaking practice response was empty.', model);
  }
  return unwrapped;
}

/*
 * Display shape the code-side formatter enforces, independent of what the
 * model returns: one sentence per line, with a comma clause moved to its own
 * line only when the line would not fit the screen. No line holds a single
 * word, and the final two words of a line are bound together so soft
 * wrapping cannot strand one word on its own line. Never an empty line.
 */

/**
 * Approximate number of characters that fit on one screen line at the
 * teleprompter font (22 px on a ~350 px wide phone). Used only to decide
 * where a comma break is worth taking: a line that fits stays whole.
 */
const LINE_WIDTH_CHARS = 36;

/**
 * Common title abbreviations that never end a sentence. Tokens containing a
 * dot (`U.S.`, `e.g.`, `a.m.`) are recognised by shape in `endsSentenceAt`.
 */
const TITLE_ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs']);

/**
 * True when the terminator at `dotIndex` really finishes a sentence, rather
 * than closing an abbreviation, an initial or a decimal. `afterIndex` is the
 * first index past the run of terminators and closing quotes.
 */
function endsSentenceAt(text: string, dotIndex: number, afterIndex: number): boolean {
  const tokenMatch = /([A-Za-z][A-Za-z.]*)$/.exec(text.slice(0, dotIndex));
  if (!tokenMatch) {
    return true;
  }
  const token = tokenMatch[1];
  if (token.includes('.')) {
    // Dotted abbreviations (U.S., e.g., a.m.) — never a sentence end.
    return false;
  }
  if (token.length === 1) {
    // Single letter: an initial (J. K. Rowling) when it chains with another
    // initial, otherwise an ordinary one-letter sentence ending.
    const next = /^\s*(\S+)/.exec(text.slice(afterIndex))?.[1] ?? '';
    const before = text.slice(0, tokenMatch.index);
    return !/^[A-Z]\./.test(next) && !/(?:^|\s)[A-Z]\.\s*$/.test(before);
  }
  const lower = token.toLowerCase();
  if (lower === 'etc') {
    // "etc." ends a sentence only when a capitalised word follows.
    const next = /^\s*(\S)/.exec(text.slice(afterIndex))?.[1];
    return next === undefined || /[A-Z]/.test(next);
  }
  return !TITLE_ABBREVIATIONS.has(lower);
}

/**
 * Split prose into sentences, keeping the terminator and any closing quotes
 * with their sentence. Whitespace (including the model's own line breaks) is
 * collapsed, so wrapped or hard-broken input comes back as clean sentences.
 * Decimals (`3.14`) and abbreviations (`Mr.`, `e.g.`, `U.S.`, `J. K.`) are
 * deliberately not treated as boundaries.
 */
export function splitPracticeSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (char !== '.' && char !== '!' && char !== '?' && char !== '…') {
      index += 1;
      continue;
    }
    // Consume trailing terminators and closing quotes/brackets.
    let end = index + 1;
    while (end < text.length && /[.!?…"'”’)\]]/.test(text[end])) {
      end += 1;
    }
    const atBoundary = end >= text.length || /\s/.test(text[end]);
    const isSentenceEnd = atBoundary && (char !== '.' || endsSentenceAt(text, index, end));
    if (isSentenceEnd) {
      const sentence = text.slice(start, end).replace(/\s+/g, ' ').trim();
      if (sentence) {
        sentences.push(sentence);
      }
      start = end;
    }
    index = end;
  }
  const tail = text.slice(start).replace(/\s+/g, ' ').trim();
  if (tail) {
    sentences.push(tail);
  }
  return sentences;
}

/**
 * Break one sentence into display lines at commas and semicolons, but only
 * when the text would not fit on one screen line: clauses are packed while
 * they stay within `LINE_WIDTH_CHARS`, and a break is taken at the next
 * comma once the line is full. A sentence that fits is left whole, and a
 * single clause longer than the width stays on one line (it can only break
 * mid-sentence, which the display never does).
 */
export function breakPracticeSentenceIntoLines(sentence: string): string[] {
  const parts = sentence.split(/([,;])\s+/);
  const clauses: string[] = [];
  let buffer = '';
  for (const part of parts) {
    if (part === ',' || part === ';') {
      clauses.push(`${buffer}${part}`);
      buffer = '';
    } else {
      buffer += part;
    }
  }
  if (buffer) {
    clauses.push(buffer);
  }
  const lines: string[] = [];
  let current = '';
  for (const clause of clauses) {
    if (!current) {
      current = clause;
      continue;
    }
    if (current.length + 1 + clause.length <= LINE_WIDTH_CHARS) {
      current = `${current} ${clause}`;
    } else {
      lines.push(current);
      current = clause;
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines;
}

/**
 * True when the line holds a single word, so a break there would leave a
 * lonely word on its own teleprompter line.
 */
function isSingleWordLine(line: string): boolean {
  return line.trim().split(/\s+/).length === 1;
}

/**
 * Fold one-word lines into a neighbour so the teleprompter never shows a
 * lone word on its own line: such a break is not taken. A one-word line in
 * the middle joins the line before it; a leading one joins the line after.
 */
function mergeSingleWordLines(lines: string[]): string[] {
  const merged: string[] = [];
  for (const line of lines) {
    if (merged.length > 0 && isSingleWordLine(line)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${line}`;
    } else {
      merged.push(line);
    }
  }
  if (merged.length > 1 && isSingleWordLine(merged[0])) {
    merged[1] = `${merged[0]} ${merged[1]}`;
    merged.shift();
  }
  return merged;
}

/** Non-breaking space, keeps two words on the same visual line. */
const NBSP = '\u00A0';

/**
 * Glue the last two words of every line with a non-breaking space. Hard
 * breaks already avoid one-word lines, but a line wider than the screen is
 * soft-wrapped by the text engine, and the leftover word would land alone on
 * the last visual line ("We left our home early in the" / "morning.").
 * Binding the final pair to "the morning." keeps at least two words there.
 */
export function preventOrphanWords(lines: readonly string[]): string[] {
  return lines.map(line => {
    const words = line.split(/\s+/).filter(word => word.length > 0);
    if (words.length < 2) {
      return line;
    }
    const last = words.pop() as string;
    const before = words.pop() as string;
    return [...words, `${before}${NBSP}${last}`].join(' ');
  });
}

/**
 * Re-space a generated practice text for the karaoke display: one sentence
 * per line, with a comma clause moved onto its own line only when the line
 * would otherwise overflow the screen. A line never holds a single word, and
 * the last two words of a line stay together, so a soft-wrapped line cannot
 * end with one lonely word. Lines are separated by a single newline and
 * never by a blank line, and existing blank lines in the response are
 * dropped. This runs on generated text only: text the learner supplies
 * directly is displayed exactly as typed.
 */
export function formatPracticeText(text: string): string {
  const blocks = text.split(/\n[ \t]*\n/);
  const lines = preventOrphanWords(
    mergeSingleWordLines(
      blocks.flatMap(block =>
        splitPracticeSentences(block).flatMap(sentence => breakPracticeSentenceIntoLines(sentence)),
      ),
    ),
  );
  return lines.length > 0 ? lines.join('\n') : text.trim();
}

/** Split a generated text into display paragraphs on blank lines. */
export function splitPracticeParagraphs(text: string): string[] {
  const paragraphs = text
    .split(/\n[ \t]*\n/)
    .map(paragraph => paragraph.trim())
    .filter(paragraph => paragraph.length > 0);
  return paragraphs.length > 0 ? paragraphs : [text.trim()];
}

/**
 * Run the single completion through `complete` and return the parsed text
 * plus its display paragraphs. The text is re-spaced by `formatPracticeText`
 * so the teleprompter gets one short line per sentence or comma clause, even
 * when the model answers with one unbroken block.
 */
export async function generateSpeakingText(
  complete: CompleteFn,
  input: SpeakingPracticeInput,
  level: EnglishLevel,
): Promise<SpeakingPracticeText> {
  const request: CompletionRequest = {
    messages: [
      { role: 'system', content: SPEAKING_PRACTICE_SYSTEM_PROMPT },
      {
        role: 'user',
        content: buildSpeakingPracticeUserPrompt(level, input.material, input.minutes),
      },
    ],
  };
  const result = await complete(request);
  const text = formatPracticeText(parseGeneratedSpeechText(result.text, result.model));
  return { text, paragraphs: splitPracticeParagraphs(text) };
}

/**
 * Generate the practice text with the level resolved from the on-device
 * learning profile — the one-call variant the screen uses.
 */
export async function generateSpeakingPracticeText(
  db: SqlDriver,
  complete: CompleteFn,
  input: SpeakingPracticeInput,
): Promise<SpeakingPracticeText> {
  const profile = await getLearningProfile(db);
  return generateSpeakingText(complete, input, profile.level);
}
