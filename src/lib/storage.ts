import { DEMO_TESTS } from '../data/demoTests';
import { EXAM_PRESETS } from '../data/presets';
import type {
  AIProviderSettings,
  ExamBlueprint,
  GeneratedTest,
  TestAttempt,
} from '../types/exam';

const KEYS = {
  blueprints: 'mockforge_blueprints_v1',
  tests: 'mockforge_tests_v1',
  attempts: 'mockforge_attempts_v1',
  aiSettings: 'mockforge_ai_settings_v1',
} as const;

export const DEFAULT_AI_SETTINGS: AIProviderSettings = {
  activeProvider: 'gemini',
  verifyAnswers: false,
  providers: {
    gemini: {
      apiKey: '',
      model: 'gemini-3.5-flash',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    },
    groq: {
      apiKey: '',
      model: 'openai/gpt-oss-120b',
      baseUrl: 'https://api.groq.com/openai/v1',
    },
    openrouter: {
      apiKey: '',
      model: 'baidu/ernie-5.5-flash-preview:free',
      baseUrl: 'https://openrouter.ai/api/v1',
    },
    nvidia: {
      apiKey: '',
      model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
    },
    ollama: {
      apiKey: 'ollama',
      model: 'qwen2.5:7b',
      baseUrl: 'http://localhost:11434/v1',
    },
    custom: {
      apiKey: '',
      model: '',
      baseUrl: '',
    },
    cloudflare: {
      apiKey: '',
      model: '@cf/meta/llama-3.1-8b-instruct',
      baseUrl: 'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/',
    },
  },
};

const RETIRED_MODEL_REPLACEMENTS: Record<string, string> = {
  'gemini-1.5-flash': 'gemini-3.5-flash',
  'gemini-2.0-flash': 'gemini-3.5-flash',
  'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite',
  'gemini-2.5-flash': 'gemini-3.5-flash',
  'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  'llama-3.1-8b-instant': 'openai/gpt-oss-20b',
  'qwen/qwen3-32b': 'qwen/qwen3-8b:free',
  'meta-llama/llama-3.3-70b-instruct:free': 'meta-llama/llama-3.2-3b-instruct:free',
  'google/gemma-3-27b-it:free': 'meta-llama/llama-3.2-3b-instruct:free',
  'google/gemma-4-31b-it:free': 'meta-llama/llama-3.2-3b-instruct:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free': 'meta-llama/llama-3.2-3b-instruct:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free': 'meta-llama/llama-3.2-3b-instruct:free',
  'deepseek/deepseek-r1:free': 'meta-llama/llama-3.2-3b-instruct:free',
};

function migrateModelId(model: string | undefined, fallback: string): string {
  const trimmed = (model || '').trim();
  if (!trimmed) return fallback;
  return RETIRED_MODEL_REPLACEMENTS[trimmed] ?? trimmed;
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly; UI state continues in memory
  }
}

export function loadBlueprints(): ExamBlueprint[] {
  const stored = safeRead<ExamBlueprint[] | null>(KEYS.blueprints, null);
  if (stored && stored.length > 0) {
    // Migration: drop the legacy auto-seeded preset exams (JEE/NEET/etc.) that
    // older versions created, so the custom builder is a clean slate. Blueprints
    // the user actually customised (renamed / edited) are kept.
    const presetNames = new Set(EXAM_PRESETS.map((p) => p.name));
    const cleaned = stored.filter((bp) => {
      if (!presetNames.has(bp.name)) return true;
      // Keep if the user added their own content beyond the preset defaults.
      return Boolean(bp.examGoal?.trim());
    });
    if (cleaned.length === 0) {
      const blank = createBlankBlueprint();
      safeWrite(KEYS.blueprints, [blank]);
      return [blank];
    }
    if (cleaned.length !== stored.length) {
      safeWrite(KEYS.blueprints, cleaned);
    }
    return cleaned;
  }
  // Custom test builder starts as a brand-new blank slate (no preset exams).
  const blank = createBlankBlueprint();
  safeWrite(KEYS.blueprints, [blank]);
  return [blank];
}

