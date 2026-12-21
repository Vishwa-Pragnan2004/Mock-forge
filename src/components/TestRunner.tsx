import {
  AlertCircle,
  Bookmark,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Flag,
  Lock,
  Pause,
  Play,
  Send,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isResponseHasAnswer } from '../lib/analytics';
import type {
  GeneratedTest,
  QuestionResponse,
  QuestionStatus,
  TestAttempt,
} from '../types/exam';
import { CalculatorWidget } from './CalculatorWidget';
import { MathMarkdown } from './MathMarkdown';
import { SourceBadge } from './SourceBadge';

interface TestRunnerProps {
  test: GeneratedTest;
  initialAttempt: TestAttempt;
  onSaveAttempt: (attempt: TestAttempt) => void;
  onCompleteAttempt: (attempt: TestAttempt) => void;
  onExit: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

const PALETTE_STYLE: Record<QuestionStatus, string> = {
  not_visited: 'border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200',
  not_answered: 'border-rose-600 bg-rose-500 text-white hover:bg-rose-600',
  answered: 'border-emerald-600 bg-emerald-500 text-white hover:bg-emerald-600',
  marked: 'border-violet-700 bg-violet-600 text-white hover:bg-violet-700',
  answered_marked:
    'border-violet-700 bg-violet-600 text-white ring-2 ring-emerald-400 hover:bg-violet-700',
};

function commitCurrentResponseStatus(
  test: GeneratedTest,
  prev: TestAttempt,
  overrideMark?: boolean,
): Record<string, QuestionResponse> {
  const sec = test.sections[prev.currentSectionIndex];
  const q = sec?.questions[prev.currentQuestionIndex];
  if (!q) return prev.responses;
  const resp = prev.responses[q.id];
  if (!resp) return prev.responses;

  const hasAns = isResponseHasAnswer(q, resp);
  let nextStatus: QuestionStatus = resp.status;

  if (overrideMark === true) {
    nextStatus = hasAns ? 'answered_marked' : 'marked';
  } else if (overrideMark === false) {
    nextStatus = hasAns ? 'answered' : 'not_answered';
  } else if (resp.status === 'marked' || resp.status === 'answered_marked') {
    nextStatus = hasAns ? 'answered_marked' : 'marked';
  } else {
    nextStatus = hasAns ? 'answered' : 'not_answered';
  }

  return {
    ...prev.responses,
    [q.id]: { ...resp, status: nextStatus },
  };
}

export function TestRunner({
  test: rawTest,
  initialAttempt,
  onSaveAttempt,
  onCompleteAttempt,
  onExit,
}: TestRunnerProps) {
  // The actual test uses only the questions marked in testQuestionIds (the
  // exact target count). The full pool (with overage) is shown in the
  // Question Browser on the home screen.
  const test = useMemo<GeneratedTest>(() => {
    const hasSubset = rawTest.sections.some(
      (s) => Array.isArray(s.testQuestionIds) && s.testQuestionIds.length > 0,
    );
    if (!hasSubset) return rawTest;
    return {
      ...rawTest,
      sections: rawTest.sections.map((s) => {
        if (!Array.isArray(s.testQuestionIds) || s.testQuestionIds.length === 0) {
          return s;
        }
        const ids = new Set(s.testQuestionIds);
        return {
          ...s,
          questions: s.questions.filter((q) => ids.has(q.id)),
        };
      }),
    };
  }, [rawTest]);

  const [attempt, setAttempt] = useState<TestAttempt>(initialAttempt);
  const [paused, setPaused] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [sectionNotice, setSectionNotice] = useState<string | null>(null);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);

  const attemptRef = useRef(attempt);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  // Persist periodically when attempt changes significantly
  useEffect(() => {
    const timer = setTimeout(() => {
      onSaveAttempt(attemptRef.current);
    }, 800);
    return () => clearTimeout(timer);
  }, [
    attempt.currentSectionIndex,
    attempt.currentQuestionIndex,
    attempt.responses,
    attempt.lockedSectionIds,
    onSaveAttempt,
  ]);

