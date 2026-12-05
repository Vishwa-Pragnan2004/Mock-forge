import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  Flame,
  MinusCircle,
  RotateCcw,
  Sparkles,
  Target,
  TrendingDown,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AI_PROVIDER_META,
  generatePerformanceAnalysis,
  type ServerAIHealth,
} from '../lib/aiClients';
import {
  computeTestAnalytics,
  createTargetedBlueprintFromWeakTopics,
} from '../lib/analytics';
import type {
  AIProviderSettings,
  ExamBlueprint,
  GeneratedTest,
  TestAttempt,
  TimeEfficiencyBucket,
} from '../types/exam';
import { MathMarkdown } from './MathMarkdown';
import { SourceBadge } from './SourceBadge';

interface AnalyticsDashboardProps {
  test: GeneratedTest;
  attempt: TestAttempt;
  aiSettings: AIProviderSettings;
  serverHealth: ServerAIHealth | null;
  onSaveAttempt: (attempt: TestAttempt) => void;
  onRetakeTest: (test: GeneratedTest) => void;
  onCreateRemediationDrill: (bp: ExamBlueprint) => void;
}

type ReviewFilter =
  | 'all'
  | 'wrong'
  | 'unattempted'
  | 'correct'
  | 'marked'
  | 'time_sink';

