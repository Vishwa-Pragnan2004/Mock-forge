import { outcomeOf, recordMeasurement, type Outcome } from './performance';
import type { AIProviderId, AIProviderSettings, ExamBlueprint, GeneratedTest, TestSectionData } from '../../types/exam';
import { getSectionTotalQuestions } from '../promptAndParser';
import { buildProviderCandidates, scheduledCall, type ServerAIHealth, type ServerAIError, type ProviderCandidate } from './providerManager';
import { batchLimit, fail, initialStats, isPermanent, priority, remember, type GenerationMode, type ProviderStats } from './scheduler';
import { createQueue, promptFor, validateBatch, type Task } from './generationQueue';
import { verifyQuestionKeys } from './verification';

export interface RunSnapshot {
  rows: ProviderStats[];
  sections: { name: string; count: number; target: number }[];
  stage: 'Generating' | 'Verifying' | 'Waiting' | 'Incomplete' | 'Complete';
  started: number;
}
interface Options {
  serverHealth?: ServerAIHealth | null;
  signal?: AbortSignal;
  mode?: GenerationMode;
  allowedProviders?: AIProviderId[];
  resume?: GeneratedTest;
  retry?: boolean;
  onSnapshot?: (run: RunSnapshot) => void;
  onCheckpoint?: (test: GeneratedTest) => void;
  onPrompt?: (id: AIProviderId, model: string, prompt: string) => void;
  onEnoughQuestions?: () => void;
}
interface Lease {
  task: Task;
  count: number;
  start: number;
  controller: AbortController;
  hedged: boolean;
  running: number;
  settled: boolean;
}

