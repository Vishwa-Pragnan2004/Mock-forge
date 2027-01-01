import type {
  AIProviderId,
  AIProviderSettings,
  BlueprintSection,
  ExamBlueprint,
  GeneratedTest,
  TestAnalytics,
  TestQuestion,
  TestSectionData,
  TestSource,
} from '../types/exam';
import {
  buildPerformanceAnalysisPrompt,
  buildSectionPrompt,
  buildSimplePrompt,
  buildSyllabusSplitPrompt,
  extractBalancedJson,
  getBlueprintTotalQuestions,
  getSectionTotalQuestions,
  parseAIQuestionsResponse,
  parseSyllabusSplit,
  planSectionBatches,
  repairLlmJson,
  splitSyllabusFallback,
  stripMarkdownFences,
} from './promptAndParser';

export interface ProviderMetadata {
  id: AIProviderId;
  label: string;
  badge: string;
  freeNote: string;
  needsKey: boolean;
  keyUrl?: string;
  suggestedModels: string[];
}

export const AI_PROVIDER_META: Record<AIProviderId, ProviderMetadata> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    badge: 'Free AI Studio Tier',
    freeNote:
      'Free API key from Google AI Studio (generous daily quota, native JSON mode).',
    needsKey: true,
    keyUrl: 'https://aistudio.google.com/apikey',
    suggestedModels: [
      'gemini-3.5-flash',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ],
  },
  groq: {
    id: 'groq',
    label: 'Groq Cloud',
    badge: 'Ultra-Fast Free Tier',
    freeNote: 'Very fast free-tier inference for GPT-OSS & Qwen models.',
    needsKey: true,
    keyUrl: 'https://console.groq.com/keys',
    suggestedModels: [
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-20b',
    ],
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (:free)',
    badge: 'Free Community Models',
    freeNote:
      'Use models suffixed with :free at zero cost with an OpenRouter key (sk-or-...).',
    needsKey: true,
    keyUrl: 'https://openrouter.ai/keys',
    suggestedModels: [
      'meta-llama/llama-3.2-3b-instruct:free',
      'qwen/qwen3-8b:free',
    ],
  },
  nvidia: {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    badge: 'Free Dev Tier',
    freeNote:
      'OpenAI-compatible NVIDIA API (integrate.api.nvidia.com). Key starts with nvapi-.',
    needsKey: true,
    keyUrl: 'https://build.nvidia.com/',
    suggestedModels: [
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/nemotron-3-ultra-550b-a55b',
    ],
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (Local AI)',
    badge: '100% Free & Offline',
    freeNote:
      'Runs locally on your PC at http://localhost:11434 — zero internet or API key.',
    needsKey: false,
    suggestedModels: ['qwen2.5:7b', 'llama3.1:8b', 'gemma3:12b'],
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    badge: 'Any Endpoint',
    freeNote:
      'Connect LM Studio, Together, Mistral, or any OpenAI-compatible URL.',
    needsKey: false,
    suggestedModels: [],
  },
  cloudflare: {
    id: 'cloudflare',
    label: 'Cloudflare Workers AI',
    badge: 'Serverless AI',
    freeNote:
      'Run models on Cloudflare edge network. Get an API token at cloudflare.com and your Account ID from the dashboard.',
    needsKey: true,
    keyUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    suggestedModels: [
      '@cf/meta/llama-3.1-8b-instruct',
      '@cf/meta/llama-3.2-3b-instruct',
      '@hf/nousresearch/hermes-2-pro-mistral-7b',
    ],
  },
};

export interface ServerAIHealth {
  ready: boolean;
  source: 'env' | 'none';
  provider: AIProviderId;
  providerLabel: string;
  model: string;
  configuredProviders: string[];
}

