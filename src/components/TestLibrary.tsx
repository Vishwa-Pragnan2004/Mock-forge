import {
  BarChart3,
  Calculator,
  Clock,
  Eye,
  FileText,
  History,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { computeTestAnalytics } from '../lib/analytics';
import type { GeneratedTest, TestAttempt } from '../types/exam';

interface TestLibraryProps {
  tests: GeneratedTest[];
  attempts: TestAttempt[];
  onStartTest: (test: GeneratedTest, forceFresh?: boolean) => void;
  onDeleteTest: (testId: string) => void;
  onDeleteAttempt: (attemptId: string) => void;
}

const SOURCE_LABELS: Record<GeneratedTest['source'], { label: string; style: string }> = {
  demo: { label: 'Built-in Demo', style: 'bg-slate-100 text-slate-700' },
  paste_json: { label: 'Custom Mock', style: 'bg-emerald-100 text-emerald-700' },
  api_gemini: { label: 'Gemini AI', style: 'bg-blue-100 text-blue-700' },
  api_groq: { label: 'Groq AI', style: 'bg-orange-100 text-orange-700' },
  api_openrouter: { label: 'OpenRouter', style: 'bg-violet-100 text-violet-700' },
  api_nvidia: { label: 'NVIDIA NIM', style: 'bg-green-100 text-green-700' },
  api_ollama: { label: 'Ollama Local', style: 'bg-teal-100 text-teal-700' },
  api_custom: { label: 'Custom AI', style: 'bg-slate-100 text-slate-700' },
  api_cloudflare: { label: 'Cloudflare AI', style: 'bg-orange-100 text-orange-700' },
};

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export function TestLibrary({
  tests,
  attempts,
  onStartTest,
  onDeleteTest,
  onDeleteAttempt,
}: TestLibraryProps) {
  const completedAttempts = useMemo(
    () =>
      attempts
        .filter((a) => a.status === 'completed')
        .sort(
          (a, b) =>
            new Date(b.submittedAt ?? b.startedAt).getTime() -
            new Date(a.submittedAt ?? a.startedAt).getTime(),
        ),
    [attempts],
  );

  const completedAnalytics = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeTestAnalytics>>();
    completedAttempts.forEach((att) => {
      const test = tests.find((t) => t.id === att.testId);
      if (test) {
        map.set(att.id, computeTestAnalytics(test, att));
      }
    });
    return map;
  }, [completedAttempts, tests]);

  const summaryStats = useMemo(() => {
    const list = Array.from(completedAnalytics.values());
    if (list.length === 0) {
      return { avgAccuracy: 0, bestScorePct: 0, totalSolved: 0 };
    }
    const avgAccuracy =
      Math.round(
        (list.reduce((s, a) => s + a.accuracyPercent, 0) / list.length) * 10,
      ) / 10;
    const bestScorePct = Math.max(...list.map((a) => a.percentageScore));
    const totalSolved = list.reduce((s, a) => s + a.attempted, 0);
    return { avgAccuracy, bestScorePct, totalSolved };
  }, [completedAnalytics]);

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Mock Papers Ready
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {tests.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Tests Completed
          </div>
          <div className="mt-1 text-2xl font-bold text-blue-600">
            {completedAttempts.length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Avg Accuracy</div>
          <div className="mt-1 text-2xl font-bold text-emerald-600">
            {summaryStats.avgAccuracy}%
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Best Score %
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-slate-900">
            <Trophy className="h-5 w-5 text-amber-500" />
            {summaryStats.bestScorePct}%
          </div>
        </div>
      </div>

      {/* Test Series Shelf */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Your Mock Test Series Library
            </h2>
            <p className="text-xs text-slate-500">
              Launch built-in demo mocks right away, or build unlimited custom papers from any exam blueprint.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/custom-test"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Custom Test / New Exam
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tests.map((test) => {
            const qCount = test.sections.reduce(
              (s, sec) => s + sec.questions.length,
              0,
            );
            const maxMarks = test.sections.reduce(
              (s, sec) =>
                s +
                sec.questions.reduce((qs, q) => qs + q.positiveMarks, 0),
              0,
            );
            const inProgress = attempts.find(
              (a) => a.testId === test.id && a.status === 'in_progress',
            );
            const srcBadge = SOURCE_LABELS[test.source];

            return (
              <div
                key={test.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/50 p-4 transition hover:border-slate-300 hover:bg-white"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${srcBadge.style}`}
                      >
                        {srcBadge.label}
                        {test.modelUsed && test.source !== 'demo'
                          ? ` · ${test.modelUsed}`
                          : ''}
                      </span>
                      <h3 className="mt-2 text-base font-bold text-slate-900">
                        {test.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDeleteTest(test.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete test"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {test.sections.map((sec) => (
                      <span
                        key={sec.id}
                        className="rounded-md bg-white px-2 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-slate-200"
                      >
                        {sec.name} ({sec.questions.length})
                      </span>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <FileText className="h-3.5 w-3.5 text-blue-600" />
                      {qCount} Qs · {maxMarks} Marks
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {test.totalTimeMinutes} min (
                      {test.timingMode === 'sectional'
                        ? 'Sectional Lock'
                        : 'Overall'}
                      )
                    </span>
                    {test.enableCalculator && (
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Calculator className="h-3.5 w-3.5" /> Calc
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
                  <Link
                    to={`/questions/${test.id}`}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    title="View all questions and their source AI"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View Questions
                  </Link>
                  {inProgress ? (
                    <>
                      <Link
                        to={`/test/${inProgress.testId}/${inProgress.id}`}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Resume Attempt
                      </Link>
                      <button
                        type="button"
                        onClick={() => onStartTest(test, true)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Fresh
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onStartTest(test, true)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-600"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start Test Series Mock
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Past Attempts & Analytics History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-slate-900">
          <History className="h-4 w-4 text-blue-600" />
          Completed Attempts & Analysis History
        </h2>

        {completedAttempts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-sm text-slate-500">
            No completed mocks yet. Start one of the demo tests above or generate your own exam paper to unlock full post-test analytics!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                  <th className="py-2.5 pr-4">Test Title</th>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Accuracy</th>
                  <th className="px-3 py-2.5">Time Taken</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="py-2.5 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedAttempts.map((att) => {
                  const analytics = completedAnalytics.get(att.id);
                  const linkedTest = tests.find((t) => t.id === att.testId);
                  return (
                    <tr key={att.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-semibold text-slate-900">
                        {att.testTitle}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs">
                        {analytics ? (
                          <span className="font-bold text-slate-900">
                            {analytics.score} / {analytics.maxScore}{' '}
                            <span className="text-slate-500">
                              ({analytics.percentageScore}%)
                            </span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {analytics ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              analytics.accuracyPercent >= 75
                                ? 'bg-emerald-100 text-emerald-700'
                                : analytics.accuracyPercent >= 50
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {analytics.accuracyPercent}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-600">
                        {analytics
                          ? formatDuration(analytics.totalTimeSpentSeconds)
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-500">
                        {new Date(
                          att.submittedAt ?? att.startedAt,
                        ).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {linkedTest && (
                            <>
                              <Link
                                to={`/analytics/${att.testId}/${att.id}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                <BarChart3 className="h-3.5 w-3.5" />
                                Analyze
                              </Link>
                              <button
                                type="button"
                                onClick={() => onStartTest(linkedTest, true)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                title="Retake test"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteAttempt(att.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete attempt"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