  const currentSection = test.sections[attempt.currentSectionIndex] ?? test.sections[0];
  const currentQuestion =
    currentSection?.questions[attempt.currentQuestionIndex] ??
    currentSection?.questions[0];

  const currentResponse: QuestionResponse | undefined = currentQuestion
    ? attempt.responses[currentQuestion.id]
    : undefined;

  const finalizeSubmit = useCallback(
    (latestAttempt?: TestAttempt) => {
      const base = latestAttempt ?? attemptRef.current;
      const completed: TestAttempt = {
        ...base,
        status: 'completed',
        submittedAt: new Date().toISOString(),
      };
      onCompleteAttempt(completed);
    },
    [onCompleteAttempt],
  );

  // Live 1-second timer tick (purely computed from attemptRef to remain StrictMode-safe)
  useEffect(() => {
    if (paused || showSubmitModal || attempt.status === 'completed') return;

    const interval = setInterval(() => {
      const prev = attemptRef.current;
      if (prev.status === 'completed') return;
      const sec = test.sections[prev.currentSectionIndex];
      const q = sec?.questions[prev.currentQuestionIndex];
      if (!sec || !q) return;

      // Commit current question's answered/marked status before time-based
      // state changes so an in-progress answer isn't lost on auto-advance.
      const committedResponses = commitCurrentResponseStatus(test, prev);
      const prevResp = committedResponses[q.id];
      const nextResponses = prevResp
        ? {
            ...committedResponses,
            [q.id]: {
              ...prevResp,
              timeSpentSeconds: prevResp.timeSpentSeconds + 1,
            },
          }
        : committedResponses;

      if (test.timingMode === 'sectional') {
        const curSecLeft = Math.max(
          0,
          (prev.sectionRemainingSeconds[sec.id] ?? sec.timeLimitMinutes * 60) - 1,
        );
        const nextSecRemaining = {
          ...prev.sectionRemainingSeconds,
          [sec.id]: curSecLeft,
        };
        const overallSum = Object.values(nextSecRemaining).reduce(
          (a, b) => a + b,
          0,
        );

        if (curSecLeft <= 0) {
          const locked = Array.from(new Set([...prev.lockedSectionIds, sec.id]));
          const nextUnlockedIdx = test.sections.findIndex(
            (s, i) => i > prev.currentSectionIndex && !locked.includes(s.id),
          );

          if (nextUnlockedIdx !== -1) {
            const nextSec = test.sections[nextUnlockedIdx];
            const nextFirstQ = nextSec.questions[0];
            if (nextFirstQ && nextResponses[nextFirstQ.id]) {
              const r = nextResponses[nextFirstQ.id];
              nextResponses[nextFirstQ.id] = {
                ...r,
                status: r.status === 'not_visited' ? 'not_answered' : r.status,
                visitCount: r.visitCount + 1,
              };
            }
            const nextState: TestAttempt = {
              ...prev,
              currentSectionIndex: nextUnlockedIdx,
              currentQuestionIndex: 0,
              lockedSectionIds: locked,
              sectionRemainingSeconds: nextSecRemaining,
              overallRemainingSeconds: overallSum,
              responses: nextResponses,
            };
            attemptRef.current = nextState;
            setAttempt(nextState);
            setSectionNotice(
              `Time up for "${sec.name}". Moved to "${nextSec.name}".`,
            );
            return;
          }

          const finalState: TestAttempt = {
            ...prev,
            lockedSectionIds: locked,
            sectionRemainingSeconds: nextSecRemaining,
            overallRemainingSeconds: 0,
            responses: nextResponses,
          };
          attemptRef.current = finalState;
          setAttempt(finalState);
          finalizeSubmit(finalState);
          return;
        }

        const nextState: TestAttempt = {
          ...prev,
          sectionRemainingSeconds: nextSecRemaining,
          overallRemainingSeconds: overallSum,
          responses: nextResponses,
        };
        attemptRef.current = nextState;
        setAttempt(nextState);
        return;
      }

      // Overall mode
      const nextOverall = Math.max(0, prev.overallRemainingSeconds - 1);
      if (nextOverall <= 0) {
        const finalState: TestAttempt = {
          ...prev,
          overallRemainingSeconds: 0,
          responses: nextResponses,
        };
        attemptRef.current = finalState;
        setAttempt(finalState);
        finalizeSubmit(finalState);
        return;
      }

      const nextState: TestAttempt = {
        ...prev,
        overallRemainingSeconds: nextOverall,
        responses: nextResponses,
      };
      attemptRef.current = nextState;
      setAttempt(nextState);
    }, 1000);

    return () => clearInterval(interval);
  }, [paused, showSubmitModal, attempt.status, test, finalizeSubmit]);