export async function generateTestWithAI(blueprint: ExamBlueprint, settings: AIProviderSettings,
  title: string, options: Options = {}) {
  const mode = options.mode ?? 'smart';
  const allowed = options.allowedProviders ?? options.resume?.allowedProviders;
  const candidates = buildProviderCandidates(settings, options.serverHealth)
    .filter(c => !allowed?.length || allowed.includes(c.id));
  if (!candidates.length || (mode === 'manual' && !allowed?.length))
    throw new Error('Choose at least one configured provider in AI Settings.');
  const started = Date.now();
  const signal = options.signal ?? new AbortController().signal;
  const sections: TestSectionData[] = blueprint.sections.filter(s => getSectionTotalQuestions(s) > 0).map(s => {
    const saved = options.resume?.sections.find(part => part.blueprintSectionId === s.id);
    return saved ? structuredClone(saved) : {
      id: 'sec-' + crypto.randomUUID(), blueprintSectionId: s.id, name: s.name,
      timeLimitMinutes: s.timeLimitMinutes, syllabus: s.syllabus, questions: [],
    };
  });
  const targets = sections.map(s => getSectionTotalQuestions(blueprint.sections.find(b => b.id === s.blueprintSectionId)!));
  const queue = createQueue(blueprint, sections);
  const warnings: string[] = [];
  const workers = candidates.map(c => ({ c, row: initialStats(c, mode, !!options.retry), streak: 0, promptOnlyJson: false }));
  const rows = workers.map(w => w.row);
  for (const s of sections) for (const q of s.questions) {
    const row = rows.find(r => r.provider === q.sourceProvider);
    if (row) row.produced++;
  }
  let stage: RunSnapshot['stage'] = 'Generating';
  const snapshot = () => options.onSnapshot?.({
    started, stage, rows: rows.map(r => ({ ...r })),
    sections: sections.map((s, i) => ({ name: s.name, count: s.questions.length, target: targets[i] })),
  });
  const id = options.resume?.id ?? 'test-' + crypto.randomUUID();
  const paper = (): GeneratedTest => {
    const ready = sections.filter(s => s.questions.length).map(s => ({
      ...s, questions: [...s.questions], testQuestionIds: s.questions.map(q => q.id),
    }));
    const provider = [...rows].sort((a,b) => b.produced - a.produced)[0];
    return {
      id, blueprintId: blueprint.id, title: title.trim() || blueprint.name + ' - Mock',
      allowedProviders: allowed?.length ? [...allowed] : undefined,
      sections: ready, timingMode: blueprint.timingMode,
      totalTimeMinutes: blueprint.timingMode === 'sectional' ?
        ready.reduce((n, s) => n + s.timeLimitMinutes, 0) : blueprint.totalTimeMinutes,
      enableCalculator: blueprint.enableCalculator, strictMode: blueprint.strictMode,
      hideTopicTagsDuringTest: blueprint.hideTopicTagsDuringTest,
      createdAt: options.resume?.createdAt ?? new Date(started).toISOString(),
      source: `api_${provider.provider}`, modelUsed: provider.model,
    };
  };
  const active = new Map<ProviderCandidate, Promise<void>>();
  const leases = new Set<Lease>();
  let lastError: ServerAIError | undefined;
  let proxyUntil = 0;
  const concurrency = mode === 'economy' ? 1 : mode === 'fast' ? 3 : 2;
  const hedgeDelay = mode === 'fast' ? 8000 : 20000;

  function failure(worker: typeof workers[number], err: unknown, requested?: number) {
    const { row, c } = worker;
    lastError = err instanceof Error ? err : new Error('Request failed');
    if (lastError.code !== 'PROXY_LIMIT' && lastError.code !== 'RATE_LIMITED' && lastError.status !== 429)
      worker.streak++;
    if (lastError.code === 'INVALID_OUTPUT') {
      worker.promptOnlyJson = true;
      row.invalid++;
    }
    fail(row, lastError, worker.streak, requested);
    if (lastError.code === 'PROXY_LIMIT') {
      proxyUntil = Date.now() + (lastError.retryAfterMs ?? 60000);
      for (const w of workers) {
        if (!active.has(w.c) && w.row.state !== 'Unavailable') {
          w.row.until = Math.max(w.row.until, proxyUntil);
          w.row.state = 'Cooldown';
          w.row.note = 'Shared server request limit reached.';
          remember(w.c, 'Cooldown', w.row.until, w.row.note);
        }
      }
    }
    // Repeated unusable results retire a worker for this run only.
    if (row.until || isPermanent(lastError))
      remember(c, row.state, row.until || Date.now() + 300000, row.note);
    return lastError;
  }

  async function execute(worker: typeof workers[number], lease: Lease) {
    const { row, c } = worker;
    const { task } = lease;
    const count = Math.min(lease.count, row.batch);
    const requestSignal = AbortSignal.any([signal, lease.controller.signal]);
    const start = Date.now();
    row.started = start;
    row.state = 'Generating';
    row.task = task.section.name + ' / ' + count + ' questions';
    row.note = undefined;
    row.calls++;
    lease.running++;
    snapshot();
    let accepted = 0;
    let sent: number | undefined;
    let outcome: Outcome = 'accepted';
    let model = c.model;
    const invalidBefore = row.invalid;
    const duplicatesBefore = row.duplicates;
    try {
      const compact = c.id === 'openrouter' || c.id === 'nvidia' || c.id === 'groq' ||
        worker.promptOnlyJson || worker.streak > 0 || task.attempts > 0;
      const prompt = promptFor(blueprint, task, count, compact);
      options.onPrompt?.(c.id, row.model, prompt);
      const reply = await scheduledCall(c, prompt, requestSignal, () => { sent = Date.now(); }, worker.promptOnlyJson);
      requestSignal.throwIfAborted();
      model = row.model = reply.model;
      let batch;
      try {
        batch = validateBatch(task, count, reply.text);
      } catch (err) {
        row.invalid++;
        throw err;
      }
      row.invalid += batch.invalid;
      row.duplicates += batch.duplicates;
      accepted = batch.valid.length;
      if (!accepted) throw new Error('No new valid questions returned. Trying a smaller batch.');
      lease.settled = true;
      lease.controller.abort();
      for (const q of batch.valid) {
        task.output.questions.push({ ...q, sourceProvider: c.id, sourceModel: reply.model });
      }
      row.produced += accepted;
      const slow = Date.now() - start > 25000;
      const next = accepted < count || slow ? Math.ceil(row.batch / 2) : row.batch + 1;
      row.batch = Math.min(batchLimit(c.id, mode), next);
      worker.streak = 0;
      row.state = 'Verified';
      remember(c, 'Verified');
      options.onCheckpoint?.(paper());
    } catch (error) {
      if (!requestSignal.aborted) {
        const failed = failure(worker, error, count);
        outcome = outcomeOf(failed, row.invalid - invalidBefore, row.duplicates - duplicatesBefore);
      }
      else row.state = row.produced ? 'Verified' : 'Configured';
    } finally {
      if (accepted || !requestSignal.aborted) {
        row.completed++;
        row.elapsed += Date.now() - start;
        if (sent !== undefined) void recordMeasurement({
          time: Date.now(), provider: c.id, model, elapsed: Math.max(1, Date.now() - sent),
          accepted, invalid: row.invalid - invalidBefore, duplicates: row.duplicates - duplicatesBefore, outcome,
        });
      }
      row.started = undefined;
      row.task = undefined;
      lease.running--;
      if (accepted || (!lease.settled && !lease.running)) {
        leases.delete(lease);
        const remaining = lease.count - accepted;
        if (remaining) {
          const attempts = accepted ? 0 : task.attempts + 1;
          if (attempts < Math.max(3, workers.length * 2)) queue.push({ ...task, remaining, attempts });
          else warnings.push(task.section.name + ' needs ' + remaining + ' more questions.');
        }
      }
      active.delete(c);
      if (!signal.aborted) snapshot();
    }
  }

  // One outstanding lease per provider. Slow work can be backed up once.
  // Only the winning result is committed and shortfalls retain their focus.
  snapshot();
  while (queue.length || active.size) {
    signal.throwIfAborted();
    const now = Date.now();
    for (const row of rows) {
      if ((row.state === 'Cooldown' || row.state === 'Retrying') && row.until <= now) {
        row.state = 'Configured';
        row.until = 0;
      }
    }
    const idle = workers.filter(w => !active.has(w.c) && w.row.state !== 'Unavailable' && w.row.until <= now)
      .sort((a,b) => priority(b.row) - priority(a.row));
    stage = 'Generating';
    if (proxyUntil <= now) for (const worker of idle) {
      if (active.size >= concurrency) break;
      const task = queue.shift();
      let lease: Lease | undefined;
      if (task) {
        const count = Math.min(task.remaining, worker.row.batch);
        if (task.remaining > count) queue.push({ ...task, remaining: task.remaining - count });
        lease = { task, count, start: now, controller: new AbortController(), running: 0, hedged: false, settled: false };
        leases.add(lease);
      } else if (mode !== 'economy') {
        lease = [...leases].find(l => !l.hedged && l.start + hedgeDelay <= now);
        if (lease) lease.hedged = true;
      }
      if (!lease) break;
      active.set(worker.c, execute(worker, lease));
    }
    const cooldowns = rows.filter(r => r.state === 'Cooldown' || r.state === 'Retrying').map(r => r.until);
    const deadlines = proxyUntil > now ? [proxyUntil] : cooldowns;
    if (mode !== 'economy' && active.size < concurrency && active.size < workers.length)
      for (const l of leases) if (!l.hedged && l.start + hedgeDelay > now) deadlines.push(l.start + hedgeDelay);
    const wait = Math.min(...deadlines) - now;
    if (!active.size) {
      if (wait > 65000) break;
      stage = 'Waiting';
      snapshot();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wake!: () => void;
    const tick = new Promise<void>(resolve => {
      wake = resolve;
      if (Number.isFinite(wait)) timer = setTimeout(resolve, Math.max(1, wait));
    });
    signal.addEventListener('abort', wake, { once: true });
    await Promise.race([...active.values(), tick]);
    signal.removeEventListener('abort', wake);
    clearTimeout(timer);
  }
  signal.throwIfAborted();
  const complete = sections.every((s,i) => s.questions.length >= targets[i]);
  if (complete) options.onEnoughQuestions?.();
  if ((settings.verifyAnswers || mode === 'quality') && proxyUntil <= Date.now()) {
    stage = 'Verifying';
    for (const section of sections) {
      section.questions = await verifyQuestionKeys(section.questions,
        () => proxyUntil > Date.now() ? [] : workers.filter(w => w.row.state === 'Verified' || w.row.state === 'Configured').map(w => w.c),
        async (c, prompt) => {
          signal.throwIfAborted();
          if (proxyUntil > Date.now()) throw new Error('Shared server limit reached.');
          const worker = workers.find(w => w.c === c)!;
          const row = worker.row;
          row.state = 'Verifying';
          row.started = Date.now();
          row.calls++;
          row.task = section.name;
          snapshot();
          try {
            options.onPrompt?.(c.id, row.model, prompt);
            const reply = await scheduledCall(c, prompt, signal, undefined, worker.promptOnlyJson);
            row.state = 'Verified';
            return reply.text;
          } catch (err) {
            if (!signal.aborted) failure(worker, err);
            throw err;
          } finally {
            row.elapsed += Date.now() - row.started;
            row.started = undefined;
            row.task = undefined;
            row.completed++;
          }
        }, signal);
      options.onCheckpoint?.(paper());
    }
  }
  signal.throwIfAborted();
  stage = complete ? 'Complete' : 'Incomplete';
  snapshot();
  const test = paper();
  if (!test.sections.length) throw lastError ?? new Error('No providers available. Check AI Settings or retry after cooldown.');
  if (!complete) warnings.push('Generation paused with missing questions. Resume or use the available paper.');
  return { test, warnings, complete };
}

export async function topUpTestQuestions(test: GeneratedTest, blueprint: ExamBlueprint,
  settings: AIProviderSettings, options: Options = {}) {
  if (test.partial) return { test, warnings: [] };
  const sections = blueprint.sections.filter(b => test.sections.some(s => s.blueprintSectionId === b.id));
  if (!sections.some(b => test.sections.find(s => s.blueprintSectionId === b.id)!.questions.length < getSectionTotalQuestions(b)))
    return { test, warnings: [] };
  try {
    const result = await generateTestWithAI({ ...blueprint, sections }, settings, test.title,
      { ...options, resume: test, mode: 'economy', allowedProviders: test.allowedProviders });
    const updated = test.sections.map(s => {
      const filled = result.test.sections.find(part => part.id === s.id);
      if (!filled || filled.questions.length <= s.questions.length) return s;
      const added = filled.questions.slice(s.questions.length);
      return { ...s, questions: filled.questions,
        testQuestionIds: [...(s.testQuestionIds ?? s.questions.map(q => q.id)), ...added.map(q => q.id)] };
    });
    return { test: { ...test, sections: updated }, warnings: result.warnings };
  } catch (err) {
    options.signal?.throwIfAborted();
    return { test, warnings: [err instanceof Error ? err.message : 'Could not fill missing questions.'] };
  }
}
