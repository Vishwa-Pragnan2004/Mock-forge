import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PROVIDER_LABELS = {
  gemini: 'Google Gemini',
  groq: 'Groq Cloud',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA NIM',
  ollama: 'Ollama (Local AI)',
  custom: 'Custom AI',
  cloudflare: 'Cloudflare Workers AI',
};

const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash',
  groq: 'openai/gpt-oss-120b',
  openrouter: 'openrouter/free',
  nvidia: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  ollama: 'qwen2.5:7b',
  custom: '',
  cloudflare: '@cf/meta/llama-3.1-8b-instruct',
};

const DEFAULT_URLS = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  ollama: 'http://localhost:11434/v1',
  custom: '',
  cloudflare: 'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/',
};

// Free OpenRouter models tried in order when the primary model is empty or
// rate-limited. OpenRouter free tier models are suffixed with :free.
// Paid models (no :free suffix) will return 402 Insufficient Credits and are
// skipped automatically by the :free guard below.
const OPENROUTER_MODEL_FALLBACKS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
  'meta-llama/llama-3.2-3b-instruct:free',
];

// Gemini models tried in order when the primary model is empty or rate-limited
// (e.g. 429 / 503). Same API key; a different model often has its own quota.
// NOTE: only currently-served models — older 1.5/2.0/2.5 IDs are retired (404).
const GEMINI_MODEL_FALLBACKS = [
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
];

// NVIDIA NIM models tried in order when the primary model is empty, retired
// (410) or rate-limited. Same API key; NVIDIA retires model IDs frequently.
// Ordered light/fast first. Confirmed served on integrate.api.nvidia.com
// (2026-12-15). nvidia/nemotron-3-ultra-550b-a55b previously returned 410
// but now serves OK — keep it in rotation.
const NVIDIA_MODEL_FALLBACKS = [
  // Confirmed served on integrate.api.nvidia.com (2026-12-15)
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'moonshotai/kimi-k3.1-pro',
  'mistralai/mistral-large-4-1t-a52b',
  'minimaxai/minimax-m3.1-flash',
];

/**
 * Parse .env / .env.local files cleanly without external dependencies.
 * Re-reads on demand so adding a key to .env works immediately without restart.
 */
export function loadEnvConfig(rootDir = process.cwd()) {
  const merged = {};

  for (const filename of ['.env', '.env.local']) {
    const filePath = path.join(rootDir, filename);
    if (!fs.existsSync(filePath)) continue;
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        merged[key] = val;
      }
    } catch {
      // Ignore unreadable env file
    }
  }

  // Real process.env takes precedence over .env files
  return { ...merged, ...process.env };
}

function detectConfiguredProviders(env) {
  const configured = [];
  if (env.GEMINI_API_KEY?.trim()) configured.push('gemini');
  if (env.GROQ_API_KEY?.trim()) configured.push('groq');
  if (env.OPENROUTER_API_KEY?.trim()) configured.push('openrouter');
  if (env.NVIDIA_API_KEY?.trim()) configured.push('nvidia');
  if (env.OLLAMA_ENABLED === 'true') configured.push('ollama');
  if (env.CUSTOM_AI_BASE_URL?.trim() && env.CUSTOM_AI_MODEL?.trim()) {
    configured.push('custom');
  }
  if ((env.CLOUDFLARE_API_TOKEN?.trim() || env.CLOUDFLARE_API_KEY?.trim()) && env.CLOUDFLARE_ACCOUNT_ID?.trim()) {
    configured.push('cloudflare');
  }
  return configured;
}

export function resolveServerProvider(env, override) {
  // When useEnvKey is true, model is optional (filled from .env defaults).
  // Otherwise both provider and model are required.
  const hasProvider = override && override.provider;
  const hasModel = override && override.model && override.model.trim();
  if (hasProvider) {
    const p = override.provider;
    if (override.useEnvKey) {
      // Explicit request to use the server-side .env key for a specific provider
      // (used by client-side failover when the browser has no key of its own).
      // The model always comes from server .env (GEMINI_MODEL, etc.); the
      // browser's model preference is ignored so env MODEL settings take effect.
      const configured = detectConfiguredProviders(env);
      if (configured.includes(p)) {
        return buildEnvProviderConfig(env, p, configured);
      }
      throw new Error(
        `${PROVIDER_LABELS[p] || p} is not configured in server .env. ` +
        (p === 'cloudflare'
          ? 'Set CLOUDFLARE_API_TOKEN (or CLOUDFLARE_API_KEY) and CLOUDFLARE_ACCOUNT_ID in server .env, or provide a key in AI Settings.'
          : `Set ${p.toUpperCase()}_API_KEY (or provide a key in AI Settings).`),
      );
    }
    if (!hasModel) {
      throw new Error(
        `Model ID is required for ${PROVIDER_LABELS[p] || p}. ` +
        `Enter a model in AI Settings or switch to a server-configured provider.`,
      );
    }
    const needsKey = p !== 'ollama' && p !== 'custom';
    if (!needsKey || (override.apiKey && override.apiKey.trim())) {
      let baseUrl = (override.baseUrl || DEFAULT_URLS[p] || '').trim();
      // Cloudflare base URL contains {ACCOUNT_ID} — substitute from server env.
      // If it's still a literal placeholder after substitution, the user must
      // set CLOUDFLARE_ACCOUNT_ID in .env (or provide a full baseUrl).
      if (p === 'cloudflare') {
        const accountId = (env.CLOUDFLARE_ACCOUNT_ID || '').trim();
        if (accountId) {
          baseUrl = baseUrl.replace(/{ACCOUNT_ID}/g, accountId);
        }
        if (/{ACCOUNT_ID}/.test(baseUrl)) {
          throw new Error(
            'Cloudflare base URL still contains {ACCOUNT_ID}. Set CLOUDFLARE_ACCOUNT_ID in server .env, or provide a complete baseUrl in AI Settings.',
          );
        }
      }
      return {
        ready: true,
        source: 'client',
        provider: p,
        providerLabel: PROVIDER_LABELS[p] || 'AI Provider',
        apiKey: (override.apiKey || '').trim(),
        model: override.model.trim(),
        baseUrl,
      };
    }
  }

  const configured = detectConfiguredProviders(env);

  const requested = (env.AI_PROVIDER || 'auto').toLowerCase().trim();
  let chosen = null;
  if (requested !== 'auto' && configured.includes(requested)) {
    chosen = requested;
  } else if (configured.length > 0) {
    chosen = configured[0];
  }

  if (!chosen) {
    return {
      ready: false,
      source: 'none',
      provider: 'gemini',
      providerLabel: PROVIDER_LABELS.gemini,
      apiKey: '',
      model: env.GEMINI_MODEL || DEFAULT_MODELS.gemini,
      baseUrl: DEFAULT_URLS.gemini,
      configuredProviders: [],
    };
  }

  return buildEnvProviderConfig(env, chosen, configured);
}

