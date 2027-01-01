import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { AI_PROVIDER_META, getAccessToken, setAccessToken, testAIConnection } from '../lib/aiClients';
import type { AIProviderId, AIProviderSettings } from '../types/exam';

interface AISettingsPageProps {
  settings: AIProviderSettings;
  onSave: (next: AIProviderSettings) => void;
  onBack: () => void;
}

const PROVIDER_ORDER: AIProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'nvidia',
  'ollama',
  'custom',
  'cloudflare',
];

function detectKeyProvider(apiKey: string): AIProviderId | null {
  const trimmed = apiKey.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('gsk_')) return 'groq';
  if (trimmed.startsWith('sk-or-')) return 'openrouter';
  if (trimmed.startsWith('nvapi-')) return 'nvidia';
  if (trimmed.startsWith('AIza') || trimmed.startsWith('AQ.')) return 'gemini';
  return null;
}

/**
 * Full-page AI provider configuration view for browser-side key overrides and connection testing.
 */
export function AISettingsPage({
  settings,
  onSave,
  onBack,
}: AISettingsPageProps) {
  const [draft, setDraft] = useState<AIProviderSettings>(() =>
    structuredClone(settings),
  );
  const [token, setToken] = useState(getAccessToken);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const activeMeta = AI_PROVIDER_META[draft.activeProvider];
  const activeCfg = draft.providers[draft.activeProvider];
  const detectedKeyProvider = detectKeyProvider(activeCfg.apiKey);
  const keyMismatchProvider =
    detectedKeyProvider && detectedKeyProvider !== draft.activeProvider
      ? detectedKeyProvider
      : null;

  const handleMoveKeyToProvider = (targetProvider: AIProviderId) => {
    const keyToMove = activeCfg.apiKey.trim();
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      activeProvider: targetProvider,
      providers: {
        ...prev.providers,
        [prev.activeProvider]: {
          ...prev.providers[prev.activeProvider],
          apiKey: '',
        },
        [targetProvider]: {
          ...prev.providers[targetProvider],
          apiKey: keyToMove,
        },
      },
    }));
  };

  const updateProviderField = (
    field: 'apiKey' | 'model' | 'baseUrl',
    value: string,
  ) => {
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [prev.activeProvider]: {
          ...prev.providers[prev.activeProvider],
          [field]: value,
        },
      },
    }));
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const reply = await testAIConnection(draft, token);
      setTestResult({
        ok: true,
        message: `Connected successfully! Response: ${reply}`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    setAccessToken(token);
    onSave(draft);
    onBack();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Free AI Provider Settings
            </h1>
            <p className="text-xs text-slate-500">
              Keys and access tokens clear on reload. Save provider keys on the server for persistent use.
            </p>
          </div>
        </div>

        <div className="space-y-5 p-6">
          <label className="block text-sm font-semibold text-slate-700">
            Server access token
            <input
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
              type="password"
              autoComplete="off"
              placeholder="Leave blank for a local server without a token"
              value={token}
              onChange={e => { setToken(e.target.value); setTestResult(null); }}
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              For remote access, enter the token configured by the server owner and save settings.
            </span>
          </label>
          {/* Provider Selector */}
          <div>
            <label className="mb-2 block text-xs font-semibold tracking-wider text-slate-500 uppercase">
              Choose Free Provider
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PROVIDER_ORDER.map((pid) => {
                const meta = AI_PROVIDER_META[pid];
                const isSelected = draft.activeProvider === pid;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      setTestResult(null);
                      setDraft((prev) => ({ ...prev, activeProvider: pid }));
                    }}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {meta.label}
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        {meta.badge}
                      </span>
                    </div>
                    <span className="mt-1 text-xs text-slate-500">
                      {meta.freeNote}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Configuration fields */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-800">
                {activeMeta.label} Configuration
              </h2>
              {activeMeta.keyUrl && (
                <a
                  href={activeMeta.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                >
                  Get free API key <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                API Key{' '}
                {activeMeta.needsKey
                  ? '(Required for direct generation)'
                  : '(Optional)'}
              </label>
              <input
                type="password"
                value={activeCfg.apiKey}
                onChange={(e) => updateProviderField('apiKey', e.target.value)}
                placeholder={
                  activeMeta.needsKey
                    ? 'Paste your free API key here...'
                    : 'Not required for local Ollama'
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
              />
              {keyMismatchProvider && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <span>
                    This looks like a{' '}
                    <strong>{AI_PROVIDER_META[keyMismatchProvider].label}</strong>{' '}
                    key, not {activeMeta.label}.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleMoveKeyToProvider(keyMismatchProvider)}
                    className="rounded-md bg-amber-900 px-2.5 py-1 font-semibold text-white hover:bg-amber-800"
                  >
                    Switch to {AI_PROVIDER_META[keyMismatchProvider].label}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Model ID
                </label>
                <input
                  type="text"
                  value={activeCfg.model}
                  onChange={(e) => updateProviderField('model', e.target.value)}
                  placeholder="e.g. gemini-3.5-flash"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
                {activeMeta.suggestedModels.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {activeMeta.suggestedModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateProviderField('model', m)}
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                          activeCfg.model === m
                            ? 'bg-blue-600 text-white'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  API Base URL
                </label>
                <input
                  type="text"
                  value={activeCfg.baseUrl}
                  onChange={(e) =>
                    updateProviderField('baseUrl', e.target.value)
                  }
                  placeholder="https://..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3">
              <input
                type="checkbox"
                checked={draft.verifyAnswers}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    verifyAnswers: e.target.checked,
                  }))
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <div>
                <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Run extra Answer Verification Pass
                </span>
                <p className="text-xs text-slate-500">
                  Asks the AI to independently solve generated questions to catch faulty answer keys (uses 1 extra API call per section).
                </p>
              </div>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                )}
                Test Connection
              </button>

              {testResult && (
                <p
                  className={`flex-1 text-xs font-medium ${
                    testResult.ok ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {testResult.message}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200/70"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
