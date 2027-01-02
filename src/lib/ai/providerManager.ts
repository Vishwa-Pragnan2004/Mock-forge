import type { AIProviderId, AIProviderSettings, TestAnalytics } from '../../types/exam';
import { buildPerformanceAnalysisPrompt } from '../promptAndParser';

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

// Never persist the deployment credential in web storage.
let accessToken = '';
export function getAccessToken() { return accessToken; }
export function setAccessToken(value: string) { accessToken = value.trim(); }
function apiHeaders(token = accessToken) {
  return {
    'Content-Type': 'application/json',
    ...(token.trim() ? { Authorization: 'Bearer ' + token.trim() } : {}),
  };
}

export interface ServerAIHealth {
  accessError?: string;
  ready: boolean;
  source: 'env' | 'none';
  provider: AIProviderId;
  providerLabel: string;
  model: string;
  configuredProviders: string[];
  models?: Partial<Record<AIProviderId, string>>;
}

export async function fetchServerAIHealth(): Promise<ServerAIHealth> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('/api/health', { signal: controller.signal, headers: apiHeaders() });
    if (!res.ok) throw new Error((await res.json()).error || 'Health check failed');
    return (await res.json()) as ServerAIHealth;
  } catch (error) {
    return {
      accessError: error instanceof Error ? error.message : 'Health check failed',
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

function clientOverride(settings: AIProviderSettings, id: AIProviderId): ProviderOverride | null {
  const cfg = settings.providers[id];
  const apiKey = cfg.apiKey.trim();
  const model = cfg.model.trim();
  const baseUrl = cfg.baseUrl.trim();
  if (AI_PROVIDER_META[id].needsKey ? !apiKey : !model || !baseUrl) return null;
  return { provider: id, apiKey, model, baseUrl };
}

function envOverride(provider: AIProviderId): ProviderOverride {
  return { provider, useEnvKey: true, apiKey: '', model: '', baseUrl: '' };
}

// The active browser override wins. Otherwise respect the server preference.
// Always pin requests, including when health discovery is unavailable.
export function buildProviderCandidates(
  settings: AIProviderSettings,
  health?: ServerAIHealth | null,
): ProviderCandidate[] {
  if (health?.accessError) return [];
  const candidates = new Map<AIProviderId, ProviderCandidate>();
  const add = (override: ProviderOverride, model = override.model) => {
    const id = override.provider;
    if (!candidates.has(id)) candidates.set(id, { id, override, model });
  };
  const active = clientOverride(settings, settings.activeProvider);
  if (active) add(active);
  if (health?.ready) {
    add(envOverride(health.provider), health.model);
    for (const id of health.configuredProviders as AIProviderId[]) {
      if (Object.hasOwn(settings.providers, id)) add(envOverride(id), health.models?.[id] ?? settings.providers[id].model);
    }
  }
  for (const id of Object.keys(settings.providers) as AIProviderId[]) {
    if (!AI_PROVIDER_META[id].needsKey) continue;
    const override = clientOverride(settings, id);
    if (override) add(override);
  }
  return [...candidates.values()];
}

const MAX_CONCURRENT_CALLS = 3;
let activeCalls = 0;
const callQueue = new Set<() => void>();

function acquireCallSlot(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (activeCalls < MAX_CONCURRENT_CALLS) {
    activeCalls++;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cancel = () => {
      callQueue.delete(grant);
      reject(signal?.reason);
    };
    const grant = () => {
      callQueue.delete(grant);
      signal?.removeEventListener('abort', cancel);
      activeCalls++;
      resolve();
    };
    callQueue.add(grant);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

function releaseCallSlot(): void {
  activeCalls--;
  callQueue.values().next().value?.();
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

export interface ProviderCandidate {
  id: AIProviderId;
  override: ProviderOverride | null;
  model: string;
}

export async function callServerAIRaw(
  prompt: string,
  providerOverride: ProviderOverride | null,
  expectJson = true,
  signal?: AbortSignal,
  scheduled = false,
  promptOnlyJson = false,
): Promise<{ text: string; provider: AIProviderId; model: string }> {
  const res = await fetch('/api/ai-complete', {
    method: 'POST',
    headers: apiHeaders(),
    signal,
    body: JSON.stringify({
      prompt,
      expectJson,
      scheduled,
      promptOnlyJson,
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
  token = accessToken,
  override?: ProviderOverride | null,
): Promise<string> {
  const activeCfg = settings.providers[settings.activeProvider];
  const providerOverride = override ?? clientOverride(settings, settings.activeProvider) ?? envOverride(settings.activeProvider);
  const res = await fetch('/api/test-connection', {
    signal: AbortSignal.timeout(50000),
    method: 'POST',
    headers: apiHeaders(token),
    body: JSON.stringify({ providerOverride }),
  });
  const rawText = await res.text().catch(() => '');
  let data: ProxyCompletionResponse = { ok: false };
  try {
    data = JSON.parse(rawText) as ProxyCompletionResponse;
  } catch {
    data.error = rawText || `Connection failed (${res.status})`;
  }
  if (!res.ok || !data.ok) {
    throw Object.assign(new ServerAIErrorImpl(data.error || `Connection failed (${res.status})`),
      { status: res.status, code: data.code, retryAfterMs: data.retryAfterMs });
  }
  if (data.provider !== settings.activeProvider) throw new Error('Unexpected provider returned by server.');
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


export async function scheduledCall(
  c: ProviderCandidate, prompt: string, signal: AbortSignal,
  onSend?: () => void, promptOnlyJson = false,
) {
  await acquireCallSlot(signal);
  try {
    signal.throwIfAborted();
    // Leave ten seconds for transport beyond the proxy's attempt timeout.
    const slowProvider = c.id === 'openrouter' || c.id === 'nvidia';
    const timeout = AbortSignal.timeout(slowProvider ? 85000 : 55000);
    onSend?.();
    return await callServerAIRaw(prompt, c.override, true, AbortSignal.any([signal, timeout]), true, promptOnlyJson);
  } finally {
    releaseCallSlot();
  }
}
