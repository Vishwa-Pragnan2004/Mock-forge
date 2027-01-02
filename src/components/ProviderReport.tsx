import { useEffect, useState } from 'react';
import { ChartColumn, ChevronDown, Clock3, Gauge, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AI_PROVIDER_META } from '../lib/aiClients';
import { historyRequests, libraryCounts, summarize, type Measurement, type Outcome } from '../lib/ai/performance';
import type { AIProviderId, GeneratedTest } from '../types/exam';

const label = (id: AIProviderId) => AI_PROVIDER_META[id]?.label ?? id;
const reasons: Partial<Record<Outcome, string>> = {
  limited: 'Rate limit', configuration: 'Key, credits or settings', invalid: 'Invalid response',
  duplicates: 'Only duplicates', connection: 'Connection or timeout', other: 'Other errors',
};
const metrics = { rate: 'Questions/min', reliability: 'Success rate', average: 'Avg response', accepted: 'Accepted' };
const field = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700';
type Metric = keyof typeof metrics;

export function ProviderReport({ tests }: { tests: GeneratedTest[] }) {
  const [history, setHistory] = useState<Measurement[]>([]);
  const [now, setNow] = useState(Date.now);
  const [days, setDays] = useState(0);
  const [metric, setMetric] = useState<Metric>('rate');
  const [models, setModels] = useState(false);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  async function load(clear = false) {
    try {
      const data = await historyRequests(clear);
      setHistory(data);
      setNow(Date.now());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    historyRequests().then(data => {
      if (active) setHistory(data);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const visible = history.filter(m => !days || m.time >= now - days * 86400000);
  const blocked = visible.filter(m => m.outcome === 'proxy').length;
  const rows = summarize(visible, models).sort((a, b) =>
    (metric === 'average' ? a.average - b.average : b[metric] - a[metric]) || b.calls - a.calls);
  const eligible = rows.filter(r => r.calls >= 3 && r.accepted > 0);
  const fastest = [...eligible].sort((a,b) => b.rate - a.rate)[0];
  const reliable = [...eligible].sort((a,b) => b.reliability - a.reliability || b.calls - a.calls)[0];
  const maxRate = Math.max(1, ...rows.map(r => r.rate));
  const counts = libraryCounts(tests);
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  const name = (row: typeof rows[number]) => models ? row.model || label(row.provider) : label(row.provider);
  const tie = (key: 'rate' | 'reliability', best: typeof rows[number]) =>
    eligible.filter(r => r[key] === best[key]).length > 1 ? 'Joint lead' : name(best);

  return <div className="mx-auto max-w-5xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">API performance</h1>
        <p className="mt-1 text-sm text-slate-500">Question generation on this device</p>
      </div>
      <div className="flex items-center gap-2">
        <select aria-label="Report period" className={field} value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={0}>All recorded calls</option>
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
        <button aria-label="Refresh report" className={field} disabled={loading} onClick={() => { setLoading(true); void load(); }}>
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''}/>
        </button>
      </div>
    </div>
    {error && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Browser storage is unavailable. Allow site storage to keep request history.</p>}
    {blocked > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      The shared server limit blocked {blocked} {blocked === 1 ? 'request' : 'requests'}. These are excluded from provider rankings.
    </p>}
    {rows.length ? <>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { icon: Gauge, title: 'Highest output', value: fastest ? tie('rate', fastest) : 'Collecting data',
            sub: fastest ? fastest.rate.toFixed(1) + ' accepted questions/min' : 'Needs 3 calls and a valid question' },
          { icon: ShieldCheck, title: 'Most reliable', value: reliable ? tie('reliability', reliable) : 'Collecting data',
            sub: reliable ? reliable.reliability.toFixed(1) + '% successful calls' : 'Needs 3 calls and a valid question' },
          { icon: Clock3, title: 'Generation activity', value: (visible.length - blocked).toLocaleString() + ' calls',
            sub: rows.reduce((n,r) => n + r.accepted, 0) + ' questions accepted' },
        ].map(({ icon: Icon, title, value, sub }, i) =>
          <div key={title} className={'min-w-0 rounded-2xl border p-5 ' + (i ? 'border-slate-200 bg-white' : 'border-blue-900 bg-slate-950 text-white')}>
            <div className={'flex items-center gap-2 text-xs font-semibold ' + (i ? 'text-slate-500' : 'text-blue-200')}><Icon size={16}/>{title}</div>
            <div className="mt-3 break-words text-lg font-bold">{value}</div>
            <div className={'mt-1 text-xs ' + (i ? 'text-slate-500' : 'text-blue-200')}>{sub}</div>
          </div>)}
      </div>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
            {['Providers', 'Models'].map((title, i) =>
              <button key={title} aria-pressed={models === !!i} onClick={() => setModels(!!i)}
                className={'rounded-lg px-3 py-2 text-xs font-bold ' + (models === !!i ? 'bg-white text-blue-800 shadow-xs' : 'text-slate-500')}>{title}</button>)}
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-500">Rank by
            <select className={field} value={metric} onChange={e => setMetric(e.target.value as Metric)}>
              {Object.entries(metrics).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        </div>
        {rows.map((r, i) =>
          <details key={r.provider + r.model} className="group border-t border-slate-100">
            <summary className="flex cursor-pointer list-none items-center gap-3 py-4">
              <span className="hidden w-5 text-sm font-bold text-slate-400 sm:block">{i+1}</span>
              <div className="min-w-0 flex-1 md:grid md:grid-cols-[1fr_1.5fr] md:items-center md:gap-6">
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <h3 className="min-w-0 break-all text-sm font-bold">{name(r)}</h3>
                    <span className="text-xs text-slate-500">{r.calls} {r.calls === 1 ? 'call' : 'calls'}</span>
                  </div>
                  {models && <div className="text-xs text-slate-500">{label(r.provider)}</div>}
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-500" style={{ width: r.rate / maxRate * 100 + '%' }}/>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-1 md:mt-0">
                  {[[r.rate.toFixed(1), 'Q/min'], [Math.round(r.reliability) + '%', 'Success'], [r.average < 1 ? Math.round(r.average * 1000) + 'ms' : r.average.toFixed(1) + 's', 'Avg time'], [r.accepted, 'Accepted']].map(([value, title]) =>
                    <div key={title}><div className="text-sm font-bold tabular-nums">{value}</div><span className="text-[11px] text-slate-500">{title}</span></div>)}
                </div>
              </div>
              <ChevronDown size={16} className="shrink-0 text-slate-400 group-open:rotate-180"/>
            </summary>
            <div className="mb-4 space-y-2 rounded-xl bg-slate-50 p-4 text-xs text-slate-600">
              <p className="font-semibold">{r.reasons.accepted} successful &middot; {r.failures} unsuccessful &middot; {r.duplicates} duplicates removed &middot; {r.invalid} invalid items</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(reasons).map(([key, text]) => r.reasons[key as Outcome] > 0 &&
                  <span key={key} className="rounded-md bg-amber-100 px-2 py-1 text-amber-900">{text} &middot; {r.reasons[key as Outcome]}</span>)}
              </div>
            </div>
          </details>)}
        <p className="border-t border-slate-100 pt-4 text-xs leading-5 text-slate-500">
          Bars show accepted questions per minute of request time, including unsuccessful calls. A successful call adds at least one valid question. Expand a row to see failure reasons. Highlights require three calls and at least one accepted question. Compare similar exams for a fair reading.
        </p>
      </section>
    </> : !loading && !error && <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
      <ChartColumn className="mx-auto text-blue-600" size={32}/>
      <h2 className="mt-3 text-lg font-bold">No measured provider calls in this period</h2>
      <p className="mt-1 text-sm text-slate-500">Generate a paper to start tracking response times, accepted questions and retries.</p>
      <Link to="/custom-test" className="mt-5 inline-block rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Create a test</Link>
    </div>}
    {counts.length > 0 && <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-bold">Contributions to saved papers</h2>
      <p className="mt-1 text-xs text-slate-500">All dates, including older papers where only question attribution is available.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{counts.map(c =>
        <div key={c.provider} className="text-xs font-semibold">
          <div className="mb-2 flex justify-between gap-2"><span>{label(c.provider)}</span><span>{c.count} questions</span></div>
          <div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-500" style={{ width: c.count / total * 100 + '%' }}/></div>
        </div>)}</div>
    </section>}
    <div className="flex flex-wrap items-center justify-between gap-3 text-xs leading-5 text-slate-500">
      <p className="max-w-2xl">The last 2,000 generation requests are stored in this browser. Cancelled calls, connection tests, answer checks and analysis are excluded. Failed requests use the requested model when the actual model is unknown.</p>
      {history.length > 0 && <button className="flex items-center gap-1 font-semibold text-rose-700" disabled={loading} onClick={() => {
        if (window.confirm('Clear API measurements for all dates? Your saved papers will stay in the library.')) { setLoading(true); void load(true); }
      }}><Trash2 size={14}/>Clear history</button>}
    </div>
  </div>;
}
