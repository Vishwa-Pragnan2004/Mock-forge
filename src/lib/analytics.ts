import type {
  BlueprintSection,
  EvaluatedQuestion,
  ExamBlueprint,
  GeneratedTest,
  QuestionResponse,
  SectionAnalytics,
  TestAnalytics,
  TestAttempt,
  TestQuestion,
  TimeEfficiencyBucket,
  TopicAnalytics,
} from '../types/exam';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isResponseHasAnswer(
  question: TestQuestion,
  response?: QuestionResponse,
): boolean {
  if (!response) return false;
  if (question.type === 'numerical') {
    return response.numericalInput.trim().length > 0 && !Number.isNaN(Number(response.numericalInput.trim()));
  }
  return response.selectedOptions.length > 0;
}

export function evaluateQuestionResponse(
  question: TestQuestion,
  response: QuestionResponse,
): {
  isEvaluated: boolean;
  isAttempted: boolean;
  outcome: 'correct' | 'wrong' | 'unattempted';
  marksAwarded: number;
} {
  const hasAnswer = isResponseHasAnswer(question, response);
  // Official CBT behavior: 'answered' and 'answered_marked' are evaluated when an answer exists.
  // Plain 'marked' without saving an answer (or cleared response) is not attempted.
  const isEvaluated =
    hasAnswer &&
    (response.status === 'answered' || response.status === 'answered_marked');

  if (!isEvaluated) {
    return {
      isEvaluated: false,
      isAttempted: false,
      outcome: 'unattempted',
      marksAwarded: 0,
    };
  }

  if (question.type === 'numerical') {
    const submitted = Number(response.numericalInput.trim());
    const expected = question.numericalAnswer;
    if (Number.isNaN(submitted) || expected === undefined || Number.isNaN(expected)) {
      return {
        isEvaluated: true,
        isAttempted: true,
        outcome: 'wrong',
        marksAwarded: -Math.abs(question.negativeMarks),
      };
    }
    const tol = Math.max(0, question.numericalTolerance ?? 0.01);
    const isCorrect = Math.abs(submitted - expected) <= tol;
    return {
      isEvaluated: true,
      isAttempted: true,
      outcome: isCorrect ? 'correct' : 'wrong',
      marksAwarded: isCorrect
        ? question.positiveMarks
        : -Math.abs(question.negativeMarks),
    };
  }

  if (question.type === 'single_mcq') {
    const selected = response.selectedOptions[0];
    const isCorrect =
      Boolean(selected) &&
      question.correctOptions.length > 0 &&
      question.correctOptions.includes(selected);
    return {
      isEvaluated: true,
      isAttempted: true,
      outcome: isCorrect ? 'correct' : 'wrong',
      marksAwarded: isCorrect
        ? question.positiveMarks
        : -Math.abs(question.negativeMarks),
    };
  }

  // multi_mcq
  const correctSet = new Set(question.correctOptions);
  const selectedUnique = Array.from(new Set(response.selectedOptions));
  const hasAnyWrong = selectedUnique.some((opt) => !correctSet.has(opt));
  const exactMatch =
    !hasAnyWrong && selectedUnique.length === correctSet.size && correctSet.size > 0;

  if (exactMatch) {
    return {
      isEvaluated: true,
      isAttempted: true,
      outcome: 'correct',
      marksAwarded: question.positiveMarks,
    };
  }

  if (question.partialMarking && !hasAnyWrong && selectedUnique.length > 0 && correctSet.size > 0) {
    const partial = round2(
      (question.positiveMarks * selectedUnique.length) / correctSet.size,
    );
    return {
      isEvaluated: true,
      isAttempted: true,
      outcome: 'correct',
      marksAwarded: partial,
    };
  }

  return {
    isEvaluated: true,
    isAttempted: true,
    outcome: 'wrong',
    marksAwarded: -Math.abs(question.negativeMarks),
  };
}

function classifyTimeEfficiency(
  outcome: 'correct' | 'wrong' | 'unattempted',
  timeSpentSeconds: number,
  expectedSecondsPerQuestion: number,
): TimeEfficiencyBucket {
  const slowThreshold = Math.max(75, Math.round(expectedSecondsPerQuestion * 1.35));
  const rushedThreshold = Math.min(20, Math.max(10, Math.round(expectedSecondsPerQuestion * 0.25)));

  if (outcome === 'correct') {
    return timeSpentSeconds <= slowThreshold ? 'fast_correct' : 'slow_correct';
  }
  if (outcome === 'wrong') {
    if (timeSpentSeconds < rushedThreshold) return 'rushed_mistake';
    if (timeSpentSeconds >= slowThreshold) return 'time_sink';
    return 'rushed_mistake';
  }
  // unattempted
  return timeSpentSeconds >= slowThreshold ? 'time_sink' : 'quick_skip';
}

