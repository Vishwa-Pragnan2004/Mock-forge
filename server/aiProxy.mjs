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
// Ordered light/fast first, then the heavier 550B as a last resort.
const NVIDIA_MODEL_FALLBACKS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3-ultra-550b-a55b',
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
      const configured = detectConfiguredProviders(env);
      if (configured.includes(p)) {
        return buildEnvProviderConfig(env, p, configured, override.model);
      }
      throw new Error(
        `${PROVIDER_LABELS[p] || p} is not configured in server .env. ` +
        `Set ${p.toUpperCase()}_API_KEY (or provide a key in AI Settings).`,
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
      return {
        ready: true,
        source: 'client',
        provider: p,
        providerLabel: PROVIDER_LABELS[p] || 'AI Provider',
        apiKey: (override.apiKey || '').trim(),
        model: override.model.trim(),
        baseUrl: (override.baseUrl || DEFAULT_URLS[p] || '').trim(),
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
    cloudflare:
      env.CLOUDFLARE_BASE_URL ||
      DEFAULT_URLS.cloudflare.replace(
        '{ACCOUNT_ID}',
        env.CLOUDFLARE_ACCOUNT_ID || '',
      ),
  };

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

async function callUpstreamAI(config, prompt, expectJson, signal) {
  if (!config.ready) {
    throw new Error(
      'AI engine is not configured yet. Add GEMINI_API_KEY or GROQ_API_KEY in .env (or configure a key in AI Settings).',
    );
  }
  validateProviderKeyMismatch(config.provider, config.apiKey);

  const maxAttempts = 3;
  let lastErr = null;

  // Combine the caller's abort signal (from the client fetch) with the
  // per-request timeout so cancelling generation also stops the upstream call.
  // 45s per attempt, 3 attempts (~140s with sleeps) fits within Vercel's
  // 300s serverless function limit; local Node has no limit. Created per-attempt
  // so each retry gets a fresh timeout window.

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const timeoutSignal = AbortSignal.timeout(45000);
    const fetchSignal = signal
      ? AbortSignal.any([timeoutSignal, signal])
      : timeoutSignal;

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

          const data = await res.json().catch(() => ({}));
          if (res.status === 429 || res.status === 503) {
            // Rate-limited / overloaded for THIS model — advance to the next
            // fallback model (each model has its own quota) instead of
            // retrying the same one. The outer loop adds backoff if all fail.
            lastModelErr = new Error(
              data?.error?.message || `Gemini API error (${res.status})`,
            );
            continue;
          }
          if (!res.ok) {
            lastModelErr = new Error(
              data?.error?.message || `Gemini API error (${res.status})`,
            );
            throw lastModelErr;
          }
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!text) {
            lastModelErr = new Error('Gemini returned an empty response.');
            continue;
          }
          return { text, model };
        }
        if (lastModelErr) throw lastModelErr;
        throw new Error('Gemini returned no response.');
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
        const url = `${base}/${model}`;
        const headers = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        };

        const body = {
          prompt: expectJson
            ? `You are an expert competitive exam paper setter. Return strictly valid JSON only.\n\nUser: ${prompt}\n\nAssistant:`
            : `You are a helpful academic verification assistant.\n\nUser: ${prompt}\n\nAssistant:`,
        };
        if (expectJson) {
          body.max_tokens = 4000;
        }

        let lastModelErr = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const timeoutSignal = AbortSignal.timeout(45000);
          const cfFetchSignal = signal
            ? AbortSignal.any([timeoutSignal, signal])
            : timeoutSignal;

          try {
            const res = await fetch(url, {
              method: 'POST',
              signal: cfFetchSignal,
              headers,
              body: JSON.stringify(body),
            });

            const data = await res.json().catch(() => ({}));
            if (res.status === 429 || res.status === 503) {
              lastModelErr = new Error(
                data?.error?.message || `Cloudflare Workers AI error (${res.status})`,
              );
              if (attempt < maxAttempts - 1) {
                await sleep(1500 * (attempt + 1));
                continue;
              }
              throw lastModelErr;
            }
            if (!res.ok) {
              const cfMsg = data?.errors?.[0]?.message || data?.error?.message || '';
              lastModelErr = new Error(
                cfMsg
                  ? `Cloudflare Workers AI error (${res.status}): ${cfMsg}`
                  : `Cloudflare Workers AI error (${res.status})`,
              );
              throw lastModelErr;
            }
            const text = data?.result?.response;
            if (!text) {
              lastModelErr = new Error('Cloudflare Workers AI returned an empty response.');
              if (attempt < maxAttempts - 1) {
                await sleep(1500 * (attempt + 1));
                continue;
              }
              throw lastModelErr;
            }
            return { text, model };
          } catch (err) {
            lastModelErr = err instanceof Error ? err : new Error('Cloudflare Workers AI request failed');
            if (signal?.aborted) {
              throw lastModelErr;
            }
            if (
              attempt < maxAttempts - 1 &&
              /429|503|high demand|rate|timeout|fetch|ECONNREFUSED|ECONNRESET/i.test(
                lastModelErr.message,
              )
            ) {
              await sleep(1500 * (attempt + 1));
              continue;
            }
            throw lastModelErr;
          }
        }
        if (lastModelErr) throw lastModelErr;
        throw new Error('Cloudflare Workers AI returned no response.');
      }

      // OpenAI-compatible path (Groq, OpenRouter, Ollama, Custom)
      const base = config.baseUrl.replace(/\/+$/, '');
      const url = `${base}/chat/completions`;
      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
      if (config.provider === 'openrouter') {
        headers['HTTP-Referer'] = 'http://localhost:5173';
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
      // will never succeed — skip them entirely instead of burning attempts.
      if (config.provider === 'openrouter') {
        const freeModels = modelList.filter(
          (m) => m.endsWith(':free') || m === 'openrouter/free',
        );
        if (freeModels.length === 0) {
          throw new Error(
            'OpenRouter requires a free model (:free suffix). Set OPENROUTER_MODEL to e.g. meta-llama/llama-3.2-3b-instruct:free in .env or AI Settings.',
          );
        }
        modelList.length = 0;
        modelList.push(...freeModels);
      }

      let lastModelErr = null;
      for (const model of modelList) {
        const body = {
          model,
          temperature: 0.4,
          messages: [
            {
              role: 'system',
              content: expectJson
                ? 'You are an expert competitive exam paper setter. Return strictly valid JSON only.'
                : 'You are a helpful academic verification assistant.',
            },
            { role: 'user', content: prompt },
          ],
        };
        if (expectJson && (config.provider === 'groq' || config.provider === 'ollama' || config.provider === 'nvidia')) {
          body.response_format = { type: 'json_object' };
        }
        // Bound output so responses finish cleanly instead of being truncated
        // mid-JSON. Reasoning models need extra headroom.
        if (expectJson) {
          body.max_tokens = 4000;
        }

        const res = await fetch(url, {
          method: 'POST',
          signal: fetchSignal,
          headers,
          body: JSON.stringify(body),
        });

        const data = await res.json().catch(() => ({}));
        if (res.status === 429 || res.status === 503) {
          // Advance to the next fallback model (own quota) rather than
          // retrying the same one; outer loop handles backoff if all fail.
          lastModelErr = new Error(
            data?.error?.message || `${config.providerLabel} error (${res.status})`,
          );
          if (fallbackModels.length > 0) continue;
          if (attempt < maxAttempts - 1) {
            await sleep(1500 * (attempt + 1));
            continue;
          }
          throw lastModelErr;
        }
        if (!res.ok) {
          const msg = data?.error?.message || `${config.providerLabel} error (${res.status})`;
          if (config.provider === 'openrouter' && res.status === 401) {
            throw new Error(
              `${msg}. Verify that you pasted a valid OpenRouter key (starts with sk-or-) and not a Groq/Gemini key.`,
            );
          }
          lastModelErr = new Error(msg);
          if (fallbackModels.length > 0) continue;
          throw lastModelErr;
        }
        const text = data?.choices?.[0]?.message?.content;
        if (!text) {
          lastModelErr = new Error('AI provider returned an empty response.');
          if (fallbackModels.length > 0) continue;
          throw lastModelErr;
        }
        return { text, model };
      }
      if (lastModelErr) throw lastModelErr;
      throw new Error('AI provider returned no response.');
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('AI request failed');
      // Don't retry if the client aborted the request (signal already dead)
      if (signal?.aborted) {
        throw lastErr;
      }
      // Retry only transient errors: 429/503 (rate limited), network failures,
      // timeouts. 400/404/410 (bad request, retired model) and 401/403 (auth)
      // won't succeed on retry with the same key/config.
      if (
        attempt < maxAttempts - 1 &&
        /429|503|high demand|rate|timeout|fetch|ECONNREFUSED|ECONNRESET/i.test(
          lastErr.message,
        )
      ) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      throw lastErr;
    }
  }

  throw lastErr || new Error('AI request failed');
}