export async function fetchServerAIHealth(): Promise<ServerAIHealth> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/health', { signal: controller.signal });
    if (!res.ok) throw new Error('Health check failed');
    return (await res.json()) as ServerAIHealth;
  } catch {
    return {
      ready: false,
      source: 'none',
      provider: 'gemini',
      providerLabel: 'Google Gemini',
      model: 'gemini-3.5-flash',
      configuredProviders: [],
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildClientOverride(
  settings: AIProviderSettings,
  serverHealth?: ServerAIHealth | null,
) {
  const activeCfg = settings.providers[settings.activeProvider];
  const meta = AI_PROVIDER_META[settings.activeProvider];
  const clientConfigured =
    (!meta.needsKey && Boolean(activeCfg.baseUrl.trim()) && Boolean(activeCfg.model.trim())) ||
    Boolean(activeCfg.apiKey.trim());

  // When server .env is configured, prefer server .env unless the user
  // specifically entered an API key in Settings. Keyless providers (ollama,
  // custom) don't need a key, so don't short-circuit them away.
  if (serverHealth?.ready && meta.needsKey && !activeCfg.apiKey.trim()) {
    return null;
  }
  if (!clientConfigured) return null;

  return {
    provider: settings.activeProvider,
    apiKey: activeCfg.apiKey.trim(),
    model: activeCfg.model.trim(),
    baseUrl: activeCfg.baseUrl.trim(),
  };
}

/**
 * Builds an ordered list of provider overrides to attempt, so generation can
 * fail over to a working provider when the active one errors OR returns fewer
 * questions than requested.
 *
 * Order:
 *  1. The active provider (client key if present, else server .env default).
 *  2. Every other server-.env-configured provider (via useEnvKey).
 *  3. Any other client-configured provider in Settings.
 */
function buildProviderCandidates(
  settings: AIProviderSettings,
  serverHealth?: ServerAIHealth | null,
): ProviderCandidate[] {
  const candidates: ProviderCandidate[] = [];
  const seen = new Set<string>();

  const push = (c: ProviderOverride | null, id: AIProviderId, model: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    candidates.push({ id, override: c, model });
  };

  // 1. Active provider
  const primary = buildClientOverride(settings, serverHealth);
  const primaryId = primary?.provider ?? settings.activeProvider;
  if (primary) {
    push(
      primary,
      primaryId,
      primary?.model ?? settings.providers[primaryId]?.model ?? '',
    );
  } else if (
    serverHealth?.ready &&
    serverHealth.configuredProviders?.includes(primaryId)
  ) {
    // Server .env is configured for the active provider; request it explicitly
    // via useEnvKey so the server uses that provider (not configured[0]).
    const model =
      settings.providers[primaryId]?.model?.trim() ||
      AI_PROVIDER_META[primaryId]?.suggestedModels[0] ||
      '';
    if (model) {
      push(
        {
          provider: primaryId,
          apiKey: '',
          model,
          baseUrl: '',
          useEnvKey: true,
        },
        primaryId,
        model,
      );
    }
  } else if (!serverHealth?.ready) {
    // Server health unknown/not ready; let the server decide the provider.
    push(null, primaryId, settings.providers[primaryId]?.model ?? '');
  }
  // If server is ready but primaryId isn't configured, skip — step 2 covers
  // the configured providers so we don't schedule the same server provider twice.

  // 2. Other env-configured providers on the server
  const envProviders = serverHealth?.configuredProviders ?? [];
  for (const pid of envProviders) {
    if (seen.has(pid)) continue;
    const id = pid as AIProviderId;
    const meta = AI_PROVIDER_META[id];
    const model =
      settings.providers[id]?.model?.trim() ||
      meta?.suggestedModels[0] ||
      '';
    if (!model) continue;
    push(
      {
        provider: id,
        apiKey: '',
        model,
        baseUrl: '',
        useEnvKey: true,
      },
      id,
      model,
    );
  }

  // 3. Other client-configured providers in Settings.
  //    For key-based providers, a pasted API key means it's ready.
  //    For keyless providers (ollama/custom) we must NOT assume the default
  //    localhost URL is live — only include them when the user explicitly
  //    selected them as the active provider (server-configured ollama is
  //    already handled via env in step 2).
  for (const pid of Object.keys(settings.providers) as AIProviderId[]) {
    if (seen.has(pid)) continue;
    const cfg = settings.providers[pid];
    const meta = AI_PROVIDER_META[pid];
    let clientConfigured: boolean;
    if (meta.needsKey) {
      clientConfigured = Boolean(cfg.apiKey.trim());
    } else {
      clientConfigured = pid === settings.activeProvider;
    }
    if (!clientConfigured) continue;
    push(
      {
        provider: pid,
        apiKey: cfg.apiKey.trim(),
        model: cfg.model.trim(),
        baseUrl: cfg.baseUrl.trim(),
      },
      pid,
      cfg.model.trim(),
    );
  }

  return candidates;
}

interface FailoverGenOptions {
  settings: AIProviderSettings;
  serverHealth?: ServerAIHealth | null;
  signal?: AbortSignal;
  onActivity?: (activity: GenerationActivity) => void;
  onPrompt?: (provider: AIProviderId, model: string, prompt: string) => void;
  /** Per-run activity store so concurrent generation runs don't clobber each other. */
  activityStore: Map<AIProviderId, ProviderActivityEntry>;
}

/**
 * Calls the AI for one batch using primary + hedged fallback.
 *
 * Strategy:
 *  1. Start with the PRIMARY (fastest healthy) provider immediately.
 *  2. After a short hedge delay (8s), if the primary hasn't returned, start
 *     backup providers in parallel so slow providers don't stall the run.
 *  3. Cap concurrent in-flight calls at MAX_CONCURRENT_CALLS (3) so we don't
 *     blast all providers simultaneously.
 *  4. Client-side circuit breaker skips providers the server flagged as
 *     rate-limited / out of credits / auth-failed.
 *  5. Merge results round-robin across providers that responded.
 */
async function generateWithFailover<T>(
  prompt: string,
  candidates: ProviderCandidate[],
  opts: FailoverGenOptions,
  minCount: number,
  parse: (text: string) => { items: T[]; warnings: string[] },
  difficultyMix?: { easy: number; medium: number; hard: number },
): Promise<{
  items: Array<{ item: T; provider: AIProviderId; model: string }>;
  /** Items beyond minCount (late answers from hedged/parallel providers) that
   *  were not needed for the target count but are preserved as additional
   *  questions in the question bank. */
  overflow: Array<{ item: T; provider: AIProviderId; model: string }>;
  warnings: string[];
}> {
  if (candidates.length === 0) {
    throw new Error('No AI providers are configured.');
  }

  // Filter out circuit-broken providers (rate-limited / out of credits / auth-failed)
  const healthyCandidates = candidates.filter(
    (c) =>
      !isClientCircuitBroken(c.id, c.model, c.override?.apiKey ?? '', c.override?.baseUrl ?? ''),
  );
  if (healthyCandidates.length === 0) {
    for (const c of candidates) {
      if (
        isClientCircuitBroken(
          c.id,
          c.model,
          c.override?.apiKey ?? '',
          c.override?.baseUrl ?? '',
        )
      ) {
        recordActivity(opts.onActivity, c.id, c.model, {
          status: 'failed',
          produced: 0,
          note: 'Provider on cooldown (rate-limited or out of credits).',
        }, opts.activityStore);
      }
    }
    throw new Error('All AI providers are on cooldown. Try again shortly.');
  }

  // Pre-seed activity rows for healthy providers only
  for (const candidate of healthyCandidates) {
    ensureActivity(opts.onActivity, candidate.id, candidate.model, opts.activityStore);
  }

  const warnings: string[] = [];

  // Helper: run a single provider call with concurrency limiting + circuit break
  const runOne = async (candidate: ProviderCandidate): Promise<
    | {
        items: Array<{ item: T; provider: AIProviderId; model: string }>;
        warnings: string[];
      }
    | { error: ServerAIError; provider: AIProviderId; model: string }
    | null
  > => {
    if (opts.signal?.aborted) throw new Error('Generation cancelled.');
    try {
      await acquireCallSlot();
      // Re-check after waking from the queue: an abort that landed while
      // queued must not count as a provider failure.
      if (opts.signal?.aborted) throw new Error('Generation cancelled.');
      try {
        opts.onPrompt?.(candidate.id, candidate.model, prompt);
        // Cap the requested count for limited-batch providers (NVIDIA/OpenRouter)
        // so heavy lifters (Gemini/Groq) aren't capped by them.
        let cappedPrompt = prompt;
        if (difficultyMix) {
          const maxForCandidate = getMaxBatchSize(candidate.id, difficultyMix);
          if (maxForCandidate < minCount) {
            cappedPrompt = prompt.replace(
              /- Total Questions to Output: \d+/,
              `- Total Questions to Output: ${maxForCandidate}`,
            );
          }
        }
        const reply = await callServerAIRaw(
          cappedPrompt, candidate.override, true, opts.signal,
        );
        const parsed = parse(reply.text);
        recordActivity(opts.onActivity, candidate.id, candidate.model, {
          status: 'success', produced: 0,
        }, opts.activityStore);
        return {
          items: parsed.items.map((item) => ({
            item, provider: reply.provider, model: reply.model,
          })),
          warnings: parsed.warnings,
        };
      } finally {
        releaseCallSlot();
      }
    } catch (err) {
      // A client abort is user cancellation, not a provider failure — never
      // trip the circuit breaker for it.
      if (opts.signal?.aborted) throw err;
      // Trust the error code/classification sent by the server (set in
      // callServerAIRaw from data.code / data.retryable / data.retryAfterMs).
      // Only fall back to client-side string matching if the server didn't
      // provide a structured code.
      const serverErr = err as { code?: string; retryable?: boolean; retryAfterMs?: number } | undefined;
      let classified = serverErr?.code && serverErr.code !== 'UNKNOWN'
        ? { code: serverErr.code, retryable: serverErr.retryable ?? false, retryAfterMs: serverErr.retryAfterMs }
        : classifyClientError(err);
      tripClientCircuit(
        candidate.id,
        candidate.model,
        classified.code,
        classified.retryAfterMs,
        candidate.override?.apiKey ?? '',
        candidate.override?.baseUrl ?? '',
      );
      const msg = err instanceof Error ? err.message : 'AI request failed';
      recordActivity(opts.onActivity, candidate.id, candidate.model, {
        status: 'failed', produced: 0, note: msg,
      }, opts.activityStore);
      if (err instanceof ServerAIErrorImpl) {
        return { error: err, provider: candidate.id, model: candidate.model };
      }
      return null;
    }
  };

  type RunOneResult =
    | {
        items: Array<{ item: T; provider: AIProviderId; model: string }>;
        warnings: string[];
      }
    | { error: ServerAIError; provider: AIProviderId; model: string }
    | null;

  const HEDGE_DELAY_MS = 20000;

  // Primary provider: start immediately.
  const primary = healthyCandidates[0];
  const primaryPromise = runOne(primary).catch(() => null as RunOneResult);

  // Hedge timer: if primary is slow (>20s), start backups in parallel so slow
  // providers (e.g. NVIDIA/OpenRouter) do not block faster providers.
  let backupPromise: Promise<RunOneResult[]> | null = null;

  const hedgeTimer = setTimeout(() => {
    backupPromise = Promise.all(
      healthyCandidates.slice(1).map((c) => runOne(c).catch(() => null)),
    );
  }, HEDGE_DELAY_MS);

  const primaryResult = await primaryPromise;
  clearTimeout(hedgeTimer);

  // Save requests/tokens: only call backup providers if the hedge already
  // fired OR the primary failed/came back short of minCount. If primary
  // succeeded with enough questions before the hedge timer, skip backups.
  const primarySatisfied =
    primaryResult && 'items' in primaryResult && primaryResult.items.length >= minCount;
  const backupSettled: RunOneResult[] = backupPromise
    ? await backupPromise
    : primarySatisfied
      ? []
      : await Promise.all(
          healthyCandidates.slice(1).map((c) => runOne(c).catch(() => null)),
        );

  // Merge results: primary first, then backups round-robin.
  const allResults: Array<{
    items: Array<{ item: T; provider: AIProviderId; model: string }>;
    warnings: string[];
  }> = [];
  const emptyProviders: Array<{ provider: AIProviderId; model: string }> = [];
  const erroredProviders: Array<{ provider: AIProviderId; model: string; message: string }> = [];
  const silentFailures: Array<{ provider: AIProviderId; model: string }> = [];

  const registerResult = (
    r: RunOneResult | null,
    provider: AIProviderId,
    model: string,
  ) => {
    if (r && 'items' in r) {
      if (r.items.length === 0) {
        emptyProviders.push({ provider, model });
      } else {
        allResults.push(r);
        warnings.push(...r.warnings);
      }
    } else if (r && !('items' in r)) {
      erroredProviders.push({
        provider,
        model,
        message: r.error.message,
      });
    } else {
      // null return: non-ServerAIErrorImpl failure (network, fetch, parse, etc.)
      silentFailures.push({ provider, model });
    }
  };

  const primaryProvider = primary.id;
  const primaryModel =
    primary?.model ?? opts.settings.providers[primary.id]?.model ?? '';
  registerResult(primaryResult, primaryProvider, primaryModel);

  for (let i = 0; i < backupSettled.length; i++) {
    const r = backupSettled[i];
    const backupCandidate = healthyCandidates[1 + i];
    const bProvider = backupCandidate?.id ?? 'gemini';
    const bModel = backupCandidate?.model ?? '';
    registerResult(r, bProvider, bModel);
  }

  if (allResults.length === 0) {
    // Collect the last server error from any failed provider result so the UI
    // can show the exact API response when every provider fails.
    let lastServerError: ServerAIError | null = null;
    if (primaryResult && !('items' in primaryResult)) {
      lastServerError = primaryResult.error;
    }
    for (const r of backupSettled) {
      if (r && !('items' in r)) {
        lastServerError = r.error;
      }
    }

    // Build a diagnostic message listing every provider's outcome.
    const diagParts: string[] = [];
    if (emptyProviders.length > 0) {
      diagParts.push(
        `returned 0 questions: ${emptyProviders
          .map((e) => `${e.provider} (${e.model})`)
          .join(', ')}`,
      );
    }
    if (erroredProviders.length > 0) {
      diagParts.push(
        `errored: ${erroredProviders
          .map((e) => `${e.provider} (${e.model}): ${e.message}`)
          .join('; ')}`,
      );
    }
    if (silentFailures.length > 0) {
      diagParts.push(
        `no response: ${silentFailures
          .map((e) => `${e.provider} (${e.model})`)
          .join(', ')}`,
      );
    }
    const diag = diagParts.length > 0 ? ` (${diagParts.join('; ')})` : '';

    if (lastServerError) {
      const err = new ServerAIErrorImpl(
        `All AI providers failed or returned no questions${diag}.`,
      );
      err.code = lastServerError.code;
      err.retryable = lastServerError.retryable;
      err.retryAfterMs = lastServerError.retryAfterMs;
      err.status = lastServerError.status;
      throw err;
    }
    throw new Error(
      `All AI providers failed or returned no questions${diag}.`,
    );
  }

  // Merge round-robin across providers
  const seen = new Set<string>();
  const merged: Array<{ item: T; provider: AIProviderId; model: string }> = [];
  const queues = allResults.map((r) => [...r.items]);
  let progressed = true;
  while (merged.length < minCount && progressed) {
    progressed = false;
    for (const q of queues) {
      if (merged.length >= minCount) break;
      while (q.length > 0) {
        const entry = q.shift()!;
        const stem = stemOf(entry.item);
        if (seen.has(stem)) continue;
        seen.add(stem);
        merged.push(entry);
        progressed = true;
        break;
      }
    }
  }

  // Collect overflow: remaining items from all provider queues that were not
  // needed to reach minCount. These are late answers from hedged/parallel
  // providers — preserve them in the question bank as additional questions.
  const overflow: Array<{ item: T; provider: AIProviderId; model: string }> = [];
  for (const q of queues) {
    while (q.length > 0) {
      const entry = q.shift()!;
      const stem = stemOf(entry.item);
      if (seen.has(stem)) continue;
      seen.add(stem);
      overflow.push(entry);
    }
  }

  return { items: merged, overflow, warnings };
}

/** Extracts a stable de-duplication key from a parsed item (prompt stem). */
function stemOf(item: unknown): string {
  const prompt = (item as { prompt?: unknown })?.prompt;
  return String(prompt ?? JSON.stringify(item)).slice(0, 90);
}

/**
 * Plans how to divide a section's syllabus across providers. Asks the primary
 * provider to split it into `parts` distinct sub-areas; falls back to a
 * deterministic split if the planner call fails or returns too few parts.
 */
async function planSyllabusParts(
  blueprint: ExamBlueprint,
  section: BlueprintSection,
  parts: number,
  candidates: ProviderCandidate[],
  opts: FailoverGenOptions,
): Promise<string[]> {
  const fallback = splitSyllabusFallback(section.syllabus, parts);
  if (parts <= 1) return fallback;

  // Syllabus splitting priority: Gemini → Groq → Cloudflare → OpenRouter →
  // NVIDIA → Ollama → Custom. Cloudflare appears once; the caller's retry loop
  // handles transient failures without a stale circuit-breaker re-blocking it.
  const SYLLABUS_SPLIT_PRIORITY: AIProviderId[] = [
    'gemini',
    'groq',
    'cloudflare',
    'openrouter',
    'nvidia',
    'ollama',
    'custom',
  ];
  const healthy = candidates.filter(
    (c) =>
      !isClientCircuitBroken(
        c.id,
        c.model,
        c.override?.apiKey ?? '',
        c.override?.baseUrl ?? '',
      ),
  );
  const orderedHealthy: ProviderCandidate[] = [];
  for (const id of SYLLABUS_SPLIT_PRIORITY) {
    const match = healthy.find((c) => c.id === id);
    if (match) orderedHealthy.push(match);
  }
  for (const c of orderedHealthy) {
    try {
      // Re-check circuit breaker before each attempt so a provider tripped
      // on an earlier pass (e.g. first Cloudflare attempt) is not retried.
      if (
        isClientCircuitBroken(
          c.id,
          c.model,
          c.override?.apiKey ?? '',
          c.override?.baseUrl ?? '',
        )
      )
        continue;
      const prompt = buildSyllabusSplitPrompt(
        blueprint.name,
        section.name,
        section.syllabus,
        parts,
        blueprint.examGoal,
      );
      opts.onPrompt?.(c.id, c.model, prompt);
      const reply = await callServerAIRaw(
        prompt,
        c.override,
        true,
        opts.signal,
      );
      const parsed = parseSyllabusSplit(reply.text, parts);
      if (parsed.length === parts) return parsed;
      // Partial planner output: keep parsed parts, fill the rest from fallback.
      return Array.from({ length: parts }, (_, i) => parsed[i] ?? fallback[i]);
    } catch (err) {
      // User cancellation is not a provider failure — don't trip the circuit.
      if (opts.signal?.aborted) throw err;
      // Trust the structured error code/classification sent by the server.
      const serverErr = err as { code?: string; retryable?: boolean; retryAfterMs?: number } | undefined;
      let classified = serverErr?.code && serverErr.code !== 'UNKNOWN'
        ? { code: serverErr.code, retryable: serverErr.retryable ?? false, retryAfterMs: serverErr.retryAfterMs }
        : classifyClientError(err);
      tripClientCircuit(
        c.id,
        c.model,
        classified.code,
        classified.retryAfterMs,
        c.override?.apiKey ?? '',
        c.override?.baseUrl ?? '',
      );
    }
  }
  return fallback;
}

/** Deterministic shuffle (Fisher–Yates) so assembly is random but stable. */
export function shuffle<T>(list: T[]): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shuffles questions while keeping passage/caselet groups (sharing the same
 * non-empty `passageId`) contiguous and in their original internal order.
 */
export function shufflePreservingPassages<
  T extends { passageId?: string | null },
>(list: T[]): T[] {
  const groups: T[][] = [];
  const byPassage = new Map<string, T[]>();

  for (const item of list) {
    const pid = item.passageId?.trim();
    if (pid) {
      let group = byPassage.get(pid);
      if (!group) {
        group = [];
        byPassage.set(pid, group);
        groups.push(group);
      }
      group.push(item);
    } else {
      groups.push([item]);
    }
  }

  return shuffle(groups).flat();
}

/** Providers that cannot handle large per-call batches (reasoning models burn
 * their token budget on thinking and return empty content). These must be
 * limited to small batches: max 2 easy questions, max 1 medium/hard question. */
const LIMITED_BATCH_PROVIDERS: AIProviderId[] = ['nvidia', 'openrouter'];

/** Returns the max questions per API call for a given provider + difficulty mix. */
function getMaxBatchSize(
  providerId: AIProviderId,
  difficultyMix: { easy: number; medium: number; hard: number },
): number {
  if (!LIMITED_BATCH_PROVIDERS.includes(providerId)) {
    return 15;
  }
  const dominant =
    difficultyMix.easy >= difficultyMix.medium &&
    difficultyMix.easy >= difficultyMix.hard
      ? 'easy'
      : difficultyMix.medium >= difficultyMix.hard
        ? 'medium'
        : 'hard';
  return dominant === 'easy' ? 2 : 1;
}

/** Returns the effective max batch size across all candidates, so heavy lifters
 * (Gemini/Groq) are not capped by NVIDIA/OpenRouter's small batch limits.
 * batch limits. Each candidate's actual request count is capped individually
 * inside generateWithFailover's runOne. */
function getEffectiveBatchSize(
  candidates: ProviderCandidate[],
  difficultyMix: { easy: number; medium: number; hard: number },
): number {
  return Math.max(
    ...candidates.map((c) => getMaxBatchSize(c.id, difficultyMix)),
  );
}

/**
 * Scales a question mix proportionally to a target count, distributing any
 * rounding remainder to the types with the largest fractional shares. Never
 * forces a minimum of 1 per type (so small targets don't over-request), and
 * the returned counts sum exactly to `targetCount`.
 */
/**
 * Distributes any rounding remainder to types with largest fractional shares.
 * Never forces a minimum of 1 per type so small targets don't over-request.
 */
function scaleQuestionMix<T extends { count: number }>(
  mix: T[],
  targetCount: number,
): T[] {
  if (targetCount <= 0 || mix.length === 0) return [];
  const total = mix.reduce((s, m) => s + m.count, 0) || 1;
  const scaled = mix.map((m, i) => {
    const raw = (m.count / total) * targetCount;
    return { index: i, ...m, count: Math.floor(raw), frac: raw - Math.floor(raw) };
  });
  let sum = scaled.reduce((s, m) => s + m.count, 0);
  const remainder = targetCount - sum;
  if (remainder > 0) {
    const order = [...scaled].sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < remainder; i++) {
      scaled[order[i].index].count += 1;
    }
  }
  return scaled
    .map(({ index: _index, frac: _frac, ...rest }) => rest)
    .filter((m) => m.count > 0) as T[];
}

/**
 * Generates questions for ONE provider over its assigned syllabus part, in
 * batches sized per provider (small for NVIDIA/OpenRouter, 15 for others),
 * tagging each question with its source. Best-effort: returns whatever it
 * could gather even if some batches fail.
 */
async function generateForProvider(
  blueprint: ExamBlueprint,
  section: BlueprintSection,
  targetSectionId: string,
  candidate: ProviderCandidate,
  part: string,
  count: number,
  opts: FailoverGenOptions,
): Promise<TestQuestion[]> {
  const collected: TestQuestion[] = [];
  // Scale the section's real type mix up to the requested (overage) count.
  const baseMix = section.questionMix.filter((m) => m.count > 0);
  const scaledMix = scaleQuestionMix(baseMix, count);
  const scaledSection: BlueprintSection = { ...section, questionMix: scaledMix };
  const batches = planSectionBatches(
    scaledSection,
    getMaxBatchSize(candidate.id, section.difficultyMix),
  );

  for (const batch of batches) {
    if (opts.signal?.aborted) throw new Error('Generation cancelled.');
    if (
      isClientCircuitBroken(
        candidate.id,
        candidate.model,
        candidate.override?.apiKey ?? '',
        candidate.override?.baseUrl ?? '',
      )
    ) {
      recordActivity(opts.onActivity, candidate.id, candidate.model, {
        status: 'failed',
        produced: 0,
        note: 'Provider on cooldown (rate-limited or out of credits).',
      }, opts.activityStore, part, count);
      break;
    }
    const avoidStems = collected
      .slice(-20)
      .map((q) => `[${q.topic}] ${q.prompt.slice(0, 90)}`);
    const isSlacker = LIMITED_BATCH_PROVIDERS.includes(candidate.id);
    const prompt = isSlacker
      ? buildSimplePrompt(
          blueprint.name,
          scaledSection.name,
          batch.mix,
          scaledSection.difficultyMix,
          {
            countOverride: batch.totalCount,
            syllabusOverride: part,
            focusNote: part,
          },
        )
      : buildSectionPrompt(blueprint, scaledSection, {
          batchIndex: batch.batchIndex,
          totalBatches: batch.totalBatches,
          countOverride: batch.totalCount,
          mixOverride: batch.mix,
          avoidStems,
          syllabusOverride: part,
          focusNote: part,
        });
    await acquireCallSlot();
    try {
      opts.onPrompt?.(candidate.id, candidate.model, prompt);
      const reply = await callServerAIRaw(
        prompt,
        candidate.override,
        true,
        opts.signal,
      );
      const parsed = parseAIQuestionsResponse(reply.text, scaledSection, targetSectionId);
      const tagged = parsed.questions.map((q) => ({
        ...q,
        sourceProvider: reply.provider,
        sourceModel: reply.model,
      }));
      creditQuestions(opts.onActivity, reply.provider, reply.model, tagged.length, opts.activityStore);
      collected.push(...tagged);
      recordActivity(opts.onActivity, reply.provider, reply.model, {
        status: 'success',
        produced: 0,
      }, opts.activityStore, part, count);
    } catch (err) {
      if (opts.signal?.aborted) {
        throw new Error('Generation cancelled.');
      }
      // Only real server/provider errors trip the circuit breaker. A bad-JSON
      // parse failure is recorded as a single failed call (no double-count,
      // no circuit trip) so remaining batches for the provider aren't killed.
      if (err instanceof ServerAIErrorImpl) {
        const serverErr = err as { code?: string; retryable?: boolean; retryAfterMs?: number };
        let classified = serverErr?.code && serverErr.code !== 'UNKNOWN'
          ? { code: serverErr.code, retryable: serverErr.retryable ?? false, retryAfterMs: serverErr.retryAfterMs }
          : classifyClientError(err);
        tripClientCircuit(
          candidate.id,
          candidate.model,
          classified.code,
          classified.retryAfterMs,
          candidate.override?.apiKey ?? '',
          candidate.override?.baseUrl ?? '',
        );
      }
      recordActivity(opts.onActivity, candidate.id, candidate.model, {
        status: 'failed',
        produced: 0,
        note: err instanceof Error ? err.message : 'AI request failed',
      }, opts.activityStore, part, count);
    } finally {
      releaseCallSlot();
    }
  }

  // Shortfall recovery: keep generating until this provider reaches its count
  // target or no forward progress is made. The AI often returns fewer questions
  // than requested per batch, so we top up to hit the allocation.
  let providerTopUpRounds = 0;
  while (collected.length < count && providerTopUpRounds < 2) {
    providerTopUpRounds += 1;
    const missing = count - collected.length;
    const existingStems = new Set(collected.map((q) => q.prompt.slice(0, 90)));
    const avoidStems = collected
      .slice(-20)
      .map((q) => `[${q.topic}] ${q.prompt.slice(0, 90)}`);

    // Scale the mix for just the missing count (no min-1 floor so small
    // top-ups don't over-request or exceed provider batch caps).
    const topUpMix = scaleQuestionMix(baseMix, missing);
    const topUpTotal = topUpMix.reduce((s, m) => s + m.count, 0);

    const isSlacker = LIMITED_BATCH_PROVIDERS.includes(candidate.id);
    const topUpPrompt = isSlacker
      ? buildSimplePrompt(
          blueprint.name,
          scaledSection.name,
          topUpMix,
          scaledSection.difficultyMix,
          {
            countOverride: topUpTotal,
            syllabusOverride: part,
            focusNote: part,
          },
        )
      : buildSectionPrompt(blueprint, { ...scaledSection, questionMix: topUpMix }, {
          batchIndex: 0,
          totalBatches: 1,
          countOverride: topUpTotal,
          mixOverride: topUpMix,
          avoidStems,
          syllabusOverride: part,
          focusNote: part,
        });

    if (
      isClientCircuitBroken(
        candidate.id,
        candidate.model,
        candidate.override?.apiKey ?? '',
        candidate.override?.baseUrl ?? '',
      )
    ) {
      recordActivity(opts.onActivity, candidate.id, candidate.model, {
        status: 'failed',
        produced: 0,
        note: 'Provider on cooldown (rate-limited or out of credits).',
      }, opts.activityStore, part, count);
      break;
    }
    const before = collected.length;
    await acquireCallSlot();
    try {
      opts.onPrompt?.(candidate.id, candidate.model, topUpPrompt);
      const reply = await callServerAIRaw(topUpPrompt, candidate.override, true, opts.signal);
      recordActivity(opts.onActivity, reply.provider, reply.model, {
        status: 'success',
        produced: 0,
      }, opts.activityStore, part, count);
      const parsed = parseAIQuestionsResponse(reply.text, { ...scaledSection, questionMix: topUpMix }, targetSectionId);
      const fresh = parsed.questions
        .filter((q) => !existingStems.has(q.prompt.slice(0, 90)))
        .map((q) => ({ ...q, sourceProvider: reply.provider, sourceModel: reply.model }));
      creditQuestions(opts.onActivity, reply.provider, reply.model, fresh.length, opts.activityStore);
      collected.push(...fresh);
    } catch (err) {
      if (opts.signal?.aborted) {
        throw new Error('Generation cancelled.');
      }
      // Only real server/provider errors trip the circuit breaker. A bad-JSON
      // parse failure is recorded as a single failed call without circuit-brokering.
      if (err instanceof ServerAIErrorImpl) {
        const serverErr = err as { code?: string; retryable?: boolean; retryAfterMs?: number };
        let classified = serverErr?.code && serverErr.code !== 'UNKNOWN'
          ? { code: serverErr.code, retryable: serverErr.retryable ?? false, retryAfterMs: serverErr.retryAfterMs }
          : classifyClientError(err);
        tripClientCircuit(
          candidate.id,
          candidate.model,
          classified.code,
          classified.retryAfterMs,
          candidate.override?.apiKey ?? '',
          candidate.override?.baseUrl ?? '',
        );
      }
      recordActivity(opts.onActivity, candidate.id, candidate.model, {
        status: 'failed',
        produced: 0,
        note: err instanceof Error ? err.message : 'AI request failed',
      }, opts.activityStore);
    } finally {
      releaseCallSlot();
    }

    if (collected.length === before) break; // No forward progress
  }

  return collected;
}

/**
 * Syllabus-split generation: divides the syllabus across providers (AI-planned
 * with deterministic fallback), has each provider generate its part with +20%
 * overage IN PARALLEL, then pools, dedups, shuffles and slices to the exact
 * target. Returns the final tagged questions for the section.
 */
async function generateSectionWithSplit(
  blueprint: ExamBlueprint,
  section: BlueprintSection,
  targetSectionId: string,
  totalCount: number,
  candidates: ProviderCandidate[],
  opts: FailoverGenOptions,
): Promise<TestQuestion[]> {
  // Filter out circuit-broken providers so we don't waste time on dead ones.
  const healthyCandidates = candidates.filter(
    (c) =>
      !isClientCircuitBroken(c.id, c.model, c.override?.apiKey ?? '', c.override?.baseUrl ?? ''),
  );
  if (healthyCandidates.length === 0) {
    for (const c of candidates) {
      if (
        isClientCircuitBroken(
          c.id,
          c.model,
          c.override?.apiKey ?? '',
          c.override?.baseUrl ?? '',
        )
      ) {
        recordActivity(opts.onActivity, c.id, c.model, {
          status: 'failed',
          produced: 0,
          note: 'Provider on cooldown (rate-limited or out of credits).',
        }, opts.activityStore);
      }
    }
    return [];
  }

  const parts = healthyCandidates.length;
  const plan = await planSyllabusParts(
    blueprint,
    section,
    parts,
    healthyCandidates,
    opts,
  );

  // +20% overage on total questions needed.
  const overageTotal = Math.ceil(totalCount * 1.2);

  // Weighted distribution: heavy lifters (Gemini/Groq/etc., batch limit 15)
  // get 2x the share of slackers (NVIDIA/OpenRouter, batch limit 1-2).
  // Remainder is distributed to heavy lifters first so they stay saturated.
  const heavyProviders = healthyCandidates.filter(
    (c) => !LIMITED_BATCH_PROVIDERS.includes(c.id),
  );
  const slackerProviders = healthyCandidates.filter((c) =>
    LIMITED_BATCH_PROVIDERS.includes(c.id),
  );

  const HEAVY_WEIGHT = 2;
  const SLACKER_WEIGHT = 1;
  const totalWeight =
    heavyProviders.length * HEAVY_WEIGHT +
    slackerProviders.length * SLACKER_WEIGHT;
  const sharePerWeight = Math.floor(overageTotal / totalWeight);
  let remainder = overageTotal - sharePerWeight * totalWeight;

  const providerCounts = new Map<AIProviderId, number>();

  for (const c of heavyProviders) {
    const share =
      sharePerWeight * HEAVY_WEIGHT + (remainder-- > 0 ? 1 : 0);
    providerCounts.set(c.id, Math.max(1, share));
  }
  for (const c of slackerProviders) {
    const share =
      sharePerWeight * SLACKER_WEIGHT + (remainder-- > 0 ? 1 : 0);
    providerCounts.set(c.id, Math.max(1, share));
  }

  for (let i = 0; i < healthyCandidates.length; i++) {
    const c = healthyCandidates[i];
    ensureActivity(
      opts.onActivity,
      c.id,
      c.model,
      opts.activityStore,
      plan[i] ?? section.syllabus,
      providerCounts.get(c.id) ?? 1,
    );
  }

  const perProviderResults = await Promise.all(
    healthyCandidates.map((c, i) => {
      const isSlacker = LIMITED_BATCH_PROVIDERS.includes(c.id);
      // Slackers get a simpler, shorter syllabus sub-area (first few
      // segments only) so small models aren't overwhelmed by large context.
      const slackerSyllabus = isSlacker
        ? (plan[i] ?? section.syllabus)
            .split(/;|\. (?=[A-Z])|\n/)
            .filter(Boolean)
            .slice(0, 2)
            .join('; ')
        : plan[i] ?? section.syllabus;
      return generateForProvider(
        blueprint,
        section,
        targetSectionId,
        c,
        slackerSyllabus,
        providerCounts.get(c.id) ?? 1,
        opts,
      );
    }),
  );

  // Pool -> dedup by stem. Keep the full overage; the caller marks the exact
  // target subset via testQuestionIds and the Question Browser shows all.
  const seen = new Set<string>();
  const pooled: TestQuestion[] = [];
  for (const list of perProviderResults) {
    for (const q of list) {
      const stem = q.prompt.slice(0, 90);
      if (seen.has(stem)) continue;
      seen.add(stem);
      pooled.push(q);
    }
  }

  return shuffle(pooled);
}

/**
 * Ensures a "pending" row exists for a provider without counting a call.
 * Used to pre-seed the log so concurrent calls are visible immediately.
 */
function ensureActivity(
  emit: ((activity: GenerationActivity) => void) | undefined,
  provider: AIProviderId,
  model: string,
  activityStore: Map<AIProviderId, ProviderActivityEntry>,
  syllabus?: string,
  questionTarget?: number,
): void {
  if (!emit) return;
  if (!activityStore.has(provider)) {
    activityStore.set(provider, {
      provider,
      label: AI_PROVIDER_META[provider]?.label ?? provider,
      model,
      status: 'pending',
      questionsProduced: 0,
      calls: 0,
      failures: 0,
      syllabus,
      questionTarget,
    });
    emit(Array.from(activityStore.values()));
  }
}

/**
 * Records a provider attempt into the activity log and emits the updated copy.
 * `produced` adds to the running question count for that provider.
 */
function recordActivity(
  emit: ((activity: GenerationActivity) => void) | undefined,
  provider: AIProviderId,
  model: string,
  update: {
    status: ProviderActivityStatus;
    produced: number;
    note?: string;
  },
  activityStore: Map<AIProviderId, ProviderActivityEntry>,
  syllabus?: string,
  questionTarget?: number,
): void {
  if (!emit) return;
  const existing = activityStore.get(provider);
  const entry: ProviderActivityEntry = existing ?? {
    provider,
    label: AI_PROVIDER_META[provider]?.label ?? provider,
    model,
    status: 'pending',
    questionsProduced: 0,
    calls: 0,
    failures: 0,
    syllabus,
    questionTarget,
  };
  entry.model = model || entry.model;
  entry.calls += 1;
  entry.questionsProduced += update.produced;
  if (update.status === 'failed') {
    entry.failures += 1;
    entry.status = 'failed';
    entry.note = update.note;
  } else if (update.status === 'success') {
    entry.status = 'success';
    entry.note = undefined;
  }
  if (syllabus) entry.syllabus = syllabus;
  if (questionTarget) entry.questionTarget = questionTarget;
  activityStore.set(provider, entry);
  emit(Array.from(activityStore.values()));
}

/**
 * Client-side circuit breaker: (provider, model, keyHash, baseUrlHash) ->
 * { cooldownUntilMs }. Keyed by apiKey (and baseUrl for custom endpoints) so a
 * freshly pasted key clears stale cooldowns without a page reload.
 */
const clientCircuitBreaker = new Map<string, { cooldownUntilMs: number }>();

function shortHash(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36).slice(0, 6);
}