export function computeTestAnalytics(
  test: GeneratedTest,
  attempt: TestAttempt,
): TestAnalytics {
  const totalQuestionCount = test.sections.reduce(
    (sum, s) => sum + s.questions.length,
    0,
  );
  const expectedSecondsPerQuestion =
    totalQuestionCount > 0
      ? Math.max(45, (test.totalTimeMinutes * 60) / totalQuestionCount)
      : 90;

  const evaluatedQuestions: EvaluatedQuestion[] = [];
  const sectionAnalytics: SectionAnalytics[] = [];
  const topicMap = new Map<string, TopicAnalytics>();
  const buckets: Record<TimeEfficiencyBucket, number> = {
    fast_correct: 0,
    slow_correct: 0,
    rushed_mistake: 0,
    time_sink: 0,
    quick_skip: 0,
  };

  let globalIndex = 0;

  for (let sIdx = 0; sIdx < test.sections.length; sIdx++) {
    const sec = test.sections[sIdx];
    let secAttempted = 0;
    let secCorrect = 0;
    let secWrong = 0;
    let secUnattempted = 0;
    let secScore = 0;
    let secMaxScore = 0;
    let secNegLost = 0;
    let secTime = 0;

    for (let qIdx = 0; qIdx < sec.questions.length; qIdx++) {
      const q = sec.questions[qIdx];
      const resp: QuestionResponse = attempt.responses[q.id] ?? {
        questionId: q.id,
        sectionId: sec.id,
        selectedOptions: [],
        numericalInput: '',
        status: 'not_visited',
        timeSpentSeconds: 0,
        visitCount: 0,
      };

      const evalResult = evaluateQuestionResponse(q, resp);
      const bucket = classifyTimeEfficiency(
        evalResult.outcome,
        resp.timeSpentSeconds,
        expectedSecondsPerQuestion,
      );
      buckets[bucket] += 1;

      const eq: EvaluatedQuestion = {
        question: q,
        sectionName: sec.name,
        globalIndex,
        sectionIndex: sIdx,
        questionIndexInSection: qIdx,
        response: resp,
        isEvaluated: evalResult.isEvaluated,
        isAttempted: evalResult.isAttempted,
        outcome: evalResult.outcome,
        marksAwarded: round2(evalResult.marksAwarded),
        maxMarks: q.positiveMarks,
        efficiencyBucket: bucket,
      };
      evaluatedQuestions.push(eq);
      globalIndex += 1;

      secMaxScore += q.positiveMarks;
      secScore += evalResult.marksAwarded;
      secTime += resp.timeSpentSeconds;

      if (evalResult.outcome === 'correct') {
        secAttempted += 1;
        secCorrect += 1;
      } else if (evalResult.outcome === 'wrong') {
        secAttempted += 1;
        secWrong += 1;
        secNegLost += Math.abs(evalResult.marksAwarded);
      } else {
        secUnattempted += 1;
      }

      const topicName = (q.topic || 'General').trim() || 'General';
      const topicKey = `${sec.name}::${topicName}`;
      const prev = topicMap.get(topicKey) ?? {
        topic: topicName,
        sectionName: sec.name,
        total: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        unattempted: 0,
        score: 0,
        maxScore: 0,
        accuracyPercent: 0,
        avgTimeSeconds: 0,
      };

      prev.total += 1;
      prev.maxScore = round2(prev.maxScore + q.positiveMarks);
      prev.score = round2(prev.score + evalResult.marksAwarded);
      if (evalResult.outcome === 'correct') {
        prev.attempted += 1;
        prev.correct += 1;
      } else if (evalResult.outcome === 'wrong') {
        prev.attempted += 1;
        prev.wrong += 1;
      } else {
        prev.unattempted += 1;
      }
      prev.avgTimeSeconds += resp.timeSpentSeconds; // accumulate first, divide later
      topicMap.set(topicKey, prev);
    }

    sectionAnalytics.push({
      sectionId: sec.id,
      sectionName: sec.name,
      totalQuestions: sec.questions.length,
      attempted: secAttempted,
      correct: secCorrect,
      wrong: secWrong,
      unattempted: secUnattempted,
      score: round2(secScore),
      maxScore: round2(secMaxScore),
      accuracyPercent:
        secAttempted > 0 ? round2((secCorrect / secAttempted) * 100) : 0,
      marksLostToNegative: round2(secNegLost),
      timeSpentSeconds: secTime,
      avgTimePerQuestionSeconds:
        sec.questions.length > 0 ? Math.round(secTime / sec.questions.length) : 0,
    });
  }

  const topics: TopicAnalytics[] = Array.from(topicMap.values())
    .map((t) => ({
      ...t,
      accuracyPercent: t.attempted > 0 ? round2((t.correct / t.attempted) * 100) : 0,
      avgTimeSeconds: t.total > 0 ? Math.round(t.avgTimeSeconds / t.total) : 0,
    }))
    .sort((a, b) => {
      if (a.accuracyPercent !== b.accuracyPercent) {
        return a.accuracyPercent - b.accuracyPercent;
      }
      return b.wrong - a.wrong;
    });

  const attempted = sectionAnalytics.reduce((s, x) => s + x.attempted, 0);
  const correct = sectionAnalytics.reduce((s, x) => s + x.correct, 0);
  const wrong = sectionAnalytics.reduce((s, x) => s + x.wrong, 0);
  const unattempted = sectionAnalytics.reduce((s, x) => s + x.unattempted, 0);
  const score = round2(sectionAnalytics.reduce((s, x) => s + x.score, 0));
  const maxScore = round2(sectionAnalytics.reduce((s, x) => s + x.maxScore, 0));
  const marksLostToNegative = round2(
    sectionAnalytics.reduce((s, x) => s + x.marksLostToNegative, 0),
  );
  const marksGained = round2(score + marksLostToNegative);
  const totalTimeSpentSeconds = sectionAnalytics.reduce(
    (s, x) => s + x.timeSpentSeconds,
    0,
  );

  const weakTopics = topics.filter(
    (t) => t.wrong > 0 || (t.attempted > 0 && t.accuracyPercent < 65) || t.unattempted === t.total,
  );

  return {
    attemptId: attempt.id,
    testId: test.id,
    testTitle: test.title,
    totalQuestions: totalQuestionCount,
    attempted,
    correct,
    wrong,
    unattempted,
    score,
    maxScore,
    percentageScore: maxScore > 0 ? round2((score / maxScore) * 100) : 0,
    accuracyPercent: attempted > 0 ? round2((correct / attempted) * 100) : 0,
    marksGained,
    marksLostToNegative,
    totalTimeSpentSeconds,
    avgTimePerQuestionSeconds:
      totalQuestionCount > 0
        ? Math.round(totalTimeSpentSeconds / totalQuestionCount)
        : 0,
    sections: sectionAnalytics,
    topics,
    evaluatedQuestions,
    weakTopics,
    buckets,
  };
}

