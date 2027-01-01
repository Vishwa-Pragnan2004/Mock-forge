import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Compass,
  GraduationCap,
  Layers,
  Settings,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { AISettingsPage } from './components/AISettingsPage';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { BlueprintBuilder } from './components/BlueprintBuilder';
import { GenerateTestPage } from './components/GenerateTestPage';
import { QuestionBrowser } from './components/QuestionBrowser';
import { TestLibrary } from './components/TestLibrary';
import { TestRunner } from './components/TestRunner';
import {
  AI_PROVIDER_META,
  fetchServerAIHealth,
  shufflePreservingPassages,
  topUpTestQuestions,
  type ServerAIHealth,
} from './lib/aiClients';
import {
  createBlankBlueprint,
  createInitialAttempt,
  loadAISettings,
  loadAttempts,
  loadBlueprints,
  loadTests,
  saveAISettings,
  saveAttempts,
  saveBlueprints,
  saveTests,
} from './lib/storage';
import type {
  AIProviderSettings,
  ExamBlueprint,
  GeneratedTest,
  TestAttempt,
} from './types/exam';

interface NotFoundCardProps {
  title: string;
  description: string;
  actionTo: string;
  actionLabel: string;
  extraAction?: ReactNode;
}

function NotFoundCard({
  title,
  description,
  actionTo,
  actionLabel,
  extraAction,
}: NotFoundCardProps) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h1 className="text-lg font-bold text-slate-900">{title}</h1>
      <p className="mt-1.5 text-sm text-slate-500">{description}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <Link
          to={actionTo}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {actionLabel}
        </Link>
        {extraAction}
      </div>
    </div>
  );
}

interface StudioShellProps {
  headerProviderLabel: string;
  engineReady: boolean;
  children: ReactNode;
}

