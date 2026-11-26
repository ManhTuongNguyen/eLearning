/**
 * Guide content invariants (in-app guide).
 *
 * The guide screens render whatever guideContent.ts declares, so the data
 * must be complete on its own: exactly one entry per guide id, every id
 * placed exactly once in the hub sections, every entry fully written, and
 * every entry ending in a deep link. Typecheck guarantees the deep-link
 * route shapes; the navigation test proves the links actually navigate.
 */

import { guideEntries, guideModeBadge, guideSections } from '../src/guide/guideContent';
import { GUIDE_IDS } from '../src/guide/types';

function expectNonBlank(value: string, label: string): void {
  expect(`${label}: ${value}`.length).toBeGreaterThan(label.length + 1);
  expect(value.trim()).not.toBe('');
}

describe('guide content', () => {
  it('defines exactly one entry per guide id', () => {
    expect(Object.keys(guideEntries).sort()).toEqual([...GUIDE_IDS].sort());
  });

  it('places every guide id exactly once across the hub sections', () => {
    const ids = guideSections.flatMap(section => section.ids);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...GUIDE_IDS].sort());
    for (const section of guideSections) {
      expect(section.title.trim()).not.toBe('');
      expect(section.ids.length).toBeGreaterThan(0);
    }
  });

  it('keeps every entry complete and free of duplicate rows', () => {
    for (const entry of Object.values(guideEntries)) {
      expectNonBlank(entry.title, `title (${entry.id})`);
      expectNonBlank(entry.summary, `summary (${entry.id})`);
      expectNonBlank(entry.intro, `intro (${entry.id})`);
      expectNonBlank(entry.aiIntro, `aiIntro (${entry.id})`);

      expect(entry.steps.length).toBeGreaterThan(0);
      expect(new Set(entry.steps).size).toBe(entry.steps.length);
      for (const step of entry.steps) {
        expectNonBlank(step, `step (${entry.id})`);
      }

      expect(entry.aiUsage.length).toBeGreaterThan(0);
      expect(new Set(entry.aiUsage.map(usage => usage.action)).size).toBe(entry.aiUsage.length);
      for (const usage of entry.aiUsage) {
        expectNonBlank(usage.action, `aiUsage.action (${entry.id})`);
        expectNonBlank(usage.requests, `aiUsage.requests (${entry.id})`);
        if (usage.note) {
          expectNonBlank(usage.note, `aiUsage.note (${entry.id})`);
        }
      }

      if (entry.systemLink) {
        expectNonBlank(entry.systemLink.label, `systemLink.label (${entry.id})`);
      }

      for (const tip of entry.promptTips) {
        expectNonBlank(tip, `promptTip (${entry.id})`);
      }
      expect(entry.tips.length).toBeGreaterThan(0);
      for (const tip of entry.tips) {
        expectNonBlank(tip, `tip (${entry.id})`);
      }
    }
  });

  it('deep-links every entry to a real screen', () => {
    for (const entry of Object.values(guideEntries)) {
      const tryIt = entry.tryIt;
      expect(tryIt).toBeDefined();
      // An absent label must fail the non-blank check below.
      expectNonBlank(tryIt?.label ?? '', `tryIt.label (${entry.id})`);
      // The route's runtime validity is proven by the guide detail navigation
      // test; the type system already restricts it to parameterless routes.
      expect(typeof tryIt?.route).toBe('string');
    }
  });

  it('offers a one-tap Accessibility settings link on the widget guide only', () => {
    expect(guideEntries.wordWidget.systemLink).toEqual({
      label: 'Open Accessibility settings',
      target: 'accessibilitySettings',
    });
    const linked = Object.values(guideEntries).filter(entry => entry.systemLink);
    expect(linked.map(entry => entry.id)).toEqual(['wordWidget']);
  });

  it('badges mode-specific entries with stable copy', () => {
    expect(guideModeBadge('serverless')).toBe('Serverless only');
    expect(guideModeBadge('server')).toBe('Server only');
    const modeSpecific = Object.values(guideEntries).filter(entry => entry.mode);
    expect(modeSpecific.length).toBeGreaterThan(0);
  });

  it('documents the writing journal request budget and deep link accurately', () => {
    const entry = guideEntries.writingJournal;
    expect(entry.mode).toBe('serverless');
    expect(entry.tryIt).toEqual({ label: 'Open Writing journal', route: 'WritingJournal' });
    expect(entry.aiUsage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'Generate the daily situation',
          requests: '1 request when generated',
        }),
        expect.objectContaining({
          action: 'Create a custom situation',
          requests: 'No AI requests',
        }),
        expect.objectContaining({
          action: 'Let AI choose a situation',
          requests: '1 request',
        }),
        expect.objectContaining({
          action: 'Save a draft or Finish',
          requests: 'No AI requests',
        }),
        expect.objectContaining({
          action: 'Review with AI',
          requests: '1 request per sentence block + 1 overall request',
        }),
      ]),
    );
    expect(entry.intro).toMatch(/preserves your original wording/);
    expect(entry.promptTips.join(' ')).toMatch(/situation you write in the form/);
  });

  it('documents all conversation modes and their exact request budgets', () => {
    const entry = guideEntries.conversationModes;
    expect(entry.mode).toBe('serverless');
    expect(entry.icon).toBe('generate');
    expect(entry.tryIt).toEqual({
      label: 'Create a mock conversation',
      route: 'MockConversation',
    });
    expect(guideSections.find(section => section.title === 'Conversations')?.ids).toContain(
      'conversationModes',
    );
    expect(entry.aiUsage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: expect.stringContaining('target 8, 10 or 12'),
          requests: '1 request',
        }),
        expect.objectContaining({
          action: expect.stringContaining('target 14–30'),
          requests: '2 requests',
        }),
        expect.objectContaining({ action: 'Custom conversation', requests: '0 — no AI' }),
      ]),
    );
    const guidance = [...entry.steps, ...entry.promptTips].join(' ');
    expect(guidance).toMatch(/approximate/i);
    expect(guidance).toMatch(/80% of the target/i);
    expect(guidance).toMatch(/no word ceiling/i);
    expect(guidance).toMatch(/job candidate[\s\S]*AI interviewer asks/i);
    expect(guidance).toMatch(/patient visiting a doctor[\s\S]*learner asks/i);
  });
});
