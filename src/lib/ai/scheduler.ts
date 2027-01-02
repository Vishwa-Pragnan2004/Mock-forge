import type { AIProviderId } from '../../types/exam';
import { AI_PROVIDER_META, type ProviderCandidate, type ServerAIError } from './providerManager';

export const modes = {
  smart: ['Smart Auto', 'Adapt batch sizes to speed and reliability.'],
  fast: ['Fast', 'Start more providers and back up slow requests sooner.'],
  quality: ['Quality', 'Use small batches and double-check answer keys.'],
  economy: ['Economy', 'One request at a time, with no speculative calls.'],
  manual: ['Manual', 'Only use the providers you select below.'],
} as const;
export type GenerationMode = keyof typeof modes;
export type ProviderState = 'Configured' | 'Verified' | 'Generating' | 'Verifying' | 'Retrying' | 'Cooldown' | 'Unavailable';
export interface ProviderStats {
  provider: AIProviderId;
  label: string;
  model: string;
  state: ProviderState;
  calls: number;
  failures: number;
  completed: number;
  elapsed: number;
  produced: number;
  duplicates: number;
  invalid: number;
  limits: number;
  batch: number;
  until: number;
  started?: number;
  task?: string;
  note?: string;
}

// Only keep recent observations in this tab. A changed model, endpoint or key
// should not inherit a previous configuration's failed connection.
const recent = new Map<AIProviderId, { candidate: ProviderCandidate; expires: number; state: ProviderState; note?: string }>();
export function remember(c: ProviderCandidate, state: ProviderState, until = Date.now() + 300000, note?: string) {
  recent.set(c.id, { candidate: c, state, expires: until, note });
}
export function healthOf(c: ProviderCandidate) {
  const item = recent.get(c.id);
  if (item && item.expires > Date.now() && item.candidate.model === c.model &&
    JSON.stringify(item.candidate.override) === JSON.stringify(c.override)) return item;
  return undefined;
}

export function batchLimit(id: AIProviderId, mode: GenerationMode) {
  const max = id === 'nvidia' || id === 'openrouter' ? 2 :
    id === 'groq' ? 6 : id === 'cloudflare' ? 10 : 15;
  return mode === 'quality' ? Math.min(max, 4) : max;
}

export function initialStats(c: ProviderCandidate, mode: GenerationMode, retry: boolean): ProviderStats {
  const cached = healthOf(c);
  const max = batchLimit(c.id, mode);
  const state = cached?.state === 'Unavailable' && retry ? 'Configured' : cached?.state ?? 'Configured';
  return {
    provider: c.id, model: c.model, label: AI_PROVIDER_META[c.id].label, state,
    calls: 0, completed: 0, failures: 0, elapsed: 0, produced: 0, duplicates: 0, invalid: 0, limits: 0,
    until: state === 'Cooldown' || state === 'Retrying' ? cached!.expires : 0,
    note: state === 'Configured' ? undefined : cached?.note,
    batch: Math.min(max, c.id === 'groq' ? 4 : max === 2 ? 1 : mode === 'economy' ? max : 8),
  };
}

export function priority(row: ProviderStats) {
  if (!row.completed) return 1;
  const reliability = (row.completed - row.failures) / row.completed;
  const throughput = row.produced / Math.max(1, row.elapsed / 1000);
  return throughput * reliability / (1 + row.limits + row.invalid / row.completed);
}

export function isPermanent(error: ServerAIError) {
  if (error.code === 'INVALID_OUTPUT') return false;
  return ['AUTH_ERROR', 'NO_CREDITS', 'MODEL_RETIRED', 'UNSUPPORTED_PARAM'].includes(error.code ?? '') ||
    [400, 401, 402, 403, 404].includes(error.status ?? 0);
}

export function fail(row: ProviderStats, error: ServerAIError, streak: number, requested = row.batch) {
  row.note = error.message.slice(0, 180);
  if (error.code === 'PROXY_LIMIT') {
    row.state = 'Cooldown';
    row.until = Date.now() + (error.retryAfterMs ?? 60000);
    return;
  }
  row.failures++;
  const limited = error.code === 'RATE_LIMITED' || error.status === 429;
  if (limited) row.limits++;
  else row.batch = Math.max(1, Math.floor(Math.min(requested, row.batch) / 2));
  if (isPermanent(error) || (streak >= 3 && !limited && !error.retryAfterMs)) {
    row.state = 'Unavailable';
    row.until = 0;
    return;
  }
  if (error.code === 'INVALID_OUTPUT') {
    row.note = 'Invalid JSON. Retrying with a compact prompt and up to ' + row.batch +
      (row.batch === 1 ? ' question.' : ' questions.');
  }
  const delay = error.retryAfterMs ?? (limited ? 60000 : (750 + Math.random() * 500) * 2 ** (streak - 1));
  row.until = Date.now() + Math.max(500, delay);
  row.state = limited ? 'Cooldown' : 'Retrying';
}