export function createTargetedBlueprintFromWeakTopics(
  test: GeneratedTest,
  analytics: TestAnalytics,
): ExamBlueprint {
  const bySection = new Map<string, Set<string>>();

  analytics.evaluatedQuestions
    .filter((eq) => eq.outcome === 'wrong' || eq.outcome === 'unattempted')
    .forEach((eq) => {
      const set = bySection.get(eq.sectionName) ?? new Set<string>();
      set.add(eq.question.topic || 'Core Concepts');
      bySection.set(eq.sectionName, set);
    });

  // Fallback if user aced everything
  if (bySection.size === 0) {
    test.sections.forEach((sec) => {
      const set = new Set<string>();
      sec.questions.forEach((q) => set.add(q.topic || 'Core Concepts'));
      bySection.set(sec.name, set);
    });
  }

  const now = new Date().toISOString();
  const sections: BlueprintSection[] = [];

  for (const [sectionName, topicSet] of bySection.entries()) {
    const origSec = test.sections.find((s) => s.name === sectionName);
    const sampleQ = origSec?.questions[0];
    const topicsList = Array.from(topicSet);
    const count = Math.min(15, Math.max(5, topicsList.length * 3));

    sections.push({
      id: `sec-drill-${Math.random().toString(36).slice(2, 7)}`,
      name: `${sectionName} (Weak-Area Drill)`,
      timeLimitMinutes: Math.max(10, count * 2),
      syllabus: topicsList.join(', '),
      difficultyMix: { easy: 20, medium: 55, hard: 25 },
      passageSetCount: 0,
      questionMix: [
        {
          type: 'single_mcq',
          count,
          positiveMarks: sampleQ?.positiveMarks ?? 4,
          negativeMarks: sampleQ?.negativeMarks ?? 1,
        },
      ],
      notes: `Targeted remediation drill focused on mistakes/skips from "${test.title}". Include conceptual traps and step-by-step explanations.`,
    });
  }

  const totalTimeMinutes = sections.reduce((s, sec) => s + sec.timeLimitMinutes, 0);

  return {
    id: `bp-drill-${Date.now()}`,
    name: `Weak-Topic Drill: ${test.title}`,
    description: 'Auto-generated remediation blueprint from missed and skipped topics.',
    category: 'Remediation Drill',
    timingMode: 'overall',
    totalTimeMinutes,
    enableCalculator: test.enableCalculator,
    hideTopicTagsDuringTest: true,
    strictMode: false,
    sections,
    createdAt: now,
    updatedAt: now,
  };
}