function circuitClientKey(
  provider: string,
  model: string,
  apiKey: string,
  baseUrl: string,
): string {
  return `${provider}:${model}:${shortHash(apiKey || '')}:${shortHash(baseUrl || '')}`;
}

function isClientCircuitBroken(
  provider: string,
  model: string,
  apiKey: string,
  baseUrl: string,
): boolean {
  const key = circuitClientKey(provider, model, apiKey, baseUrl);
  const entry = clientCircuitBreaker.get(key);
  if (!entry) return false;
  if (Date.now() > entry.cooldownUntilMs) {
    clientCircuitBreaker.delete(key);
    return false;
  }
  return true;
}

function tripClientCircuit(
  provider: string,
  model: string,
  code: string,
  retryAfterMs?: number,
  apiKey?: string,
  baseUrl?: string,
): void {
  const key = circuitClientKey(provider, model, apiKey ?? '', baseUrl ?? '');
  let cooldownMs = 30000;
  if (code === 'NO_CREDITS' || code === 'AUTH_ERROR') cooldownMs = 300000;
  else if (code === 'RATE_LIMITED') cooldownMs = retryAfterMs ?? 60000;
  else if (code === 'MODEL_RETIRED') cooldownMs = 86400000;
  else if (code === 'UNSUPPORTED_PARAM') cooldownMs = 300000;
  clientCircuitBreaker.set(key, { cooldownUntilMs: Date.now() + cooldownMs });
}

