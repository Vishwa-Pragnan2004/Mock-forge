import { generateTestWithAI } from '../src/lib/ai/generationEngine';
import { EXAM_PRESETS } from '../src/data/presets';
import { DEFAULT_AI_SETTINGS } from '../src/lib/storage';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { classifyUpstreamError, createAIMiddleware } from './aiProxy.mjs';

let middleware;
beforeEach(() => {
  for (const [key, value] of Object.entries({
    MOCKFORGE_ACCESS_TOKEN: 'example', MOCKFORGE_REQUESTS_PER_MINUTE: '60',
    AI_PROVIDER: 'auto', GROQ_API_KEY: 'dummy', GROQ_BASE_URL: 'https://groq.invalid',
    GEMINI_API_KEY: '', OLLAMA_ENABLED: 'true', OPENROUTER_API_KEY: '', NVIDIA_API_KEY: '',
    CLOUDFLARE_ACCOUNT_ID: '', CUSTOM_AI_MODEL: '', VERCEL: '',
  })) vi.stubEnv(key, value);
  middleware = createAIMiddleware('./__no_env__');
  vi.stubGlobal('fetch', vi.fn(async url => url.includes('groq.invalid')
    ? Response.json({ error: { message: 'Unauthorized' } }, { status: 401 })
    : Response.json({ choices: [{ message: { content: 'ok' } }] })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function request(url, providerOverride, headers = { authorization: 'Bearer example' }, remoteAddress = '192.0.2.1') {
  const req = { url, method: url === '/api/health' ? 'GET' : 'POST', headers,
    socket: { remoteAddress }, body: { prompt: 'test', providerOverride } };
  const res = { setHeader() {}, on() {}, end(raw) { this.body = JSON.parse(raw); } };
  await middleware(req, res, () => { throw new Error('route missed'); });
  return res;
}

it('protects health and completions, including on remote deployments without a token', async () => {
  expect((await request('/api/health', null, {})).statusCode).toBe(401);
  expect((await request('/api/ai-complete', null, {})).statusCode).toBe(401);
  vi.stubEnv('MOCKFORGE_ACCESS_TOKEN', '');
  const headers = { host: 'localhost:5173' };
  expect((await request('/api/health', null, headers)).statusCode).toBe(403);
  expect((await request('/api/health', null, headers, '::1')).statusCode).toBe(200);
  vi.stubEnv('VERCEL', '1');
  expect((await request('/api/health', null, headers, '::1')).statusCode).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['/api/test-connection', '/api/ai-complete'])('pins explicit env providers on %s', async url => {
  const res = await request(url, { provider: 'groq', useEnvKey: true });
  expect(res.statusCode).toBe(401);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps auto fallback for unpinned generation', async () => {
  expect((await request('/api/ai-complete')).body.provider).toBe('ollama');
});

it('shares one request budget across both POST routes', async () => {
  vi.stubEnv('MOCKFORGE_REQUESTS_PER_MINUTE', '1');
  const custom = { provider: 'custom', baseUrl: 'https://custom.invalid', model: 'test' };
  expect((await request('/api/test-connection', custom)).body.provider).toBe('custom');
  expect((await request('/api/ai-complete', custom)).statusCode).toBe(429);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('preserves Retry-After and prevents repeat upstream requests during cooldown', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Quota' } },
    { status: 429, headers: { 'Retry-After': '78' } })));
  const provider = { provider: 'groq', model: 'demo', apiKey: 'rate-test' };
  const first = await request('/api/ai-complete', provider);
  expect(first.statusCode).toBe(429);
  expect(first.body.retryAfterMs).toBe(78000);
  const next = await request('/api/test-connection', provider);
  expect(next.statusCode).toBe(429);
  expect(next.body.retryAfterMs).toBeGreaterThan(0);
  expect(fetch).toHaveBeenCalledOnce();
});

it('uses a short provider delay from a quota response body', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'Please try again in 2.5s.' } },
    { status: 429 })));
  const first = await request('/api/ai-complete', { provider: 'groq', model: 'demo', apiKey: 'body-delay' });
  expect(first.statusCode).toBe(429);
  expect(first.body.retryAfterMs).toBe(2500);
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps temporary outages separate from account quota', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 503, headers: { 'Retry-After': '9' } })));
  const first = await request('/api/ai-complete', { provider: 'groq', model: 'demo', apiKey: 'outage-test' });
  expect(first.statusCode).toBe(503);
  expect(first.body).toMatchObject({ code: 'NETWORK', retryAfterMs: 9000 });
  expect(fetch).toHaveBeenCalledOnce();
});

