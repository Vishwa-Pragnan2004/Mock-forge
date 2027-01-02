import { describe, expect, it, afterEach, vi } from 'vitest';
import { DEMO_TESTS } from '../../data/demoTests';
import { EXAM_PRESETS } from '../../data/presets';
import {
  computeTestAnalytics,
  createTargetedBlueprintFromWeakTopics,
} from '../analytics';
import {
  generateTestWithAI,
  topUpTestQuestions,
  type ServerAIHealth,
} from '../aiClients';
import type { AIProviderSettings, ExamBlueprint } from '../../types/exam';
import {
  buildSectionPrompt,
  parseAIQuestionsResponse,
  planSectionBatches,
} from '../promptAndParser';
import { createInitialAttempt } from '../storage';

describe('promptAndParser', () => {
  const jeeSection = EXAM_PRESETS[0].sections[0];

  it('builds a structured prompt containing syllabus and marking rules', () => {
    const prompt = buildSectionPrompt(EXAM_PRESETS[0], jeeSection);
    expect(prompt).toContain('Physics');
    expect(prompt).toContain('Kinematics');
    expect(prompt).toContain('+4 / -1');
    expect(prompt).toContain('"questions"');
  });

  it('parses markdown-fenced JSON with unescaped LaTeX backslashes and trailing commas', () => {
    const rawFromChat = `Here are your questions!
\`\`\`json
{
  "sectionName": "Physics",
  "questions": [
    {
      "type": "single_mcq",
      "topic": "Kinematics",
      "difficulty": "easy",
      "prompt": "Find $\\frac{1}{2}at^2$ when $\\alpha = 2\\,\\text{rad}$ and \\sqrt{9} = 3.",
      "options": ["A) $10\\text{ m}$", "B) $20\\text{ m}$", "C) $30\\text{ m}$", "D) $40\\text{ m}$"],
      "correctAnswer": "Option B",
      "explanation": "Use $s = \\frac{1}{2}at^2$."
    },
    {
      "type": "numerical",
      "topic": "Electrostatics",
      "prompt": "Compute $2^3$.",
      "answer": "8",
      "explanation": "$2^3 = 8$",
    }
  ]
}
\`\`\``;

    const result = parseAIQuestionsResponse(rawFromChat, jeeSection, 'sec-1');
    expect(result.questions).toHaveLength(2);
    expect(result.questions[0].type).toBe('single_mcq');
    expect(result.questions[0].options[1]).toEqual({
      id: 'B',
      text: '$20\\text{ m}$',
    });
    expect(result.questions[0].correctOptions).toEqual(['B']);
    expect(result.questions[0].positiveMarks).toBe(4);
    expect(result.questions[0].negativeMarks).toBe(1);

    expect(result.questions[1].type).toBe('numerical');
    expect(result.questions[1].numericalAnswer).toBe(8);
  });

  it('inherits passageText across questions sharing the same passageId', () => {
    const catVarc = EXAM_PRESETS[1].sections[0];
    const raw = JSON.stringify({
      questions: [
        {
          type: 'single_mcq',
          topic: 'RC',
          passageId: 'p1',
          passageTitle: 'Urban Transit',
          passageText: 'Short reading passage.',
          prompt: 'Q1?',
          options: { A: 'One', B: 'Two', C: 'Three', D: 'Four' },
          correctOptions: ['A'],
          explanation: 'Direct inference.',
        },
        {
          type: 'single_mcq',
          topic: 'RC',
          passageId: 'p1',
          prompt: 'Q2?',
          options: { A: 'One', B: 'Two', C: 'Three', D: 'Four' },
          correctOptions: ['C'],
          explanation: 'Second inference.',
        },
      ],
    });

    const result = parseAIQuestionsResponse(raw, catVarc, 'sec-varc');
    expect(result.questions[1].passageText).toBe('Short reading passage.');
    expect(result.questions[1].passageTitle).toBe('Urban Transit');
  });

  it('maps numeric correct answers as 1-based option index, not zero-based', () => {
    const section = EXAM_PRESETS[0].sections[0];
    // AI returns correctAnswer as a number: "2" should mean option B (1-based),
    // not the third option (zero-based index 2).
    const raw = JSON.stringify({
      questions: [
        {
          type: 'single_mcq',
          prompt: 'Which is 2+2?',
          options: [
            { id: 'A', text: '3' },
            { id: 'B', text: '4' },
            { id: 'C', text: '5' },
            { id: 'D', text: '6' },
          ],
          correctAnswer: 2,
          explanation: 'obvious',
        },
      ],
    });
    const result = parseAIQuestionsResponse(raw, section, 'sec-1');
    expect(result.questions[0].correctOptions).toEqual(['B']);
  });

  it('matches numeric answer strings to option id/text without zero-index aliasing', () => {
    const section = EXAM_PRESETS[0].sections[0];
    // Options include an id "0"; a correctAnswer of "0" must map to option id
    // "0", not to the first positional option.
    const raw = JSON.stringify({
      questions: [
        {
          type: 'single_mcq',
          prompt: 'Pick the matching id',
          options: [
            { id: '0', text: 'zero' },
            { id: 'A', text: 'alpha' },
          ],
          correctOptions: ['0'],
          explanation: 'x',
        },
      ],
    });
    const result = parseAIQuestionsResponse(raw, section, 'sec-1');
    expect(result.questions[0].correctOptions).toEqual(['0']);
  });

  it('skips a question instead of defaulting the key to option A when no answer resolves', () => {
    const section = EXAM_PRESETS[0].sections[0];
    const raw = JSON.stringify({
      questions: [
        {
          type: 'single_mcq',
          prompt: 'Unparseable answer',
          options: [
            { id: 'A', text: 'one' },
            { id: 'B', text: 'two' },
          ],
          correctAnswer: 'not-a-real-option',
          explanation: 'x',
        },
        {
          type: 'single_mcq',
          prompt: 'Good question',
          options: [
            { id: 'A', text: 'one' },
            { id: 'B', text: 'two' },
          ],
          correctOptions: ['B'],
          explanation: 'x',
        },
      ],
    });
    const result = parseAIQuestionsResponse(raw, section, 'sec-1');
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].prompt).toBe('Good question');
    expect(result.questions[0].correctOptions).toEqual(['B']);
    expect(result.warnings.join(' ')).toMatch(/could not determine the correct option/i);
  });
});