/** A fresh, empty blueprint for the custom test builder. */
export function createBlankBlueprint(): ExamBlueprint {
  const now = new Date().toISOString();
  return {
    id: `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    category: '',
    examGoal: '',
    timingMode: 'overall',
    totalTimeMinutes: 60,
    enableCalculator: true,
    hideTopicTagsDuringTest: false,
    strictMode: false,
    sections: [
      {
        id: `sec-${Date.now().toString(36)}`,
        name: 'Section 1',
        timeLimitMinutes: 30,
        syllabus: '',
        difficultyMix: { easy: 30, medium: 50, hard: 20 },
        passageSetCount: 0,
        questionMix: [
          { type: 'single_mcq', count: 10, positiveMarks: 4, negativeMarks: 1 },
        ],
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function saveBlueprints(blueprints: ExamBlueprint[]): void {
  safeWrite(KEYS.blueprints, blueprints);
}

export function loadTests(): GeneratedTest[] {
  const stored = safeRead<GeneratedTest[] | null>(KEYS.tests, null);
  if (stored && stored.length > 0) return stored;
  safeWrite(KEYS.tests, DEMO_TESTS);
  return DEMO_TESTS;
}

export function saveTests(tests: GeneratedTest[]): void {
  safeWrite(KEYS.tests, tests);
}

export function loadAttempts(): TestAttempt[] {
  return safeRead<TestAttempt[]>(KEYS.attempts, []);
}

export function saveAttempts(attempts: TestAttempt[]): void {
  safeWrite(KEYS.attempts, attempts);
}

export function loadAISettings(): AIProviderSettings {
  const stored = safeRead<Partial<AIProviderSettings> | null>(KEYS.aiSettings, null);
  if (!stored) return DEFAULT_AI_SETTINGS;
  const geminiCfg = { ...DEFAULT_AI_SETTINGS.providers.gemini, ...stored.providers?.gemini };
  const groqCfg = { ...DEFAULT_AI_SETTINGS.providers.groq, ...stored.providers?.groq };
  const openrouterCfg = {
    ...DEFAULT_AI_SETTINGS.providers.openrouter,
    ...stored.providers?.openrouter,
  };
  const nvidiaCfg = {
    ...DEFAULT_AI_SETTINGS.providers.nvidia,
    ...stored.providers?.nvidia,
  };
  return {
    activeProvider: stored.activeProvider ?? DEFAULT_AI_SETTINGS.activeProvider,
    verifyAnswers: stored.verifyAnswers ?? DEFAULT_AI_SETTINGS.verifyAnswers,
    providers: {
      gemini: {
        ...geminiCfg,
        model: migrateModelId(geminiCfg.model, DEFAULT_AI_SETTINGS.providers.gemini.model),
      },
      groq: {
        ...groqCfg,
        model: migrateModelId(groqCfg.model, DEFAULT_AI_SETTINGS.providers.groq.model),
      },
      openrouter: {
        ...openrouterCfg,
        model: migrateModelId(
          openrouterCfg.model,
          DEFAULT_AI_SETTINGS.providers.openrouter.model,
        ),
      },
      nvidia: {
        ...nvidiaCfg,
        model: migrateModelId(
          nvidiaCfg.model,
          DEFAULT_AI_SETTINGS.providers.nvidia.model,
        ),
      },
      ollama: { ...DEFAULT_AI_SETTINGS.providers.ollama, ...stored.providers?.ollama },
      custom: { ...DEFAULT_AI_SETTINGS.providers.custom, ...stored.providers?.custom },
      cloudflare: {
        ...DEFAULT_AI_SETTINGS.providers.cloudflare,
        ...stored.providers?.cloudflare,
        model: migrateModelId(
          stored.providers?.cloudflare?.model,
          DEFAULT_AI_SETTINGS.providers.cloudflare.model,
        ),
      },
    },
  };
}

export function saveAISettings(settings: AIProviderSettings): void {
  safeWrite(KEYS.aiSettings, settings);
}

export function createInitialAttempt(test: GeneratedTest): TestAttempt {
  const responses: TestAttempt['responses'] = {};
  const sectionRemainingSeconds: Record<string, number> = {};

  test.sections.forEach((sec) => {
    sectionRemainingSeconds[sec.id] = sec.timeLimitMinutes * 60;
    sec.questions.forEach((q) => {
      responses[q.id] = {
        questionId: q.id,
        sectionId: sec.id,
        selectedOptions: [],
        numericalInput: '',
        status: 'not_visited',
        timeSpentSeconds: 0,
        visitCount: 0,
      };
    });
  });

  // Mark the first question as visited/not_answered right away
  const firstQuestion = test.sections[0]?.questions[0];
  if (firstQuestion) {
    responses[firstQuestion.id] = {
      ...responses[firstQuestion.id],
      status: 'not_answered',
      visitCount: 1,
    };
  }

  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    testId: test.id,
    testTitle: test.title,
    startedAt: new Date().toISOString(),
    status: 'in_progress',
    currentSectionIndex: 0,
    currentQuestionIndex: 0,
    overallRemainingSeconds: test.totalTimeMinutes * 60,
    sectionRemainingSeconds,
    lockedSectionIds: [],
    responses,
  };
}
