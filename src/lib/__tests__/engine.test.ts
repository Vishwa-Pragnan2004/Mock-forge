import { describe, expect, it } from 'vitest';
import { DEMO_TESTS } from '../../data/demoTests';
import { EXAM_PRESETS } from '../../data/presets';
import {
  computeTestAnalytics,
  createTargetedBlueprintFromWeakTopics,
} from '../analytics';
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