/**
 * Concurrency limiter: caps in-flight /api/ai-complete requests from the
 * browser so we don't blast all providers simultaneously (max 3 concurrent).
 */
const MAX_CONCURRENT_CALLS = 3;
let activeCalls = 0;
let callQueue: Array<{ resolve: () => void }> = [];

function acquireCallSlot(): Promise<void> {
  if (activeCalls < MAX_CONCURRENT_CALLS) {
    activeCalls += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    callQueue.push({ resolve });
  });
}

function releaseCallSlot(): void {
  activeCalls -= 1;
  const next = callQueue.shift();
  if (next) {
    activeCalls += 1;
    next.resolve();
  }
}

/**
 * Extract structured error metadata from a server error response, if present.
 */
function classifyClientError(err: unknown): {
  code: string;
  retryable: boolean;
  retryAfterMs?: number;
} {
  if (err instanceof Error) {
    // Trust the structured error code/classification sent by the server
    // (callServerAIRaw populates code / retryable / retryAfterMs / status from
    // the response body). Only fall back to string matching when the server
    // didn't provide a structured code.
    const serverErr = err as {
      code?: string;
      retryable?: boolean;
      retryAfterMs?: number;
      status?: number;
    };
    if (serverErr.code && serverErr.code !== 'UNKNOWN') {
      return {
        code: serverErr.code,
        retryable: serverErr.retryable ?? false,
        retryAfterMs: serverErr.retryAfterMs,
      };
    }
    const msg = err.message.toLowerCase();
    if (/insufficient credits|no credits/i.test(msg))
      return { code: 'NO_CREDITS', retryable: false };
    if (/unauthorized|forbidden|invalid.*key/i.test(msg))
      return { code: 'AUTH_ERROR', retryable: false };
    if (/rate.?limit|high demand|overloaded/i.test(msg))
      return { code: 'RATE_LIMITED', retryable: true };
    // Require "model" in the message so "account not found" / generic 404s
    // don't false-positive into a 24-hour MODEL_RETIRED cooldown.
    if (/model\b.*\b(not found|retired|deprecated)\b/i.test(msg))
      return { code: 'MODEL_RETIRED', retryable: false };
    if (/bad request|unsupported|invalid parameter/i.test(msg))
      return { code: 'UNSUPPORTED_PARAM', retryable: false };
    if (/timeout|timed out|deadline|ECONNREFUSED|ECONNRESET|ENOTFOUND/i.test(msg))
      return { code: 'TIMEOUT', retryable: true };
    if (/network|connection|fetch failed/i.test(msg))
      return { code: 'NETWORK', retryable: true };
  }
  return { code: 'UNKNOWN', retryable: false };
}

