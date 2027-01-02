import { expect, it } from 'vitest';
import { summarize, outcomeOf, type Measurement } from '../ai/performance';
import { fail, initialStats } from '../ai/scheduler';

const base: Measurement = {
  time: 1, provider: 'groq', model: 'test', elapsed: 10000,
  accepted: 4, outcome: 'accepted', invalid: 0, duplicates: 0,
};

it('ranks output using all measured time and excludes the shared budget', () => {
  const history: Measurement[] = [
    base, { ...base, model: 'second', accepted: 0, outcome: 'limited' },
    { ...base, elapsed: 50000, accepted: 0, outcome: 'proxy' },
  ];
  expect(summarize(history)[0]).toMatchObject({ calls: 2, accepted: 4, reliability: 50, rate: 12, average: 10 });
  expect(summarize(history, true)).toHaveLength(2);
  expect(summarize(history, true)[1].reasons.limited).toBe(1);
});

it('reports rejected items and duplicate-only calls separately', () => {
  expect(outcomeOf(new Error(), 1, 0)).toBe('invalid');
  expect(outcomeOf(new Error(), 0, 1)).toBe('duplicates');
  expect(outcomeOf(Object.assign(new Error(), { code: 'PROXY_LIMIT', status: 429 }), 0, 0)).toBe('proxy');
});

it('keeps retries distinct from quotas and does not shrink batches on shared limits', () => {
  const row = initialStats({ id: 'groq', model: 'test', override: null }, 'smart', true);
  expect(row.batch).toBe(4);
  fail(row, new Error('No valid questions'), 1);
  expect(row).toMatchObject({ state: 'Retrying', batch: 2, failures: 1, limits: 0 });
  fail(row, Object.assign(new Error(), { code: 'PROXY_LIMIT', retryAfterMs: 1000 }), 1);
  expect(row).toMatchObject({ state: 'Cooldown', batch: 2, failures: 1, limits: 0 });
  fail(row, Object.assign(new Error(), { status: 429, retryAfterMs: 6000 }), 3);
  expect(row).toMatchObject({ state: 'Cooldown', limits: 1 });
  expect(row.until - Date.now()).toBeGreaterThan(5500);
});

it('shrinks the actual failed batch even when the provider could take more', () => {
  const row = initialStats({ id: 'groq', model: 'recovery', override: null }, 'smart', true);
  fail(row, Object.assign(new Error(), { code: 'INVALID_OUTPUT', status: 400 }), 1, 2);
  expect(row).toMatchObject({ batch: 1, state: 'Retrying', limits: 0 });
});
