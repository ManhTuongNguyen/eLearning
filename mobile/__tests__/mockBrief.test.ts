import {
  buildMockConversationSystemPrompt,
  buildMockConversationUserPrompt,
  buildMockOutlineSystemPrompt,
  buildMockOutlineUserPrompt,
  isAcceptableTurnCount,
  MOCK_MAX_EXTRA_INFO_CHARS,
  MOCK_MAX_SITUATION_CHARS,
  MOCK_MIN_DETAILED_ANSWER_WORDS,
  MockBriefError,
  MockContractError,
  type MockOutline,
  normalizeMockBrief,
  parseMockBriefJson,
  parseMockConversation,
  parseMockOutline,
  requestsForLength,
  snapMockLength,
} from '../src/conversation/mockBrief';

const OUTLINE: MockOutline = {
  title: 'Frontend Developer Interview',
  scene: 'A candidate interviews for a frontend developer role.',
  learner_role: 'candidate',
  ai_role: 'interviewer',
  goal: 'Explain experience and ask informed questions.',
  question_asker: 'assistant',
  beats: ['Introductions', 'Recent project', 'Technical challenge'],
  questions_to_cover: ['What did you build?', 'How did you solve the hardest problem?'],
};

function turns(count: number): Array<{ role: 'assistant' | 'user'; content: string }> {
  return Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? 'assistant' : 'user',
    content: `Detailed turn ${index + 1}`,
  }));
}

describe('mock brief normalization', () => {
  test.each([
    [7, 8],
    [9, 8],
    [13, 14],
    [29, 30],
    [31, 30],
    [4, 8],
  ])('snapMockLength(%s) returns %s', (input, expected) => {
    expect(snapMockLength(input)).toBe(expected);
  });

  test('trims, clamps and snaps learner input', () => {
    const normalized = normalizeMockBrief({
      situation: `  ${'s'.repeat(MOCK_MAX_SITUATION_CHARS + 20)}  `,
      additionalInformation: `  ${'q'.repeat(MOCK_MAX_EXTRA_INFO_CHARS + 20)}  `,
      length: 13,
    });

    expect(normalized.situation).toHaveLength(MOCK_MAX_SITUATION_CHARS);
    expect(normalized.additionalInformation).toHaveLength(MOCK_MAX_EXTRA_INFO_CHARS);
    expect(normalized.length).toBe(14);
  });

  test('rejects an empty situation with a typed readable error', () => {
    expect(() =>
      normalizeMockBrief({ situation: '   ', additionalInformation: '', length: 12 }),
    ).toThrow(MockBriefError);
    expect(() =>
      normalizeMockBrief({ situation: '   ', additionalInformation: '', length: 12 }),
    ).toThrow('Enter a situation');
  });

  test.each([
    [8, 1],
    [12, 1],
    [14, 2],
    [30, 2],
  ] as const)('requestsForLength(%s) returns %s', (length, requests) => {
    expect(requestsForLength(length)).toBe(requests);
  });
});