function StudioShell({
  headerProviderLabel,
  engineReady,
  children,
}: StudioShellProps) {
  const { pathname } = useLocation();
  const isLibraryActive =
    pathname === '/' || pathname.startsWith('/analytics');
  const isCustomTestActive =
    pathname.startsWith('/custom-test') || pathname.startsWith('/generate');
  const isSettingsActive = pathname === '/settings';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-slate-900">
                  MockForge
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 uppercase">
                  Free AI CBT Studio
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Design any exam pattern · Generate unlimited mocks · Analyze every mistake
              </p>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <nav className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <Link
                to="/"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  isLibraryActive
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Test Library
              </Link>
              <Link
                to="/custom-test"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  isCustomTestActive
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Custom Test
              </Link>
            </nav>

            <Link
              to="/settings"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                isSettingsActive
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings className="h-3.5 w-3.5 text-slate-500" />
              <span>{headerProviderLabel}</span>
              <span
                className={`h-2 w-2 rounded-full ${
                  engineReady ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
                title={
                  engineReady
                    ? 'AI generation engine ready'
                    : 'Click to configure a free AI key (or add one in .env)'
                }
              />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>

      <footer className="mt-10 border-t border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Compass className="h-3.5 w-3.5 text-blue-600" />
          All blueprints, mock papers, attempts, and optional API keys stay locally in your browser.
        </span>
      </footer>
    </div>
  );
}

interface TestRunnerRouteProps {
  tests: GeneratedTest[];
  attempts: TestAttempt[];
  headerProviderLabel: string;
  engineReady: boolean;
  onStartTest: (test: GeneratedTest, forceFresh?: boolean) => void;
  onSaveAttempt: (attempt: TestAttempt) => void;
  onCompleteAttempt: (attempt: TestAttempt) => void;
}

function TestRunnerRoute({
  tests,
  attempts,
  headerProviderLabel,
  engineReady,
  onStartTest,
  onSaveAttempt,
  onCompleteAttempt,
}: TestRunnerRouteProps) {
  const { testId, attemptId } = useParams<{
    testId: string;
    attemptId?: string;
  }>();
  const navigate = useNavigate();

  const activeTest = tests.find((t) => t.id === testId);
  const activeAttempt = attemptId
    ? attempts.find((a) => a.id === attemptId && a.testId === testId)
    : undefined;

  useEffect(() => {
    if (activeTest && !attemptId) {
      onStartTest(activeTest, false);
    }
  }, [activeTest, attemptId, onStartTest]);

  if (!activeTest) {
    return (
      <StudioShell
        headerProviderLabel={headerProviderLabel}
        engineReady={engineReady}
      >
        <NotFoundCard
          title="Mock test not found"
          description="This mock paper may have been deleted or the URL is no longer valid."
          actionTo="/"
          actionLabel="Back to Test Library"
        />
      </StudioShell>
    );
  }

  if (!attemptId) {
    return null;
  }

  if (!activeAttempt) {
    return (
      <StudioShell
        headerProviderLabel={headerProviderLabel}
        engineReady={engineReady}
      >
        <NotFoundCard
          title="Test attempt not found"
          description="This attempt is no longer saved in your browser. You can start a fresh mock for this paper."
          actionTo="/"
          actionLabel="Back to Test Library"
          extraAction={
            <button
              type="button"
              onClick={() => onStartTest(activeTest, true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Start Fresh Mock
            </button>
          }
        />
      </StudioShell>
    );
  }

  if (activeAttempt.status === 'completed') {
    return (
      <Navigate
        to={`/analytics/${activeTest.id}/${activeAttempt.id}`}
        replace
      />
    );
  }

  return (
    <TestRunner
      key={activeAttempt.id}
      test={activeTest}
      initialAttempt={activeAttempt}
      onSaveAttempt={onSaveAttempt}
      onCompleteAttempt={onCompleteAttempt}
      onExit={() => navigate('/')}
    />
  );
}

interface CustomTestRouteProps {
  blueprints: ExamBlueprint[];
  selectedBlueprintId: string;
  onSelectBlueprint: (id: string) => void;
  onSaveBlueprint: (bp: ExamBlueprint) => void;
  onCreateBlueprint: (bp: ExamBlueprint) => void;
  onDeleteBlueprint: (id: string) => void;
}

function CustomTestRoute({
  blueprints,
  selectedBlueprintId,
  onSelectBlueprint,
  onSaveBlueprint,
  onCreateBlueprint,
  onDeleteBlueprint,
}: CustomTestRouteProps) {
  const { blueprintId } = useParams<{ blueprintId?: string }>();
  const createdRef = useRef(false);

  // Always open a BRAND-NEW blank slate when "Custom Test" is clicked with no
  // specific blueprint in the URL. Created once per mount (StrictMode-safe).
  useEffect(() => {
    if (!blueprintId && !createdRef.current) {
      createdRef.current = true;
      onCreateBlueprint(createBlankBlueprint());
    }
  }, [blueprintId, onCreateBlueprint]);

  if (!blueprintId) return null;

  if (blueprintId && !blueprints.some((b) => b.id === blueprintId)) {
    return (
      <NotFoundCard
        title="Exam blueprint not found"
        description="This custom exam pattern was deleted or does not exist."
        actionTo="/custom-test"
        actionLabel="Open Custom Test Builder"
      />
    );
  }

  const activeId = blueprintId ?? selectedBlueprintId;

  return (
    <BlueprintBuilder
      blueprints={blueprints}
      selectedBlueprintId={activeId}
      onSelectBlueprint={onSelectBlueprint}
      onSaveBlueprint={onSaveBlueprint}
      onCreateBlueprint={onCreateBlueprint}
      onDeleteBlueprint={onDeleteBlueprint}
    />
  );
}

interface GenerateTestRouteProps {
  blueprints: ExamBlueprint[];
  aiSettings: AIProviderSettings;
  serverHealth: ServerAIHealth | null;
  onRefreshHealth: (health: ServerAIHealth) => void;
  onTestReady: (test: GeneratedTest, startImmediately: boolean) => void;
}

function GenerateTestRoute({
  blueprints,
  aiSettings,
  serverHealth,
  onRefreshHealth,
  onTestReady,
}: GenerateTestRouteProps) {
  const { blueprintId } = useParams<{ blueprintId: string }>();
  const navigate = useNavigate();
  const blueprint = blueprints.find((b) => b.id === blueprintId);

  if (!blueprint) {
    return (
      <NotFoundCard
        title="Exam blueprint not found"
        description="Choose or create an exam pattern before generating a mock test."
        actionTo="/custom-test"
        actionLabel="Go to Custom Test Builder"
      />
    );
  }

  return (
    <GenerateTestPage
      key={blueprint.id}
      blueprint={blueprint}
      aiSettings={aiSettings}
      serverHealth={serverHealth}
      onRefreshHealth={onRefreshHealth}
      onTestReady={onTestReady}
      onCancel={() => navigate(`/custom-test/${blueprint.id}`)}
    />
  );
}

interface AnalyticsRouteProps {
  tests: GeneratedTest[];
  attempts: TestAttempt[];
  aiSettings: AIProviderSettings;
  serverHealth: ServerAIHealth | null;
  onSaveAttempt: (attempt: TestAttempt) => void;
  onRetakeTest: (test: GeneratedTest) => void;
  onCreateRemediationDrill: (bp: ExamBlueprint) => void;
}

function AnalyticsRoute({
  tests,
  attempts,
  aiSettings,
  serverHealth,
  onSaveAttempt,
  onRetakeTest,
  onCreateRemediationDrill,
}: AnalyticsRouteProps) {
  const { testId, attemptId } = useParams<{
    testId: string;
    attemptId: string;
  }>();

  const test = tests.find((t) => t.id === testId);
  const attempt = attempts.find(
    (a) => a.id === attemptId && a.testId === testId,
  );

  if (!test || !attempt) {
    return (
      <NotFoundCard
        title="Test analytics not found"
        description="This completed attempt or mock paper could not be found."
        actionTo="/"
        actionLabel="Back to Test Library"
      />
    );
  }

  return (
    <AnalyticsDashboard
      test={test}
      attempt={attempt}
      aiSettings={aiSettings}
      serverHealth={serverHealth}
      onSaveAttempt={onSaveAttempt}
      onRetakeTest={onRetakeTest}
      onCreateRemediationDrill={onCreateRemediationDrill}
    />
  );
}

/**
 * Root application router connecting Test Library, Custom Test Builder, AI Generator, CBT Runner, Analytics, and Settings pages.
 */
export function App() {
  const navigate = useNavigate();
  const location = useLocation();

  const [blueprints, setBlueprints] = useState<ExamBlueprint[]>(loadBlueprints);
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string>(
    () => loadBlueprints()[0]?.id ?? '',
  );
  const [tests, setTests] = useState<GeneratedTest[]>(loadTests);
  const [attempts, setAttempts] = useState<TestAttempt[]>(loadAttempts);
  const [aiSettings, setAISettings] = useState<AIProviderSettings>(loadAISettings);
  const [serverHealth, setServerHealth] = useState<ServerAIHealth | null>(null);

  useEffect(() => {
    void fetchServerAIHealth().then(setServerHealth);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const handleSaveBlueprints = useCallback((next: ExamBlueprint[]) => {
    setBlueprints(next);
    saveBlueprints(next);
  }, []);

  const handleUpdateBlueprint = (bp: ExamBlueprint) => {
    const exists = blueprints.some((b) => b.id === bp.id);
    const next = exists
      ? blueprints.map((b) => (b.id === bp.id ? bp : b))
      : [bp, ...blueprints];
    handleSaveBlueprints(next);
  };

  const handleCreateBlueprint = (bp: ExamBlueprint) => {
    handleSaveBlueprints([bp, ...blueprints]);
    setSelectedBlueprintId(bp.id);
    navigate(`/custom-test/${bp.id}`);
  };

  const handleDeleteBlueprint = (id: string) => {
    if (blueprints.length <= 1) return;
    const next = blueprints.filter((b) => b.id !== id);
    handleSaveBlueprints(next);
    if (selectedBlueprintId === id && next[0]) {
      setSelectedBlueprintId(next[0].id);
    }
    if (location.pathname === `/custom-test/${id}` && next[0]) {
      navigate(`/custom-test/${next[0].id}`, { replace: true });
    }
  };

  const persistTests = useCallback((next: GeneratedTest[]) => {
    setTests(next);
    saveTests(next);
  }, []);

  const persistAttempts = useCallback((next: TestAttempt[]) => {
    setAttempts(next);
    saveAttempts(next);
  }, []);

  const handleStartTest = useCallback(
    async (test: GeneratedTest, forceFresh = true) => {
      if (!forceFresh) {
        const existing = attempts.find(
          (a) => a.testId === test.id && a.status === 'in_progress',
        );
        if (existing) {
          navigate(`/test/${test.id}/${existing.id}`, { replace: true });
          return;
        }
      }

      let finalTest = test;
      const blueprint = blueprints.find((b) => b.id === test.blueprintId);
      if (blueprint && test.source !== 'demo') {
        const result = await topUpTestQuestions(test, blueprint, aiSettings, {
          serverHealth,
        });
        finalTest = result.test;
        if (result.warnings.length > 0) {
          console.warn('Top-up warnings:', result.warnings);
        }
      }

      // Shuffle questions within each section at test start while keeping
      // passage/caselet groups (sharing passageId) together. Derive the
      // testQuestionIds order from the shuffled questions so both stay aligned.
      finalTest = {
        ...finalTest,
        sections: finalTest.sections.map((sec) => {
          const shuffledQuestions = shufflePreservingPassages(sec.questions);
          const selectedSet = sec.testQuestionIds
            ? new Set(sec.testQuestionIds)
            : null;
          return {
            ...sec,
            questions: shuffledQuestions,
            testQuestionIds: selectedSet
              ? shuffledQuestions
                  .filter((q) => selectedSet.has(q.id))
                  .map((q) => q.id)
              : undefined,
          };
        }),
      };
      persistTests(
        tests.map((t) => (t.id === finalTest.id ? finalTest : t)),
      );

      const freshAttempt = createInitialAttempt(finalTest);
      const cleaned = attempts.filter(
        (a) => !(a.testId === finalTest.id && a.status === 'in_progress'),
      );
      persistAttempts([freshAttempt, ...cleaned]);
      navigate(`/test/${finalTest.id}/${freshAttempt.id}`, {
        replace: !forceFresh,
      });
    },
    [attempts, blueprints, aiSettings, serverHealth, tests, navigate, persistAttempts, persistTests],
  );

  const handleTestReady = (test: GeneratedTest, startImmediately: boolean) => {
    const nextTests = [test, ...tests];
    persistTests(nextTests);

    if (startImmediately) {
      const freshAttempt = createInitialAttempt(test);
      persistAttempts([freshAttempt, ...attempts]);
      navigate(`/test/${test.id}/${freshAttempt.id}`, { replace: true });
    } else {
      navigate('/');
    }
  };

  const handleSaveAttemptProgress = useCallback((updated: TestAttempt) => {
    setAttempts((prev) => {
      const next = prev.map((a) => (a.id === updated.id ? updated : a));
      saveAttempts(next);
      return next;
    });
  }, []);

  const handleCompleteAttempt = useCallback(
    (completed: TestAttempt) => {
      setAttempts((prev) => {
        const next = prev.map((a) => (a.id === completed.id ? completed : a));
        saveAttempts(next);
        return next;
      });
      navigate(`/analytics/${completed.testId}/${completed.id}`, {
        replace: true,
      });
    },
    [navigate],
  );

  const handleCreateRemediationDrill = (drillBp: ExamBlueprint) => {
    handleSaveBlueprints([drillBp, ...blueprints]);
    setSelectedBlueprintId(drillBp.id);
    navigate(`/generate/${drillBp.id}`);
  };

  const handleSettingsBack = () => {
    if (location.key !== 'default') {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const activeMeta = AI_PROVIDER_META[aiSettings.activeProvider];
  const clientKeyConfigured =
    !activeMeta.needsKey ||
    Boolean(aiSettings.providers[aiSettings.activeProvider].apiKey.trim());
  const engineReady = Boolean(serverHealth?.ready) || clientKeyConfigured;
  const headerProviderLabel = serverHealth?.ready
    ? `AI Ready · ${serverHealth.providerLabel}`
    : clientKeyConfigured
      ? `AI Ready · ${activeMeta.label}`
      : 'Setup Free AI';

  return (
    <Routes>
      <Route
        path="/test/:testId"
        element={
          <TestRunnerRoute
            tests={tests}
            attempts={attempts}
            headerProviderLabel={headerProviderLabel}
            engineReady={engineReady}
            onStartTest={handleStartTest}
            onSaveAttempt={handleSaveAttemptProgress}
            onCompleteAttempt={handleCompleteAttempt}
          />
        }
      />
      <Route
        path="/test/:testId/:attemptId"
        element={
          <TestRunnerRoute
            tests={tests}
            attempts={attempts}
            headerProviderLabel={headerProviderLabel}
            engineReady={engineReady}
            onStartTest={handleStartTest}
            onSaveAttempt={handleSaveAttemptProgress}
            onCompleteAttempt={handleCompleteAttempt}
          />
        }
      />
      <Route
        path="*"
        element={
          <StudioShell
            headerProviderLabel={headerProviderLabel}
            engineReady={engineReady}
          >
            <Routes>
              <Route
                path="/"
                element={
                  <>
                    {/* Quick Workflow Guide Strip */}
                    <div className="mb-6 grid grid-cols-1 gap-3 rounded-2xl border border-blue-100 bg-gradient-to-r from-blue-50/90 to-indigo-50/70 p-4 sm:grid-cols-3">
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                          1
                        </span>
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">
                            Pick or Design Pattern
                          </div>
                          <p className="text-slate-600">
                            Set sections, timer mode, marking scheme, and syllabus.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                          2
                        </span>
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">
                            One-Click AI Generation
                          </div>
                          <p className="text-slate-600">
                            AI creates original exam-level questions and detailed solutions automatically.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                          3
                        </span>
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">
                            Simulate &amp; Drill Weak Areas
                          </div>
                          <p className="text-slate-600">
                            Take the CBT mock, inspect time-sinks, and re-drill missed topics.
                          </p>
                        </div>
                      </div>
                    </div>

                    <TestLibrary
                      tests={tests}
                      attempts={attempts}
                      onStartTest={handleStartTest}
                      onDeleteTest={(id) => {
                        persistTests(tests.filter((t) => t.id !== id));
                        persistAttempts(attempts.filter((a) => a.testId !== id));
                      }}
                      onDeleteAttempt={(id) =>
                        persistAttempts(attempts.filter((a) => a.id !== id))
                      }
                    />
                  </>
                }
              />
              <Route path="/library" element={<Navigate to="/" replace />} />
              <Route
                path="/custom-test"
                element={
                  <CustomTestRoute
                    blueprints={blueprints}
                    selectedBlueprintId={selectedBlueprintId}
                    onSelectBlueprint={setSelectedBlueprintId}
                    onSaveBlueprint={handleUpdateBlueprint}
                    onCreateBlueprint={handleCreateBlueprint}
                    onDeleteBlueprint={handleDeleteBlueprint}
                  />
                }
              />
              <Route
                path="/custom-test/:blueprintId"
                element={
                  <CustomTestRoute
                    blueprints={blueprints}
                    selectedBlueprintId={selectedBlueprintId}
                    onSelectBlueprint={setSelectedBlueprintId}
                    onSaveBlueprint={handleUpdateBlueprint}
                    onCreateBlueprint={handleCreateBlueprint}
                    onDeleteBlueprint={handleDeleteBlueprint}
                  />
                }
              />
              <Route
                path="/builder"
                element={<Navigate to="/custom-test" replace />}
              />
              <Route
                path="/generate/:blueprintId"
                element={
                  <GenerateTestRoute
                    blueprints={blueprints}
                    aiSettings={aiSettings}
                    serverHealth={serverHealth}
                    onRefreshHealth={setServerHealth}
                    onTestReady={handleTestReady}
                  />
                }
              />
              <Route
                path="/questions/:testId"
                element={<QuestionBrowser tests={tests} />}
              />
              <Route
                path="/analytics/:testId/:attemptId"
                element={
                  <AnalyticsRoute
                    tests={tests}
                    attempts={attempts}
                    aiSettings={aiSettings}
                    serverHealth={serverHealth}
                    onSaveAttempt={handleSaveAttemptProgress}
                    onRetakeTest={(t) => handleStartTest(t, true)}
                    onCreateRemediationDrill={handleCreateRemediationDrill}
                  />
                }
              />
              <Route
                path="/settings"
                element={
                  <AISettingsPage
                    settings={aiSettings}
                    onSave={(next) => {
                      setAISettings(next);
                      saveAISettings(next);
                      void fetchServerAIHealth().then(setServerHealth);
                    }}
                    onBack={handleSettingsBack}
                  />
                }
              />
              <Route
                path="*"
                element={
                  <NotFoundCard
                    title="Page not found"
                    description="The page you requested does not exist in MockForge."
                    actionTo="/"
                    actionLabel="Go to Test Library"
                  />
                }
              />
            </Routes>
          </StudioShell>
        }
      />
    </Routes>
  );
}

export default App;