  const navigateTo = useCallback(
    (targetSectionIdx: number, targetQuestionIdx: number, overrideMark?: boolean) => {
      const targetSec = test.sections[targetSectionIdx];
      if (!targetSec) return;
      if (attemptRef.current.lockedSectionIds.includes(targetSec.id)) return;
      const targetQ = targetSec.questions[targetQuestionIdx];
      if (!targetQ) return;

      setAttempt((prev) => {
        const updatedResponses = commitCurrentResponseStatus(
          test,
          prev,
          overrideMark,
        );
        const targetResp = updatedResponses[targetQ.id];
        if (targetResp) {
          updatedResponses[targetQ.id] = {
            ...targetResp,
            status:
              targetResp.status === 'not_visited'
                ? 'not_answered'
                : targetResp.status,
            visitCount: targetResp.visitCount + 1,
          };
        }
        return {
          ...prev,
          currentSectionIndex: targetSectionIdx,
          currentQuestionIndex: targetQuestionIdx,
          responses: updatedResponses,
        };
      });
      setMobilePaletteOpen(false);
    },
    [test],
  );

  const handleSaveAndNext = useCallback(
    (markForReview = false) => {
      if (!currentSection) return;
      const isLastInSection =
        attempt.currentQuestionIndex >= currentSection.questions.length - 1;
      const isLastSection =
        attempt.currentSectionIndex >= test.sections.length - 1;

      if (!isLastInSection) {
        navigateTo(
          attempt.currentSectionIndex,
          attempt.currentQuestionIndex + 1,
          markForReview,
        );
      } else if (!isLastSection && test.timingMode === 'overall') {
        navigateTo(attempt.currentSectionIndex + 1, 0, markForReview);
      } else {
        // Stay on last question and commit its status
        setAttempt((prev) => ({
          ...prev,
          responses: commitCurrentResponseStatus(test, prev, markForReview),
        }));
      }
    },
    [
      attempt.currentQuestionIndex,
      attempt.currentSectionIndex,
      currentSection,
      navigateTo,
      test,
    ],
  );