describe('analytics and grading engine', () => {
  it('grades answered, answered_marked, multi_mcq partial, numerical, and ignores unsubmitted marked', () => {
    const test = DEMO_TESTS[0];
    const attempt = createInitialAttempt(test);

    // Physics Q1 (single_mcq, key B, +4/-1) -> answered correctly via answered_marked
    const phyQ1 = test.sections[0].questions[0];
    attempt.responses[phyQ1.id] = {
      ...attempt.responses[phyQ1.id],
      selectedOptions: ['B'],
      status: 'answered_marked',
      timeSpentSeconds: 45,
    };

    // Physics Q2 (single_mcq, key A, +4/-1) -> wrong answer
    const phyQ2 = test.sections[0].questions[1];
    attempt.responses[phyQ2.id] = {
      ...attempt.responses[phyQ2.id],
      selectedOptions: ['C'],
      status: 'answered',
      timeSpentSeconds: 120,
    };

    // Physics Q3 (numerical, key 1152, +4/-1) -> marked only without valid status (not answered)
    const phyQ3 = test.sections[0].questions[2];
    attempt.responses[phyQ3.id] = {
      ...attempt.responses[phyQ3.id],
      numericalInput: '',
      status: 'marked',
      timeSpentSeconds: 30,
    };

    // Chemistry Q3 (numerical, key 60, +4/-1) -> answered correctly
    const chemQ3 = test.sections[1].questions[2];
    attempt.responses[chemQ3.id] = {
      ...attempt.responses[chemQ3.id],
      numericalInput: '60',
      status: 'answered',
      timeSpentSeconds: 50,
    };

    // Maths Q2 (multi_mcq, key ['A','B','D'], +4/0, partialMarking true) -> selected ['A','B'] => +2.67
    const mathQ2 = test.sections[2].questions[1];
    attempt.responses[mathQ2.id] = {
      ...attempt.responses[mathQ2.id],
      selectedOptions: ['A', 'B'],
      status: 'answered',
      timeSpentSeconds: 70,
    };

    const analytics = computeTestAnalytics(test, attempt);

    expect(analytics.attempted).toBe(4);
    expect(analytics.correct).toBe(3);
    expect(analytics.wrong).toBe(1);
    expect(analytics.unattempted).toBe(5);
    expect(analytics.marksLostToNegative).toBe(1);
    // 4 + 4 + 2.67 - 1 = 9.67
    expect(analytics.score).toBe(9.67);

    const drill = createTargetedBlueprintFromWeakTopics(test, analytics);
    expect(drill.sections.length).toBeGreaterThan(0);
    expect(drill.name).toContain('Weak-Topic Drill');
  });

  it('splits large sections like 150-question papers into exact batches of 15', () => {
    const bigSection = {
      ...EXAM_PRESETS[0].sections[0],
      questionMix: [
        { type: 'single_mcq' as const, count: 140, positiveMarks: 2, negativeMarks: 0.5 },
        { type: 'numerical' as const, count: 10, positiveMarks: 2, negativeMarks: 0 },
      ],
    };
    const batches = planSectionBatches(bigSection, 15);
    expect(batches).toHaveLength(10);
    const total = batches.reduce((s, b) => s + b.totalCount, 0);
    expect(total).toBe(150);
    const singleCount = batches.reduce(
      (s, b) =>
        s +
        b.mix
          .filter((m) => m.type === 'single_mcq')
          .reduce((ms, m) => ms + m.count, 0),
      0,
    );
    const numCount = batches.reduce(
      (s, b) =>
        s +
        b.mix
          .filter((m) => m.type === 'numerical')
          .reduce((ms, m) => ms + m.count, 0),
      0,
    );
    expect(singleCount).toBe(140);
    expect(numCount).toBe(10);
  });
});

