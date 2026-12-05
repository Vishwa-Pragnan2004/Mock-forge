import {
  Calculator,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  EyeOff,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EXAM_PRESETS, clonePresetToBlueprint } from '../data/presets';
import {
  getBlueprintMaxMarks,
  getBlueprintTotalQuestions,
  getSectionTotalQuestions,
} from '../lib/promptAndParser';
import type {
  BlueprintSection,
  ExamBlueprint,
  QuestionType,
} from '../types/exam';
import { DifficultyMixControl } from './DifficultyMixControl';

interface BlueprintBuilderProps {
  blueprints: ExamBlueprint[];
  selectedBlueprintId: string;
  onSelectBlueprint: (id: string) => void;
  onSaveBlueprint: (bp: ExamBlueprint) => void;
  onCreateBlueprint: (bp: ExamBlueprint) => void;
  onDeleteBlueprint: (id: string) => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_mcq: 'Single-Choice MCQ',
  multi_mcq: 'Multi-Select MCQ',
  numerical: 'Numerical / TITA',
};

export function BlueprintBuilder({
  blueprints,
  selectedBlueprintId,
  onSelectBlueprint,
  onSaveBlueprint,
  onCreateBlueprint,
  onDeleteBlueprint,
}: BlueprintBuilderProps) {
  const active =
    blueprints.find((b) => b.id === selectedBlueprintId) ?? blueprints[0];
  const [expandedAdvanced, setExpandedAdvanced] = useState<
    Record<string, boolean>
  >({});

  if (!active) return null;

  const updateActive = (updater: (prev: ExamBlueprint) => ExamBlueprint) => {
    const next = {
      ...updater(active),
      updatedAt: new Date().toISOString(),
    };
    onSaveBlueprint(next);
  };

  const updateSection = (
    secId: string,
    updater: (sec: BlueprintSection) => BlueprintSection,
  ) => {
    updateActive((prev) => {
      const sections = prev.sections.map((s) =>
        s.id === secId ? updater(s) : s,
      );
      const totalTimeMinutes =
        prev.timingMode === 'sectional'
          ? sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0)
          : prev.totalTimeMinutes;
      return { ...prev, sections, totalTimeMinutes };
    });
  };

  const addSection = () => {
    const newSec: BlueprintSection = {
      id: `sec-${Date.now().toString(36)}`,
      name: `Section ${active.sections.length + 1}`,
      timeLimitMinutes: 30,
      syllabus: 'Core concepts, problem solving, mixed difficulty',
      difficultyMix: { easy: 30, medium: 50, hard: 20 },
      passageSetCount: 0,
      questionMix: [
        { type: 'single_mcq', count: 10, positiveMarks: 4, negativeMarks: 1 },
      ],
    };
    updateActive((prev) => {
      const sections = [...prev.sections, newSec];
      return {
        ...prev,
        sections,
        totalTimeMinutes:
          prev.timingMode === 'sectional'
            ? sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0)
            : prev.totalTimeMinutes,
      };
    });
  };

  const removeSection = (secId: string) => {
    if (active.sections.length <= 1) return;
    updateActive((prev) => {
      const sections = prev.sections.filter((s) => s.id !== secId);
      return {
        ...prev,
        sections,
        totalTimeMinutes:
          prev.timingMode === 'sectional'
            ? sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0)
            : prev.totalTimeMinutes,
      };
    });
  };

  const scalePattern = (factor: number, targetMinPerSection?: number) => {
    updateActive((prev) => {
      const sections = prev.sections.map((s) => ({
        ...s,
        timeLimitMinutes:
          targetMinPerSection ??
          Math.max(5, Math.round(s.timeLimitMinutes * factor)),
        questionMix: s.questionMix.map((qm) => ({
          ...qm,
          count: Math.max(1, Math.round(qm.count * factor)),
        })),
      }));
      return {
        ...prev,
        sections,
        totalTimeMinutes:
          prev.timingMode === 'sectional'
            ? sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0)
            : Math.max(10, Math.round(prev.totalTimeMinutes * factor)),
      };
    });
  };

  const totalQuestions = getBlueprintTotalQuestions(active);
  const maxMarks = getBlueprintMaxMarks(active);

  return (
    <div className="space-y-6">
      {/* Preset Quick-Start Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Start from an Exam Pattern Preset
            </h2>
            <p className="text-xs text-slate-500">
              Load a standard exam structure or create your own custom pattern below.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {EXAM_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onCreateBlueprint(clonePresetToBlueprint(preset))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
              >
                <Plus className="h-3.5 w-3.5" />
                {preset.name.split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Saved Blueprints Selector */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs font-semibold text-slate-500">
            Your Blueprints:
          </span>
          {blueprints.map((bp) => {
            const isSel = bp.id === active.id;
            return (
              <div
                key={bp.id}
                className={`inline-flex items-center rounded-lg border text-xs font-medium transition ${
                  isSel
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Link
                  to={`/custom-test/${bp.id}`}
                  onClick={() => onSelectBlueprint(bp.id)}
                  className="px-3 py-1.5 font-semibold"
                >
                  {bp.name}
                </Link>
                {blueprints.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteBlueprint(bp.id)}
                    className="border-l border-slate-200/70 px-2 py-1.5 text-slate-400 hover:text-rose-600"
                    title="Delete blueprint"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Blueprint Header & Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex-1 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Exam / Blueprint Name
                </label>
                <input
                  type="text"
                  value={active.name}
                  onChange={(e) =>
                    updateActive((p) => ({ ...p, name: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-base font-bold text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Category
                </label>
                <input
                  type="text"
                  value={active.category}
                  onChange={(e) =>
                    updateActive((p) => ({ ...p, category: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Which exam are you preparing for? (added to AI prompts) */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Which exam are you preparing for?
                <span className="ml-1 font-normal text-slate-400">
                  (helps the AI match the real exam's difficulty &amp; style)
                </span>
              </label>
              <input
                type="text"
                value={active.examGoal ?? ''}
                onChange={(e) =>
                  updateActive((p) => ({ ...p, examGoal: e.target.value }))
                }
                placeholder="e.g. JEE Main 2026, NEET UG, SSC CGL Tier-1, GATE CSE, CAT"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
              />
            </div>

            {/* Timing & Exam Rules Row */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() =>
                    updateActive((p) => ({ ...p, timingMode: 'overall' }))
                  }
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    active.timingMode === 'overall'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Overall Timer (Switchable Sections)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActive((p) => ({
                      ...p,
                      timingMode: 'sectional',
                      totalTimeMinutes: p.sections.reduce(
                        (s, sec) => s + sec.timeLimitMinutes,
                        0,
                      ),
                    }))
                  }
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    active.timingMode === 'sectional'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Sectional Timers (Locked per Section)
                </button>
              </div>

              {active.timingMode === 'overall' ? (
                <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  Total Time (min):
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={active.totalTimeMinutes}
                    onChange={(e) =>
                      updateActive((p) => ({
                        ...p,
                        totalTimeMinutes: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-16 rounded-md border border-slate-300 px-2 py-0.5 text-center font-mono text-xs text-slate-900"
                  />
                </label>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  Total: {active.totalTimeMinutes} min (sum of sections)
                </span>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={active.enableCalculator}
                  onChange={(e) =>
                    updateActive((p) => ({
                      ...p,
                      enableCalculator: e.target.checked,
                    }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <Calculator className="h-3.5 w-3.5 text-slate-500" />
                On-screen Calculator
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={active.hideTopicTagsDuringTest}
                  onChange={(e) =>
                    updateActive((p) => ({
                      ...p,
                      hideTopicTagsDuringTest: e.target.checked,
                    }))
                  }
                  className="rounded border-slate-300 text-blue-600"
                />
                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                Hide Topic Hints During Test
              </label>
            </div>
          </div>

          {/* Summary & CTA */}
          <div className="flex shrink-0 flex-col items-stretch gap-2 rounded-xl border border-blue-100 bg-blue-50/70 p-4 lg:w-72">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-lg font-bold text-slate-900">
                  {active.sections.length}
                </div>
                <div className="text-[11px] font-medium text-slate-500">
                  Sections
                </div>
              </div>
              <div>
                <div className="text-lg font-bold text-blue-700">
                  {totalQuestions}
                </div>
                <div className="text-[11px] font-medium text-slate-500">
                  Questions
                </div>
              </div>
              <div>
                <div className="text-lg font-bold text-slate-900">
                  {maxMarks}
                </div>
                <div className="text-[11px] font-medium text-slate-500">
                  Max Marks
                </div>
              </div>
            </div>

            {totalQuestions > 0 ? (
              <Link
                to={`/generate/${active.id}`}
                className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
              >
                <Sparkles className="h-4 w-4" />
                Generate Mock with AI
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-40"
              >
                <Sparkles className="h-4 w-4" />
                Generate Mock with AI
              </button>
            )}

            <div className="flex items-center justify-between gap-1 pt-1">
              <span className="text-[11px] font-medium text-slate-500">
                Quick Scale:
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => scalePattern(0.5)}
                  className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                  title="Halve question counts and time"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => scalePattern(0.2, 10)}
                  className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                  title="Scale down for a quick mini-sprint"
                >
                  Mini Sprint
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onCreateBlueprint({
                      ...structuredClone(active),
                      id: `bp-${Date.now().toString(36)}`,
                      name: `${active.name} (Copy)`,
                    })
                  }
                  className="inline-flex items-center gap-0.5 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                  title="Duplicate blueprint"
                >
                  <Copy className="h-3 w-3" /> Clone
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sections List */}
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <Layers className="h-4 w-4 text-blue-600" />
              Sections, Syllabus & Marking Scheme
            </h3>
            <button
              type="button"
              onClick={addSection}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Section
            </button>
          </div>

          {active.sections.map((sec, sIdx) => {
            const secTotal = getSectionTotalQuestions(sec);
            const advOpen = Boolean(expandedAdvanced[sec.id]);

            return (
              <div
                key={sec.id}
                className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5"
              >
                {/* Section Top Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-1 flex-wrap items-center gap-3">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
                      {sIdx + 1}
                    </span>
                    <input
                      type="text"
                      value={sec.name}
                      onChange={(e) =>
                        updateSection(sec.id, (s) => ({
                          ...s,
                          name: e.target.value,
                        }))
                      }
                      className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none sm:max-w-xs"
                    />
                    <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                      {secTotal} Qs
                    </span>
                    {active.timingMode === 'sectional' && (
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
                        <Clock className="h-3.5 w-3.5 text-blue-600" />
                        <input
                          type="number"
                          min={1}
                          max={300}
                          value={sec.timeLimitMinutes}
                          onChange={(e) =>
                            updateSection(sec.id, (s) => ({
                              ...s,
                              timeLimitMinutes: Math.max(
                                1,
                                Number(e.target.value) || 1,
                              ),
                            }))
                          }
                          className="w-12 text-center font-mono text-xs text-slate-900 focus:outline-none"
                        />
                        min
                      </label>
                    )}
                  </div>

                  {active.sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSection(sec.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  )}
                </div>

                {/* Question Type & Marking Grid */}
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600">
                      Question Types & Marking Scheme
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(sec.id, (s) => ({
                          ...s,
                          questionMix: [
                            ...s.questionMix,
                            {
                              type: 'numerical',
                              count: 5,
                              positiveMarks: 4,
                              negativeMarks: 0,
                            },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Question Type
                    </button>
                  </div>

                  <div className="space-y-2">
                    {sec.questionMix.map((qm, qmIdx) => (
                      <div
                        key={qmIdx}
                        className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5"
                      >
                        <select
                          value={qm.type}
                          onChange={(e) => {
                            const nextType = e.target.value as QuestionType;
                            updateSection(sec.id, (s) => ({
                              ...s,
                              questionMix: s.questionMix.map((item, i) =>
                                i === qmIdx ? { ...item, type: nextType } : item,
                              ),
                            }));
                          }}
                          className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                        >
                          {(
                            Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]
                          ).map((qt) => (
                            <option key={qt} value={qt}>
                              {QUESTION_TYPE_LABELS[qt]}
                            </option>
                          ))}
                        </select>

                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                          Count:
                          <input
                            type="number"
                            min={0}
                            max={200}
                            value={qm.count}
                            onChange={(e) => {
                              const count = Math.max(
                                0,
                                Number(e.target.value) || 0,
                              );
                              updateSection(sec.id, (s) => ({
                                ...s,
                                questionMix: s.questionMix.map((item, i) =>
                                  i === qmIdx ? { ...item, count } : item,
                                ),
                              }));
                            }}
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs text-slate-900"
                          />
                        </label>

                        <label className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          +Marks:
                          <input
                            type="number"
                            step="0.25"
                            min={0}
                            value={qm.positiveMarks}
                            onChange={(e) => {
                              const positiveMarks = Math.max(
                                0,
                                Number(e.target.value) || 0,
                              );
                              updateSection(sec.id, (s) => ({
                                ...s,
                                questionMix: s.questionMix.map((item, i) =>
                                  i === qmIdx
                                    ? { ...item, positiveMarks }
                                    : item,
                                ),
                              }));
                            }}
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs text-slate-900"
                          />
                        </label>

                        <label className="inline-flex items-center gap-1 text-xs font-medium text-rose-700">
                          -Negative:
                          <input
                            type="number"
                            step="0.25"
                            min={0}
                            value={qm.negativeMarks}
                            onChange={(e) => {
                              const negativeMarks = Math.max(
                                0,
                                Number(e.target.value) || 0,
                              );
                              updateSection(sec.id, (s) => ({
                                ...s,
                                questionMix: s.questionMix.map((item, i) =>
                                  i === qmIdx
                                    ? { ...item, negativeMarks }
                                    : item,
                                ),
                              }));
                            }}
                            className="w-16 rounded-md border border-slate-300 px-2 py-1 text-center font-mono text-xs text-slate-900"
                          />
                        </label>

                        {qm.type === 'multi_mcq' && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                            <input
                              type="checkbox"
                              checked={Boolean(qm.partialMarking)}
                              onChange={(e) =>
                                updateSection(sec.id, (s) => ({
                                  ...s,
                                  questionMix: s.questionMix.map((item, i) =>
                                    i === qmIdx
                                      ? { ...item, partialMarking: e.target.checked }
                                      : item,
                                  ),
                                }))
                              }
                              className="rounded border-slate-300 text-blue-600"
                            />
                            Partial marks
                          </label>
                        )}

                        {sec.questionMix.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSection(sec.id, (s) => ({
                                ...s,
                                questionMix: s.questionMix.filter(
                                  (_, i) => i !== qmIdx,
                                ),
                              }))
                            }
                            className="ml-auto rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Remove question type"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Difficulty Mix (interactive, always totals 100%) */}
                <div className="mt-4">
                  <DifficultyMixControl
                    value={sec.difficultyMix}
                    onChange={(mix) =>
                      updateSection(sec.id, (s) => ({
                        ...s,
                        difficultyMix: mix,
                      }))
                    }
                  />
                </div>

                {/* Syllabus (large, below Difficulty Mix) */}
                <div className="mt-4">
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Syllabus &amp; Topics
                    <span className="ml-1 font-normal text-slate-400">
                      (list the chapters/topics this section should cover)
                    </span>
                  </label>
                  <textarea
                    rows={7}
                    value={sec.syllabus}
                    onChange={(e) =>
                      updateSection(sec.id, (s) => ({
                        ...s,
                        syllabus: e.target.value,
                      }))
                    }
                    placeholder="e.g. Electrostatics, Capacitance, Current Electricity, Optics — the more detail you add, the better the AI covers your syllabus."
                    className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-base leading-relaxed text-slate-800 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                </div>

                {/* Passage Sets + Advanced toggle */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                      Passage / DI Sets:
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={sec.passageSetCount}
                        onChange={(e) =>
                          updateSection(sec.id, (s) => ({
                            ...s,
                            passageSetCount: Math.max(
                              0,
                              Number(e.target.value) || 0,
                            ),
                          }))
                        }
                        className="w-14 rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs"
                      />
                    </label>
                    <span className="text-[11px] text-slate-400">
                      (Reading Comprehension / Data Interpretation sets)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAdvanced((prev) => ({
                        ...prev,
                        [sec.id]: !prev[sec.id],
                      }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-blue-600"
                  >
                    {advOpen ? (
                      <>
                        Hide PYQ Samples &amp; AI Notes{' '}
                        <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        PYQ Samples &amp; AI Notes{' '}
                        <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {advOpen && (
                  <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Reference / PYQ Samples (helps AI match exam difficulty)
                      </label>
                      <textarea
                        rows={3}
                        value={sec.pyqSamples ?? ''}
                        onChange={(e) =>
                          updateSection(sec.id, (s) => ({
                            ...s,
                            pyqSamples: e.target.value,
                          }))
                        }
                        placeholder="Paste 1-3 real past-year questions here so the AI mirrors their complexity and wording..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Special Instructions for AI
                      </label>
                      <textarea
                        rows={3}
                        value={sec.notes ?? ''}
                        onChange={(e) =>
                          updateSection(sec.id, (s) => ({
                            ...s,
                            notes: e.target.value,
                          }))
                        }
                        placeholder="e.g., Focus on statement-based traps, NCERT reactions, or multi-concept numericals..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
