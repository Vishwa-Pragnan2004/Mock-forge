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
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AI_PROVIDER_META,
  buildProviderCandidates,
  fetchServerAIHealth,
  generateTestWithAI,
  ServerAIErrorImpl,
  type RunSnapshot,
  testAIConnection,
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
import { checkpoint, type Checkpoint } from '../lib/ai/checkpointStorage';
import { modes, healthOf, isPermanent, remember, type GenerationMode } from '../lib/ai/scheduler';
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
  const [run, setRun] = useState<RunSnapshot>();
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<GenerationMode>('smart');
  const [draft, setDraft] = useState<Checkpoint>();
  const [saveStatus, setSaveStatus] = useState('');
  const [restoring, setRestoring] = useState(true);
  const [, refreshStatus] = useState(0);
  const [checking, setChecking] = useState(false);
  const destination = useRef(false);
  const dashboard = useRef<HTMLDivElement>(null);
  const [promptLog, setPromptLog] = useState<PromptLogEntry[]>([]);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showApiError, setShowApiError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<ServerAIError | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Which providers to use for QUESTION GENERATION. Empty = all configured.
  const [selectedProviders, setSelectedProviders] = useState<AIProviderId[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const configured = buildProviderCandidates(aiSettings, serverHealth);
  const firstProvider = configured.find(c => !selectedProviders.length || selectedProviders.includes(c.id));
  const isEngineReady = configured.length > 0;
  const activeLabel = firstProvider
    ? `${AI_PROVIDER_META[firstProvider.id].label} \u00b7 ${firstProvider.model}${firstProvider.override?.useEnvKey ? ' (Server)' : ''}`
    : 'No selected provider is configured';

  const totalQuestions = getBlueprintTotalQuestions(blueprint);
  const maxMarks = getBlueprintMaxMarks(blueprint);

  const expires = Math.min(...configured.map(c => healthOf(c)?.expires ?? Infinity));
  useEffect(() => {
    if (!Number.isFinite(expires)) return;
    const timer = setTimeout(() => refreshStatus(n => n + 1), Math.max(1, expires - Date.now() + 5));
    return () => clearTimeout(timer);
  }, [expires]);

  const availableProviders = configured.map(c => c.id);
  const canGenerate = !!firstProvider && !checking && !restoring &&
    (mode !== 'manual' || selectedProviders.length > 0);

  useEffect(() => {
    let current = true;
    void checkpoint(blueprint).then(saved => {
      if (!current || !saved) return;
      setDraft(saved);
      setTestTitle(saved.test.title);
      setMode(saved.mode);
      setVerifyKeys(saved.verify);
      setSelectedProviders(saved.test.allowedProviders ?? []);
      destination.current = saved.start;
    }).catch(() => {
      if (current) setSaveStatus('Browser storage is unavailable. Keep this page open.');
    }).finally(() => { if (current) setRestoring(false); });
    return () => { current = false; abortRef.current?.abort(); };
  }, [blueprint]);

  const persist = (value: Checkpoint) => {
    setDraft(value);
    setSaveStatus('Saving progress...');
    void checkpoint(blueprint, value).then(() =>
      setSaveStatus('Saved on this device at ' + new Date(value.saved).toLocaleTimeString())
    ).catch(() => setSaveStatus('Could not save to browser storage. Keep this page open.'));
  };

  const finish = (test: GeneratedTest, start: boolean) => {
    abortRef.current?.abort();
    void checkpoint(blueprint, null).catch(() => {});
    onTestReady(test, start);
  };

  const checkProviders = async () => {
    setChecking(true);
    try {
      for (const c of configured) {
        if (['Cooldown', 'Retrying'].includes(healthOf(c)?.state ?? '')) continue;
        try {
          await testAIConnection({ ...aiSettings, activeProvider: c.id }, undefined, c.override);
          remember(c, 'Verified');
        } catch (err) {
          const error = err instanceof ServerAIErrorImpl ? err : undefined;
          const limited = error?.status === 429;
          const permanent = error && isPermanent(error);
          const delay = error?.retryAfterMs ?? (limited ? 60000 : permanent ? 300000 : 1500);
          remember(c, limited ? 'Cooldown' : permanent ? 'Unavailable' : 'Retrying', Date.now() + delay,
            err instanceof Error ? err.message : 'Connection failed');
          if (err instanceof ServerAIErrorImpl && err.code === 'PROXY_LIMIT') break;
        }
      }
    } finally { setChecking(false); }
  };

  const toggleProvider = (id: AIProviderId) => {
    setSelectedProviders((prev) => {
      const current = prev.length ? prev : availableProviders;
      // Only the explicit Use All button should clear the restriction.
      if (!current.includes(id)) return [...current, id];
      return current.length === 1 ? current : current.filter(p => p !== id);
    });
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

  const handleGenerate = async (startImmediately: boolean, resume = false) => {
    if (abortRef.current || !canGenerate) return;
    destination.current = startImmediately;
    setPaused(false);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsGenerating(true);
    setError(null);
    setApiError(null);
    setShowApiError(false);
    setWarnings([]);
    setRun(undefined);
    requestAnimationFrame(() => {
      const header = document.querySelector('header')?.getBoundingClientRect().height ?? 0;
      if (dashboard.current) window.scrollBy({ top: dashboard.current.getBoundingClientRect().top - header - 12 });
    });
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
          mode,
          retry: resume,
          resume: resume ? draft?.test : undefined,
          onSnapshot: setRun,
          onCheckpoint: test => {
            if (!controller.signal.aborted && test.sections.length)
              persist({ test, start: startImmediately, mode, verify: verifyKeys, saved: Date.now() });
          },
          onPrompt: (provider, model, prompt) =>
            setPromptLog((prev) => [...prev, { provider, model, prompt }]),
          allowedProviders:
            selectedProviders.length > 0 ? selectedProviders : undefined,

        },
      );
      if (controller.signal.aborted) return;
      setWarnings(result.warnings);
      if (result.complete) finish(result.test, startImmediately);
    } catch (err) {
      if (controller.signal.aborted) return;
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

      <div ref={dashboard} className="scroll-mt-20 space-y-3">
        {run && <GenerationDashboard run={run} title={testTitle} live={isGenerating} paused={paused}
          saveStatus={saveStatus} canResume={canGenerate}
          onPause={() => { setPaused(true); abortRef.current?.abort(); }}
          onStop={() => { setPaused(false); abortRef.current?.abort(); }}
          onResume={() => void handleGenerate(destination.current, true)}
          onSave={() => draft && persist({ ...draft, saved: Date.now() })}
          onUse={() => draft && finish({ ...draft.test, partial: true }, destination.current)} />}
        {draft && !isGenerating && <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950">
          <p className="font-bold">Saved progress &middot; {draft.test.sections.reduce((n,s) => n + s.questions.length, 0)} of {totalQuestions} questions</p>
          <p>Resume with the providers selected below, or save the available questions to your library.</p>
          <div className="flex flex-wrap gap-4 font-bold">
            {!run && <button disabled={!canGenerate} className="text-blue-700 disabled:opacity-40" onClick={() => void handleGenerate(destination.current, true)}>Resume generation</button>}
            <button onClick={() => finish({ ...draft.test, partial: true }, false)}>Save available questions</button>
            <button className="text-rose-700" onClick={() => {
              if (!window.confirm('Discard the saved questions for this draft?')) return;
              void checkpoint(blueprint, null).catch(() => setSaveStatus('Could not delete the saved draft.'));
              setDraft(undefined); setRun(undefined); setError(null); setApiError(null); setWarnings([]); setSaveStatus('');
            }}>Discard draft</button>
          </div>
        </div>}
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
                    AI providers configured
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
                    {serverHealth?.accessError ?? 'Configure a provider in AI Settings or add a provider key to the server environment.'}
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
                  Open AI Settings
                </Link>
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
              {blueprint.sections.map((sec) => {
                const secTarget = getSectionTotalQuestions(sec);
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
                      {secTarget} Qs
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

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

          <div className="space-y-2">
            <h2 className="text-sm font-bold">Generation mode</h2>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(modes) as GenerationMode[]).map(id => (
                <button type="button" key={id} aria-pressed={mode === id} disabled={isGenerating}
                  onClick={() => setMode(id)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${mode === id ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-600'}`}>
                  {modes[id][0]}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">{modes[mode][1]}</p>
          </div>
          {isEngineReady && <section className="rounded-xl border border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <h2 className="font-bold">Providers</h2>
              <button type="button" disabled={checking || isGenerating} onClick={() => void checkProviders()}
                className="font-semibold text-blue-700 disabled:opacity-50">{checking ? 'Checking...' : 'Check connections'}</button>
            </div>
            {configured.map(c => {
              const cached = healthOf(c);
              const selected = selectedProviders.includes(c.id) || (!selectedProviders.length && mode !== 'manual');
              return <div key={c.id} className="border-t border-slate-100 py-2">
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" disabled={isGenerating} checked={selected} onChange={() => {
                    if (mode === 'manual' && !selectedProviders.length) setSelectedProviders([c.id]);
                    else if (mode === 'manual' && selected && selectedProviders.length === 1) setSelectedProviders([]);
                    else toggleProvider(c.id);
                  }}/>
                  <span className="font-semibold">{AI_PROVIDER_META[c.id].label}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-500">{c.model}</span>
                  <span className={cached?.state === 'Verified' ? 'text-emerald-700' : cached ? 'text-amber-700' : 'text-slate-500'}>{cached?.state ?? 'Configured'}</span>
                </label>
                {cached?.note && <p className="mt-1 text-xs text-amber-800">{cached.note}</p>}
              </div>;
            })}
            <p className="mt-1 text-[11px] text-slate-500">Checking connections uses one test request per provider. Recent results stay in this tab for five minutes.</p>
          </section>}

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 hover:bg-slate-50">
            <input
              type="checkbox"
              disabled={isGenerating || mode === 'quality'}
              checked={verifyKeys || mode === 'quality'}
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

          {draft && !isGenerating ? (
            <button onClick={() => void handleGenerate(destination.current, true)} disabled={!canGenerate}
              className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-40">
              Resume with selected providers
            </button>
          ) : <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isGenerating || !canGenerate || !!draft || totalQuestions === 0}
              onClick={() => void handleGenerate(false)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              Generate &amp; Save
            </button>
            <button
              type="button"
              disabled={isGenerating || !canGenerate || !!draft || totalQuestions === 0}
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
          </div>}
        </div>
      </div>
    </div>
  );
}
