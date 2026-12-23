import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  Layers,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import type { GenerationActivity } from '../lib/aiClients';

interface GenerationDashboardProps {
  activity: GenerationActivity;
  isGenerating: boolean;
  totalTarget: number;
}

const STATUS_META: Record<
  string,
  { label: string; cls: string; dot: string }
> = {
  success: {
    label: 'Responded',
    cls: 'bg-emerald-100 text-emerald-700',
    dot: 'bg-emerald-500',
  },
  failed: {
    label: 'Failed',
    cls: 'bg-rose-100 text-rose-700',
    dot: 'bg-rose-500',
  },
  fallback: {
    label: 'Fallback',
    cls: 'bg-amber-100 text-amber-800',
    dot: 'bg-amber-500',
  },
  pending: {
    label: 'Pending',
    cls: 'bg-slate-100 text-slate-600',
    dot: 'bg-slate-400',
  },
};

export function GenerationDashboard({
  activity,
  isGenerating,
  totalTarget,
}: GenerationDashboardProps) {
  if (activity.length === 0) return null;

  const totalProduced = activity.reduce((s, a) => s + a.questionsProduced, 0);
  const totalCalls = activity.reduce((s, a) => s + a.calls, 0);
  const totalFailures = activity.reduce((s, a) => s + a.failures, 0);
  const responded = activity.filter((a) => a.questionsProduced > 0).length;
  const failed = activity.filter(
    (a) => a.status === 'failed' && a.questionsProduced === 0,
  ).length;
  const pending = activity.filter((a) => a.status === 'pending').length;
  const successRate =
    totalCalls > 0
      ? Math.round(((totalCalls - totalFailures) / totalCalls) * 100)
      : 0;
  const coverage =
    totalTarget > 0
      ? Math.min(100, Math.round((totalProduced / totalTarget) * 100))
      : 0;
  const maxProduced = Math.max(1, ...activity.map((a) => a.questionsProduced));

  const kpis = [
    {
      label: 'Questions',
      value: `${totalProduced}/${totalTarget}`,
      icon: Layers,
      accent: 'text-blue-600',
    },
    {
      label: 'Providers',
      value: `${responded}/${activity.length}`,
      icon: Server,
      accent: 'text-indigo-600',
    },
    {
      label: 'Success Rate',
      value: `${successRate}%`,
      icon: Gauge,
      accent: 'text-emerald-600',
    },
    {
      label: 'Failures',
      value: String(totalFailures),
      icon: AlertTriangle,
      accent: totalFailures > 0 ? 'text-rose-600' : 'text-slate-400',
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Activity className="h-4 w-4 text-blue-600" />
          Generation Dashboard
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
          <RefreshCw
            className={`h-3 w-3 ${isGenerating ? 'animate-spin text-blue-600' : ''}`}
          />
          {isGenerating ? 'Live' : 'Finished'} · {totalCalls} calls
        </span>
      </div>

      {/* KPI strip */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-slate-100 bg-slate-50/60 p-3"
          >
            <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
              <k.icon className="h-3 w-3" />
              {k.label}
            </div>
            <div className={`mt-1 font-mono text-lg font-bold ${k.accent}`}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Overall coverage bar */}
      <div className="mb-4">
        <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-500">
          <span>Overall coverage</span>
          <span className="font-mono">{coverage}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 transition-all duration-300"
            style={{ width: `${Math.max(3, coverage)}%` }}
          />
        </div>
      </div>

      {/* Per-provider cards */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {activity.map((a) => {
          const sm = STATUS_META[a.status] ?? STATUS_META.pending;
          const sharePct = Math.round((a.questionsProduced / maxProduced) * 100);
          return (
            <div
              key={a.provider}
              className="rounded-xl border border-slate-200 bg-white p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${sm.dot}`} />
                  <span className="truncate text-xs font-bold text-slate-900">
                    {a.label}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}
                >
                  {sm.label}
                </span>
              </div>

              <div className="mt-1 truncate font-mono text-[10px] text-slate-400">
                {a.model || '—'}
              </div>

              {a.syllabus && (
                <div className="mt-1 truncate text-[10px] text-slate-500">
                  Syllabus: {a.syllabus}
                </div>
              )}

              {a.questionTarget && (
                <div className="mt-0.5 text-[10px] text-slate-500">
                  Target: {a.questionTarget} Qs{' '}
                  {a.questionTarget > 0 && (
                    <span className="font-mono">
                      ({Math.round((a.questionsProduced / a.questionTarget) * 100)}%)
                    </span>
                  )}
                </div>
              )}

              {/* Contribution bar */}
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                  style={{ width: `${sharePct}%` }}
                />
              </div>

              <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" />
                  {a.questionsProduced} Qs
                </span>
                <span className="flex items-center gap-2 text-slate-500">
                  <span className="inline-flex items-center gap-0.5">
                    <Cpu className="h-3 w-3" />
                    {a.calls}
                  </span>
                  {a.failures > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-rose-600">
                      <XCircle className="h-3 w-3" />
                      {a.failures}
                    </span>
                  )}
                </span>
              </div>

              {a.note && (
                <div className="mt-1.5 line-clamp-2 rounded-md bg-rose-50 px-2 py-1 text-[10px] text-rose-600">
                  {a.note}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer status line */}
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> {responded}{' '}
          responded
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rose-500" /> {failed} failed
        </span>
        {pending > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-400" /> {pending}{' '}
            pending
          </span>
        )}
      </div>
    </div>
  );
}