/**
 * Adds `count` ACCEPTED questions to a provider's tally. Called only after a
 * batch's questions are deduplicated and kept, so the activity log matches the
 * real paper instead of counting rejected/short responses.
 */
function creditQuestions(
  emit: ((activity: GenerationActivity) => void) | undefined,
  provider: AIProviderId,
  model: string,
  count: number,
  activityStore: Map<AIProviderId, ProviderActivityEntry>,
): void {
  if (!emit || count <= 0) return;
  const existing = activityStore.get(provider);
  const entry: ProviderActivityEntry = existing ?? {
    provider,
    label: AI_PROVIDER_META[provider]?.label ?? provider,
    model,
    status: 'success',
    questionsProduced: 0,
    calls: 1,
    failures: 0,
  };
  entry.questionsProduced += count;
  entry.status = 'success';
  entry.note = undefined;
  activityStore.set(provider, entry);
  emit(Array.from(activityStore.values()));
}

interface ProxyCompletionResponse {
  ok: boolean;
  text?: string;
  provider?: AIProviderId;
  model?: string;
  error?: string;
  code?: string;
  retryable?: boolean;
  retryAfterMs?: number;
}

/** Error returned by /api/ai-complete with structured server error details. */
export interface ServerAIError extends Error {
  code?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  status?: number;
}

export class ServerAIErrorImpl extends Error implements ServerAIError {
  code?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  status?: number;
  constructor(message: string) {
    super(message);
    this.name = 'ServerAIError';
  }
}

type ProviderOverride = {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  useEnvKey?: boolean;
};

interface ProviderCandidate {
  id: AIProviderId;
  override: ProviderOverride | null;
  model: string;
}