describe('generateTestWithAI enough-questions signal', () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function makeSettings(): AIProviderSettings {
    return {
      activeProvider: 'gemini',
      verifyAnswers: false,
      providers: {
        gemini: {
          apiKey: 'test',
          model: 'gemini-3.5-flash',
          baseUrl: 'https://example.invalid',
        },
        groq: { apiKey: '', model: '', baseUrl: '' },
        openrouter: { apiKey: '', model: '', baseUrl: '' },
        nvidia: { apiKey: '', model: '', baseUrl: '' },
        ollama: { apiKey: '', model: '', baseUrl: '' },
        custom: { apiKey: '', model: '', baseUrl: '' },
        cloudflare: { apiKey: '', model: '', baseUrl: '' },
      },
    };
  }

  function fakeBlueprint(sections: { name: string; count: number }[]): ExamBlueprint {
    return {
      id: 'bp-test',
      name: 'Test Blueprint',
      category: 'test',
      timingMode: 'overall',
      totalTimeMinutes: 60,
      enableCalculator: false,
      hideTopicTagsDuringTest: false,
      strictMode: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sections: sections.map((s) => ({
        id: `sec-${s.name}`,
        name: s.name,
        timeLimitMinutes: 30,
        syllabus: 'topic',
        difficultyMix: { easy: 50, medium: 50, hard: 0 },
        passageSetCount: 0,
        questionMix: [
          {
            type: 'single_mcq',
            count: s.count,
            positiveMarks: 4,
            negativeMarks: 1,
          },
        ],
      })),
    };
  }

  const health: ServerAIHealth = {
    ready: true,
    source: 'env',
    provider: 'gemini',
    providerLabel: 'Test',
    model: 'gemini-3.5-flash',
    configuredProviders: [],
  };

  // Two sections, each needing 2 questions. Serve 2 unique questions per call.
  const serve = (n: number) => ({
    questions: Array.from({ length: n }, (_, i) => ({
      type: 'single_mcq',
      topic: 't',
      difficulty: 'easy',
      prompt: `Q-${i}`,
      options: [
        { id: 'A', text: 'a' },
        { id: 'B', text: 'b' },
      ],
      correctOptions: ['A'],
      explanation: 'x',
    })),
  });

  it('fires onEnoughQuestions exactly once once every section has its target', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      // Each section request returns 2 questions; split generation uses one
      // provider so a single batch per section of size 2.
      return new Response(JSON.stringify({ ok: true, text: JSON.stringify(serve(2)), provider: 'gemini', model: 'm' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const bp = fakeBlueprint([
      { name: 'S1', count: 2 },
      { name: 'S2', count: 2 },
    ]);
    let fired = 0;
    const result = await generateTestWithAI(bp, makeSettings(), 'T', {
      serverHealth: health,
      onEnoughQuestions: () => {
        fired += 1;
      },
    });

    expect(fired).toBe(1);
    // Both sections fully generated (2+2).
    expect(result.test.sections).toHaveLength(2);
    expect(result.test.sections[0].questions.length).toBeGreaterThanOrEqual(2);
    expect(result.test.sections[1].questions.length).toBeGreaterThanOrEqual(2);
  });

  it('uses a fast backup and aborts a stalled primary', async () => {
    vi.useFakeTimers();
    try {
      const settings = makeSettings();
      settings.providers.groq.apiKey = 'other';
      const aborted = vi.fn();
      globalThis.fetch = vi.fn(async (_url, init) => {
        if (JSON.parse(String(init?.body)).providerOverride.provider === 'gemini') {
          return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => {
            aborted();
            reject(new Error('cancelled'));
          }));
        }
        return Response.json({ ok: true, text: JSON.stringify(serve(1)), provider: 'groq', model: 'm' });
      });
      const pending = generateTestWithAI(fakeBlueprint([{ name: 'A', count: 1 }]), settings, 'T');
      await vi.advanceTimersByTimeAsync(20001);
      const result = await pending;
      expect(result.test.sections[0].questions[0].sourceProvider).toBe('groq');
      expect(aborted).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases all slots after active and queued generations are cancelled', async () => {
    const controller = new AbortController();
    const bp = fakeBlueprint([{ name: 'A', count: 1 }]);
    const settings = makeSettings();
    globalThis.fetch = vi.fn((_url, init) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('cancelled')));
    }));
    const pending = Array.from({ length: 6 }, () =>
      generateTestWithAI(bp, settings, 'T', { signal: controller.signal }));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    controller.abort();
    await Promise.allSettled(pending);
    globalThis.fetch = vi.fn(async () => Response.json({
      ok: true, text: JSON.stringify(serve(1)), provider: 'gemini', model: 'm',
    }));
    const result = await generateTestWithAI(bp, settings, 'T', { allowedProviders: ['gemini'] });
    expect(result.test.allowedProviders).toEqual(['gemini']);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('keeps the selected provider for a saved paper and its later top-up', async () => {
    const bp = fakeBlueprint([{ name: 'A', count: 1 }]);
    const settings = makeSettings();
    const providers: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const { providerOverride } = JSON.parse(String(init?.body));
      providers.push(providerOverride.provider);
      return Response.json({ ok: true, text: JSON.stringify(serve(1)), provider: 'groq', model: 'm' });
    });
    const serverHealth = { ...health, configuredProviders: ['gemini', 'groq'] };
    const { test } = await generateTestWithAI(bp, settings, 'T', {
      serverHealth, allowedProviders: ['groq'],
    });
    const saved = JSON.parse(JSON.stringify(test));
    saved.sections[0].questions = [];
    saved.sections[0].testQuestionIds = [];
    const filled = await topUpTestQuestions(saved, bp, settings, { serverHealth });
    expect(filled.test.sections[0].questions).toHaveLength(1);
    expect(providers).toEqual(['groq', 'groq']);
  });

  it('reassigns a limited provider and preserves the missing type and topic', async () => {
    const settings = makeSettings();
    settings.providers.gemini.model = 'quota-test';
    settings.providers.groq.apiKey = 'backup';
    const bp = fakeBlueprint([{ name: 'Physics', count: 2 }]);
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const { prompt, providerOverride } = JSON.parse(String(init?.body));
      calls.push(providerOverride.provider);
      expect(prompt).toContain('topic');
      expect(prompt).toContain('single_mcq');
      if (calls.length === 1) return Response.json({
        code: 'RATE_LIMITED', error: 'Quota', retryAfterMs: 120000,
      }, { status: 429 });
      return Response.json({ ok: true, text: JSON.stringify(serve(2)), provider: 'groq', model: 'm' });
    });
    const result = await generateTestWithAI(bp, settings, 'T');
    expect(result.complete).toBe(true);
    expect(calls).toEqual(['gemini', 'groq']);
  });

  it('checkpoints valid work, filters duplicates and resumes only the shortfall', async () => {
    const settings = makeSettings();
    settings.providers.gemini.model = 'recovery-test';
    const bp = fakeBlueprint([{ name: 'Biology', count: 3 }]);
    const controller = new AbortController();
    const sample = serve(1).questions[0];
    const save = vi.fn();
    globalThis.fetch = vi.fn(async () => Response.json({ ok: true,
      text: JSON.stringify({ questions: [sample, sample, { prompt: 'bad', options: [] }] }),
      provider: 'gemini', model: 'm' }));
    await expect(generateTestWithAI(bp, settings, 'T', {
      signal: controller.signal,
      onCheckpoint: test => { save(test); controller.abort(); },
    })).rejects.toThrow();
    const draft = save.mock.calls[0][0];
    expect(draft.sections[0].questions).toHaveLength(1);
    const prompts: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      prompts.push(JSON.parse(String(init?.body)).prompt);
      return Response.json({ ok: true, text: JSON.stringify({
        questions: serve(3).questions.slice(1),
      }), provider: 'gemini', model: 'm' });
    });
    const result = await generateTestWithAI(bp, settings, 'T', { resume: draft });
    expect(result.complete).toBe(true);
    expect(result.test.id).toBe(draft.id);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Total Questions to Output: 2');
    expect(result.test.sections[0].questions).toHaveLength(3);
  });

  it('waits for a shared proxy cooldown without calling another provider', async () => {
    vi.useFakeTimers();
    try {
      const settings = makeSettings();
      settings.providers.gemini.model = 'shared-limit';
      settings.providers.groq.apiKey = 'backup-limit';
      const calls: number[] = [];
      globalThis.fetch = vi.fn(async () => {
        calls.push(Date.now());
        return calls.length === 1
          ? Response.json({ code: 'PROXY_LIMIT', retryAfterMs: 5000 }, { status: 429 })
          : Response.json({ ok: true, text: JSON.stringify(serve(1)), model: 'm' });
      });
      const pending = generateTestWithAI(fakeBlueprint([{ name: 'Test', count: 1 }]), settings, 'T');
      await vi.advanceTimersByTimeAsync(4999);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect((await pending).complete).toBe(true);
      expect(calls[1] - calls[0]).toBe(5000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('verifies keys in quality mode and skips extra work for intentionally short tests', async () => {
    const settings = makeSettings();
    const bp = fakeBlueprint([{ name: 'Quality', count: 1 }]);
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      const { prompt } = JSON.parse(String(init?.body));
      calls.push(prompt);
      const content = calls.length === 1 ? serve(1) : { answers: [{ index: 0, correctOptions: ['A'] }] };
      return Response.json({ ok: true, text: JSON.stringify(content), provider: 'gemini', model: 'm' });
    });
    const { test } = await generateTestWithAI(bp, settings, 'T', { mode: 'quality' });
    expect(test.sections[0].questions[0].verified).toBe(true);
    bp.sections[0].questionMix[0].count = 3;
    const shortened = await topUpTestQuestions({ ...test, partial: true }, bp, settings);
    expect(shortened.test.sections[0].questions).toHaveLength(1);
    expect(calls).toHaveLength(2);
  });

  it('rejects manual generation without an explicit provider', async () => {
    await expect(generateTestWithAI(fakeBlueprint([{ name: 'Tests', count: 1 }]),
      makeSettings(), 'T', { mode: 'manual' })).rejects.toThrow('Choose at least one');
  });
});
