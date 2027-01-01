import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAIMiddleware } from './aiProxy.mjs';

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
