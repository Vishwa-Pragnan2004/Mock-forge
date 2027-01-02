import { Activity, Check, Clock3, Pause, Play, Save, Square, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RunSnapshot } from '../lib/aiClients';
import type { ProviderState } from '../lib/ai/scheduler';

const tone: Record<ProviderState, string> = {
  Configured: 'bg-slate-100 text-slate-600',
  Verified: 'bg-emerald-50 text-emerald-800',
  Generating: 'bg-blue-50 text-blue-700',
  Verifying: 'bg-indigo-50 text-indigo-700',
  Retrying: 'bg-sky-50 text-sky-800',
  Cooldown: 'bg-amber-50 text-amber-800',
  Unavailable: 'bg-rose-50 text-rose-700',
};
const button = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
function duration(ms: number) {
  const n = seconds(ms);
  return [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':');
}
interface Props {
  run: RunSnapshot;
  title: string;
  live: boolean;
  paused: boolean;
  saveStatus: string;
  canResume: boolean;
  onPause: () => void;
  onResume: () => void;
  onSave: () => void;
  onStop: () => void;
  onUse: () => void;
}

export function GenerationDashboard({ run, title, live, paused, saveStatus, canResume,
  onPause, onResume, onSave, onStop, onUse }: Props) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [live]);
  const count = run.sections.reduce((s, t) => s + t.count, 0);
  const target = run.sections.reduce((s, t) => s + t.target, 0);
  const pct = Math.min(100, Math.floor(100 * count / Math.max(1, target)));
  const sum = (key: 'calls' | 'invalid' | 'failures' | 'duplicates') => run.rows.reduce((s, row) => s + row[key], 0);
  const stage = live ? run.stage : paused ? 'Paused' : 'Stopped';
  const retryAt = Math.min(...run.rows.filter(r => (r.state === 'Cooldown' || r.state === 'Retrying')).map(r => r.until));
  return (
    <section aria-label="Generation dashboard" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-slate-950 px-5 py-5 text-white sm:px-6">
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="flex items-center gap-2 font-semibold text-blue-200">
            <Activity size={16} /> Generation dashboard
          </span>
          <span className="flex items-center gap-2 font-mono text-slate-300"><Clock3 size={14} />{duration(now - run.started)}</span>
        </div>
        <h2 className="mt-4 break-words text-lg font-bold">{title}</h2>
        <div className="mb-2 mt-4 flex flex-wrap items-end justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <strong className="text-3xl tabular-nums">{count}<span className="text-xl text-slate-400"> / {target}</span></strong>
            <span className="text-xs text-slate-300">questions ready</span>
          </div>
          <span role="status" className="flex items-center gap-2 text-xs font-semibold text-blue-100">
            <span className={live ? 'h-2 w-2 animate-pulse rounded-full bg-cyan-300' : 'h-2 w-2 rounded-full bg-amber-300'} />
            {stage} {live && run.stage === 'Waiting' && Number.isFinite(retryAt) && ' / retry in ' + duration(retryAt - now)} &middot; {pct}%
          </span>
        </div>
        <div role="progressbar" aria-label="Accepted questions" aria-valuenow={pct} className="h-2 overflow-hidden rounded-full bg-slate-700">
          <div style={{ width: pct + '%' }} className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-300 transition-all" />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[[target - count, 'Pending'], [sum('duplicates'), 'Duplicates removed'], [sum('invalid'), 'Invalid items'], [sum('failures'), 'Failed calls']].map(([n, label]) =>
            <div key={label} className="border-l border-slate-700 pl-3">
              <div className="text-lg font-bold tabular-nums">{n}</div><div className="text-xs text-slate-300">{label}</div>
            </div>)}
        </div>
      </div>
      <div className="px-4 py-4 sm:px-6">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-bold">Provider activity</h3>
          <span className="text-xs text-slate-500">{sum('calls')} requests this run</span>
        </div>
        <div className="hidden grid-cols-[1.6fr_1.4fr_.7fr_.8fr_.7fr] gap-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:grid">
          <span>Provider</span><span>Status</span><span>Valid</span><span>Avg time</span><span>Calls</span>
        </div>
        {run.rows.map(r => {
          const busy = r.state === 'Generating' || r.state === 'Verifying';
          const status = !live && busy ? stage : r.state;
          return <div key={r.provider} className="border-t border-slate-100 py-3">
            <div className="grid grid-cols-3 items-center gap-2 text-xs tabular-nums sm:grid-cols-[1.6fr_1.4fr_.7fr_.8fr_.7fr]">
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <div className="font-bold text-slate-900">{r.label}</div>
                <div title={r.model} className="truncate text-[11px] text-slate-500">{r.model || 'Server model'}</div>
              </div>
              <span className={'w-fit rounded-md px-2 py-1 text-[11px] font-semibold ' + (!live && busy ? tone.Configured : tone[r.state])}>
                {status} {live && (r.state === 'Cooldown' || r.state === 'Retrying') && duration(r.until - now)}
                {live && r.started && duration(now - r.started)}
              </span>
              <span className="font-semibold">{r.produced}<span className="sm:hidden"> valid</span></span>
              <span>{r.completed ? (r.elapsed / r.completed / 1000).toFixed(1) + 's' : '--'}<span className="sm:hidden"> avg</span></span>
              <span>{r.calls}<span className="sm:hidden"> calls</span></span>
            </div>
            {(r.note || (live && r.task)) && <p className={'mt-1 break-words text-xs ' + (r.note ? 'text-amber-800' : 'text-blue-600')}>{r.note || r.task}</p>}
          </div>;
        })}
        <div className="mt-1 grid gap-x-6 gap-y-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
          {run.sections.map((s, i) => <div key={i} className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate">{s.name}</span>
            <span className="flex items-center gap-1 font-semibold tabular-nums">{s.count === s.target && <Check size={14} className="text-emerald-600" />}{s.count}/{s.target}</span>
          </div>)}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {live ? <button className={button} onClick={onPause}><Pause size={14}/>Pause</button> :
            <button className={button} disabled={!canResume} onClick={onResume}>{paused ? <Play size={14}/> : <RotateCw size={14}/>}{paused ? 'Resume' : 'Retry missing'}</button>}
          <button className={button} disabled={!count} onClick={onSave}><Save size={14}/>Save progress</button>
          {(live || paused) && <button className={button} onClick={onStop}><Square size={13}/>Stop</button>}
          <button disabled={!count} onClick={onUse} className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40 sm:ml-auto">
            Use {count} {count === 1 ? 'question' : 'questions'}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">{saveStatus || 'Completed batches save on this device. Pausing cancels in-flight calls.'}</p>
      </div>
    </section>
  );
}
