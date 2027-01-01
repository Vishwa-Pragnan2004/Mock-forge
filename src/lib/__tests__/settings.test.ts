import { afterEach, expect, it, vi } from 'vitest';
import { buildProviderCandidates, testAIConnection } from '../aiClients';
import { DEFAULT_AI_SETTINGS, loadAISettings, loadBlueprints, loadTests, saveAISettings, saveBlueprints, saveTests } from '../storage';
import { EXAM_PRESETS } from '../../data/presets';

afterEach(() => vi.unstubAllGlobals());

it('prioritizes the server preference unless the browser supplies an active key', () => {
  const settings = structuredClone(DEFAULT_AI_SETTINGS);
  const health = { ready: true, source: 'env', provider: 'groq', model: 'server',
    providerLabel: 'Groq', configuredProviders: ['gemini', 'groq'] } as const;
  const state = { ...health, configuredProviders: [...health.configuredProviders] };
  expect(buildProviderCandidates(settings, state).map(c => c.id)).toEqual(['groq', 'gemini']);
  settings.providers.gemini.apiKey = 'example';
  expect(buildProviderCandidates(settings, state)[0].id).toBe('gemini');
});

it('tests a keyless custom endpoint using the same override as generation', async () => {
  const settings = structuredClone(DEFAULT_AI_SETTINGS);
  settings.activeProvider = 'custom';
  settings.providers.custom = { baseUrl: 'https://custom.invalid', model: 'm', apiKey: '' };
  const mock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true, provider: 'custom' }));
  vi.stubGlobal('fetch', mock);
  await testAIConnection(settings, 'access');
  const init = mock.mock.calls[0][1];
  expect(init.headers).toMatchObject({ Authorization: 'Bearer access' });
  expect(JSON.parse(String(init.body)).providerOverride).toEqual(buildProviderCandidates(settings)[0].override);
});

it('removes legacy credentials, preserving preferences, edits and an empty library', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: store.get.bind(store), setItem: store.set.bind(store) });
  const settings = structuredClone(DEFAULT_AI_SETTINGS);
  settings.providers.groq.apiKey = 'secret';
  settings.providers.groq.model = 'my-model';
  store.set('mockforge_ai_settings_v1', JSON.stringify(settings));
  expect(loadAISettings().providers.groq).toMatchObject({ apiKey: '', model: 'my-model' });
  expect(store.get('mockforge_ai_settings_v1')).not.toContain('secret');
  saveAISettings(settings);
  expect(store.get('mockforge_ai_settings_v1')).not.toContain('secret');
  expect(settings.providers.groq.apiKey).toBe('secret');
  const edited = { ...EXAM_PRESETS[0], examGoal: '', totalTimeMinutes: 9 };
  saveBlueprints([edited]);
  expect(loadBlueprints()).toEqual([edited]);
  saveTests([]);
  expect(loadTests()).toEqual([]);
});
