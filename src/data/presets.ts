import type { ExamBlueprint } from '../types/exam';

export const EXAM_PRESETS: ExamBlueprint[] = [
  {
    id: 'preset-jee-main',
    name: 'JEE Main (B.E./B.Tech)',
    examGoal: 'JEE Main 2026 (B.E./B.Tech)',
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
    examGoal: 'CAT 2026 (MBA Entrance)',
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
    examGoal: 'UPSC CSE Prelims 2026 (GS Paper I)',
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
    examGoal: 'GATE 2026 (Computer Science & IT)',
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
    examGoal: 'Custom Exam',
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
  {
    id: 'preset-neet-ug',
    name: 'NEET UG (Medical)',
    examGoal: 'NEET UG 2026 (Medical)',
    description:
      'Physics, Chemistry, Botany & Zoology — 200 single-choice MCQs (+4 / -1), 180 minutes, NCERT-based syllabus.',
    category: 'Medical',
    timingMode: 'overall',
    totalTimeMinutes: 180,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'neet-phy',
        name: 'Physics',
        timeLimitMinutes: 45,
        syllabus:
          'Physical World & Measurement, Kinematics, Laws of Motion, Work Energy & Power, Systems of Particles & Rotational Motion, Gravitation, Properties of Bulk Matter, Thermodynamics, Behaviour of Perfect Gas & Kinetic Theory, Oscillations & Waves, Electrostatics, Current Electricity, Magnetic Effects of Current & Magnetism, EMI & AC, Electromagnetic Waves, Optics, Dual Nature of Radiation & Matter, Atoms & Nuclei, Electronic Devices, Communication Systems',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 50, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'NCERT Class 11 & 12 Physics; conceptual and formula-based MCQs.',
      },
      {
        id: 'neet-chem',
        name: 'Chemistry',
        timeLimitMinutes: 45,
        syllabus:
          'Some Basic Concepts, Atomic Structure, Classification of Elements & Periodicity, Chemical Bonding, States of Matter, Thermodynamics, Equilibrium, Redox Reactions, Hydrogen, s-Block, p-Block (Groups 13-18), d & f Block, Coordination Compounds, Haloalkanes & Haloarenes, Alcohols Phenols & Ethers, Aldehydes Ketones & Carboxylic Acids, Organic Compounds Containing Nitrogen, Biomolecules, Polymers, Chemistry in Everyday Life, Environmental Chemistry',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 50, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'NCERT Class 11 & 12 Chemistry; balanced Physical, Organic, Inorganic.',
      },
      {
        id: 'neet-botany',
        name: 'Botany',
        timeLimitMinutes: 45,
        syllabus:
          'Diversity in Living World, Structural Organisation in Plants, Cell Structure & Function, Plant Physiology, Reproduction in Organisms, Genetics & Evolution, Biology & Human Welfare, Biotechnology & Its Applications, Ecology & Environment',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 50, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'NCERT Class 11 & 12 Biology (Botany portion).',
      },
      {
        id: 'neet-zoology',
        name: 'Zoology',
        timeLimitMinutes: 45,
        syllabus:
          'Structural Organisation in Animals, Digestion & Absorption, Breathing & Exchange of Gases, Body Fluids & Circulation, Excretory Products & Elimination, Locomotion & Movement, Neural Control & Coordination, Chemical Coordination & Integration, Human Reproduction, Reproductive Health, Principles of Inheritance & Variation, Molecular Basis of Inheritance, Evolution, Human Health & Disease, Strategies for Enhancement in Food Production, Microbes in Human Welfare',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 50, positiveMarks: 4, negativeMarks: 1 },
        ],
        notes: 'NCERT Class 11 & 12 Biology (Zoology portion).',
      },
    ],
  },
  {
    id: 'preset-ssc-cgl',
    name: 'SSC CGL (Staff Selection Commission)',
    examGoal: 'SSC CGL 2026 (Tier I)',
    description:
      'Tier I: General Intelligence & Reasoning, General Awareness, Quantitative Aptitude, English Comprehension — 100 questions (+2 / -0.5), 60 minutes.',
    category: 'Government Jobs',
    timingMode: 'overall',
    totalTimeMinutes: 60,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'ssc-gir',
        name: 'General Intelligence & Reasoning',
        timeLimitMinutes: 15,
        syllabus:
          'Analogies, Similarities & Differences, Space Visualization, Problem Solving, Analysis, Judgement, Decision Making, Visual Memory, Discrimination, Observation, Relationship Concepts, Arithmetical Reasoning, Figural Classification, Arithmetic Number Series, Semantic Analogy, Symbolic/Number Operations, Trends, Space Orientation, Venn Diagrams, Coding-Decoding, Blood Relations, Direction Sense',
        difficultyMix: { easy: 35, medium: 50, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 25, positiveMarks: 2, negativeMarks: 0.5 },
        ],
        notes: 'Fast-paced reasoning; accuracy and speed matter.',
      },
      {
        id: 'ssc-ga',
        name: 'General Awareness',
        timeLimitMinutes: 15,
        syllabus:
          'History (Ancient/Medieval/Modern India), Geography (India & World), Polity & Constitution, Economy, Science & Technology, Biology, Physics, Chemistry, Current Affairs (National & International), Awards & Honours, Sports',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 25, positiveMarks: 2, negativeMarks: 0.5 },
        ],
        notes: 'Current affairs weightage high; focus last 6-12 months.',
      },
      {
        id: 'ssc-qa',
        name: 'Quantitative Aptitude',
        timeLimitMinutes: 15,
        syllabus:
          'Number Systems, Computation of Whole Numbers, Decimals & Fractions, Percentage, Ratio & Proportion, Square Roots, Averages, Interest (Simple & Compound), Profit & Loss, Discount, Partnership Business, Time & Distance, Time & Work, Algebra, Geometry, Mensuration, Trigonometry, Statistics',
        difficultyMix: { easy: 25, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 25, positiveMarks: 2, negativeMarks: 0.5 },
        ],
        notes: 'Arithmetic-heavy; shortcuts and mental math essential.',
      },
      {
        id: 'ssc-english',
        name: 'English Comprehension',
        timeLimitMinutes: 15,
        syllabus:
          'Spot the Error, Fill in the Blanks, Synonyms/Homonyms, Antonyms, Spellings, Idioms & Phrases, One Word Substitution, Improvement of Sentences, Active/Passive Voice, Conversion into Direct/Indirect Narration, Shuffling of Sentence Parts, Shuffling of Sentences in a Passage, Cloze Passage, Comprehension Passage',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 2,
        questionMix: [
          { type: 'single_mcq', count: 25, positiveMarks: 2, negativeMarks: 0.5 },
        ],
        notes: 'Two unseen passages + grammar and vocabulary questions.',
      },
    ],
  },
  {
    id: 'preset-rrb-ntpc',
    name: 'RRB NTPC (Railway Recruitment)',
    examGoal: 'RRB NTPC 2026 (CBT-1)',
    description:
      'Mathematics, General Intelligence & Reasoning, General Awareness — 100 MCQs (+1 / -0.33), 90 minutes, CBT-1 pattern.',
    category: 'Government Jobs',
    timingMode: 'overall',
    totalTimeMinutes: 90,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'rrb-math',
        name: 'Mathematics',
        timeLimitMinutes: 30,
        syllabus:
          'Number System, Decimals, Fractions, LCM & HCF, Ratio & Proportions, Percentage, Mensuration, Time & Work, Time & Distance, Simple & Compound Interest, Profit & Loss, Elementary Algebra, Geometry & Trigonometry, Elementary Statistics',
        difficultyMix: { easy: 35, medium: 50, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 30, positiveMarks: 1, negativeMarks: 0.33 },
        ],
        notes: 'Class 10 level mathematics; focus on speed.',
      },
      {
        id: 'rrb-reasoning',
        name: 'General Intelligence & Reasoning',
        timeLimitMinutes: 30,
        syllabus:
          'Analogies, Alphabetical & Number Series, Coding & Decoding, Mathematical Operations, Relationships, Analytical Reasoning, Syllogism, Jumbling, Venn Diagrams, Data Interpretation & Sufficiency, Conclusions & Decision Making, Similarities & Differences, Analytical Reasoning, Classification, Directions, Statement – Arguments & Assumptions',
        difficultyMix: { easy: 35, medium: 50, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 35, positiveMarks: 1, negativeMarks: 0.33 },
        ],
        notes: 'Pattern-based logical reasoning questions.',
      },
      {
        id: 'rrb-ga',
        name: 'General Awareness',
        timeLimitMinutes: 30,
        syllabus:
          'Current Affairs, Indian Geography, Indian History & Culture, Indian Polity & Constitution, Indian Economy, Environmental Issues, Science & Technology, Computers & AI, Sports, International Organizations, Famous Personalities, Flora & Fauna',
        difficultyMix: { easy: 35, medium: 50, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 35, positiveMarks: 1, negativeMarks: 0.33 },
        ],
        notes: 'Railway-specific general knowledge and current affairs.',
      },
    ],
  },
  {
    id: 'preset-cuet-ug',
    name: 'CUET UG (Common University Entrance Test)',
    examGoal: 'CUET UG 2026 (Common University Entrance Test)',
    description:
      'Section I (Language), Section II (Domain Subjects), Section III (General Test) — NCERT Class 12 syllabus based MCQs.',
    category: 'University Entrance',
    timingMode: 'overall',
    totalTimeMinutes: 180,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'cuet-lang',
        name: 'Section IA/IB (Language)',
        timeLimitMinutes: 45,
        syllabus:
          'Reading Comprehension (Factual, Literary, Narrative), Literary Aptitude, Vocabulary, Grammar, Verbal Ability, Rearranging Parts, Choosing Correct Word, Synonyms & Antonyms',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 3,
        questionMix: [
          { type: 'single_mcq', count: 40, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Reading comprehension passages followed by MCQs.',
      },
      {
        id: 'cuet-domain',
        name: 'Section II (Domain Subject)',
        timeLimitMinutes: 45,
        syllabus:
          'NCERT Class 12 syllabus for chosen domain subject (Physics/Chemistry/Biology/Maths/Accountancy/Business Studies/Economics/History/Political Science/Geography etc.)',
        difficultyMix: { easy: 25, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 45, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Strictly NCERT-based; conceptual MCQs.',
      },
      {
        id: 'cuet-gt',
        name: 'Section III (General Test)',
        timeLimitMinutes: 45,
        syllabus:
          'General Knowledge, Current Affairs, General Mental Ability, Numerical Ability, Quantitative Reasoning, Logical & Analytical Reasoning',
        difficultyMix: { easy: 30, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 50, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Mixed bag of GK, reasoning, and basic numeracy.',
      },
    ],
  },
  {
    id: 'preset-clat',
    name: 'CLAT (Law Entrance)',
    examGoal: 'CLAT 2026 (Law Entrance)',
    description:
      'English Language, Current Affairs incl. GK, Legal Reasoning, Logical Reasoning, Quantitative Techniques — comprehension-based MCQs.',
    category: 'Law',
    timingMode: 'overall',
    totalTimeMinutes: 120,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'clat-english',
        name: 'English Language',
        timeLimitMinutes: 24,
        syllabus:
          'Comprehension Passages (450 words each), Word Meanings & Phrases, Summarising, Drawing Conclusions, Arguments & Assumptions',
        difficultyMix: { easy: 25, medium: 55, hard: 20 },
        passageSetCount: 4,
        questionMix: [
          { type: 'single_mcq', count: 22, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Passage-based comprehension questions.',
      },
      {
        id: 'clat-ca',
        name: 'Current Affairs incl. General Knowledge',
        timeLimitMinutes: 24,
        syllabus:
          'Contemporary events of significance from India and the world, Arts & Culture, International Affairs, Historical Events of Continuing Significance',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 4,
        questionMix: [
          { type: 'single_mcq', count: 22, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Passage-based current affairs and general knowledge.',
      },
      {
        id: 'clat-legal',
        name: 'Legal Reasoning',
        timeLimitMinutes: 24,
        syllabus:
          'Legal Principles & Propositions, Fact-Based Application, Moral & Philosophical Enquiries, Awareness of Law & Polity',
        difficultyMix: { easy: 20, medium: 55, hard: 25 },
        passageSetCount: 4,
        questionMix: [
          { type: 'single_mcq', count: 22, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Apply given legal principles to fact situations.',
      },
      {
        id: 'clat-lr',
        name: 'Logical Reasoning',
        timeLimitMinutes: 24,
        syllabus:
          'Arguments, Premises & Conclusions, Analogies, Relationships, Logical Sequences, Calculus & Set Theory (basic), Syllogisms, Blood Relations, Coding-Decoding',
        difficultyMix: { easy: 25, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 22, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Logic-based MCQs without prior legal knowledge.',
      },
      {
        id: 'clat-qt',
        name: 'Quantitative Techniques',
        timeLimitMinutes: 24,
        syllabus:
          'Deriving Information from Passages/Graphs/Charts, Algebra, Mensuration, Statistics (mean, median, mode), Ratios & Proportions',
        difficultyMix: { easy: 30, medium: 55, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 22, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Data interpretation from charts/graphs/tables.',
      },
    ],
  },
  {
    id: 'preset-ibps-po',
    name: 'IBPS PO (Banking)',
    examGoal: 'IBPS PO 2026 (Prelims)',
    description:
      'Prelims: English Language, Quantitative Aptitude, Reasoning Ability — 100 MCQs (+1 / -0.25), 60 minutes.',
    category: 'Banking',
    timingMode: 'sectional',
    totalTimeMinutes: 60,
    enableCalculator: false,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'ibps-english',
        name: 'English Language',
        timeLimitMinutes: 20,
        syllabus:
          'Reading Comprehension, Cloze Test, Para Jumbles, Error Spotting, Sentence Improvement, Fill in the Blanks, Synonyms & Antonyms, Idioms & Phrases',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 2,
        questionMix: [
          { type: 'single_mcq', count: 30, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Speed-based English section.',
      },
      {
        id: 'ibps-reasoning',
        name: 'Reasoning Ability',
        timeLimitMinutes: 20,
        syllabus:
          'Puzzles & Seating Arrangements, Blood Relations, Coding-Decoding, Inequalities, Syllogism, Direction Sense, Data Sufficiency, Input-Output, Order & Ranking, Alphanumeric Series',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 35, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'Puzzle-heavy; practice seating arrangements.',
      },
      {
        id: 'ibps-quant',
        name: 'Quantitative Aptitude',
        timeLimitMinutes: 20,
        syllabus:
          'Simplification, Quadratic Equations, Number Series, Data Interpretation (Tables/Bar/Line/Pie Charts), Arithmetic (Profit & Loss, Time & Work, TSD, SI/CI, Mixtures), Mensuration',
        difficultyMix: { easy: 30, medium: 55, hard: 15 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 35, positiveMarks: 1, negativeMarks: 0.25 },
        ],
        notes: 'DI sets carry significant weightage.',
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
