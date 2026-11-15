/**
 * Speaking-practice generation tests: the prompt carries the minutes→words
 * budget, the level clause and the material (topic, questions or passage),
 * the code-side formatter turns an unbroken block into one line per sentence
 * or comma clause with no empty lines, the parser strips code fences and
 * rejects empty responses, and the karaoke display still splits manual text
 * on blank lines.
 */

import { openLocalDatabase } from '../src/db/database';
import type { SqlDriver } from '../src/db/driver';
import { OpenRouterResponseError } from '../src/serverless/errors';
import {
  breakPracticeSentenceIntoLines,
  buildSpeakingPracticeUserPrompt,
  formatPracticeText,
  generateSpeakingPracticeText,
  generateSpeakingText,
  parseGeneratedSpeechText,
  splitPracticeParagraphs,
  splitPracticeSentences,
  WORDS_PER_MINUTE,
} from '../src/serverless/speakingPractice';
import { FakeOpenRouterClient } from '../testing/fakeOpenRouter';
import { openSqlJsDriver } from '../testing/sqlJsDriver';

describe('buildSpeakingPracticeUserPrompt', () => {
  it('sizes the word budget to the requested minutes', () => {
    const prompt = buildSpeakingPracticeUserPrompt('B1', 'Travel', 3);
    expect(prompt).toContain(`about ${WORDS_PER_MINUTE} words per minute`);
    expect(prompt).toContain(`roughly ${3 * WORDS_PER_MINUTE} words`);
    expect(prompt).toContain("The learner's English level is B1 (CEFR)");
    expect(prompt).toContain('"Travel"');
  });

  it('instructs the model to smooth an already-written passage', () => {
    const prompt = buildSpeakingPracticeUserPrompt('A2', 'i has went to store yesterday', 2);
    expect(prompt).toContain('already a passage');
    expect(prompt).toContain('lightly smooth the grammar');
  });

  it('lets the model choose when the learner input is blank', () => {
    expect(buildSpeakingPracticeUserPrompt('AUTO', '   ', 5)).toContain(
      'gave no preference; choose an engaging everyday topic',
    );
    expect(buildSpeakingPracticeUserPrompt('AUTO', '   ', 5)).toContain(
      'level is unknown; infer an appropriate level',
    );
  });
});

describe('parseGeneratedSpeechText', () => {
  it('returns plain prose unchanged', () => {
    expect(parseGeneratedSpeechText('Hello world. How are you?')).toBe('Hello world. How are you?');
  });

  it('strips a wrapping code fence', () => {
    expect(parseGeneratedSpeechText('```text\nHello world.\n```')).toBe('Hello world.');
  });

  it('rejects an empty response with a response error', () => {
    expect(() => parseGeneratedSpeechText('   \n  ')).toThrow(OpenRouterResponseError);
    expect(() => parseGeneratedSpeechText('```\n```', 'vendor/m')).toThrow(OpenRouterResponseError);
  });
});

describe('splitPracticeParagraphs', () => {
  it('splits on blank lines and drops empty paragraphs', () => {
    expect(splitPracticeParagraphs('First paragraph.\n\nSecond paragraph.\n\n\n')).toEqual([
      'First paragraph.',
      'Second paragraph.',
    ]);
  });

  it('keeps single-line text as one paragraph', () => {
    expect(splitPracticeParagraphs('Only one line.')).toEqual(['Only one line.']);
  });
});

describe('splitPracticeSentences', () => {
  it('splits on terminators and keeps closing quotes with the sentence', () => {
    expect(splitPracticeSentences('He said "hi." She left! Did she?')).toEqual([
      'He said "hi."',
      'She left!',
      'Did she?',
    ]);
  });

  it('does not split abbreviations, initials or decimals', () => {
    expect(
      splitPracticeSentences(
        'Mr. Smith met Dr. Jones at 3.14 Main Street. They talked for an hour.',
      ),
    ).toEqual(['Mr. Smith met Dr. Jones at 3.14 Main Street.', 'They talked for an hour.']);
    expect(splitPracticeSentences('J. K. Rowling wrote it. It sold well.')).toEqual([
      'J. K. Rowling wrote it.',
      'It sold well.',
    ]);
  });

  it('collapses hard line breaks that split sentences', () => {
    expect(splitPracticeSentences('The beach was\nwarm. We swam.')).toEqual([
      'The beach was warm.',
      'We swam.',
    ]);
  });
});