  const handlePrevious = useCallback(() => {
    if (attempt.currentQuestionIndex > 0) {
      navigateTo(attempt.currentSectionIndex, attempt.currentQuestionIndex - 1);
    } else if (
      attempt.currentSectionIndex > 0 &&
      test.timingMode === 'overall'
    ) {
      const prevSec = test.sections[attempt.currentSectionIndex - 1];
      navigateTo(
        attempt.currentSectionIndex - 1,
        Math.max(0, prevSec.questions.length - 1),
      );
    }
  }, [
    attempt.currentQuestionIndex,
    attempt.currentSectionIndex,
    navigateTo,
    test.sections,
    test.timingMode,
  ]);

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!currentQuestion || paused) return;
      setAttempt((prev) => {
        const resp = prev.responses[currentQuestion.id];
        if (!resp) return prev;
        let nextSelected: string[];
        if (currentQuestion.type === 'multi_mcq') {
          nextSelected = resp.selectedOptions.includes(optionId)
            ? resp.selectedOptions.filter((id) => id !== optionId)
            : [...resp.selectedOptions, optionId];
        } else {
          nextSelected = [optionId];
        }
        const hasAns = nextSelected.length > 0;
        const nextStatus: QuestionStatus =
          resp.status === 'marked' || resp.status === 'answered_marked'
            ? hasAns
              ? 'answered_marked'
              : 'marked'
            : hasAns
              ? 'answered'
              : 'not_answered';

        return {
          ...prev,
          responses: {
            ...prev.responses,
            [currentQuestion.id]: {
              ...resp,
              selectedOptions: nextSelected,
              status: nextStatus,
            },
          },
        };
      });
    },
    [currentQuestion, paused],
  );

  const handleNumericalChange = (val: string) => {
    if (!currentQuestion || paused) return;
    setAttempt((prev) => {
      const resp = prev.responses[currentQuestion.id];
      if (!resp) return prev;
      const valid = val.trim().length > 0 && !Number.isNaN(Number(val.trim()));
      const nextStatus: QuestionStatus =
        resp.status === 'marked' || resp.status === 'answered_marked'
          ? valid
            ? 'answered_marked'
            : 'marked'
          : valid
            ? 'answered'
            : 'not_answered';

      return {
        ...prev,
        responses: {
          ...prev.responses,
          [currentQuestion.id]: {
            ...resp,
            numericalInput: val,
            status: nextStatus,
          },
        },
      };
    });
  };

  const handleClearResponse = () => {
    if (!currentQuestion || paused) return;
    setAttempt((prev) => {
      const resp = prev.responses[currentQuestion.id];
      if (!resp) return prev;
      return {
        ...prev,
        responses: {
          ...prev.responses,
          [currentQuestion.id]: {
            ...resp,
            selectedOptions: [],
            numericalInput: '',
            status: 'not_answered',
          },
        },
      };
    });
  };

  const handleMoveToNextSectionLock = () => {
    if (!currentSection) return;
    const nextIdx = attempt.currentSectionIndex + 1;
    if (nextIdx >= test.sections.length) {
      setShowSubmitModal(true);
      return;
    }
    const nextSec = test.sections[nextIdx];
    setAttempt((prev) => {
      const updatedResponses = commitCurrentResponseStatus(test, prev);
      const firstQ = nextSec.questions[0];
      if (firstQ && updatedResponses[firstQ.id]) {
        const r = updatedResponses[firstQ.id];
        updatedResponses[firstQ.id] = {
          ...r,
          status: r.status === 'not_visited' ? 'not_answered' : r.status,
          visitCount: r.visitCount + 1,
        };
      }
      return {
        ...prev,
        currentSectionIndex: nextIdx,
        currentQuestionIndex: 0,
        lockedSectionIds: Array.from(
          new Set([...prev.lockedSectionIds, currentSection.id]),
        ),
        responses: updatedResponses,
      };
    });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (paused || showSubmitModal || !currentQuestion) return;

      const key = e.key.toUpperCase();
      if (currentQuestion.type !== 'numerical') {
        const letterMap: Record<string, string> = {
          '1': 'A',
          '2': 'B',
          '3': 'C',
          '4': 'D',
          A: 'A',
          B: 'B',
          C: 'C',
          D: 'D',
        };
        const targetId = letterMap[key];
        if (
          targetId &&
          currentQuestion.options.some((o) => o.id === targetId)
        ) {
          e.preventDefault();
          handleSelectOption(targetId);
          return;
        }
      }

      if (e.key === 'ArrowRight' || key === 'N') {
        e.preventDefault();
        handleSaveAndNext(false);
      } else if (e.key === 'ArrowLeft' || key === 'P') {
        e.preventDefault();
        handlePrevious();
      } else if (key === 'M') {
        e.preventDefault();
        handleSaveAndNext(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentQuestion,
    handlePrevious,
    handleSaveAndNext,
    handleSelectOption,
    paused,
    showSubmitModal,
  ]);

  const paletteCounts = useMemo(() => {
    const counts: Record<QuestionStatus, number> = {
      not_visited: 0,
      not_answered: 0,
      answered: 0,
      marked: 0,
      answered_marked: 0,
    };
    currentSection?.questions.forEach((q) => {
      const st = attempt.responses[q.id]?.status ?? 'not_visited';
      counts[st] += 1;
    });
    return counts;
  }, [attempt.responses, currentSection]);

  const activeTimerSeconds =
    test.timingMode === 'sectional' && currentSection
      ? (attempt.sectionRemainingSeconds[currentSection.id] ?? 0)
      : attempt.overallRemainingSeconds;

  const isLowTime = activeTimerSeconds <= 300;

  if (!currentSection || !currentQuestion || !currentResponse) {
    return null;
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      {/* Top Exam Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white px-4 py-2.5 shadow-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onSaveAttempt(attemptRef.current);
                onExit();
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Save & Exit
            </button>
            <div>
              <h1 className="text-sm font-bold text-slate-900 sm:text-base">
                {test.title}
              </h1>
              <p className="text-[11px] text-slate-500">
                {test.timingMode === 'sectional'
                  ? 'Sectional Timer Mode'
                  : 'Full Mock Mode'}{' '}
                · Shortcuts: A-D / 1-4 select, N next, M review
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {test.enableCalculator && (
              <button
                type="button"
                onClick={() => setShowCalculator((s) => !s)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  showCalculator
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Calculator className="h-4 w-4" />
                <span className="hidden sm:inline">Calculator</span>
              </button>
            )}

            {!test.strictMode && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {paused ? (
                  <>
                    <Play className="h-3.5 w-3.5 text-emerald-600" /> Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5 text-amber-600" /> Pause
                  </>
                )}
              </button>
            )}

            <div
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-mono text-sm font-bold ${
                isLowTime
                  ? 'border-rose-300 bg-rose-50 text-rose-700 animate-pulse'
                  : 'border-slate-200 bg-slate-900 text-white'
              }`}
            >
              <Clock className="h-4 w-4" />
              {formatClock(activeTimerSeconds)}
            </div>

            <button
              type="button"
              onClick={() => setShowSubmitModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
            >
              <Send className="h-3.5 w-3.5" />
              Submit
            </button>
          </div>
        </div>
      </header>

      {/* Section Tabs Bar */}
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {test.sections.map((sec, idx) => {
              const isCurrent = idx === attempt.currentSectionIndex;
              const isLocked = attempt.lockedSectionIds.includes(sec.id);
              const isDisabledInSectional =
                test.timingMode === 'sectional' && !isCurrent;
              return (
                <button
                  key={sec.id}
                  type="button"
                  disabled={isLocked || isDisabledInSectional}
                  onClick={() => navigateTo(idx, 0)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                      : isLocked || isDisabledInSectional
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {(isLocked || isDisabledInSectional) && (
                    <Lock className="h-3 w-3" />
                  )}
                  <span>{sec.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      isCurrent
                        ? 'bg-blue-500 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {sec.questions.length}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {test.timingMode === 'sectional' &&
              attempt.currentSectionIndex < test.sections.length - 1 && (
                <button
                  type="button"
                  onClick={handleMoveToNextSectionLock}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Finish Section & Advance →
                </button>
              )}
            <button
              type="button"
              onClick={() => setMobilePaletteOpen((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 lg:hidden"
            >
              Palette ({paletteCounts.answered + paletteCounts.answered_marked}/
              {currentSection.questions.length})
            </button>
          </div>
        </div>
      </div>

      {sectionNotice && (
        <div className="bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-900 border-b border-amber-200">
          {sectionNotice}
          <button
            type="button"
            onClick={() => setSectionNotice(null)}
            className="ml-3 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <main className="mx-auto flex w-full max-w-7xl flex-1 gap-4 p-4">
        {/* Question + Optional Passage Area */}
        <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          {/* Question Meta Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                Q {attempt.currentQuestionIndex + 1} /{' '}
                {currentSection.questions.length}
              </span>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                {currentQuestion.type === 'single_mcq'
                  ? 'Single-Choice MCQ'
                  : currentQuestion.type === 'multi_mcq'
                    ? 'Multiple Correct (MSQ)'
                    : 'Numerical / TITA'}
              </span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700">
                +{currentQuestion.positiveMarks} / -{currentQuestion.negativeMarks}
              </span>
              {!test.hideTopicTagsDuringTest && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                  {currentQuestion.topic}
                </span>
              )}
              {currentQuestion.sourceProvider && (
                <SourceBadge
                  provider={currentQuestion.sourceProvider}
                  model={currentQuestion.sourceModel}
                  size="sm"
                />
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500">
              {(currentResponse.status === 'marked' ||
                currentResponse.status === 'answered_marked') && (
                <span className="inline-flex items-center gap-1 font-semibold text-violet-700">
                  <Flag className="h-3.5 w-3.5" /> Marked for Review
                </span>
              )}
              <span className="font-mono font-medium text-slate-600">
                Time on Q: {formatClock(currentResponse.timeSpentSeconds)}
              </span>
            </div>
          </div>

          {/* Paused Overlay or Question Body */}
          {paused ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 p-12 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                <Pause className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Test Paused
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Timers are frozen. Resume whenever you&apos;re ready.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Play className="h-4 w-4" /> Resume Test
              </button>
            </div>
          ) : (
            <div
              className={`flex-1 overflow-y-auto p-5 sm:p-6 ${
                currentQuestion.passageText
                  ? 'grid grid-cols-1 gap-6 lg:grid-cols-2'
                  : ''
              }`}
            >
              {/* Passage / Caselet Pane */}
              {currentQuestion.passageText && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 lg:max-h-[60vh] lg:overflow-y-auto">
                  {currentQuestion.passageTitle && (
                    <h3 className="mb-2 text-sm font-bold text-slate-900">
                      {currentQuestion.passageTitle}
                    </h3>
                  )}
                  <MathMarkdown
                    content={currentQuestion.passageText}
                    className="text-sm text-slate-700"
                  />
                </div>
              )}

              {/* Prompt + Options */}
              <div className="space-y-5">
                <div className="text-base font-medium text-slate-900">
                  <MathMarkdown content={currentQuestion.prompt} />
                </div>

                {currentQuestion.type === 'numerical' ? (
                  <div className="max-w-sm space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <label className="block text-xs font-semibold text-slate-600">
                      Enter Numerical Value
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={currentResponse.numericalInput}
                      onChange={(e) => handleNumericalChange(e.target.value)}
                      placeholder="Type integer or decimal..."
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-base font-bold text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none"
                    />
                    <p className="text-[11px] text-slate-500">
                      Use digits, minus sign, or decimal point (e.g. 42 or -3.14).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {currentQuestion.type === 'multi_mcq' && (
                      <p className="text-xs font-medium text-blue-700">
                        Select all correct options.
                      </p>
                    )}
                    {currentQuestion.options.map((opt) => {
                      const isSelected =
                        currentResponse.selectedOptions.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectOption(opt.id)}
                          className={`flex w-full items-start gap-3.5 rounded-xl border p-3.5 text-left transition ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/80 ring-1 ring-blue-600'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${
                              isSelected
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-300 bg-slate-50 text-slate-700'
                            }`}
                          >
                            {opt.id}
                          </span>
                          <div className="flex-1 text-sm text-slate-800">
                            <MathMarkdown content={opt.text} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Bottom Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={paused}
                onClick={handleClearResponse}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear Response
              </button>
              <button
                type="button"
                disabled={paused}
                onClick={() => handleSaveAndNext(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-40"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Mark for Review & Next
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={
                  paused ||
                  (attempt.currentQuestionIndex === 0 &&
                    (attempt.currentSectionIndex === 0 ||
                      test.timingMode === 'sectional'))
                }
                onClick={handlePrevious}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </button>
              <button
                type="button"
                disabled={paused}
                onClick={() => handleSaveAndNext(false)}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-40"
              >
                Save & Next <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Right Question Palette Sidebar */}
        <aside
          className={`${
            mobilePaletteOpen
              ? 'fixed inset-y-0 right-0 z-40 flex w-80 bg-white shadow-2xl'
              : 'hidden lg:flex lg:w-72'
          } shrink-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              {currentSection.name} Palette
            </h3>
            {mobilePaletteOpen && (
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                className="text-xs font-semibold text-blue-600 lg:hidden"
              >
                Close
              </button>
            )}
          </div>

          {/* Status Legend */}
          <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-[11px] font-medium text-slate-600">
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-emerald-500 text-center text-[10px] font-bold text-white">
                {paletteCounts.answered}
              </span>
              Answered
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-rose-500 text-center text-[10px] font-bold text-white">
                {paletteCounts.not_answered}
              </span>
              Not Answered
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-violet-600 text-center text-[10px] font-bold text-white">
                {paletteCounts.marked}
              </span>
              Marked
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-violet-600 text-center text-[10px] font-bold text-white ring-2 ring-emerald-400">
                {paletteCounts.answered_marked}
              </span>
              Ans & Marked
            </div>
            <div className="col-span-2 flex items-center gap-1.5">
              <span className="h-4 w-4 rounded border border-slate-300 bg-slate-100 text-center text-[10px] font-bold text-slate-600">
                {paletteCounts.not_visited}
              </span>
              Not Visited
            </div>
          </div>

          {/* Question Grid */}
          <div className="grid flex-1 grid-cols-5 content-start gap-2 overflow-y-auto pr-1">
            {currentSection.questions.map((q, idx) => {
              const st = attempt.responses[q.id]?.status ?? 'not_visited';
              const isCurrent = idx === attempt.currentQuestionIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => navigateTo(attempt.currentSectionIndex, idx)}
                  className={`relative flex h-10 items-center justify-center rounded-xl border font-mono text-xs font-bold transition ${
                    PALETTE_STYLE[st]
                  } ${isCurrent ? 'ring-2 ring-blue-600 ring-offset-2' : ''}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </aside>
      </main>

      {showCalculator && (
        <CalculatorWidget onClose={() => setShowCalculator(false)} />
      )}

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4">
              <AlertCircle className="h-6 w-6 text-blue-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Submit Mock Test?
                </h2>
                <p className="text-xs text-slate-500">
                  Review your section-wise attempt summary before grading.
                </p>
              </div>
            </div>

            <div className="p-6">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase">
                    <th className="py-2">Section</th>
                    <th className="px-2 py-2 text-center">Total</th>
                    <th className="px-2 py-2 text-center text-emerald-700">
                      Answered
                    </th>
                    <th className="px-2 py-2 text-center text-violet-700">
                      Ans+Marked
                    </th>
                    <th className="py-2 text-center text-slate-500">Skipped</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {test.sections.map((sec) => {
                    let ans = 0;
                    let ansMarked = 0;
                    sec.questions.forEach((q) => {
                      const st = attempt.responses[q.id]?.status;
                      if (st === 'answered') ans++;
                      else if (st === 'answered_marked') ansMarked++;
                    });
                    const skipped = sec.questions.length - ans - ansMarked;
                    return (
                      <tr key={sec.id}>
                        <td className="py-2.5 font-sans font-semibold text-slate-800">
                          {sec.name}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          {sec.questions.length}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-emerald-600">
                          {ans}
                        </td>
                        <td className="px-2 py-2.5 text-center font-bold text-violet-600">
                          {ansMarked}
                        </td>
                        <td className="py-2.5 text-center text-slate-500">
                          {skipped}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Note: Both <strong>Answered</strong> and{' '}
                <strong>Answered &amp; Marked for Review</strong> responses are evaluated.
              </p>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200/70"
              >
                Continue Test
              </button>
              <button
                type="button"
                onClick={() => finalizeSubmit()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirm & Grade Test
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
