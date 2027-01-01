import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AI_PROVIDER_META,
  fetchServerAIHealth,
  generateTestWithAI,
  ServerAIErrorImpl,
  type GenerationActivity,
  type GenerationProgress,
  type PromptLogEntry,
  type ServerAIError,
  type ServerAIHealth,
} from '../lib/aiClients';
import {
  getBlueprintMaxMarks,
  getBlueprintTotalQuestions,
  getSectionTotalQuestions,
} from '../lib/promptAndParser';
import type {
  AIProviderId,
  AIProviderSettings,
  ExamBlueprint,
  GeneratedTest,
} from '../types/exam';
import { GenerationDashboard } from './GenerationDashboard';

interface GenerateTestPageProps {
  blueprint: ExamBlueprint;
  aiSettings: AIProviderSettings;
  serverHealth: ServerAIHealth | null;
  onRefreshHealth: (health: ServerAIHealth) => void;
  onTestReady: (test: GeneratedTest, startImmediately: boolean) => void;
  onCancel: () => void;
}

/**
 * Full-page AI test generation view for a selected exam blueprint.
 */
export function GenerateTestPage({
  blueprint,
  aiSettings,
  serverHealth,
  onRefreshHealth,
  onTestReady,
  onCancel,
}: GenerateTestPageProps) {
  const [testTitle, setTestTitle] = useState(
    () =>
      `${blueprint.name} — Mock #${new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      })}`,
  );
  const [verifyKeys, setVerifyKeys] = useState(aiSettings.verifyAnswers);
  const [isGenerating, setIsGenerating] = useState(false);
  const [refreshingHealth, setRefreshingHealth] = useState(false);
  const [progress, setProgress] = useState<GenerationProgress | null>(null);
  const [activity, setActivity] = useState<GenerationActivity>([]);
  const [promptLog, setPromptLog] = useState<PromptLogEntry[]>([]);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showApiError, setShowApiError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ServerAIError | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [enoughQuestions, setEnoughQuestions] = useState(false);
  // Which providers to use for QUESTION GENERATION. Empty = all configured.
  const [selectedProviders, setSelectedProviders] = useState<AIProviderId[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const activeMeta = AI_PROVIDER_META[aiSettings.activeProvider];
  const activeCfg = aiSettings.providers[aiSettings.activeProvider];
  const clientReady =
    (!activeMeta.needsKey &&
      Boolean(activeCfg.baseUrl.trim()) &&
      Boolean(activeCfg.model.trim())) ||
    Boolean(activeCfg.apiKey.trim());

  const isEngineReady = Boolean(serverHealth?.ready) || clientReady;
  const activeLabel = serverHealth?.ready
    ? `${serverHealth.providerLabel} · ${serverHealth.model} (Server .env)`
    : clientReady
      ? `${activeMeta.label} · ${activeCfg.model}`
      : 'Not Configured';

  const totalQuestions = getBlueprintTotalQuestions(blueprint);
  const maxMarks = getBlueprintMaxMarks(blueprint);

  // All providers from AI_PROVIDER_META are shown as UI options. Whether a
  // provider actually has a valid key is validated at generation time
  // (server .env via useEnvKey, or browser-entered API key). This way users
  // can select any provider even if they haven't entered a key yet.
  const availableProviders: AIProviderId[] = Object.keys(
    AI_PROVIDER_META,
  ) as AIProviderId[];

  const toggleProvider = (id: AIProviderId) => {
    setSelectedProviders((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  };

  const handleRefresh = async () => {
    setRefreshingHealth(true);
    try {
      const next = await fetchServerAIHealth();
      onRefreshHealth(next);
    } finally {
      setRefreshingHealth(false);
    }
  };

  const handleGenerate = async (startImmediately: boolean) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setIsGenerating(true);
    setError(null);
    setApiError(null);
    setShowApiError(false);
    setWarnings([]);
    setEnoughQuestions(false);
    setProgress(null);
    setActivity([]);
    setPromptLog([]);

    try {
      const effectiveSettings: AIProviderSettings = {
        ...aiSettings,
        verifyAnswers: verifyKeys,
      };
      const result = await generateTestWithAI(
        blueprint,
        effectiveSettings,
        testTitle,
        {
          serverHealth,
          signal: controller.signal,
          onProgress: (p) => setProgress(p),
          onActivity: (a) => setActivity(a),
          onPrompt: (provider, model, prompt) =>
            setPromptLog((prev) => [...prev, { provider, model, prompt }]),
          allowedProviders:
            selectedProviders.length > 0 ? selectedProviders : undefined,
          onEnoughQuestions: () => setEnoughQuestions(true),
        },
      );
      setWarnings(result.warnings);
      onTestReady(result.test, startImmediately);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not generate mock test.';
      setError(msg);
      if (err instanceof ServerAIErrorImpl) {
        setApiError(err);
      } else {
        setApiError({
          message: msg,
          code: 'UNKNOWN',
          retryable: false,
        } as ServerAIError);
      }
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    if (isGenerating) {
      abortRef.current?.abort();
    } else {
      onCancel();
    }
  };

  const progressPct =
    progress && progress.totalTarget > 0
      ? Math.min(
          100,
          Math.round((progress.totalGenerated / progress.totalTarget) * 100),
        )
      : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/custom-test/${blueprint.id}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Custom Test Builder
        </Link>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Generate AI Mock Test
            </h1>
            <p className="text-xs text-slate-500">
              {blueprint.name} · {totalQuestions} Questions ·{' '}
              {blueprint.totalTimeMinutes} min
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-5 p-6">
          {/* Mock Title */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Mock Test Name
            </label>
            <input
              type="text"
              disabled={isGenerating}
              value={testTitle}
              onChange={(e) => setTestTitle(e.target.value)}
              placeholder="e.g. ASO Full Mock #1"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none disabled:bg-slate-50"
            />
          </div>

          {/* Engine Status */}
          {isEngineReady ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <div>
                  <div className="text-xs font-bold text-emerald-900">
                    AI Engine Ready
                  </div>
                  <div className="text-xs text-emerald-700">{activeLabel}</div>
                </div>
              </div>
              <Link
                to="/settings"
                aria-disabled={isGenerating}
                onClick={(e) => {
                  if (isGenerating) e.preventDefault();
                }}
                className={`inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 ${
                  isGenerating ? 'pointer-events-none opacity-50' : ''
                }`}
              >
                <Settings className="h-3.5 w-3.5" />
                Settings
              </Link>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="text-xs text-amber-950">
                  <p className="text-sm font-bold">
                    One-time setup needed to activate AI generation
                  </p>
                  <p className="mt-1 text-amber-900">
                    Add a free{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">
                      GEMINI_API_KEY
                    </code>{' '}
                    or{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">
                      GROQ_API_KEY
                    </code>{' '}
                    in your project&apos;s{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">
                      .env
                    </code>{' '}
                    file (copied from{' '}
                    <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">
                      .env.example
                    </code>
                    ), so aspirants can generate tests in 1 click without any setup.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pl-7">
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshingHealth}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-40"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      refreshingHealth ? 'animate-spin' : ''
                    }`}
                  />
                  Retry Health Check
                </button>
                <Link
                  to="/settings"
                  className={`inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 ${
                    refreshingHealth ? 'pointer-events-none opacity-40' : ''
                  }`}
                  aria-disabled={refreshingHealth}
                  onClick={(e) => {
                    if (refreshingHealth) e.preventDefault();
                  }}
                >
                  <Settings className="h-3.5 w-3.5" />
                  Or Enter Free Key Here
                </Link>
              </div>
            </div>
          )}

          {/* Enough Questions Reached */}
          {isGenerating && enoughQuestions && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div className="text-xs text-emerald-900">
                  <p className="text-sm font-bold">
                    Target reached for all sections — finishing up
                  </p>
                  <p className="mt-1 text-emerald-700 text-xs">
                    Your test is ready to open as soon as finalization completes.
                    Extra questions from parallel providers are kept in the
                    question bank.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Blueprint Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-600 uppercase">
                <Layers className="h-3.5 w-3.5 text-blue-600" />
                Exam Structure ({totalQuestions} Qs · {maxMarks} Marks)
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                <Clock className="h-3.5 w-3.5" />
                {blueprint.totalTimeMinutes} min (
                {blueprint.timingMode === 'sectional'
                  ? 'Sectional Timers'
                  : 'Overall Timer'}
                )
              </span>
            </div>

            <div className="space-y-2">
              {blueprint.sections.map((sec, idx) => {
                const secTarget = getSectionTotalQuestions(sec);
                const isCurrent = isGenerating && progress?.sectionIndex === idx;
                const isDone =
                  isGenerating &&
                  progress &&
                  (progress.sectionIndex > idx ||
                    (isCurrent && progress.stage === 'done'));

                return (
                  <div
                    key={sec.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="font-bold text-slate-900">{sec.name}</div>
                      <div className="truncate text-slate-500">
                        {secTarget} questions · {sec.syllabus}
                      </div>
                    </div>

                    <div className="shrink-0 font-semibold">
                      {isDone ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-4 w-4" /> Ready
                        </span>
                      ) : isCurrent && progress ? (
                        <span className="inline-flex items-center gap-1.5 text-blue-600">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          {progress.stage === 'verifying'
                            ? 'Verifying answers...'
                            : `Batch ${progress.batchIndex + 1}/${progress.totalBatches}`}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
                          {secTarget} Qs
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Progress Bar during generation */}
          {isGenerating && progress && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-blue-900">
                <span>
                  {progress.stage === 'verifying'
                    ? `Checking answer keys for ${progress.sectionName}...`
                    : `Generating ${progress.sectionName} (Batch ${progress.batchIndex + 1} of ${progress.totalBatches})...`}
                </span>
                <span className="font-mono">
                  {progress.totalGenerated} / {progress.totalTarget} Qs (
                  {progressPct}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${Math.max(5, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {/* Live Provider Activity — advanced mini dashboard */}
          {(isGenerating || activity.length > 0) && activity.length > 0 && (
            <GenerationDashboard
              activity={activity}
              isGenerating={isGenerating}
              totalTarget={
                progress?.totalTarget ?? totalQuestions
              }
            />
          )}

          {/* Prompt inspector — exact prompt sent to each provider */}
          {promptLog.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <button
                type="button"
                onClick={() => setShowPrompt((s) => !s)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Terminal className="h-4 w-4 text-slate-600" />
                  Prompts sent to AI ({promptLog.length})
                </span>
                <span className="text-[11px] font-semibold text-blue-600">
                  {showPrompt ? 'Hide' : 'Show'}
                </span>
              </button>
              {showPrompt && (
                <div className="mt-3 space-y-3">
                  {promptLog.map((p, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50/60 p-3"
                    >
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                          {AI_PROVIDER_META[p.provider]?.label ?? p.provider}
                        </span>
                        <span className="truncate font-mono text-slate-400">
                          {p.model}
                        </span>
                      </div>
                      <pre className="max-h-64 overflow-auto rounded-md bg-slate-900 p-3 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-slate-100">
                        {p.prompt}
                      </pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Provider selection (question generation only) */}
          {availableProviders.length > 1 && (
            <div className="rounded-xl border border-slate-200 p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                  AI Providers for Question Generation
                </span>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setSelectedProviders([])}
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
                >
                  Use All (default)
                </button>
              </div>
              <p className="mb-2.5 text-[11px] text-slate-500">
                Choose which APIs generate questions. The syllabus is still
                divided automatically across your selection.
              </p>
              <div className="flex flex-wrap gap-2">
                {availableProviders.map((id) => {
                  const meta = AI_PROVIDER_META[id];
                  const selected =
                    selectedProviders.length === 0 ||
                    selectedProviders.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => toggleProvider(id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                        selected
                          ? 'border-blue-600 bg-blue-50 text-blue-700 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {selected && (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                      </span>
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Accuracy Verification Toggle */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
            <input
              type="checkbox"
              disabled={isGenerating}
              checked={verifyKeys}
              onChange={(e) => setVerifyKeys(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <div>
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Double-check answer keys with AI
              </span>
              <p className="text-[11px] text-slate-500">
                Recommended for math and reasoning exams. Runs a quick second pass to verify solutions.
              </p>
            </div>
          </label>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
              <strong>Could not finish generation:</strong> {error}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              {warnings.map((w, idx) => (
                <div key={idx}>• {w}</div>
              ))}
            </div>
          )}

          {apiError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5">
              <button
                type="button"
                onClick={() => setShowApiError((s) => !s)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="h-4 w-4 text-rose-600" />
                  Raw API Error Response
                </span>
                <span className="text-[11px] font-semibold text-rose-600">
                  {showApiError ? 'Hide' : 'Show'}
                </span>
              </button>
              {showApiError && (
                <div className="mt-3 space-y-2">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1">
                    Error message
                  </div>
                  <pre className="rounded-md bg-rose-900/50 p-2 font-mono text-[10px] text-rose-300 whitespace-pre-wrap border border-rose-200/30">
                    {apiError.message}
                  </pre>
                  {apiError.code && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-semibold text-slate-600">Code:</span>
                      <span className="font-mono text-rose-700">{apiError.code}</span>
                    </div>
                  )}
                  {apiError.retryable !== undefined && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-semibold text-slate-600">Retryable:</span>
                      <span className={`font-mono ${apiError.retryable ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {String(apiError.retryable)}
                      </span>
                    </div>
                  )}
                  {apiError.retryAfterMs && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-semibold text-slate-600">Retry after:</span>
                      <span className="font-mono text-rose-700">
                        {apiError.retryAfterMs} ms
                      </span>
                    </div>
                  )}
                  {apiError.status && (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-semibold text-slate-600">HTTP status:</span>
                      <span className="font-mono text-rose-700">{apiError.status}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
          >
            {isGenerating ? 'Stop Generation' : 'Cancel'}
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isGenerating || !isEngineReady || totalQuestions === 0}
              onClick={() => void handleGenerate(false)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              Generate &amp; Save
            </button>
            <button
              type="button"
              disabled={isGenerating || !isEngineReady || totalQuestions === 0}
              onClick={() => void handleGenerate(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-40"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating Mock...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Generate &amp; Start Test
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