// Exercise the real queue, proxy, prompt builder and parser. Only the upstream
// HTTP response is synthetic, so we can assert the actual payload per call.
it('recovers Groq JSON validation errors on the 65-question GATE CS preset', async () => {
  const bp = EXAM_PRESETS.find(b => b.id === 'preset-gate-cs');
  const settings = structuredClone(DEFAULT_AI_SETTINGS);
  settings.activeProvider = 'groq';
  settings.providers.groq.apiKey = 'gate-test';
  const requests = [];
  const statuses = [];
  const proxyErrors = [];
  vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === '/api/ai-complete') {
      const req = { url, method: 'POST', headers: { authorization: 'Bearer example' }, body };
      const res = { setHeader() {}, on() {}, end(raw) { this.body = JSON.parse(raw); } };
      await middleware(req, res);
      if (!res.body.ok) proxyErrors.push(res.body);
      return Response.json(res.body, { status: res.statusCode });
    }
    const prompt = body.messages.at(-1).content;
    const count = Number(prompt.match(/Total Questions to Output: (\d+)/)[1]);
    const example = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1)).questions[0];
    requests.push({ count, format: body.response_format, type: example.type });
    if (requests.length === 1) return Response.json({ error: {
      message: "Failed to generate JSON. Please adjust your prompt. See 'failed_generation' for more details.",
      code: 'json_validate_failed', failed_generation: 'private malformed completion',
    } }, { status: 400 });
    const questions = Array.from({ length: count }, (_, i) => ({
      ...example, prompt: 'Question ' + requests.length + '.' + i,
    }));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ questions }) } }] });
  });
  const result = await generateTestWithAI(bp, settings, 'GATE', {
    allowedProviders: ['groq'], onSnapshot: run => statuses.push(run.rows[0].state),
  });
  expect(proxyErrors).toHaveLength(1);
  expect(proxyErrors[0]).toMatchObject({ code: 'INVALID_OUTPUT', retryable: true });
  expect(JSON.stringify(proxyErrors)).not.toContain('private malformed completion');
  expect(statuses).toContain('Retrying');
  expect(statuses).not.toContain('Unavailable');
  expect(requests[0]).toMatchObject({ count: 4, format: { type: 'json_object' } });
  expect(requests[1].count).toBeLessThan(requests[0].count);
  expect(requests.slice(1).every(r => !r.format)).toBe(true);
  expect(requests.every(r => r.count <= 6)).toBe(true);
  expect(result.complete).toBe(true);
  expect(result.test.sections.map(s => s.questions.length)).toEqual([10, 55]);
  const core = result.test.sections[1].questions;
  expect(['single_mcq', 'multi_mcq', 'numerical'].map(type =>
    core.filter(q => q.type === type).length)).toEqual([30, 10, 15]);
});

it('distinguishes JSON generation failures from request configuration errors', () => {
  expect(classifyUpstreamError(400, 'Failed to generate JSON. Please adjust your prompt.'))
    .toMatchObject({ code: 'INVALID_OUTPUT', retryable: true });
  expect(classifyUpstreamError(400, 'Unsupported parameter'))
    .toMatchObject({ code: 'UNSUPPORTED_PARAM', retryable: false });
});

it.each(['nvidia', 'openrouter'])('allows a slow %s batch past the old 45s deadline', async provider => {
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  const prompts = [];
  const settings = structuredClone(DEFAULT_AI_SETTINGS);
  settings.activeProvider = provider;
  settings.providers[provider].apiKey = 'slow-test';
  const bp = structuredClone(EXAM_PRESETS.find(b => b.id === 'preset-gate-cs'));
  bp.sections = [bp.sections[1]];
  bp.sections[0].questionMix = [{ ...bp.sections[0].questionMix[2], count: 3 }];
  vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === '/api/ai-complete') {
      const req = { url, method: 'POST', headers: { authorization: 'Bearer example' }, body };
      const res = { setHeader() {}, on() {}, end(raw) { this.body = JSON.parse(raw); } };
      await middleware(req, res);
      return Response.json(res.body, { status: res.statusCode });
    }
    const prompt = body.messages.at(-1).content;
    prompts.push(prompt);
    const count = Number(prompt.match(/Total Questions to Output: (\d+)/)[1]);
    const questions = Array.from({ length: count }, (_, i) => ({
      type: 'numerical', numericalAnswer: 5, prompt: 'Compute ' + prompts.length + '.' + i,
    }));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ questions }) } }] });
  });
  try {
    const result = await generateTestWithAI(bp, settings, 'Slow', { allowedProviders: [provider] });
    expect(result.complete).toBe(true);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain('Total Questions to Output: 1');
    expect(prompts[1]).toContain('Total Questions to Output: 2');
    expect(prompts[0]).toContain('"type":"numerical"');
    expect(prompts[0]).not.toContain('single_mcq');
    expect(prompts[0].length).toBeLessThan(1500);
    expect(timeout).toHaveBeenCalledWith(75000);
    expect(timeout).toHaveBeenCalledWith(85000);
  } finally { timeout.mockRestore(); }
});