describe('breakPracticeSentenceIntoLines', () => {
  it('breaks at the comma when the packed line would overflow the screen', () => {
    expect(
      breakPracticeSentenceIntoLines(
        'On the way, we saw many nice villages, green rice fields, and big trees.',
      ),
    ).toEqual(['On the way,', 'we saw many nice villages,', 'green rice fields, and big trees.']);
  });

  it('leaves a sentence that fits on one screen line as it is', () => {
    expect(breakPracticeSentenceIntoLines('By the way, we should leave early.')).toEqual([
      'By the way, we should leave early.',
    ]);
    expect(breakPracticeSentenceIntoLines('Smiling, she wrote back immediately.')).toEqual([
      'Smiling, she wrote back immediately.',
    ]);
    expect(breakPracticeSentenceIntoLines('Yes, I do, but not today.')).toEqual([
      'Yes, I do, but not today.',
    ]);
  });

  it('keeps a clause longer than the screen width on one line', () => {
    const longClause = 'This single clause has no comma and is wider than the screen';
    expect(breakPracticeSentenceIntoLines(`${longClause}.`)).toEqual([`${longClause}.`]);
  });

  it('does not break numbers written with thousands separators', () => {
    expect(breakPracticeSentenceIntoLines('It costs 1,000 dollars.')).toEqual([
      'It costs 1,000 dollars.',
    ]);
  });
});

describe('formatPracticeText', () => {
  // The formatter glues the final word pair with a non-breaking space; tests
  // read the layout with plain spaces so the wording stays the focus.
  const plain = (value: string) => value.replace(/\u00A0/g, ' ');
  const sentences = [
    'The morning started quietly.',
    'Mai opened the window and listened to the rain.',
    'She made tea and sat by the table.',
    'Her phone buzzed with a message from an old friend.',
    'They had not spoken for years.',
    'Smiling, she wrote back immediately.',
    'They agreed to meet on Saturday.',
    'She spent the rest of the day planning.',
    'It felt good to have something to look forward to.',
  ];

  it('puts one sentence per line', () => {
    const formatted = formatPracticeText(sentences.join(' '));
    expect(plain(formatted).split('\n')).toEqual(sentences);
  });

  it('breaks a long sentence at its comma clauses', () => {
    const formatted = formatPracticeText(
      'When the sun rose over the hills, the whole valley turned golden.',
    );
    expect(plain(formatted).split('\n')).toEqual([
      'When the sun rose over the hills,',
      'the whole valley turned golden.',
    ]);
  });

  it('moves a comma clause down only when the line would overflow', () => {
    expect(
      plain(
        formatPracticeText(
          'On the way, we saw many nice villages, green rice fields, and big trees. ' +
            'We could hear the birds singing in the trees.',
        ),
      ).split('\n'),
    ).toEqual([
      'On the way,',
      'we saw many nice villages,',
      'green rice fields, and big trees.',
      'We could hear the birds singing in the trees.',
    ]);
  });

  it('never leaves an empty line, even when the model sent paragraphs', () => {
    const formatted = formatPracticeText('A short opening.\n\nA short ending.');
    expect(plain(formatted)).toBe('A short opening.\nA short ending.');
    expect(formatted).not.toContain('\n\n');
  });

  it('keeps a short sentence on its own line', () => {
    expect(plain(formatPracticeText('It was quiet. We left.'))).toBe('It was quiet.\nWe left.');
  });

  it('never leaves a one-word line', () => {
    expect(plain(formatPracticeText('It rained. Hard. We stayed inside.'))).toBe(
      'It rained. Hard.\nWe stayed inside.',
    );
    // A leading one-word line has no line above it, so it joins the next one.
    expect(plain(formatPracticeText('Rain. It fell all day.'))).toBe('Rain. It fell all day.');
    // A one-word comma clause is not given its own line either.
    expect(
      plain(
        formatPracticeText(
          'However, the weather was absolutely terrible and we stayed inside all afternoon.',
        ),
      ),
    ).toBe('However, the weather was absolutely terrible and we stayed inside all afternoon.');
  });

  it('binds the last two words of a line so wrapping cannot strand a word', () => {
    const formatted = formatPracticeText('We left our home early in the morning.');
    expect(formatted).toBe('We left our home early in the\u00A0morning.');
    expect(formatted.split('\n')).toEqual(['We left our home early in the\u00A0morning.']);
  });

  it('round-trips the text through the karaoke paragraph split as one block', () => {
    const formatted = formatPracticeText(sentences.join(' '));
    expect(splitPracticeParagraphs(formatted)).toEqual([formatted]);
  });
});

