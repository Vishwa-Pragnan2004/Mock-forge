import type { ExamBlueprint } from '../types/exam';

export const EXAM_PRESETS: ExamBlueprint[] = [
  {
    id: 'preset-jee-main',
    name: 'JEE Main (B.E./B.Tech)',
    description:
      'Physics, Chemistry, Mathematics with Single-Choice MCQs and Numerical (NAT) questions under +4 / -1 marking.',
    category: 'Engineering',
    timingMode: 'overall',
    totalTimeMinutes: 180,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'jee-phy',
        name: 'Physics',
        timeLimitMinutes: 60,
        syllabus:
          'Kinematics, Laws of Motion, Work Energy & Power, Rotational Motion, Gravitation, Thermodynamics, Electrostatics, Current Electricity, Magnetism & EMI, Optics, Modern Physics',
        difficultyMix: { easy: 25, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 20, positiveMarks: 4, negativeMarks: 1 },
          { type: 'numerical', count: 5, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'Use standard SI units, conceptual traps, and multi-concept numerical problems.',
      },
      {
        id: 'jee-chem',
        name: 'Chemistry',
        timeLimitMinutes: 60,
        syllabus:
          'Atomic Structure, Chemical Bonding, Thermodynamics, Equilibrium, Electrochemistry, Chemical Kinetics, Coordination Compounds, p/d/f-Block Elements, GOC, Hydrocarbons, Carbonyls & Biomolecules',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 20, positiveMarks: 4, negativeMarks: 1 },
          { type: 'numerical', count: 5, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'Balance Physical, Organic (reaction mechanisms), and Inorganic (NCERT trends).',
      },
      {
        id: 'jee-math',
        name: 'Mathematics',
        timeLimitMinutes: 60,
        syllabus:
          'Quadratic Equations, Complex Numbers, Matrices & Determinants, Permutations & Combinations, Binomial Theorem, Sequences & Series, Limits Continuity & Differentiability, Integrals, Differential Equations, Coordinate Geometry, Vectors & 3D, Probability',
        difficultyMix: { easy: 20, medium: 50, hard: 30 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 20, positiveMarks: 4, negativeMarks: 1 },
          { type: 'numerical', count: 5, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'Include multi-step algebraic simplifications and definite integration properties.',
      },
    ],
  },
  {
    id: 'preset-cat',
    name: 'CAT (MBA Entrance)',
    description:
      'Sectionally timed 40-minute locked sections: VARC, DILR (with caselet sets), and QA with TITA numericals and on-screen calculator.',
    category: 'Management',
    timingMode: 'sectional',
    totalTimeMinutes: 120,
    enableCalculator: true,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'cat-varc',
        name: 'VARC (Verbal Ability & RC)',
        timeLimitMinutes: 40,
        syllabus:
          'Reading Comprehension (Inference, Main Idea, Author Tone), Para Jumbles (TITA), Para Summary, Odd Sentence Out (TITA), Para Completion',
        difficultyMix: { easy: 20, medium: 55, hard: 25 },
        passageSetCount: 4,
        questionMix: [
          { type: 'single_mcq', count: 19, positiveMarks: 3, negativeMarks: 1 },
          { type: 'numerical', count: 5, positiveMarks: 3, negativeMarks: 0 },
        ],
        notes:
          'Group 4 Reading Comprehension passages (4 questions each) plus standalone VA questions. TITA Para Jumbles use integer sequence like 2413.',
      },
      {
        id: 'cat-dilr',
        name: 'DILR (Data Interpretation & LR)',
        timeLimitMinutes: 40,
        syllabus:
          'Arrangements & Scheduling, Games & Tournaments, Venn Diagrams & Set Theory, Caselets with Tables, Routes & Networks, Quantitative Reasoning Puzzles',
        difficultyMix: { easy: 15, medium: 50, hard: 35 },
        passageSetCount: 4,
        questionMix: [
          { type: 'single_mcq', count: 14, positiveMarks: 3, negativeMarks: 1 },
          { type: 'numerical', count: 6, positiveMarks: 3, negativeMarks: 0 },
        ],
        notes:
          'Each set must share a rich passage/table using Markdown tables and clear constraints across 4-5 linked questions.',
      },
      {
        id: 'cat-qa',
        name: 'QA (Quantitative Aptitude)',
        timeLimitMinutes: 40,
        syllabus:
          'Arithmetic (Percentages, Profit & Loss, TSD, Time & Work, Mixtures), Algebra (Quadratics, Inequalities, Functions, Progressions), Geometry & Mensuration, Number Systems, Modern Math (P&C, Probability)',
        difficultyMix: { easy: 25, medium: 50, hard: 25 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 14, positiveMarks: 3, negativeMarks: 1 },
          { type: 'numerical', count: 8, positiveMarks: 3, negativeMarks: 0 },
        ],
        notes: 'Focus on Arithmetic (~40%), Algebra (~30%), Geometry & Numbers (~30%).',
      },
    ],
  },
  {
    id: 'preset-upsc-gs',
    name: 'UPSC CSE Prelims (GS Paper I)',
    description:
      '100 analytical statement-based MCQs across Polity, Economy, History, Geography, Environment, and Science with +2 / -0.67 marking.',
    category: 'Civil Services',
    timingMode: 'overall',
    totalTimeMinutes: 120,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'upsc-gs1',
        name: 'General Studies Paper I',
        timeLimitMinutes: 120,
        syllabus:
          'Indian Polity & Constitution, Indian Economy & Banking, Ancient/Medieval/Modern History & Culture, Geography & Climatology, Environment & Biodiversity, Science & Technology, International Relations',
        difficultyMix: { easy: 20, medium: 50, hard: 30 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 100, positiveMarks: 2, negativeMarks: 0.67 },
        ],
        notes:
          'Include modern UPSC patterns: multi-statement ("How many of the above statements are correct?"), Assertion-Reason, and pair-matching MCQs.',
      },
    ],
  },
  {
    id: 'preset-gate-cs',
    name: 'GATE (Computer Science & IT)',
    description:
      'General Aptitude + Core CS combining Single MCQs, Multiple-Select MSQs, and Numerical NAT questions with virtual calculator.',
    category: 'Engineering',
    timingMode: 'overall',
    totalTimeMinutes: 180,
    enableCalculator: true,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'gate-ga',
        name: 'General Aptitude',
        timeLimitMinutes: 30,
        syllabus:
          'Verbal Aptitude, Quantitative Aptitude, Analytical & Spatial Reasoning, Data Interpretation',
        difficultyMix: { easy: 40, medium: 50, hard: 10 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 10, positiveMarks: 1.5, negativeMarks: 0.5 },
        ],
      },
      {
        id: 'gate-cs',
        name: 'Core Computer Science',
        timeLimitMinutes: 150,
        syllabus:
          'Engineering Mathematics (Discrete Math, Linear Algebra, Calculus, Probability), Digital Logic, Computer Organization, Programming & Data Structures, Algorithms, Theory of Computation, Compiler Design, Operating Systems, Databases, Computer Networks',
        difficultyMix: { easy: 20, medium: 50, hard: 30 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 30, positiveMarks: 2, negativeMarks: 0.67 },
          { type: 'multi_mcq', count: 10, positiveMarks: 2, negativeMarks: 0 },
          { type: 'numerical', count: 15, positiveMarks: 2, negativeMarks: 0 },
        ],
        notes:
          'Include C code tracing, asymptotic complexity, SQL/relational algebra, TCP congestion control, and OS scheduling/paging.',
      },
    ],
  },
  {
    id: 'preset-custom',
    name: 'Custom Exam Blueprint',
    description:
      'Start clean with one section and tailor sections, question formats, marking scheme, and syllabus to any exam.',
    category: 'Custom',
    timingMode: 'overall',
    totalTimeMinutes: 30,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'custom-sec-1',
        name: 'Section 1',
        timeLimitMinutes: 30,
        syllabus: 'Core Concepts, Problem Solving, Application',
        difficultyMix: { easy: 30, medium: 50, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 15, positiveMarks: 4, negativeMarks: 1 },
        ],
      },
    ],
  },
];

export function clonePresetToBlueprint(preset: ExamBlueprint, suffix = ''): ExamBlueprint {
  const now = new Date().toISOString();
  const uid = () => Math.random().toString(36).slice(2, 8);
  return {
    ...preset,
    id: `bp-${Date.now()}-${uid()}`,
    name: suffix ? `${preset.name} ${suffix}` : preset.name,
    createdAt: now,
    updatedAt: now,
    sections: preset.sections.map((sec) => ({
      ...sec,
      id: `sec-${uid()}`,
      difficultyMix: { ...sec.difficultyMix },
      questionMix: sec.questionMix.map((qm) => ({ ...qm })),
    })),
  };
}