async function callServerAIRaw(
  prompt: string,
  providerOverride: ProviderOverride | null,
  expectJson = true,
  signal?: AbortSignal,
): Promise<{ text: string; provider: AIProviderId; model: string }> {
  const res = await fetch('/api/ai-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      prompt,
      expectJson,
      providerOverride,
    }),
  });

  const rawText = await res.text().catch(() => '');
  let data: ProxyCompletionResponse = { ok: false };
  try {
    data = JSON.parse(rawText) as ProxyCompletionResponse;
  } catch {
    data.error = rawText || `AI generation failed (${res.status})`;
  }
  if (!res.ok || !data.ok || !data.text) {
    const err = new ServerAIErrorImpl(
      data.error || `AI generation failed (${res.status})`,
    );
    err.code = data.code;
    err.retryable = data.retryable;
    err.retryAfterMs = data.retryAfterMs;
    err.status = res.status;
    throw err;
  }

  return {
    text: data.text,
    provider: data.provider ?? providerOverride?.provider ?? 'gemini',
    model: data.model ?? providerOverride?.model ?? '',
  };
}

export async function testAIConnection(
  settings: AIProviderSettings,
): Promise<string> {
  const activeCfg = settings.providers[settings.activeProvider];
  const res = await fetch('/api/test-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      providerOverride: {
        provider: settings.activeProvider,
        apiKey: activeCfg.apiKey.trim(),
        model: activeCfg.model.trim(),
        baseUrl: activeCfg.baseUrl.trim(),
        useEnvKey: !activeCfg.apiKey.trim(),
      },
    }),
  });
  const rawText = await res.text().catch(() => '');
  let data: ProxyCompletionResponse = { ok: false };
  try {
    data = JSON.parse(rawText) as ProxyCompletionResponse;
  } catch {
    data.error = rawText || `Connection failed (${res.status})`;
  }
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Connection failed (${res.status})`);
  }
  return `${data.provider ?? settings.activeProvider} (${data.model ?? activeCfg.model})`;
}

/**
 * Asks a provider to analyse a completed attempt's performance from the
 * computed analytics. Returns the AI's Markdown analysis plus which
 * provider/model produced it (so the caller can cache it on the attempt).
 */
export async function generatePerformanceAnalysis(
  analytics: TestAnalytics,
  settings: AIProviderSettings,
  serverHealth?: ServerAIHealth | null,
  signal?: AbortSignal,
): Promise<{ text: string; provider: AIProviderId; model: string }> {
  const prompt = buildPerformanceAnalysisPrompt(analytics);
  const candidates = buildProviderCandidates(settings, serverHealth);
  if (candidates.length === 0) {
    throw new Error(
      'No AI provider configured. Add a key in AI Settings or .env.',
    );
  }
  let lastErr: Error | null = null;
  for (const c of candidates) {
    try {
      return await callServerAIRaw(prompt, c.override, false, signal);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('Analysis failed');
      // Don't retry other candidates on client abort or auth errors
      if (
        signal?.aborted ||
        /401|403|unauthorized|forbidden/i.test(lastErr.message)
      ) {
        throw lastErr;
      }
    }
  }
  throw lastErr || new Error('Analysis failed');
}

async function verifyQuestionKeys(
  questions: TestQuestion[],
  settings: AIProviderSettings,
  serverHealth?: ServerAIHealth | null,
  signal?: AbortSignal,
  allowedProviders?: AIProviderId[],
): Promise<TestQuestion[]> {
  if (questions.length === 0) return questions;

  // Verify in chunks of 15 so prompt/response stay accurate
  const updated = [...questions];
  for (let start = 0; start < questions.length; start += 15) {
    const slice = questions.slice(start, start + 15);
    const itemsForCheck = slice.map((q, idx) => ({
      index: idx,
      type: q.type,
      prompt: q.prompt,
      options: q.options,
    }));

    const verifyPrompt = `Independently solve each question below WITHOUT guessing. Return ONLY JSON:
{"answers":[{"index":0,"correctOptions":["A"],"numericalAnswer":null}]}
Questions:
${JSON.stringify(itemsForCheck)}`;

    const candidates = buildProviderCandidates(settings, serverHealth);
    const healthy = candidates
      .filter((c: ProviderCandidate) => {
        const ap = allowedProviders?.filter(Boolean);
        return !ap || ap.length === 0 || ap.includes(c.id);
      })
      .filter(
        (c: ProviderCandidate) =>
          !isClientCircuitBroken(
            c.id,
            c.model,
            c.override?.apiKey ?? '',
            c.override?.baseUrl ?? '',
          ),
      );
    if (healthy.length === 0) continue;

    for (const c of healthy) {
      try {
        const reply = await callServerAIRaw(
          verifyPrompt,
          c.override,
          true,
          signal,
        );
        const stripped = stripMarkdownFences(reply.text.trim());
        const extracted = extractBalancedJson(stripped);
        const parsed = JSON.parse(repairLlmJson(extracted)) as {
          answers?: Array<{
            index: number;
            correctOptions?: string[];
            numericalAnswer?: number | null;
          }>;
        };
        const byIdx = new Map<
          number,
          { correctOptions?: string[]; numericalAnswer?: number | null }
        >();
        parsed.answers?.forEach((a) => byIdx.set(a.index, a));

        slice.forEach((q, localIdx) => {
          const checked = byIdx.get(localIdx);
          if (!checked) return;
          if (q.type === 'numerical' && typeof checked.numericalAnswer === 'number') {
            const tol = Math.max(0.05, q.numericalTolerance ?? 0.05);
            const matches =
              q.numericalAnswer !== undefined &&
              Math.abs(checked.numericalAnswer - q.numericalAnswer) <= tol;
            updated[start + localIdx] = { ...q, verified: matches };
          } else if (
            q.type !== 'numerical' &&
            Array.isArray(checked.correctOptions)
          ) {
            const a = [...q.correctOptions].sort().join(',');
            const b = [...checked.correctOptions]
              .map((x) => x.toUpperCase())
              .sort()
              .join(',');
            updated[start + localIdx] = { ...q, verified: a === b };
          }
        });
        break;
      } catch (err) {
        // User cancellation is not a provider failure — don't trip the circuit.
        if (signal?.aborted) throw err;
        // Trust the structured error code/classification sent by the server.
        const serverErr = err as { code?: string; retryable?: boolean; retryAfterMs?: number } | undefined;
        let classified = serverErr?.code && serverErr.code !== 'UNKNOWN'
          ? { code: serverErr.code, retryable: serverErr.retryable ?? false, retryAfterMs: serverErr.retryAfterMs }
          : classifyClientError(err);
        tripClientCircuit(
          c.id,
          c.model,
          classified.code,
          classified.retryAfterMs,
          c.override?.apiKey ?? '',
          c.override?.baseUrl ?? '',
        );
      }
    }
    // Verification is best-effort; if all providers failed, keep questions intact
  }

  return updated;
}

export interface GenerationProgress {
  sectionIndex: number;
  totalSections: number;
  sectionName: string;
  batchIndex: number;
  totalBatches: number;
  generatedInSection: number;
  targetInSection: number;
  totalGenerated: number;
  totalTarget: number;
  stage: 'generating' | 'verifying' | 'done';
}

export type ProviderActivityStatus = 'pending' | 'success' | 'failed' | 'fallback';

export interface ProviderActivityEntry {
  provider: AIProviderId;
  label: string;
  model: string;
  status: ProviderActivityStatus;
  questionsProduced: number;
  calls: number;
  failures: number;
  note?: string;
  syllabus?: string;
  questionTarget?: number;
}

/**
 * Live log of which provider produced / failed to produce questions during a
 * generation run. Passed to the UI via onActivity so the user can watch each
 * API respond, fail, and fill its quota in real time.
 */
export type GenerationActivity = ProviderActivityEntry[];

/** A record of the exact prompt sent to a provider during generation. */
export interface PromptLogEntry {
  provider: AIProviderId;
  model: string;
  prompt: string;
}

export async function topUpTestQuestions(
  test: GeneratedTest,
  blueprint: ExamBlueprint,
  settings: AIProviderSettings,
  options?: {
    serverHealth?: ServerAIHealth | null;
    signal?: AbortSignal;
    onActivity?: (activity: GenerationActivity) => void;
  },
): Promise<{ test: GeneratedTest; warnings: string[] }> {
  const warnings: string[] = [];
  let changed = false;
  const activityStore = new Map<AIProviderId, ProviderActivityEntry>();
  const candidates = buildProviderCandidates(settings, options?.serverHealth);
  const failoverOpts: FailoverGenOptions = {
    settings,
    serverHealth: options?.serverHealth,
    signal: options?.signal,
    onActivity: options?.onActivity,
    activityStore,
  };
  const sections = await Promise.all(
    test.sections.map(async (sec) => {
    const bpSection = blueprint.sections.find(
      (b) => b.id === sec.blueprintSectionId,
    );
    if (!bpSection) return sec;
    const target = getSectionTotalQuestions(bpSection);
    const have = sec.questions.length;
    if (have === target) return sec;
    // When there are more questions than the target (overage from generation
    // or late answers), keep all in the question bank but randomly select the
    // exact target count for the actual test paper.
    if (have > target) {
      changed = true;
      return {
        ...sec,
        testQuestionIds: shuffle(sec.questions).slice(0, target).map((q) => q.id),
      };
    }

    let collected = [...sec.questions];
    const addedIds: string[] = [];
    let topUpRounds = 0;
    while (collected.length < target && topUpRounds < 6) {
      topUpRounds += 1;
      const missing = target - collected.length;
      const existingStems = new Set(
        collected.map((q) => q.prompt.slice(0, 90)),
      );
      const avoidStems = collected
        .slice(-20)
        .map((q) => `[${q.topic}] ${q.prompt.slice(0, 90)}`);
      const prompt = buildSectionPrompt(blueprint, bpSection, {
        batchIndex: 0,
        totalBatches: 1,
        countOverride: missing,
        mixOverride: scaleQuestionMix(bpSection.questionMix.filter((m) => m.count > 0), missing),
        avoidStems,
      });

      const before = collected.length;
      try {
        const result = await generateWithFailover(
          prompt,
          candidates,
          failoverOpts,
          missing,
          (text) => {
            const parsed = parseAIQuestionsResponse(
              text,
              bpSection,
              sec.id,
            );
            return { items: parsed.questions, warnings: parsed.warnings };
          },
          bpSection.difficultyMix,
        );
        const fresh = result.items
          .filter((e) => !existingStems.has(e.item.prompt.slice(0, 90)))
          .map((e) => ({
            ...e.item,
            sourceProvider: e.provider,
            sourceModel: e.model,
          }));
        if (fresh.length > 0) {
          changed = true;
          const perProvider = new Map<AIProviderId, { model: string; count: number }>();
          for (const e of result.items) {
            if (existingStems.has(e.item.prompt.slice(0, 90))) continue;
            const prev = perProvider.get(e.provider);
            perProvider.set(e.provider, {
              model: e.model,
              count: (prev?.count ?? 0) + 1,
            });
          }
          for (const [pid, info] of perProvider) {
            creditQuestions(options?.onActivity, pid, info.model, info.count, activityStore);
          }
          collected = collected.concat(fresh);
          addedIds.push(...fresh.map((q) => q.id));
          warnings.push(
            ...result.warnings.map((w) => `[${bpSection.name}] ${w}`),
          );
        }
      } catch (err) {
        warnings.push(
          `[${bpSection.name}] top-up round ${topUpRounds} failed: ${
            err instanceof Error ? err.message : 'unknown error'
          }`,
        );
      }

      if (collected.length === before) break;
    }

    if (collected.length === have) {
      warnings.push(
        `[${bpSection.name}] top-up returned no new questions.`,
      );
      return sec;
    }
    if (collected.length < target) {
      warnings.push(
        `[${bpSection.name}] only ${collected.length}/${target} questions available after top-up.`,
      );
    }
    return {
      ...sec,
      questions: collected,
      testQuestionIds: [...(sec.testQuestionIds ?? []), ...addedIds],
    };
    }),
  );

  if (!changed) return { test, warnings };
  return { test: { ...test, sections }, warnings };
}

export async function generateTestWithAI(
  blueprint: ExamBlueprint,
  settings: AIProviderSettings,
  customTitle: string,
  options?: {
    serverHealth?: ServerAIHealth | null;
    signal?: AbortSignal;
    onProgress?: (progress: GenerationProgress) => void;
    onPartialSection?: (sectionsSoFar: TestSectionData[]) => void;
    onActivity?: (activity: GenerationActivity) => void;
    /** Fired with the exact prompt sent to each provider (for the UI inspector). */
    onPrompt?: (provider: AIProviderId, model: string, prompt: string) => void;
    /**
     * Restricts QUESTION GENERATION to these providers. When omitted/empty,
     * all configured providers are used. The syllabus split still divides the
     * syllabus automatically across the chosen providers.
     */
    allowedProviders?: AIProviderId[];
    /**
     * Fired once when the total generated question count reaches the blueprint
     * target — the UI can use this to offer a "proceed to next step" button
     * without waiting for overage/late answers to finish.
     */
    onEnoughQuestions?: () => void;
  },
): Promise<{ test: GeneratedTest; warnings: string[] }> {
  const sections: TestSectionData[] = [];
  const allWarnings: string[] = [];
  const totalTarget = getBlueprintTotalQuestions(blueprint);
  let totalGenerated = 0;
  let enoughQuestionsFired = false;
  let sectionsMeetingTarget = 0;
  const sectionsNeedingQuestions = blueprint.sections.filter(
    (s) => getSectionTotalQuestions(s) > 0
  ).length;
  let usedProvider: AIProviderId =
    options?.serverHealth?.provider ?? settings.activeProvider;
  let usedModel =
    options?.serverHealth?.model ??
    settings.providers[settings.activeProvider].model;

  const activityStore = new Map<AIProviderId, ProviderActivityEntry>();
  const allCandidates = buildProviderCandidates(settings, options?.serverHealth);
  // Filter to the user's chosen providers for question generation (syllabus
  // split then divides automatically across whatever remains).
  const allowed = options?.allowedProviders?.filter(Boolean) ?? [];
  const candidates =
    allowed.length > 0
      ? allCandidates.filter((c) => allowed.includes(c.id))
      : allCandidates;
  if (candidates.length === 0) {
    throw new Error(
      'None of the selected providers are configured. Add a key in AI Settings or pick different providers.',
    );
  }
  const failoverOpts: FailoverGenOptions = {
    settings,
    serverHealth: options?.serverHealth,
    signal: options?.signal,
    onActivity: options?.onActivity,
    onPrompt: options?.onPrompt,
    activityStore,
  };

  for (let i = 0; i < blueprint.sections.length; i++) {
    const bpSection: BlueprintSection = blueprint.sections[i];
    const targetSectionId = `sec-${Date.now().toString(36)}-${i}`;
    const totalCount = getSectionTotalQuestions(bpSection);
    if (totalCount <= 0) continue;

    const batches = planSectionBatches(
      bpSection,
      getEffectiveBatchSize(candidates, bpSection.difficultyMix),
    );
    let collected: TestQuestion[] = [];

    // If we have 2+ providers and a real syllabus, split the syllabus across
    // providers (AI-planned) and generate each part in parallel with +20%
    // overage, then assemble a deduped, shuffled, exact-count paper. This
    // minimises near-duplicate questions from a single over-loaded provider.
    const useSplit =
      candidates.length >= 2 &&
      (bpSection.syllabus?.trim().length ?? 0) > 0 &&
      totalCount >= candidates.length;

    if (useSplit) {
      options?.onProgress?.({
        sectionIndex: i,
        totalSections: blueprint.sections.length,
        sectionName: bpSection.name,
        batchIndex: 0,
        totalBatches: 1,
        generatedInSection: 0,
        targetInSection: totalCount,
        totalGenerated,
        totalTarget,
        stage: 'generating',
      });

      collected = await generateSectionWithSplit(
        blueprint,
        bpSection,
        targetSectionId,
        totalCount,
        candidates,
        failoverOpts,
      );
      totalGenerated += collected.length;
      if (collected.length < totalCount) {
        allWarnings.push(
          `[${bpSection.name}] split generation produced ${collected.length}/${totalCount} questions.`,
        );
      }
      if (collected.length > 0) {
        const providerCounts = new Map<string, { model: string; count: number }>();
        for (const q of collected) {
          if (q.sourceProvider) {
            const prev =
              providerCounts.get(q.sourceProvider) ?? {
                model: q.sourceModel ?? '',
                count: 0,
              };
            prev.count += 1;
            providerCounts.set(q.sourceProvider, prev);
          }
        }
        let topProvider: AIProviderId | null = null;
        let topCount = 0;
        for (const [pid, info] of providerCounts) {
          if (info.count > topCount) {
            topProvider = pid as AIProviderId;
            topCount = info.count;
            usedModel = info.model;
          }
        }
        if (topProvider) usedProvider = topProvider;
      }
    }

    for (const batch of !useSplit ? batches : []) {
      if (options?.signal?.aborted) {
        throw new Error('Generation cancelled.');
      }

      options?.onProgress?.({
        sectionIndex: i,
        totalSections: blueprint.sections.length,
        sectionName: bpSection.name,
        batchIndex: batch.batchIndex,
        totalBatches: batch.totalBatches,
        generatedInSection: collected.length,
        targetInSection: totalCount,
        totalGenerated,
        totalTarget,
        stage: 'generating',
      });

      const avoidStems = collected
        .slice(-20)
        .map((q) => `[${q.topic}] ${q.prompt.slice(0, 90)}`);

      const prompt = buildSectionPrompt(blueprint, bpSection, {
        batchIndex: batch.batchIndex,
        totalBatches: batch.totalBatches,
        countOverride: batch.totalCount,
        mixOverride: batch.mix,
        avoidStems,
      });

      try {
        const result = await generateWithFailover(
          prompt,
          candidates,
          failoverOpts,
          batch.totalCount,
          (text) => {
            const parsed = parseAIQuestionsResponse(
              text,
              bpSection,
              targetSectionId,
            );
            return { items: parsed.questions, warnings: parsed.warnings };
          },
          bpSection.difficultyMix,
        );
        const tagged = result.items.map((e) => ({
          ...e.item,
          sourceProvider: e.provider,
          sourceModel: e.model,
        }));
        // Credit accepted questions to each provider's tally.
        const perProvider = new Map<AIProviderId, { model: string; count: number }>();
        for (const e of result.items) {
          const prev = perProvider.get(e.provider);
          perProvider.set(e.provider, {
            model: e.model,
            count: (prev?.count ?? 0) + 1,
          });
        }
        for (const [pid, info] of perProvider) {
          creditQuestions(options?.onActivity, pid, info.model, info.count, activityStore);
          usedProvider = pid;
          usedModel = info.model;
        }
        collected = collected.concat(tagged);
        // Preserve late answers from hedged/parallel providers (overflow beyond
        // the batch minCount) as additional questions in the question bank.
        const batchStems = new Set(collected.map((q) => q.prompt.slice(0, 90)));
        const batchOverflow = result.overflow
          .filter((e) => !batchStems.has(e.item.prompt.slice(0, 90)))
          .map((e) => ({
            ...e.item,
            sourceProvider: e.provider,
            sourceModel: e.model,
          }));
        if (batchOverflow.length > 0) {
          const overflowPerProvider = new Map<
            AIProviderId,
            { model: string; count: number }
          >();
          for (const q of batchOverflow) {
            if (!q.sourceProvider) continue;
            const prev = overflowPerProvider.get(q.sourceProvider);
            overflowPerProvider.set(q.sourceProvider, {
              model: q.sourceModel ?? '',
              count: (prev?.count ?? 0) + 1,
            });
          }
          for (const [pid, info] of overflowPerProvider) {
            creditQuestions(
              options?.onActivity,
              pid,
              info.model,
              info.count,
              activityStore,
            );
          }
          collected = collected.concat(batchOverflow);
          totalGenerated += batchOverflow.length;
        }
        totalGenerated += tagged.length;
        allWarnings.push(
          ...result.warnings.map((w) => `[${bpSection.name}] ${w}`),
        );
      } catch (err) {
        if (options?.signal?.aborted) {
          throw new Error('Generation cancelled.');
        }
        if (err instanceof ServerAIErrorImpl) {
          const sectionErr = new ServerAIErrorImpl(
            `Section "${bpSection.name}" failed: ${err.message}`,
          );
          sectionErr.code = err.code;
          sectionErr.retryable = err.retryable;
          sectionErr.retryAfterMs = err.retryAfterMs;
          sectionErr.status = err.status;
          throw sectionErr;
        }
        throw new Error(
          `Section "${bpSection.name}" failed: ${
            err instanceof Error ? err.message : 'Generation failed'
          }`,
        );
      }
    }

    // Shortfall recovery: keep topping up (all providers in parallel) until the
    // section reaches its target or no forward progress is made. Runs for BOTH
    // the split and the standard path, so a provider that fails mid-way still
    // gets its missing questions filled by the others.
    let topUpRounds = 0;
    let lastTopUpErr: Error | null = null;
    while (collected.length < totalCount && topUpRounds < 3) {
      topUpRounds += 1;
      const missing = totalCount - collected.length;
      const existingStems = new Set(
        collected.map((q) => q.prompt.slice(0, 90)),
      );
      const avoidStems = collected
        .slice(-20)
        .map((q) => `[${q.topic}] ${q.prompt.slice(0, 90)}`);
      const topUpPrompt = buildSectionPrompt(blueprint, bpSection, {
        batchIndex: 0,
        totalBatches: 1,
        countOverride: missing,
        mixOverride: scaleQuestionMix(bpSection.questionMix.filter((m) => m.count > 0), missing),
        avoidStems,
      });

      const before = collected.length;
      try {
        const result = await generateWithFailover(
          topUpPrompt,
          candidates,
          failoverOpts,
          missing,
          (text) => {
            const parsed = parseAIQuestionsResponse(
              text,
              bpSection,
              targetSectionId,
            );
            return { items: parsed.questions, warnings: parsed.warnings };
          },
          bpSection.difficultyMix,
        );
        const fresh = result.items
          .filter((e) => !existingStems.has(e.item.prompt.slice(0, 90)))
          .map((e) => ({
            ...e.item,
            sourceProvider: e.provider,
            sourceModel: e.model,
          }));
        const perProvider = new Map<AIProviderId, { model: string; count: number }>();
        for (const e of result.items) {
          if (existingStems.has(e.item.prompt.slice(0, 90))) continue;
          const prev = perProvider.get(e.provider);
          perProvider.set(e.provider, {
            model: e.model,
            count: (prev?.count ?? 0) + 1,
          });
        }
        for (const [pid, info] of perProvider) {
          creditQuestions(options?.onActivity, pid, info.model, info.count, activityStore);
          usedProvider = pid;
          usedModel = info.model;
        }
        collected = collected.concat(fresh);
        // Preserve late answers from hedged/parallel providers (overflow beyond
        // the top-up minCount) as additional questions in the question bank.
        const topUpStems = new Set(collected.map((q) => q.prompt.slice(0, 90)));
        const topUpOverflow = result.overflow
          .filter((e) => !topUpStems.has(e.item.prompt.slice(0, 90)))
          .map((e) => ({
            ...e.item,
            sourceProvider: e.provider,
            sourceModel: e.model,
          }));
        if (topUpOverflow.length > 0) {
          const overflowPerProvider = new Map<
            AIProviderId,
            { model: string; count: number }
          >();
          for (const q of topUpOverflow) {
            if (!q.sourceProvider) continue;
            const prev = overflowPerProvider.get(q.sourceProvider);
            overflowPerProvider.set(q.sourceProvider, {
              model: q.sourceModel ?? '',
              count: (prev?.count ?? 0) + 1,
            });
          }
          for (const [pid, info] of overflowPerProvider) {
            creditQuestions(
              options?.onActivity,
              pid,
              info.model,
              info.count,
              activityStore,
            );
          }
          collected = collected.concat(topUpOverflow);
          totalGenerated += topUpOverflow.length;
        }
        totalGenerated += fresh.length;
        lastTopUpErr = null;
        allWarnings.push(
          ...result.warnings.map((w) => `[${bpSection.name}] ${w}`),
        );
      } catch (err) {
        if (options?.signal?.aborted) {
          throw new Error('Generation cancelled.');
        }
        lastTopUpErr = err instanceof Error ? err : new Error('unknown error');
        allWarnings.push(
          `[${bpSection.name}] top-up round ${topUpRounds} failed: ${
            lastTopUpErr.message
          }`,
        );
      }

      // No forward progress -> stop retrying to avoid an infinite loop.
      if (collected.length === before) break;
    }

    // If all top-up rounds failed and we still have zero questions for this
    // section, surface the last error instead of silently returning nothing.
    if (collected.length === 0) {
      if (lastTopUpErr) {
        throw lastTopUpErr;
      }
      throw new Error(
        `Section "${bpSection.name}": no questions could be generated across all providers.`,
      );
    }

    if (collected.length < totalCount) {
      allWarnings.push(
        `[${bpSection.name}] only ${collected.length}/${totalCount} questions could be generated across all providers.`,
      );
    }

    if (settings.verifyAnswers && collected.length > 0) {
      options?.onProgress?.({
        sectionIndex: i,
        totalSections: blueprint.sections.length,
        sectionName: bpSection.name,
        batchIndex: batches.length - 1,
        totalBatches: batches.length,
        generatedInSection: collected.length,
        targetInSection: totalCount,
        totalGenerated,
        totalTarget,
        stage: 'verifying',
      });
      collected = await verifyQuestionKeys(
        collected,
        settings,
        options?.serverHealth,
        options?.signal,
        options?.allowedProviders?.filter(Boolean),
      );
    }

    // Keep ALL generated questions (target + overage) for the Question Browser,
    // but mark a random subset of the exact target size as the actual test.
    const testQuestions =
      collected.length > totalCount
        ? shuffle(collected).slice(0, totalCount)
        : collected;
    const testQuestionIds = testQuestions.map((q) => q.id);

    sections.push({
      id: targetSectionId,
      blueprintSectionId: bpSection.id,
      name: bpSection.name,
      timeLimitMinutes: bpSection.timeLimitMinutes,
      syllabus: bpSection.syllabus,
      questions: collected,
      testQuestionIds,
    });
    options?.onPartialSection?.(sections);

    options?.onProgress?.({
      sectionIndex: i,
      totalSections: blueprint.sections.length,
      sectionName: bpSection.name,
      batchIndex: batches.length - 1,
      totalBatches: batches.length,
      generatedInSection: collected.length,
      targetInSection: totalCount,
      totalGenerated,
      totalTarget,
      stage: 'done',
    });

    // Track per-section target completion so "enough questions" fires exactly
    // once, only after EVERY section that has questions has reached its target
    // (measured on generated counts, so overage does not cause a premature
    // signal). Evaluated after each section completes; the first time the
    // running count equals the number of target-bearing sections it fires.
    if (collected.length >= totalCount) {
      sectionsMeetingTarget += 1;
    }

    // Fire once when every section that needs questions has met its target,
    // so the UI can offer a "proceed to next step" button before overage/late
    // answers from still-running hedged providers are fully folded in.
    if (
      !enoughQuestionsFired &&
      sectionsMeetingTarget === sectionsNeedingQuestions
    ) {
      enoughQuestionsFired = true;
      options?.onEnoughQuestions?.();
    }
  }

  if (sections.length === 0 || totalGenerated === 0) {
    throw new Error(
      'No questions could be generated across all providers. Check your AI provider keys and try again.',
    );
  }

  const totalTimeMinutes =
    blueprint.timingMode === 'sectional'
      ? sections.reduce((sum, s) => sum + s.timeLimitMinutes, 0)
      : blueprint.totalTimeMinutes;

  const sourceMap: Record<AIProviderId, TestSource> = {
    gemini: 'api_gemini',
    groq: 'api_groq',
    openrouter: 'api_openrouter',
    nvidia: 'api_nvidia',
    ollama: 'api_ollama',
    custom: 'api_custom',
    cloudflare: 'api_cloudflare',
  };

  const test: GeneratedTest = {
    id: `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    blueprintId: blueprint.id,
    title: customTitle.trim() || `${blueprint.name} — Mock`,
    timingMode: blueprint.timingMode,
    totalTimeMinutes,
    enableCalculator: blueprint.enableCalculator,
    hideTopicTagsDuringTest: blueprint.hideTopicTagsDuringTest,
    strictMode: blueprint.strictMode,
    source: sourceMap[usedProvider],
    modelUsed: usedModel,
    sections,
    createdAt: new Date().toISOString(),
  };

  return { test, warnings: allWarnings };
}