function formatTimeShort(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

const BUCKET_META: Record<
  TimeEfficiencyBucket,
  { label: string; hint: string; color: string }
> = {
  fast_correct: {
    label: 'Fast & Accurate',
    hint: 'Solved accurately within pace',
    color: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  slow_correct: {
    label: 'Slow & Accurate',
    hint: 'Right answer, took longer than target',
    color: 'border-blue-200 bg-blue-50 text-blue-800',
  },
  rushed_mistake: {
    label: 'Rushed / Conceptual Slip',
    hint: 'Wrong within normal pace',
    color: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  time_sink: {
    label: 'Time-Sinks',
    hint: 'Heavy time spent & still wrong/skipped',
    color: 'border-rose-200 bg-rose-50 text-rose-800',
  },
  quick_skip: {
    label: 'Smart Quick Skips',
    hint: 'Skipped fast without wasting time',
    color: 'border-slate-200 bg-slate-50 text-slate-700',
  },
};

export function AnalyticsDashboard({
  test,
  attempt,
  aiSettings,
  serverHealth,
  onSaveAttempt,
  onRetakeTest,
  onCreateRemediationDrill,
}: AnalyticsDashboardProps) {
  const analytics = useMemo(
    () => computeTestAnalytics(test, attempt),
    [test, attempt],
  );

  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [openPassages, setOpenPassages] = useState<Record<string, boolean>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  // Cached analysis lives on the attempt (persisted), so we don't re-call the AI.
  const aiAnalysis = attempt.aiAnalysis;

  const handleGenerateAnalysis = async () => {
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await generatePerformanceAnalysis(
        analytics,
        aiSettings,
        serverHealth,
      );
      onSaveAttempt({
        ...attempt,
        aiAnalysis: {
          text: result.text,
          provider: result.provider,
          model: result.model,
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'Could not generate analysis.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const filteredQuestions = useMemo(() => {
    return analytics.evaluatedQuestions.filter((eq) => {
      if (sectionFilter !== 'all' && eq.sectionName !== sectionFilter) {
        return false;
      }
      if (reviewFilter === 'wrong') return eq.outcome === 'wrong';
      if (reviewFilter === 'unattempted') return eq.outcome === 'unattempted';
      if (reviewFilter === 'correct') return eq.outcome === 'correct';
      if (reviewFilter === 'marked') {
        return (
          eq.response.status === 'marked' ||
          eq.response.status === 'answered_marked'
        );
      }
      if (reviewFilter === 'time_sink') {
        return eq.efficiencyBucket === 'time_sink';
      }
      return true;
    });
  }, [analytics.evaluatedQuestions, reviewFilter, sectionFilter]);

  const handleGenerateDrill = () => {
    const drillBp = createTargetedBlueprintFromWeakTopics(test, analytics);
    onCreateRemediationDrill(drillBp);
  };

  const providerSummary = useMemo(() => {
    const map = new Map<
      string,
      { label: string; total: number; correct: number; wrong: number }
    >();
    analytics.evaluatedQuestions.forEach((eq) => {
      const pid = eq.question.sourceProvider;
      if (!pid) return;
      const key = pid;
      const entry =
        map.get(key) ??
        {
          label: AI_PROVIDER_META[pid]?.label ?? pid,
          total: 0,
          correct: 0,
          wrong: 0,
        };
      entry.total += 1;
      if (eq.outcome === 'correct') entry.correct += 1;
      else if (eq.outcome === 'wrong') entry.wrong += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [analytics.evaluatedQuestions]);

  const untaggedCount = useMemo(
    () =>
      analytics.evaluatedQuestions.filter((eq) => !eq.question.sourceProvider)
        .length,
    [analytics.evaluatedQuestions],
  );

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onRetakeTest(test)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retake Test
          </button>
          <button
            type="button"
            onClick={handleGenerateDrill}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700"
          >
            <Sparkles className="h-4 w-4" />
            Generate Weak-Topic Drill ({analytics.weakTopics.length || 1} Topics)
          </button>
        </div>
      </div>

      {/* Hero Scorecard */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-0.5 text-xs font-semibold text-blue-700">
              Post-Test Performance Report
            </span>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              {analytics.testTitle}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Submitted{' '}
              {attempt.submittedAt
                ? new Date(attempt.submittedAt).toLocaleString('en-IN')
                : 'Just now'}{' '}
              · Total time spent:{' '}
              <strong className="text-slate-700">
                {formatTimeShort(analytics.totalTimeSpentSeconds)}
              </strong>{' '}
              (avg {analytics.avgTimePerQuestionSeconds}s / question)
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-center">
              <div className="text-xs font-medium text-blue-700">Net Score</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900">
                {analytics.score}
                <span className="text-xs font-normal text-slate-500">
                  /{analytics.maxScore}
                </span>
              </div>
              <div className="text-[11px] font-semibold text-blue-700">
                {analytics.percentageScore}%
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-center">
              <div className="text-xs font-medium text-emerald-700">Accuracy</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700">
                {analytics.accuracyPercent}%
              </div>
              <div className="text-[11px] text-emerald-700">
                {analytics.correct} / {analytics.attempted} attempted
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center">
              <div className="text-xs font-medium text-slate-600">Breakdown</div>
              <div className="mt-1 flex items-center justify-center gap-2 font-mono text-sm font-bold">
                <span className="text-emerald-600">{analytics.correct}✓</span>
                <span className="text-rose-600">{analytics.wrong}✕</span>
                <span className="text-slate-400">{analytics.unattempted}–</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                of {analytics.totalQuestions} Qs
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-center">
              <div className="text-xs font-medium text-rose-700">
                Negative Lost
              </div>
              <div className="mt-1 font-mono text-xl font-bold text-rose-600">
                -{analytics.marksLostToNegative}
              </div>
              <div className="text-[11px] text-rose-700">
                +{analytics.marksGained} positive
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sectional Performance + Time-Accuracy Behavior */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Target className="h-4 w-4 text-blue-600" />
            Section-Wise Breakdown
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                  <th className="py-2 pr-3">Section</th>
                  <th className="px-2 py-2 text-center">Score</th>
                  <th className="px-2 py-2 text-center">Attempted</th>
                  <th className="px-2 py-2 text-center">Accuracy</th>
                  <th className="px-2 py-2 text-center">Neg Lost</th>
                  <th className="py-2 pl-2 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.sections.map((sec) => (
                  <tr key={sec.sectionId}>
                    <td className="py-3 pr-3 font-semibold text-slate-900">
                      {sec.sectionName}
                    </td>
                    <td className="px-2 py-3 text-center font-mono text-xs font-bold">
                      {sec.score}/{sec.maxScore}
                    </td>
                    <td className="px-2 py-3 text-center font-mono text-xs">
                      {sec.attempted}/{sec.totalQuestions}
                    </td>
                    <td className="px-2 py-3 text-center">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-xs font-semibold ${
                          sec.accuracyPercent >= 75
                            ? 'bg-emerald-100 text-emerald-700'
                            : sec.accuracyPercent >= 50
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {sec.accuracyPercent}%
                      </span>
                    </td>
                    <td className="px-2 py-3 text-center font-mono text-xs text-rose-600">
                      -{sec.marksLostToNegative}
                    </td>
                    <td className="py-3 pl-2 text-right font-mono text-xs text-slate-600">
                      {formatTimeShort(sec.timeSpentSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Speed vs Accuracy Habits */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Clock className="h-4 w-4 text-blue-600" />
            Time vs. Accuracy Habits
          </h2>
          <div className="space-y-2">
            {(Object.keys(BUCKET_META) as TimeEfficiencyBucket[]).map((bKey) => {
              const meta = BUCKET_META[bKey];
              const count = analytics.buckets[bKey];
              return (
                <div
                  key={bKey}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 ${meta.color}`}
                >
                  <div>
                    <div className="text-xs font-bold">{meta.label}</div>
                    <div className="text-[11px] opacity-80">{meta.hint}</div>
                  </div>
                  <span className="font-mono text-base font-bold">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Topic-Wise Performance */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <TrendingDown className="h-4 w-4 text-rose-600" />
              Topic-Wise Mastery (Weakest First)
            </h2>
            <p className="text-xs text-slate-500">
              Topics with wrong or skipped answers appear first so you know exactly what to revise.
            </p>
          </div>
          {analytics.weakTopics.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              <Flame className="h-3.5 w-3.5" />
              {analytics.weakTopics.length} topic(s) need attention
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {analytics.topics.map((t) => {
            const barColor =
              t.attempted === 0
                ? 'bg-slate-300'
                : t.accuracyPercent >= 75
                  ? 'bg-emerald-500'
                  : t.accuracyPercent >= 50
                    ? 'bg-amber-500'
                    : 'bg-rose-500';
            return (
              <div
                key={`${t.sectionName}-${t.topic}`}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-400 uppercase">
                      {t.sectionName}
                    </div>
                    <div className="text-sm font-bold text-slate-900">
                      {t.topic}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-700">
                    {t.correct}/{t.total}
                  </span>
                </div>

                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full ${barColor}`}
                    style={{
                      width: `${
                        t.attempted > 0 ? Math.max(8, t.accuracyPercent) : 0
                      }%`,
                    }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {t.attempted > 0
                      ? `${t.accuracyPercent}% accuracy`
                      : 'Unattempted'}
                  </span>
                  <span className="font-mono">avg {t.avgTimeSeconds}s/Q</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* AI Performance Analysis (generated once, cached on the attempt) */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            AI Performance Analysis
          </h2>
          {aiAnalysis && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              {AI_PROVIDER_META[aiAnalysis.provider]?.label ?? aiAnalysis.provider}
              <span className="font-mono text-slate-400">
                · {aiAnalysis.model}
              </span>
            </span>
          )}
        </div>

        {aiAnalysis ? (
          <div className="rounded-xl border border-indigo-100 bg-white p-4 text-sm text-slate-800">
            <MathMarkdown content={aiAnalysis.text} />
          </div>
        ) : (
          <div className="rounded-xl border border-indigo-100 bg-white p-4">
            <p className="mb-3 text-xs text-slate-500">
              Get an AI coach's take on your performance — strengths, weak
              areas, time management, and an action plan. Generated once and
              saved, so it's instant next time.
            </p>
            <button
              type="button"
              onClick={handleGenerateAnalysis}
              disabled={analyzing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className={`h-3.5 w-3.5 ${analyzing ? 'animate-pulse' : ''}`} />
              {analyzing ? 'Analysing…' : 'Generate AI Analysis'}
            </button>
            {analysisError && (
              <div className="mt-2 text-xs text-rose-600">{analysisError}</div>
            )}
          </div>
        )}
      </div>

      {/* Question Source by API */}
      {(providerSummary.length > 0 || untaggedCount > 0) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Question Source by API
          </h2>
          <p className="mb-3 text-xs text-slate-500">
            Which AI provider generated each question in this paper, with a
            correct/wrong breakdown.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {providerSummary.map((p) => (
              <div
                key={p.label}
                className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-indigo-800">
                    {p.label}
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-700">
                    {p.total} Qs
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-emerald-700">{p.correct} correct</span>
                  <span className="text-rose-600">{p.wrong} wrong</span>
                </div>
              </div>
            ))}
            {untaggedCount > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-600">
                    Unknown / Legacy
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    {untaggedCount} Qs
                  </span>
                </div>
                <div className="mt-2 text-[11px] text-slate-400">
                  Generated before source tracking
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Solution Review Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-5 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Filter className="h-4 w-4 text-blue-600" />
              Detailed Question & Solution Review
            </h2>
            <p className="text-xs text-slate-500">
              Inspect every question, compare your selection with the answer key, and read step-by-step explanations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Sections</option>
              {test.sections.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', `All (${analytics.totalQuestions})`],
                  ['wrong', `Wrong (${analytics.wrong})`],
                  ['unattempted', `Skipped (${analytics.unattempted})`],
                  ['correct', `Correct (${analytics.correct})`],
                  ['time_sink', `Time-Sinks (${analytics.buckets.time_sink})`],
                  ['marked', 'Marked'],
                ] as Array<[ReviewFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setReviewFilter(key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    reviewFilter === key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
            No questions match this filter.
          </div>
        ) : (
          <div className="space-y-5">
            {filteredQuestions.map((eq) => {
              const q = eq.question;
              const passageOpen = Boolean(openPassages[q.id]);
              const statusBadge =
                eq.outcome === 'correct'
                  ? {
                      icon: CheckCircle2,
                      text: `Correct (+${eq.marksAwarded})`,
                      cls: 'bg-emerald-100 text-emerald-700',
                    }
                  : eq.outcome === 'wrong'
                    ? {
                        icon: XCircle,
                        text: `Wrong (${eq.marksAwarded})`,
                        cls: 'bg-rose-100 text-rose-700',
                      }
                    : {
                        icon: MinusCircle,
                        text: 'Unattempted (0)',
                        cls: 'bg-slate-100 text-slate-600',
                      };
              const BadgeIcon = statusBadge.icon;

              return (
                <div
                  key={q.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                        Q{eq.globalIndex + 1}
                      </span>
                      <span className="text-xs font-semibold text-slate-700">
                        {eq.sectionName}
                      </span>
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                        {q.topic}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] capitalize text-slate-600">
                        {q.difficulty}
                      </span>
                      <SourceBadge
                        provider={q.sourceProvider}
                        model={q.sourceModel}
                      />
                      {q.verified === false && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          <AlertTriangle className="h-3 w-3" /> Key flagged by verifier
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs text-slate-500">
                        {formatTimeShort(eq.response.timeSpentSeconds)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusBadge.cls}`}
                      >
                        <BadgeIcon className="h-3.5 w-3.5" />
                        {statusBadge.text}
                      </span>
                    </div>
                  </div>

                  {q.passageText && (
                    <div className="mb-3 rounded-xl border border-slate-200 bg-white">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenPassages((p) => ({
                            ...p,
                            [q.id]: !p[q.id],
                          }))
                        }
                        className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <span>
                          {q.passageTitle || 'Reference Passage / Data'}
                        </span>
                        {passageOpen ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>
                      {passageOpen && (
                        <div className="border-t border-slate-100 p-4 text-xs text-slate-700">
                          <MathMarkdown content={q.passageText} />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mb-3 text-sm font-medium text-slate-900">
                    <MathMarkdown content={q.prompt} />
                  </div>

                  {q.type === 'numerical' ? (
                    <div className="mb-3 flex flex-wrap gap-3 text-xs">
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                        <span className="text-slate-500">Your Answer: </span>
                        <span className="font-mono font-bold text-slate-900">
                          {eq.isEvaluated
                            ? eq.response.numericalInput
                            : 'Not Answered'}
                        </span>
                      </div>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                        <span className="text-emerald-700">Correct Answer: </span>
                        <span className="font-mono font-bold text-emerald-800">
                          {q.numericalAnswer ?? '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isCorrect = q.correctOptions.includes(opt.id);
                        const isPicked =
                          eq.isEvaluated &&
                          eq.response.selectedOptions.includes(opt.id);
                        let style = 'border-slate-200 bg-white text-slate-700';
                        if (isCorrect) {
                          style =
                            'border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-400';
                        } else if (isPicked && !isCorrect) {
                          style =
                            'border-rose-400 bg-rose-50 text-rose-950 ring-1 ring-rose-400';
                        }

                        return (
                          <div
                            key={opt.id}
                            className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-xs ${style}`}
                          >
                            <span className="mt-0.5 font-mono font-bold">
                              {opt.id}.
                            </span>
                            <div className="flex-1">
                              <MathMarkdown content={opt.text} />
                            </div>
                            {isCorrect && (
                              <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                KEY
                              </span>
                            )}
                            {isPicked && !isCorrect && (
                              <span className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                YOURS
                              </span>
                            )}
                            {isPicked && isCorrect && (
                              <span className="shrink-0 rounded bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                YOURS
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Step-by-Step Solution */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
                    <div className="mb-1 text-[11px] font-bold tracking-wider text-blue-800 uppercase">
                      Explanation
                    </div>
                    <div className="text-xs text-slate-800">
                      <MathMarkdown content={q.explanation} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