async function callWithEnvFallback(env, resolved, prompt, expectJson, signal, allowFallback = true) {
  try {
    const { text, model } = await callUpstreamAI(resolved, prompt, expectJson, signal);
    return { text, resolved: { ...resolved, model } };
  } catch (primaryErr) {
    if (!allowFallback) throw primaryErr;

    const isAutoEnv =
      resolved.source === 'env' &&
      (env.AI_PROVIDER || 'auto').toLowerCase().trim() === 'auto' &&
      Array.isArray(resolved.configuredProviders) &&
      resolved.configuredProviders.length > 1;

    if (!isAutoEnv) throw primaryErr;

    for (const alt of resolved.configuredProviders) {
      if (alt === resolved.provider) continue;
      const altConfig = buildEnvProviderConfig(env, alt, resolved.configuredProviders);
      try {
        const { text, model } = await callUpstreamAI(altConfig, prompt, expectJson, signal);
        return { text, resolved: { ...altConfig, model } };
      } catch {
        // Try next configured fallback provider
      }
    }
    throw primaryErr;
  }
}

function readJsonBody(req) {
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

export function createAIMiddleware(rootDir = process.cwd()) {
  return async function aiMiddleware(req, res, next) {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/')) {
      return next();
    }

    const env = loadEnvConfig(rootDir);

    if (req.method === 'GET' && pathname === '/api/health') {
      const resolved = resolveServerProvider(env, null);
      // Non-sensitive diagnostic: which key env vars are present (booleans
      // only, never the secret values) so "no keys" issues are debuggable.
      const envPresent = {
        GEMINI_API_KEY: Boolean(env.GEMINI_API_KEY?.trim()),
        GROQ_API_KEY: Boolean(env.GROQ_API_KEY?.trim()),
        OPENROUTER_API_KEY: Boolean(env.OPENROUTER_API_KEY?.trim()),
        NVIDIA_API_KEY: Boolean(env.NVIDIA_API_KEY?.trim()),
      };
      return sendJson(res, 200, {
        ready: resolved.ready,
        source: resolved.source,
        provider: resolved.provider,
        providerLabel: resolved.providerLabel,
        model: resolved.model,
        configuredProviders: resolved.configuredProviders || [],
        envPresent,
      });
    }

    if (req.method === 'POST' && (pathname === '/api/ai-complete' || pathname === '/api/test-connection')) {
      try {
        const body = await readJsonBody(req);
        const override = body.providerOverride || null;
        // Prefer server .env when configured unless the user specifically passes an override
        const serverResolved = resolveServerProvider(env, null);
        const hasOverride =
          override &&
          (override.apiKey ||
            override.useEnvKey ||
            override.provider === 'ollama' ||
            override.provider === 'custom');
        const resolved = hasOverride
          ? resolveServerProvider(env, override)
          : serverResolved;

        const prompt =
          pathname === '/api/test-connection'
            ? 'Reply with valid JSON: {"status":"ok","message":"Connected"}'
            : String(body.prompt || '');

        if (!prompt.trim()) {
          return sendJson(res, 400, { ok: false, error: 'Prompt is required.' });
        }

        const { text, resolved: usedProvider } = await callWithEnvFallback(
          env,
          resolved,
          prompt,
          body.expectJson !== false,
          req.signal ?? undefined,
          !hasOverride,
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
        return sendJson(res, 500, {
          ok: false,
          error: err instanceof Error ? err.message : 'Server AI call failed',
        });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'API route not found' });
  };
}