describe('mock prompt builders', () => {
  const brief = {
    situation: 'I have a job interview at Northstar Labs tomorrow.',
    additionalInformation: 'Ask about my React project and salary expectations.',
    length: 20,
  };

  test('system prompts demand JSON only', () => {
    expect(buildMockOutlineSystemPrompt()).toMatch(/ONLY one JSON object/i);
    expect(buildMockOutlineSystemPrompt()).toMatch(/no markdown/i);
    expect(buildMockConversationSystemPrompt()).toMatch(/ONLY valid JSON/i);
    expect(buildMockConversationSystemPrompt()).toContain('"turns"');
    expect(buildMockOutlineSystemPrompt()).toMatch(/must not describe the event as a mock/i);
    expect(buildMockConversationSystemPrompt()).toMatch(/situation is actually happening/i);
  });

  test('outline prompt carries level, situation and question-flow examples', () => {
    const prompt = buildMockOutlineUserPrompt(brief, 'B2');
    expect(prompt).toContain(brief.situation);
    expect(prompt).toContain(brief.additionalInformation);
    expect(prompt).toContain('B2');
    expect(prompt).toMatch(/job interview[\s\S]*AI is the interviewer/i);
    expect(prompt).toMatch(/learner is the interviewer[\s\S]*reverse/i);
    expect(prompt).toMatch(/doctor's visit[\s\S]*learner is the patient/i);
    expect(prompt).toMatch(/learner is the doctor[\s\S]*reverse/i);
    expect(prompt).toMatch(/Stay fully in character/i);
    expect(prompt).toMatch(/Never say or imply[\s\S]*mock[\s\S]*practice/i);
  });

  test('generation prompt states every detail rule and embeds the outline', () => {
    const prompt = buildMockConversationUserPrompt(brief, OUTLINE, 'B2');
    expect(prompt).toContain(brief.situation);
    expect(prompt).toContain(brief.additionalInformation);
    expect(prompt).toContain('approximately 20 turns');
    expect(prompt).toContain('at least 16 substantive turns');
    expect(prompt).toMatch(/never a maximum/i);
    expect(prompt).toMatch(/as many additional turns/i);
    expect(prompt).toMatch(/never pad with filler/i);
    expect(prompt).toMatch(/alternate strictly/i);
    expect(prompt).toMatch(/first turn must be the AI/i);
    expect(prompt).toContain(`at least ${MOCK_MIN_DETAILED_ANSWER_WORDS}`);
    expect(prompt).toMatch(/no maximum length/i);
    expect(prompt).toMatch(/explain how and why it works step by step/i);
    expect(prompt).toMatch(/concrete real-world example/i);
    expect(prompt).toMatch(/trade-offs or alternatives/i);
    expect(prompt).toMatch(/git merge versus git rebase/i);
    expect(prompt).toMatch(/danger of rebasing shared history/i);
    expect(prompt).toMatch(/Do not force every turn[\s\S]*end in a question/i);
    expect(prompt).toMatch(/final substantive answer may be the final turn/i);
    expect(prompt).toMatch(/End immediately after the last substantive answer/i);
    expect(prompt).toMatch(/readiness\/confidence question/i);
    expect(prompt).toMatch(/must not trigger an otherwise empty reply/i);
    expect(prompt).not.toContain('The asking side must end its turns with a concrete question');
    expect(prompt).toMatch(/No placeholders, no stage directions/i);
    expect(prompt).toMatch(/first spoken line must be an authentic opening/i);
    expect(prompt).toContain('Never open by saying “mock interview,”');
    expect(prompt).toContain('Thanks for joining us today.');
    expect(prompt).toContain('Could you tell me how you use Git and GitHub in your work?');
    expect(prompt).toMatch(/Stay fully in character/i);
    expect(prompt).toMatch(/Never say or imply[\s\S]*role-play[\s\S]*simulation/i);
    expect(prompt).toMatch(/Every item in Additional information/i);
    expect(prompt).toMatch(/job interview[\s\S]*AI is the interviewer/i);
    expect(prompt).toMatch(/learner is the interviewer[\s\S]*reverse/i);
    expect(prompt).toMatch(/doctor's visit[\s\S]*learner is the patient/i);
    expect(prompt).toMatch(/learner is the doctor[\s\S]*reverse/i);
    expect(prompt).toContain('"question_asker": "assistant"');
    expect(prompt).toContain('Recent project');
    expect(prompt).toContain('What did you build?');
  });

  test('AUTO asks for inference while a concrete level is named', () => {
    expect(buildMockConversationUserPrompt(brief, null, 'AUTO')).toContain(
      "The learner's English level is unknown; infer an appropriate level",
    );
    expect(buildMockConversationUserPrompt(brief, null, 'C1')).toContain(
      "The learner's English level is C1",
    );
  });
});

describe('mock provenance parsing', () => {
  test('round-trips a stored brief, outline and request budget', () => {
    const stored = {
      brief: {
        situation: 'A job interview',
        additionalInformation: 'Discuss a recent project.',
        length: 20,
      },
      outline: OUTLINE,
      requests: 2 as const,
    };
    expect(parseMockBriefJson(JSON.stringify(stored))).toEqual(stored);
  });

  test.each(['not json', '[]', 'null', '"text"'])('returns null for %s', raw => {
    expect(parseMockBriefJson(raw)).toBeNull();
  });
});

describe('mock outline parsing', () => {
  const rawOutline = {
    ...OUTLINE,
    title: '  Frontend Developer Interview  ',
    beats: ['Introductions', ' ', 'Technical challenge'],
    questions_to_cover: ['What did you build?', ''],
    extra: 'ignored',
  };

  test.each([
    JSON.stringify(rawOutline),
    `\`\`\`json\n${JSON.stringify(rawOutline)}\n\`\`\``,
    `Here is the requested plan:\n${JSON.stringify(rawOutline)}\nI hope this helps.`,
  ])('accepts plain, fenced and prose-wrapped JSON', raw => {
    expect(parseMockOutline(raw)).toEqual({
      ...OUTLINE,
      title: 'Frontend Developer Interview',
      beats: ['Introductions', 'Technical challenge'],
      questions_to_cover: ['What did you build?'],
    });
  });

  test.each([
    ['ai', 'assistant'],
    ['tutor', 'assistant'],
    ['learner', 'user'],
    ['me', 'user'],
    ['interviewer', 'both'],
    ['doctor', 'both'],
    ['patient', 'both'],
    [undefined, 'both'],
    ['unknown', 'both'],
  ] as const)('normalizes question_asker %s to %s', (value, expected) => {
    expect(parseMockOutline(JSON.stringify({ ...OUTLINE, question_asker: value }))).toMatchObject({
      question_asker: expected,
    });
  });

  test.each([
    { ...OUTLINE, title: '' },
    { ...OUTLINE, beats: [] },
    { ...OUTLINE, questions_to_cover: [' '] },
  ])('rejects a missing required contract field', payload => {
    expect(() => parseMockOutline(JSON.stringify(payload))).toThrow(MockContractError);
  });
});

describe('mock conversation parsing', () => {
  test('accepts object and bare-array payloads and normalizes role synonyms', () => {
    const payload = turns(8).map((turn, index) => ({
      role: index % 2 === 0 ? 'ai' : 'learner',
      content: `  ${turn.content}  `,
    }));

    expect(parseMockConversation(JSON.stringify({ turns: payload }), 8)).toEqual(turns(8));
    expect(parseMockConversation(JSON.stringify(payload), 8)).toEqual(turns(8));
  });

  test('drops wholly empty turn entries', () => {
    const payload: unknown[] = turns(8);
    payload.splice(2, 0, null, '', {});
    expect(parseMockConversation(JSON.stringify({ turns: payload }), 8)).toEqual(turns(8));
  });

  test('keeps every generated turn when the conversation exceeds the target', () => {
    const generated = turns(40);
    expect(parseMockConversation(JSON.stringify({ turns: generated }), 8)).toEqual(generated);
  });

  test('rejects a dialogue that does not start with assistant', () => {
    const payload = turns(8);
    payload[0] = { role: 'user', content: 'Learner starts' };
    expect(() => parseMockConversation(JSON.stringify(payload), 8)).toThrow(
      /start with the assistant/i,
    );
  });

  test('rejects non-alternating roles', () => {
    const payload = turns(8);
    payload[3] = { role: 'assistant', content: 'Repeated assistant' };
    expect(() => parseMockConversation(JSON.stringify(payload), 8)).toThrow(/alternate/i);
  });

  test('rejects an explicit empty content field', () => {
    const payload = turns(8);
    payload[2] = { role: 'assistant', content: '  ' };
    expect(() => parseMockConversation(JSON.stringify(payload), 8)).toThrow(/non-empty content/i);
  });

  test.each([5])('rejects %s turns for a target of 8', count => {
    expect(() => parseMockConversation(JSON.stringify(turns(count)), 8)).toThrow(MockContractError);
  });

  test('rejects unparseable text', () => {
    expect(() => parseMockConversation('This is not JSON.', 8)).toThrow(MockContractError);
  });
});

describe('turn-count tolerance', () => {
  test.each([
    [20, 16, true],
    [20, 24, true],
    [20, 15, false],
    [20, 25, true],
    [20, 100, true],
    [8, 6, true],
    [8, 10, true],
    [8, 5, false],
    [8, 11, true],
    [8, 40, true],
  ])('target %s with actual %s is %s', (target, actual, expected) => {
    expect(isAcceptableTurnCount(actual, target)).toBe(expected);
  });
});