function buildEnvProviderConfig(env, provider, configured, overrideModel) {
  const keyMap = {
    gemini: env.GEMINI_API_KEY || '',
    groq: env.GROQ_API_KEY || '',
    openrouter: env.OPENROUTER_API_KEY || '',
    nvidia: env.NVIDIA_API_KEY || '',
    ollama: 'ollama',
    custom: env.CUSTOM_AI_API_KEY || '',
    cloudflare: env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_KEY || '',
  };
  const modelMap = {
    gemini: env.GEMINI_MODEL || DEFAULT_MODELS.gemini,
    groq: env.GROQ_MODEL || DEFAULT_MODELS.groq,
    openrouter: env.OPENROUTER_MODEL || DEFAULT_MODELS.openrouter,
    nvidia: env.NVIDIA_MODEL || DEFAULT_MODELS.nvidia,
    ollama: env.OLLAMA_MODEL || DEFAULT_MODELS.ollama,
    custom: env.CUSTOM_AI_MODEL || '',
    cloudflare: env.CLOUDFLARE_MODEL || DEFAULT_MODELS.cloudflare,
  };
  const urlMap = {
    gemini: env.GEMINI_BASE_URL || DEFAULT_URLS.gemini,
    groq: env.GROQ_BASE_URL || DEFAULT_URLS.groq,
    openrouter: env.OPENROUTER_BASE_URL || DEFAULT_URLS.openrouter,
    nvidia: env.NVIDIA_BASE_URL || DEFAULT_URLS.nvidia,
    ollama: env.OLLAMA_BASE_URL || DEFAULT_URLS.ollama,
    custom: env.CUSTOM_AI_BASE_URL || '',
    cloudflare: env.CLOUDFLARE_BASE_URL || '',
  };

  // Cloudflare base URL contains {ACCOUNT_ID} — substitute from server env.
  // If it's still a literal placeholder after substitution, the user must set
  // CLOUDFLARE_ACCOUNT_ID (or provide a complete CLOUDFLARE_BASE_URL).
  if (provider === 'cloudflare') {
    let cloudflareBaseUrl = urlMap.cloudflare;
    if (!cloudflareBaseUrl) {
      cloudflareBaseUrl = DEFAULT_URLS.cloudflare.replace(
        '{ACCOUNT_ID}',
        env.CLOUDFLARE_ACCOUNT_ID || '',
      );
    } else if (/{ACCOUNT_ID}/.test(cloudflareBaseUrl)) {
      // Explicitly set CLOUDFLARE_BASE_URL still contains the placeholder —
      // try substituting from env before giving up.
      cloudflareBaseUrl = cloudflareBaseUrl.replace(
        '{ACCOUNT_ID}',
        env.CLOUDFLARE_ACCOUNT_ID || '',
      );
    }
    if (/{ACCOUNT_ID}/.test(cloudflareBaseUrl)) {
      throw new Error(
        'Cloudflare base URL still contains {ACCOUNT_ID}. Set CLOUDFLARE_ACCOUNT_ID in server .env, or set CLOUDFLARE_BASE_URL to a complete URL.',
      );
    }
    urlMap.cloudflare = cloudflareBaseUrl;
  }

  return {
    ready: true,
    source: 'env',
    provider,
    providerLabel: PROVIDER_LABELS[provider] || provider,
    apiKey: keyMap[provider].trim(),
    model: overrideModel ? overrideModel.trim() : modelMap[provider].trim(),
    baseUrl: urlMap[provider].trim(),
    configuredProviders: configured,
  };
}