describe('generateSpeakingText', () => {
  it('sends one completion with the system + user turns and returns paragraphs', async () => {
    const fake = new FakeOpenRouterClient();
    fake.enqueueComplete({
      text: 'First paragraph about the beach.\n\nSecond paragraph about the city.',
      model: 'vendor/model-a',
      finishReason: 'stop',
      requestId: null,
    });

    const { text, paragraphs } = await generateSpeakingText(
      request => fake.complete(request),
      { material: 'A day at the beach', minutes: 2 },
      'A2',
    );

    expect(text).toBe(
      'First paragraph about the\u00A0beach.\nSecond paragraph about the\u00A0city.',
    );
    expect(paragraphs).toEqual([text]);
    expect(fake.completeRequests).toHaveLength(1);
    const [request] = fake.completeRequests;
    expect(request.messages).toHaveLength(2);
    expect(request.messages[0].role).toBe('system');
    expect(request.messages[1].content).toContain('roughly 280 words');
    expect(request.messages[1].content).toContain('A day at the beach');
  });

  it('re-spaces an unbroken generated block into one line per sentence', async () => {
    const fake = new FakeOpenRouterClient();
    fake.enqueueComplete({
      text:
        'We left early in the morning. The road was quiet. Mist hung over the fields. ' +
        'By noon the sun was warm. We stopped by a small lake. The water was perfectly still.',
      model: 'vendor/model-a',
      finishReason: 'stop',
      requestId: null,
    });

    const { text, paragraphs } = await generateSpeakingText(
      request => fake.complete(request),
      { material: 'A day out', minutes: 1 },
      'B1',
    );

    const lines = text.split('\n');
    expect(lines).toHaveLength(6);
    expect(text).not.toContain('\n\n');
    expect(paragraphs).toEqual([text]);
    for (const line of lines) {
      expect(splitPracticeSentences(line)).toEqual([line.replace(/\u00A0/g, ' ')]);
    }
  });

  it('propagates provider failures', async () => {
    const fake = new FakeOpenRouterClient();
    fake.enqueueComplete({
      text: '   ',
      model: 'vendor/model-a',
      finishReason: 'stop',
      requestId: null,
    });
    await expect(
      generateSpeakingText(request => fake.complete(request), { material: '', minutes: 1 }, 'B1'),
    ).rejects.toBeInstanceOf(OpenRouterResponseError);
  });
});

describe('generateSpeakingPracticeText (db-backed level)', () => {
  let db: SqlDriver;

  beforeEach(async () => {
    db = await openLocalDatabase(() => openSqlJsDriver());
  });

  afterEach(async () => {
    await db.close();
  });

  it('reads the learning level from the on-device profile', async () => {
    const fake = new FakeOpenRouterClient();
    fake.enqueueComplete({
      text: 'Practice text.',
      model: 'vendor/model-a',
      finishReason: 'stop',
      requestId: null,
    });

    await generateSpeakingPracticeText(db, request => fake.complete(request), {
      material: 'Weekend plans',
      minutes: 1,
    });

    const [request] = fake.completeRequests;
    expect(request.messages[1].content).toContain("The learner's English level is A1 (CEFR)");
  });
});
