import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AI_PROVIDER_META } from '../lib/aiClients';
import type { GeneratedTest } from '../types/exam';
import { MathMarkdown } from './MathMarkdown';
import { SourceBadge } from './SourceBadge';

interface QuestionBrowserProps {
  tests: GeneratedTest[];
}

/**
 * Read-only viewer showing every question in a mock paper (no scoring), with a
 * per-question badge indicating which AI provider generated it. Reuses the same
 * question rendering as the post-test review, minus the analytics.
 */
export function QuestionBrowser({ tests }: QuestionBrowserProps) {
  const { testId } = useParams<{ testId: string }>();
  const test = tests.find((t) => t.id === testId);
  const [openPassages, setOpenPassages] = useState<Record<string, boolean>>({});
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');

  const providerSummary = useMemo(() => {
    if (!test) return [];
    const map = new Map<string, number>();
    test.sections.forEach((sec) =>
      sec.questions.forEach((q) => {
        if (!q.sourceProvider) return;
        map.set(q.sourceProvider, (map.get(q.sourceProvider) ?? 0) + 1);
      }),
    );
    return Array.from(map.entries())
      .map(([pid, count]) => ({
        id: pid,
        label: AI_PROVIDER_META[pid as keyof typeof AI_PROVIDER_META]?.label ?? pid,
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }, [test]);

  if (!test) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <h1 className="text-lg font-bold text-slate-900">Mock paper not found</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          This paper may have been deleted or the link is invalid.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Test Library
        </Link>
      </div>
    );
  }

  const totalQuestions = test.sections.reduce(
    (s, sec) => s + sec.questions.length,
    0,
  );
  const untagged = test.sections.reduce(
    (s, sec) =>
      s + sec.questions.filter((q) => !q.sourceProvider).length,
    0,
  );

  const sectionsToShow =
    sectionFilter === 'all'
      ? test.sections
      : test.sections.filter((s) => s.name === sectionFilter);

  const filteredSections = sectionsToShow.map((sec) => {
    let questions = sec.questions;
    if (providerFilter === '__untagged__') {
      questions = questions.filter((q) => !q.sourceProvider);
    } else if (providerFilter !== 'all') {
      questions = questions.filter((q) => q.sourceProvider === providerFilter);
    }
    return { ...sec, questions };
  }).filter((sec) => sec.questions.length > 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Link>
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
        <select
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
        >
          <option value="all">All Providers</option>
          {providerSummary.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {untagged > 0 && (
            <option value="__untagged__">Unknown / Legacy</option>
          )}
        </select>
      </div>

      {/* Title + provider summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-0.5 text-xs font-semibold text-blue-700">
          <BookOpen className="h-3.5 w-3.5" />
          Question Overview · {totalQuestions} Qs
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">{test.title}</h1>
        <p className="mt-1 text-xs text-slate-500">
          Read-only preview of every question and its source AI provider.
        </p>

        {(providerSummary.length > 0 || untagged > 0) && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                    {p.count} Qs
                  </span>
                </div>
              </div>
            ))}
            {untagged > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-600">
                    Unknown / Legacy
                  </span>
                  <span className="font-mono text-xs font-bold text-slate-500">
                    {untagged} Qs
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Questions by section */}
      {filteredSections.map((sec) => (
        <div
          key={sec.id}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
        >
          <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
            <Layers className="h-4 w-4 text-blue-600" />
            {sec.name}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
              {sec.questions.length} Qs
            </span>
          </h2>
          {sec.syllabus && (
            <p className="mb-4 text-xs text-slate-500 italic">
              Syllabus: {sec.syllabus}
            </p>
          )}

          <div className="space-y-5">
            {sec.questions.map((q, idx) => {
              const passageOpen = Boolean(openPassages[q.id]);
              return (
                <div
                  key={q.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                        Q{idx + 1}
                      </span>
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                        {q.topic}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] capitalize text-slate-600">
                        {q.difficulty}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700">
                        +{q.positiveMarks} / -{q.negativeMarks}
                      </span>
                      <SourceBadge provider={q.sourceProvider} model={q.sourceModel} />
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
                        <span>{q.passageTitle || 'Reference Passage / Data'}</span>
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
                    <div className="mb-3 inline-flex rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
                      <span className="text-emerald-700">Correct Answer: </span>
                      <span className="font-mono font-bold text-emerald-800">
                        {q.numericalAnswer ?? '—'}
                      </span>
                    </div>
                  ) : (
                    <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isCorrect = q.correctOptions.includes(opt.id);
                        return (
                          <div
                            key={opt.id}
                            className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-xs ${
                              isCorrect
                                ? 'border-emerald-400 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-400'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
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
                          </div>
                        );
                      })}
                    </div>
                  )}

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
        </div>
      ))}
    </div>
  );
}