export type QuestionType = 'single_mcq' | 'multi_mcq' | 'numerical';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type TimingMode = 'overall' | 'sectional';

export type AIProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'nvidia'
  | 'ollama'
  | 'custom'
  | 'cloudflare';

export type TestSource =
  | 'demo'
  | 'paste_json'
  | 'api_gemini'
  | 'api_groq'
  | 'api_openrouter'
  | 'api_nvidia'
  | 'api_ollama'
  | 'api_custom'
  | 'api_cloudflare';

export interface QuestionTypeMix {
  type: QuestionType;
  count: number;
  positiveMarks: number;
  negativeMarks: number;
  partialMarking?: boolean;
}

export interface BlueprintSection {
  id: string;
  name: string;
  timeLimitMinutes: number;
  syllabus: string;
  difficultyMix: {
    easy: number;
    medium: number;
    hard: number;
  };
  passageSetCount: number;
  questionMix: QuestionTypeMix[];
  pyqSamples?: string;
  notes?: string;
}

export interface ExamBlueprint {
  id: string;
  name: string;
  description?: string;
  category: string;
  /** Which exam the aspirant is preparing for (added to prompts for context). */
  examGoal?: string;
  timingMode: TimingMode;
  totalTimeMinutes: number;
  enableCalculator: boolean;
  hideTopicTagsDuringTest: boolean;
  strictMode: boolean;
  sections: BlueprintSection[];
  createdAt: string;
  updatedAt: string;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface TestQuestion {
  id: string;
  sectionId: string;
  type: QuestionType;
  topic: string;
  difficulty: Difficulty;
  positiveMarks: number;
  negativeMarks: number;
  partialMarking?: boolean;
  passageId?: string;
  passageTitle?: string;
  passageText?: string;
  prompt: string;
  options: QuestionOption[];
  correctOptions: string[];
  numericalAnswer?: number;
  numericalTolerance?: number;
  explanation: string;
  verified?: boolean;
  sourceProvider?: AIProviderId;
  sourceModel?: string;
  generationFocus?: string;
}

export interface TestSectionData {
  id: string;
  blueprintSectionId: string;
  name: string;
  timeLimitMinutes: number;
  syllabus?: string;
  /** All generated questions (target + overage). The Question Browser shows these. */
  questions: TestQuestion[];
  /**
   * IDs of the questions that form the actual test (exact target count).
   * The TestRunner only uses these. When omitted, all `questions` are used.
   */
  testQuestionIds?: string[];
}

export interface GeneratedTest {
  allowedProviders?: AIProviderId[];
  partial?: boolean;
  id: string;
  blueprintId: string;
  title: string;
  timingMode: TimingMode;
  totalTimeMinutes: number;
  enableCalculator: boolean;
  hideTopicTagsDuringTest: boolean;
  strictMode: boolean;
  source: TestSource;
  modelUsed?: string;
  sections: TestSectionData[];
  createdAt: string;
}

export type QuestionStatus =
  | 'not_visited'
  | 'not_answered'
  | 'answered'
  | 'marked'
  | 'answered_marked';

export interface QuestionResponse {
  questionId: string;
  sectionId: string;
  selectedOptions: string[];
  numericalInput: string;
  status: QuestionStatus;
  timeSpentSeconds: number;
  visitCount: number;
}

export interface TestAttempt {
  id: string;
  testId: string;
  testTitle: string;
  startedAt: string;
  submittedAt?: string;
  status: 'in_progress' | 'completed';
  currentSectionIndex: number;
  currentQuestionIndex: number;
  overallRemainingSeconds: number;
  sectionRemainingSeconds: Record<string, number>;
  lockedSectionIds: string[];
  responses: Record<string, QuestionResponse>;
  /** Cached AI performance analysis (computed once, reused on later views). */
  aiAnalysis?: {
    text: string;
    provider: AIProviderId;
    model: string;
    generatedAt: string;
  };
}

export interface AIProviderSettings {
  activeProvider: AIProviderId;
  verifyAnswers: boolean;
  providers: Record<
    AIProviderId,
    {
      apiKey: string;
      model: string;
      baseUrl: string;
    }
  >;
}

export type QuestionOutcome = 'correct' | 'wrong' | 'unattempted';

export type TimeEfficiencyBucket =
  | 'fast_correct'
  | 'slow_correct'
  | 'rushed_mistake'
  | 'time_sink'
  | 'quick_skip';

export interface EvaluatedQuestion {
  question: TestQuestion;
  sectionName: string;
  globalIndex: number;
  sectionIndex: number;
  questionIndexInSection: number;
  response: QuestionResponse;
  isEvaluated: boolean;
  isAttempted: boolean;
  outcome: QuestionOutcome;
  marksAwarded: number;
  maxMarks: number;
  efficiencyBucket: TimeEfficiencyBucket;
}

export interface SectionAnalytics {
  sectionId: string;
  sectionName: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  maxScore: number;
  accuracyPercent: number;
  marksLostToNegative: number;
  timeSpentSeconds: number;
  avgTimePerQuestionSeconds: number;
}

export interface TopicAnalytics {
  topic: string;
  sectionName: string;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  maxScore: number;
  accuracyPercent: number;
  avgTimeSeconds: number;
}

export interface TestAnalytics {
  attemptId: string;
  testId: string;
  testTitle: string;
  totalQuestions: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  maxScore: number;
  percentageScore: number;
  accuracyPercent: number;
  marksGained: number;
  marksLostToNegative: number;
  totalTimeSpentSeconds: number;
  avgTimePerQuestionSeconds: number;
  sections: SectionAnalytics[];
  topics: TopicAnalytics[];
  evaluatedQuestions: EvaluatedQuestion[];
  weakTopics: TopicAnalytics[];
  buckets: Record<TimeEfficiencyBucket, number>;
}