function validateProviderKeyMismatch(provider, apiKey) {
  const key = (apiKey || '').trim();
  if (!key) return;
  // Custom (OpenAI-compatible) providers can use any key format, so skip
  // prefix-based mismatch validation for them.
  if (provider === 'custom') return;
  if (key.startsWith('gsk_') && provider !== 'groq') {
    throw new Error(
      "This API key starts with 'gsk_', which is a Groq Cloud key — not a " +
      `${PROVIDER_LABELS[provider] || provider} key. Switch provider to Groq Cloud (or set GROQ_API_KEY in .env).`,
    );
  }
  if (key.startsWith('sk-or-') && provider !== 'openrouter') {
    throw new Error(
      "This API key starts with 'sk-or-', which is an OpenRouter key — not a " +
      `${PROVIDER_LABELS[provider] || provider} key. Switch provider to OpenRouter (:free).`,
    );
  }
  if (key.startsWith('nvapi-') && provider !== 'nvidia') {
    throw new Error(
      "This API key starts with 'nvapi-', which is an NVIDIA NIM key — not a " +
      `${PROVIDER_LABELS[provider] || provider} key. Switch provider to NVIDIA NIM.`,
    );
  }
  if ((key.startsWith('AIza') || key.startsWith('AQ.')) && provider !== 'gemini') {
    throw new Error(
      `This looks like a Google Gemini key — not a ${PROVIDER_LABELS[provider] || provider} key. Switch provider to Google Gemini.`,
    );
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Upstream AI error categories used to decide whether a request should be
 * retried, circuit-broken, or failed fast.
 */
export const UpstreamErrorCode = {
  AUTH_ERROR: 'AUTH_ERROR',
  NO_CREDITS: 'NO_CREDITS',
  RATE_LIMITED: 'RATE_LIMITED',
  MODEL_RETIRED: 'MODEL_RETIRED',
  UNSUPPORTED_PARAM: 'UNSUPPORTED_PARAM',
  INVALID_OUTPUT: 'INVALID_OUTPUT',
  TIMEOUT: 'TIMEOUT',
  NETWORK: 'NETWORK',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Classify an upstream AI error into an explicit category so the caller can
 * decide whether to retry, circuit-break, or fail fast.
 * `headers` (optional) lets us honor the real HTTP `Retry-After` response
 * header instead of guessing from the body.
 */
export function classifyUpstreamError(status, message, headers) {
  const msg = (message || '').toLowerCase();

  // 402 Insufficient Credits — OpenRouter-specific credits error
  if (status === 402 || /insufficient credits|no credits|credit limit/i.test(msg)) {
    return { code: UpstreamErrorCode.NO_CREDITS, retryable: false };
  }
  // 401/403 Auth errors (message patterns checked before bare status 400)
  if (
    status === 401 ||
    status === 403 ||
    /unauthorized|forbidden|invalid.*(key|token|credential)|authentication failed/i.test(msg)
  ) {
    return { code: UpstreamErrorCode.AUTH_ERROR, retryable: false };
  }
  // 429/503 Rate limited — honor the real Retry-After header when present.
  if (status === 429 || (status === 503 && headers?.get?.('retry-after')) || /rate.?limit|high demand|overloaded/i.test(msg)) {
    const headerRetryAfter =
      headers && typeof headers.get === 'function'
        ? headers.get('retry-after')
        : headers && (headers['retry-after'] || headers['Retry-After']);
    const bodyRetryAfter = msg.match(/(?:retry[ _-]?(?:after|in)|try again in)[:\s]*(\d+(?:\.\d+)?)\s*(milliseconds?|ms|seconds?|s|minutes?|min|m)?\b/i);
    const retryAfterRaw = headerRetryAfter ?? bodyRetryAfter?.[1];
    let retryAfterMs = undefined;
    if (retryAfterRaw != null) {
      const unit = headerRetryAfter == null ? bodyRetryAfter?.[2] : undefined;
      const seconds = Number(retryAfterRaw);
      if (Number.isFinite(seconds)) {
        const multiplier = unit?.startsWith('millisecond') || unit === 'ms' ? 1 : unit?.startsWith('m') ? 60000 : 1000;
        retryAfterMs = Math.ceil(seconds * multiplier);
      } else {
        retryAfterMs = Date.parse(String(retryAfterRaw)) - Date.now();
      }
      if (!Number.isFinite(retryAfterMs) || retryAfterMs < 0) retryAfterMs = undefined;
      else {
        // Clamp so a bogus header can't slam instantly (0ms) or delay for hours.
        retryAfterMs = Math.min(Math.max(retryAfterMs, 1000), 3600000);
      }
    }
    return {
      code: status === 503 ? UpstreamErrorCode.NETWORK : UpstreamErrorCode.RATE_LIMITED,
      retryable: true,
      retryAfterMs,
    };
  }
  // 404/410 Model retired — require "model" in message so "account not found"
  // doesn't false-positive into a 24-hour MODEL_RETIRED cooldown.
  if ((status === 404 || status === 410) && /model/i.test(msg)) {
    return { code: UpstreamErrorCode.MODEL_RETIRED, retryable: false };
  }
  // Message-based model not found / retired / deprecated. "unsupported" is
  // deliberately excluded here so "unsupported param response_format" lands on
  // UNSUPPORTED_PARAM (5min cooldown) instead of MODEL_RETIRED (24h).
  if (/model\b.*\b(not found|retired|deprecated)\b/i.test(msg)) {
    return { code: UpstreamErrorCode.MODEL_RETIRED, retryable: false };
  }
  // JSON mode may reject the generated text even though the request,
  // provider credentials and model are valid. Never open a circuit for this.
  if (status === 400 && /failed to generate json|failed_generation|json_validate_failed/i.test(msg)) {
    return { code: UpstreamErrorCode.INVALID_OUTPUT, retryable: true };
  }
  // 400 Bad request (unsupported param etc.) — message-based only; bare
  // status 400 is not enough to avoid misclassifying auth errors.
  if (/bad request|unsupported|invalid parameter|response_format/i.test(msg)) {
    return { code: UpstreamErrorCode.UNSUPPORTED_PARAM, retryable: false };
  }
  if (status >= 500) return { code: UpstreamErrorCode.NETWORK, retryable: true };
  if (status === 400) return { code: UpstreamErrorCode.UNSUPPORTED_PARAM, retryable: false };
  // Timeout / network — do NOT match bare "fetch" (appears in many
  // non-network messages); "fetch failed" is caught by NETWORK below.
  if (/timeout|timed out|deadline|ECONNREFUSED|ECONNRESET|ENOTFOUND/i.test(msg)) {
    return { code: UpstreamErrorCode.TIMEOUT, retryable: true };
  }
  if (/network|connection|fetch failed/i.test(msg)) {
    return { code: UpstreamErrorCode.NETWORK, retryable: true };
  }

  return { code: UpstreamErrorCode.UNKNOWN, retryable: false };
}

/**
 * In-memory circuit breaker: (provider, model, keyHash) -> { cooldownUntilMs, failures }.
 * Keyed by provider+model+keyHash so a fresh API key clears stale cooldowns
 * (e.g. after pasting a new key in AI Settings).
 */
const circuitBreaker = new Map();

// NVIDIA response_format capability cache: model -> boolean (supports json_object)
// Persists across calls so a retired/incompatible model isn't retried with
// response_format on every request.
const nvidiaJsonCapable = new Map();

function shortHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36).slice(0, 6);
}

function circuitKey(provider, model, apiKey) {
  return `${provider}:${model}:${shortHash(apiKey || '')}`;
}

function isCircuitBroken(provider, model, apiKey) {
  const key = circuitKey(provider, model, apiKey);
  const entry = circuitBreaker.get(key);
  if (!entry) return false;
  if (Date.now() >= entry.cooldownUntilMs) {
    circuitBreaker.delete(key);
    return false;
  }
  return true;
}

function tripCircuit(
  provider,
  model,
  apiKey,
  code,
  retryAfterMs,
) {
  if (![UpstreamErrorCode.AUTH_ERROR, UpstreamErrorCode.NO_CREDITS,
    UpstreamErrorCode.RATE_LIMITED, UpstreamErrorCode.MODEL_RETIRED,
    UpstreamErrorCode.UNSUPPORTED_PARAM].includes(code)) return;
  const key = circuitKey(provider, model, apiKey);
  const entry = circuitBreaker.get(key) || { cooldownUntilMs: 0, failures: 0 };
  entry.failures += 1;

  let cooldownMs = 30000; // default 30s
  if (code === UpstreamErrorCode.NO_CREDITS || code === UpstreamErrorCode.AUTH_ERROR) {
    cooldownMs = 300000; // 5min — creds won't fix themselves quickly
  } else if (code === UpstreamErrorCode.RATE_LIMITED) {
    cooldownMs = retryAfterMs ?? 60000; // 1min default, or Retry-After
  } else if (code === UpstreamErrorCode.MODEL_RETIRED) {
    cooldownMs = 86400000; // 24h — retired model won't come back
  } else if (code === UpstreamErrorCode.UNSUPPORTED_PARAM) {
    cooldownMs = 300000; // 5min — bad param won't fix itself
  }

  entry.cooldownUntilMs = Math.max(entry.cooldownUntilMs, Date.now() + cooldownMs);
  circuitBreaker.set(key, entry);
}

function recordCircuitSuccess(provider, model, apiKey) {
  const key = `${provider}:${model}:${shortHash(apiKey || '')}`;
  circuitBreaker.delete(key);
}

/**
 * Compute remaining time before the per-request deadline budget expires.
 * Returns remainingMs; callers should stop if < 3000ms.
 */
function remainingDeadlineMs(deadline) {
  return deadline - Date.now();
}

// A quota can span every model on a provider account. Preserve its deadline
// across concurrent batches and never retry the same account while it cools.
async function checkCapacity(res, config) {
  if (res.status !== 429 && res.status < 500) return;
  // Some providers return the retry delay in the JSON error instead of a header.
  const body = res.status === 429 && !res.headers.get('retry-after')
    ? await res.json().catch(() => null) : null;
  const message = body?.error?.message ?? body?.errors?.[0]?.message ?? '';
  const classified = classifyUpstreamError(res.status, String(message), res.headers);
  if (!res.bodyUsed) void res.body?.cancel().catch(() => {});
  if (classified.code === UpstreamErrorCode.RATE_LIMITED) {
    classified.retryAfterMs ??= 60000;
    tripCircuit(config.provider, '*', config.apiKey, classified.code, classified.retryAfterMs);
  }
  throw Object.assign(new Error(config.providerLabel + (res.status === 429
    ? ' request limit reached.' : ' temporarily unavailable.')), classified, { status: res.status });
}

async function callUpstreamAI(config, prompt, expectJson, signal, deadline) {
  if (!config.ready) {
    throw new Error(
      'AI engine is not configured yet. Add GEMINI_API_KEY or GROQ_API_KEY in .env (or configure a key in AI Settings).',
    );
  }
  validateProviderKeyMismatch(config.provider, config.apiKey);

  if (isCircuitBroken(config.provider, '*', config.apiKey)) {
    const entry = circuitBreaker.get(circuitKey(config.provider, '*', config.apiKey));
    throw Object.assign(new Error(config.providerLabel + ' is cooling down.'), {
      code: UpstreamErrorCode.RATE_LIMITED, retryable: true,
      retryAfterMs: Math.max(1, entry.cooldownUntilMs - Date.now()),
    });
  }
  const maxAttempts = config.scheduled ? 1 : 3;
  const slowProvider = config.provider === 'openrouter' || config.provider === 'nvidia';
  const attemptLimit = config.scheduled && slowProvider ? 75000 : 45000;
  let lastErr = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Per-attempt timeout capped to remaining deadline budget. Creating it
    // inside the loop prevents an already-aborted signal from poisoning
    // retries 2 and 3 after the first timeout fires.
    const attemptTimeoutMs = deadline
      ? Math.min(attemptLimit, Math.max(1000, remainingDeadlineMs(deadline)))
      : attemptLimit;
    const timeoutSignal = AbortSignal.timeout(attemptTimeoutMs);
    const fetchSignal = signal
      ? AbortSignal.any([timeoutSignal, signal])
      : timeoutSignal;

    // Enforce single per-request deadline budget — stop if < 3s remaining
    if (deadline && remainingDeadlineMs(deadline) < 3000) {
      const deadlineErr = new Error('AI request deadline exceeded');
      deadlineErr.code = UpstreamErrorCode.TIMEOUT;
      deadlineErr.retryable = false;
      throw deadlineErr;
    }

    try {
      if (config.provider === 'gemini') {
        const base = config.baseUrl.replace(/\/+$/, '');
        // Try the primary model, then fall back to other Gemini models on
        // empty / rate-limited responses (same API key).
        const geminiModels = Array.from(
          new Set([config.model, ...GEMINI_MODEL_FALLBACKS].filter(Boolean)),
        );
        let lastModelErr = null;
        for (const model of geminiModels) {
          if (isCircuitBroken('gemini', model, config.apiKey)) continue;
          const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;
          const res = await fetch(url, {
            method: 'POST',
            signal: fetchSignal,
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': config.apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.4,
                ...(expectJson ? { responseMimeType: 'application/json' } : {}),
              },
            }),
          });

          await checkCapacity(res, config);
          const data = await res.json().catch(() => ({}));

          if (!res.ok) {
            const classified = classifyUpstreamError(
              res.status,
              data?.error?.message || `Gemini API error (${res.status})`,
              res.headers,
            );
            lastModelErr = new Error(
              data?.error?.message || `Gemini API error (${res.status})`,
            );
            lastModelErr.status = res.status;
            // Any retryable error (RATE_LIMITED / TIMEOUT / NETWORK) tries the
            // next Gemini model instead of falling through to "empty response".
            if (classified.retryable) {
              tripCircuit('gemini', model, config.apiKey, classified.code, classified.retryAfterMs);
              continue;
            }
            tripCircuit('gemini', model, config.apiKey, classified.code);
            // Only AUTH_ERROR / NO_CREDITS abort the model fallback loop.
            // MODEL_RETIRED and UNSUPPORTED_PARAM try the next Gemini model.
            if (
              classified.code === UpstreamErrorCode.AUTH_ERROR ||
              classified.code === UpstreamErrorCode.NO_CREDITS
            ) {
              const err = new Error(
                data?.error?.message || `Gemini API error (${res.status})`,
              );
              err.status = res.status;
              throw err;
            }
            continue;
          }
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!text) {
            lastModelErr = new Error('Gemini returned an empty response.');
            lastModelErr.status = res.status;
            continue;
          }
          recordCircuitSuccess('gemini', model, config.apiKey);
          return { text, model };
        }
        if (lastModelErr) {
          throw lastModelErr;
        }
        const err = new Error('Gemini returned no response (all models may be on cooldown).');
        err.status = 429;
        throw err;
      }

      // Cloudflare Workers AI: {baseUrl}/{model} with Bearer token auth
      if (config.provider === 'cloudflare') {
        const base = config.baseUrl.replace(/\/+$/, '');
        const model = config.model.trim();
        if (!model) {
          throw new Error(
            'Cloudflare Workers AI model is required. Set a model like @cf/meta/llama-3.1-8b-instruct in AI Settings.',
          );
        }
        if (isCircuitBroken('cloudflare', model, config.apiKey)) {
          throw new Error(
            `Cloudflare model ${model} is on cooldown (rate limited or credits exhausted).`,
          );
        }
        // Preserve path slashes — do NOT encodeURIComponent the model slug.
        const url = `${base}/${model}`;
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        };

        const body = {
          prompt: expectJson
            ? `You are an expert competitive exam paper setter. Return strictly valid JSON only. Do not include markdown fences or any text outside the JSON object.\n\nUser: ${prompt}\n\nAssistant:`
            : `You are a helpful academic verification assistant.\n\nUser: ${prompt}\n\nAssistant:`,
          temperature: 0.4,
          max_tokens: 4000,
        };

        const res = await fetch(url, {
          method: 'POST',
          signal: fetchSignal,
          headers,
          body: JSON.stringify(body),
        });

        await checkCapacity(res, config);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const cfMsg = data?.errors?.[0]?.message || data?.error?.message || '';
          const classified = classifyUpstreamError(res.status, cfMsg, res.headers);
          const err = new Error(
            cfMsg
              ? `Cloudflare Workers AI error (${res.status}): ${cfMsg}`
              : `Cloudflare Workers AI error (${res.status})`,
          );
          err.status = res.status;
          tripCircuit('cloudflare', model, config.apiKey, classified.code, classified.retryAfterMs);
          throw err;
        }
        const text = data?.result?.response;
        if (!text) {
          const err = new Error('Cloudflare Workers AI returned an empty response.');
          err.status = res.status;
          throw err;
        }
        recordCircuitSuccess('cloudflare', model, config.apiKey);
        return { text, model };
      }

      // OpenAI-compatible path (Groq, OpenRouter, Ollama, Custom)
      const base = config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/chat/completions`;
      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
      if (config.provider === 'openrouter') {
        headers['HTTP-Referer'] =
          process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : 'http://localhost:5173';
        headers['X-Title'] = 'MockForge Exam Studio';
      }

      // For OpenRouter / NVIDIA, if the primary model is empty, retired or
      // rate-limited, try the other models (same key) before giving up.
      const fallbackModels =
        config.provider === 'openrouter'
          ? OPENROUTER_MODEL_FALLBACKS
          : config.provider === 'nvidia'
            ? NVIDIA_MODEL_FALLBACKS
            : [];
      const modelList =
        fallbackModels.length > 0
          ? Array.from(
              new Set([config.model, ...fallbackModels].filter(Boolean)),
            )
          : [config.model];

      // OpenRouter guard: only send :free models. Paid models (no :free
      // suffix, or not openrouter/free) return 402 Insufficient Credits and
      // will never succeed — so if the configured primary model is paid, fall
      // back to the known :free fallbacks instead of hard-failing. Only throw
      // if no free model exists at all.
      if (config.provider === 'openrouter') {
        const freeModels = modelList.filter(
          (m) => m.endsWith(':free') || m === 'openrouter/free',
        );
        if (freeModels.length === 0) {
          // The chosen model was paid; retry with the built-in free fallbacks.
          const builtin = OPENROUTER_MODEL_FALLBACKS.filter(
            (m) => m.endsWith(':free') || m === 'openrouter/free',
          );
          if (builtin.length === 0) {
            throw new Error(
              'OpenRouter requires a free model (:free suffix). Set OPENROUTER_MODEL to e.g. meta-llama/llama-3.2-3b-instruct:free in .env or AI Settings.',
            );
          }
          modelList.length = 0;
          modelList.push(...builtin);
        } else {
          modelList.length = 0;
          modelList.push(...freeModels);
        }
      }

      // Filter out circuit-broken models
      const healthyModels = modelList.filter(
        (m) => !isCircuitBroken(config.provider, m, config.apiKey),
      );
      if (healthyModels.length === 0) {
        throw new Error(
          `All ${config.provider} models are on cooldown. Try again shortly.`,
        );
      }

      let lastModelErr = null;
      for (const model of healthyModels) {
        const body = {
          model,
          temperature: 0.4,
          messages: [
            {
              role: 'system',
              content: expectJson
                ? 'You are an expert competitive exam paper setter. Return strictly valid JSON only. Do not include markdown fences or any text outside the JSON object.'
                : 'You are a helpful academic verification assistant.',
            },
            { role: 'user', content: prompt },
          ],
        };

        // NVIDIA: only send response_format if the model is known to support it.
        // On 400 rejecting response_format, retry once without it and cache the
        // result so subsequent models/batches don't repeat the failure.
        let useResponseFormat = false;
        if (expectJson && (config.provider === 'groq' || config.provider === 'ollama' || config.provider === 'openrouter')) {
          useResponseFormat = true;
        } else if (expectJson && config.provider === 'nvidia') {
          useResponseFormat = nvidiaJsonCapable.get(model) !== false;
        }
        // On a scheduled retry after an upstream JSON validation failure,
        // keep the JSON instructions and let the application validate the text.
        if (config.promptOnlyJson) useResponseFormat = false;
        if (useResponseFormat) {
          body.response_format = { type: 'json_object' };
        }
        if (expectJson) {
          body.max_tokens = 4000;
        }

        const res = await fetch(url, {
          method: 'POST',
          signal: fetchSignal,
          headers,
          body: JSON.stringify(body),
        });

        await checkCapacity(res, config);
        const data = await res.json().catch(() => ({}));

        if (expectJson && res.status === 400 && (
          data?.error?.code === 'json_validate_failed' || typeof data?.error?.failed_generation === 'string' ||
          classifyUpstreamError(400, data?.error?.message).code === UpstreamErrorCode.INVALID_OUTPUT
        )) {
          throw Object.assign(new Error('The model returned invalid JSON.'), {
            status: 400, code: UpstreamErrorCode.INVALID_OUTPUT, retryable: true,
          });
        }

        // NVIDIA: if 400 rejecting response_format, retry once without it.
        if (
          config.provider === 'nvidia' &&
          res.status === 400 &&
          useResponseFormat &&
          nvidiaJsonCapable.get(model) !== false
        ) {
          const msg = data?.error?.message || `${config.providerLabel} error (${res.status})`;
          if (/response_format|unsupported|invalid parameter/i.test(msg || '')) {
            nvidiaJsonCapable.set(model, false);
            // Retry without response_format
            delete body.response_format;
            const res2 = await fetch(url, {
              method: 'POST',
              signal: fetchSignal,
              headers,
              body: JSON.stringify(body),
            });
            await checkCapacity(res2, config);
            const data2 = await res2.json().catch(() => ({}));
            if (!res2.ok) {
              const msg2 = data2?.error?.message || `${config.providerLabel} error (${res2.status})`;
              const classified = classifyUpstreamError(res2.status, msg2, res2.headers);
              tripCircuit('nvidia', model, config.apiKey, classified.code, classified.retryAfterMs);
              const err2 = new Error(msg2);
              err2.status = res2.status;
              throw err2;
            }
            const text2 = data2?.choices?.[0]?.message?.content;
            if (!text2) {
              const err = new Error('AI provider returned an empty response.');
              err.status = res2.status;
              throw err;
            }
            recordCircuitSuccess('nvidia', model, config.apiKey);
            return { text: text2, model };
          }
        }

        if (!res.ok) {
          const msg = data?.error?.message || `${config.providerLabel} error (${res.status})`;
          const classified = classifyUpstreamError(res.status, msg, res.headers);
          if (config.provider === 'openrouter' && res.status === 401) {
            tripCircuit('openrouter', model, config.apiKey, classified.code);
            const err = new Error(
              `${msg}. Verify that you pasted a valid OpenRouter key (starts with sk-or-) and not a Groq/Gemini key.`,
            );
            err.status = res.status;
            throw err;
          }
          lastModelErr = new Error(msg);
          lastModelErr.status = res.status;
          // Only AUTH_ERROR and NO_CREDITS abort the fallback loop. MODEL_RETIRED
          // and UNSUPPORTED_PARAM should try the next configured fallback model.
          if (
            classified.code === UpstreamErrorCode.AUTH_ERROR ||
            classified.code === UpstreamErrorCode.NO_CREDITS
          ) {
            throw lastModelErr;
          }
          if (fallbackModels.length > 0) continue;
          tripCircuit(config.provider, model, config.apiKey, classified.code, classified.retryAfterMs);
          throw lastModelErr;
        }
        const text = data?.choices?.[0]?.message?.content;
        if (!text) {
          lastModelErr = new Error('AI provider returned an empty response.');
          lastModelErr.status = res.status;
          if (fallbackModels.length > 0) continue;
          throw lastModelErr;
        }
        recordCircuitSuccess(config.provider, model, config.apiKey);
        if (config.provider === 'nvidia' && useResponseFormat) nvidiaJsonCapable.set(model, true);
        return { text, model };
      }
      if (lastModelErr) {
        throw lastModelErr;
      }
      const err = new Error('AI provider returned no response.');
      err.status = 502;
      throw err;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('AI request failed');
      // Don't retry if the client aborted the request (signal already dead)
      if (signal?.aborted) {
        throw lastErr;
      }
      // Retry only transient errors: RATE_LIMITED, TIMEOUT, NETWORK.
      // AUTH_ERROR, NO_CREDITS, MODEL_RETIRED, UNSUPPORTED_PARAM are NOT retried.
      // Preserve an already-structured classification (e.g. deadline-exceeded
      // with retryable: false) instead of re-classifying from the message,
      // which would wrongly mark "deadline exceeded" as retryable.
      let classified;
      if (lastErr.code && lastErr.retryable !== undefined) {
        classified = {
          code: lastErr.code,
          retryable: lastErr.retryable,
          retryAfterMs: lastErr.retryAfterMs,
        };
      } else {
        classified = classifyUpstreamError(lastErr.status ?? null, lastErr.message);
      }
      if (
        attempt < maxAttempts - 1 &&
        classified.retryable && !classified.retryAfterMs &&
        classified.code !== UpstreamErrorCode.INVALID_OUTPUT && classified.code !== UpstreamErrorCode.RATE_LIMITED
      ) {
        await sleep((750 + Math.random() * 500) * 2 ** attempt);
        continue;
      }
      throw lastErr;
    }
  }

  throw lastErr || new Error('AI request failed');
}

async function callWithEnvFallback(env, resolved, prompt, expectJson, signal, allowFallback = true, deadline) {
  try {
    const { text, model } = await callUpstreamAI(resolved, prompt, expectJson, signal, deadline);
    return { text, resolved: { ...resolved, model } };
  } catch (primaryErr) {
    if (!allowFallback || signal?.aborted) throw primaryErr;

    const isAutoEnv =
      resolved.source === 'env' &&
      (env.AI_PROVIDER || 'auto').toLowerCase().trim() === 'auto' &&
      Array.isArray(resolved.configuredProviders) &&
      resolved.configuredProviders.length > 1;

    if (!isAutoEnv) throw primaryErr;

    for (const alt of resolved.configuredProviders) {
      if (signal?.aborted) throw primaryErr;
      if (alt === resolved.provider) continue;
      const altConfig = buildEnvProviderConfig(env, alt, resolved.configuredProviders);
      try {
        const { text, model } = await callUpstreamAI(altConfig, prompt, expectJson, signal, deadline);
        return { text, resolved: { ...altConfig, model } };
      } catch {
        // Try next configured fallback provider
      }
    }
    throw primaryErr;
  }
}

function readJsonBody(req) {
  // Vercel serverless pre-parses JSON bodies into req.body; Node/http does not.
  // Handle both so the promise resolves in either environment.
  if (req.body != null) {
    return Promise.resolve(
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body,
    );
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function isLocalRequest(req, env) {
  if (env.VERCEL || req.headers.forwarded || req.headers['x-forwarded-for'] ||
      req.headers['x-forwarded-host'] || req.headers['x-real-ip']) return false;
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress) &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) &&
    (!origin || origin === 'http://' + host || origin === 'https://' + host) &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin');
}

export function createAIMiddleware(rootDir = process.cwd()) {
  // Single shared deployment credential, so share its budget across callers.
  let windowStart = 0;
  let requests = 0;
  return async function aiMiddleware(req, res, next) {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/')) return next();

    const env = loadEnvConfig(rootDir);
    res.setHeader('Cache-Control', 'no-store');
    const token = env.MOCKFORGE_ACCESS_TOKEN?.trim();
    if (token) {
      const expected = Buffer.from('Bearer ' + token);
      const supplied = Buffer.from(req.headers.authorization || '');
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return sendJson(res, 401, { ok: false, error: 'Enter the server access token in AI Settings.' });
      }
    } else if (!isLocalRequest(req, env)) {
      return sendJson(res, 403, { ok: false, error: 'Configure MOCKFORGE_ACCESS_TOKEN on the server for remote access.' });
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      const resolved = resolveServerProvider(env, null);
      // Non-sensitive diagnostic: which key env vars are present (booleans
      // only, never the secret values) so "no keys" issues are debuggable.
      const envPresent = {
        GEMINI_API_KEY: Boolean(env.GEMINI_API_KEY?.trim()),
        GROQ_API_KEY: Boolean(env.GROQ_API_KEY?.trim()),
        OPENROUTER_API_KEY: Boolean(env.OPENROUTER_API_KEY?.trim()),
        NVIDIA_API_KEY: Boolean(env.NVIDIA_API_KEY?.trim()),
        CLOUDFLARE_API_TOKEN: Boolean(
          (env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_KEY)?.trim(),
        ),
        CLOUDFLARE_ACCOUNT_ID: Boolean(env.CLOUDFLARE_ACCOUNT_ID?.trim()),
      };
      return sendJson(res, 200, {
        ready: resolved.ready,
        source: resolved.source,
        provider: resolved.provider,
        providerLabel: resolved.providerLabel,
        model: resolved.model,
        configuredProviders: resolved.configuredProviders || [],
        models: Object.fromEntries((resolved.configuredProviders || []).map(id =>
          [id, buildEnvProviderConfig(env, id, resolved.configuredProviders).model])),
        envPresent,
      });
    }

    if (req.method === 'POST' && (pathname === '/api/ai-complete' || pathname === '/api/test-connection')) {
      const now = Date.now();
      if (now - windowStart >= 60000) {
        windowStart = now;
        requests = 0;
      }
      const limit = Number(env.MOCKFORGE_REQUESTS_PER_MINUTE);
      if (++requests > (Number.isSafeInteger(limit) && limit > 0 ? limit : 60)) {
        const retryAfterMs = windowStart + 60000 - now;
        res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
        return sendJson(res, 429, { ok: false, error: 'Server request limit reached. Try again shortly.',
          code: 'PROXY_LIMIT', retryable: true, retryAfterMs });
      }
      try {
        const body = await readJsonBody(req);
        const override = body?.providerOverride ?? null;
        if (override !== null && (!Object.hasOwn(PROVIDER_LABELS, override.provider) ||
            (override.provider !== 'custom' && override.provider !== 'ollama' &&
             !override.useEnvKey && !override.apiKey?.trim()))) {
          return sendJson(res, 400, { ok: false, error: 'Specify a valid provider and credentials.' });
        }
        const resolved = resolveServerProvider(env, override);
        resolved.scheduled = Boolean(override && body.scheduled);
        resolved.promptOnlyJson = resolved.scheduled && body.promptOnlyJson === true;
        // Explicit provider selection and connection tests must stay pinned.
        const allowFallback = override === null && pathname === '/api/ai-complete';

        const prompt =
          pathname === '/api/test-connection'
            ? 'Reply with valid JSON: {"status":"ok","message":"Connected"}'
            : String(body.prompt || '');

        if (!prompt.trim()) {
          return sendJson(res, 400, { ok: false, error: 'Prompt is required.' });
        }

        // Node http.IncomingMessage has no .signal. Abort upstream fetches when
        // the client disconnects (res 'close') so retries/fallbacks don't run
        // in the background after Stop Generation.
        const abortController = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) abortController.abort();
        });

        const { text, resolved: usedProvider } = await callWithEnvFallback(
          env,
          resolved,
          prompt,
          body.expectJson !== false,
          abortController.signal,
          allowFallback,
          // Single per-request deadline budget: 240s leaves 60s buffer under
          // Vercel's 300s serverless limit so retries/fallbacks can't overrun.
          Date.now() + 240000,
        );
        return sendJson(res, 200, {
          ok: true,
          text,
          provider: usedProvider.provider,
          providerLabel: usedProvider.providerLabel,
          model: usedProvider.model,
          source: usedProvider.source,
        });
      } catch (err) {
        let classified;
        if (err.code && err.retryable !== undefined) {
          classified = {
            code: err.code,
            retryable: err.retryable,
            retryAfterMs: err.retryAfterMs,
          };
        } else {
          classified = classifyUpstreamError(
            err.status ?? null,
            err instanceof Error ? err.message : 'Server AI call failed',
          );
        }
        const statusMap = {
          [UpstreamErrorCode.AUTH_ERROR]: 401,
          [UpstreamErrorCode.NO_CREDITS]: 402,
          [UpstreamErrorCode.RATE_LIMITED]: 429,
          [UpstreamErrorCode.MODEL_RETIRED]: 404,
          [UpstreamErrorCode.UNSUPPORTED_PARAM]: 400,
          [UpstreamErrorCode.INVALID_OUTPUT]: 502,
          [UpstreamErrorCode.TIMEOUT]: 504,
          [UpstreamErrorCode.NETWORK]: 503,
        };
        const status = statusMap[classified.code] ?? 500;
        if (classified.retryAfterMs) res.setHeader('Retry-After', String(Math.ceil(classified.retryAfterMs / 1000)));
        return sendJson(res, status, {
          ok: false,
          error: err instanceof Error ? err.message : 'Server AI call failed',
          code: classified.code,
          retryable: classified.retryable,
          retryAfterMs: classified.retryAfterMs,
        });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'API route not found' });
  };
}
