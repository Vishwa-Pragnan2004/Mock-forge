import type { AIProviderId, GeneratedTest } from '../../types/exam';
import type { ServerAIError } from './providerManager';

export type Outcome = 'accepted' | 'limited' | 'proxy' | 'invalid' | 'duplicates' | 'connection' | 'configuration' | 'other';
export interface Measurement {
  provider: AIProviderId;
  model: string;
  time: number;
  elapsed: number;
  accepted: number;
  invalid: number;
  duplicates: number;
  outcome: Outcome;
}

export function outcomeOf(error: ServerAIError, invalid: number, duplicates: number): Outcome {
  if (error.code === 'PROXY_LIMIT') return 'proxy';
  if (error.code === 'RATE_LIMITED' || error.status === 429) return 'limited';
  if (invalid) return 'invalid';
  if (duplicates) return 'duplicates';
  if (error.code === 'TIMEOUT' || error.code === 'NETWORK' || error.name === 'TimeoutError' || error instanceof TypeError)
    return 'connection';
  if ([400, 401, 402, 403, 404].includes(error.status ?? 0)) return 'configuration';
  return 'other';
}

const limit = 2000;
let database: Promise<IDBDatabase> | undefined;
async function openHistory() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mockforge-performance', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('requests', { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Only numeric counters, a fixed outcome category and provider/model identifiers.
export async function recordMeasurement(measurement: Measurement) {
  if (typeof indexedDB === 'undefined') return;
  try {
    const tx = (await openHistory()).transaction('requests', 'readwrite');
    const store = tx.objectStore('requests');
    const write = store.add(measurement);
    write.onsuccess = () => {
      const key = Number(write.result);
      if (key > limit) store.delete(IDBKeyRange.upperBound(key - limit));
    };
  } catch {
    // Diagnostics must never block or invalidate generated questions.
  }
}

export async function historyRequests(clear = false): Promise<Measurement[]> {
  const tx = (await openHistory()).transaction('requests', clear ? 'readwrite' : 'readonly');
  const store = tx.objectStore('requests');
  if (clear) store.clear();
  const request = store.getAll();
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

function empty(provider: AIProviderId, model: string) {
  const reasons: Record<Outcome, number> = {
    accepted: 0, limited: 0, proxy: 0, invalid: 0, duplicates: 0, connection: 0, configuration: 0, other: 0,
  };
  return { provider, model, calls: 0, elapsed: 0, accepted: 0, invalid: 0, duplicates: 0, reasons };
}

export function summarize(history: Measurement[], byModel = false) {
  const groups = new Map<string, ReturnType<typeof empty>>();
  for (const m of history) {
    if (m.outcome === 'proxy') continue;
    const key = byModel ? m.provider + '/' + m.model : m.provider;
    const group = groups.get(key) ?? empty(m.provider, byModel ? m.model : '');
    group.calls++;
    group.accepted += m.accepted;
    group.elapsed += m.elapsed;
    group.invalid += m.invalid;
    group.duplicates += m.duplicates;
    group.reasons[m.outcome]++;
    groups.set(key, group);
  }
  return Array.from(groups.values(), g => ({
    ...g,
    rate: g.accepted * 60000 / Math.max(1, g.elapsed),
    reliability: g.reasons.accepted * 100 / g.calls,
    average: g.elapsed / g.calls / 1000,
    failures: g.calls - g.reasons.accepted,
  }));
}

// Older papers contain attribution but no trustworthy request durations.
export function libraryCounts(tests: GeneratedTest[]) {
  const counts = new Map<AIProviderId, number>();
  for (const test of tests) for (const s of test.sections) for (const q of s.questions) {
    if (q.sourceProvider) counts.set(q.sourceProvider, (counts.get(q.sourceProvider) ?? 0) + 1);
  }
  return Array.from(counts, ([provider, count]) => ({ provider, count })).sort((a, b) => b.count - a.count);
}
