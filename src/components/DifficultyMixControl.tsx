import { Gauge } from 'lucide-react';

export interface DifficultyValues {
  easy: number;
  medium: number;
  hard: number;
}

interface DifficultyMixControlProps {
  value: DifficultyValues;
  onChange: (next: DifficultyValues) => void;
}

type Level = keyof DifficultyValues;

const LEVELS: Array<{
  key: Level;
  label: string;
  hint: string;
  bar: string;
  dot: string;
  accent: string;
  ring: string;
}> = [
  {
    key: 'easy',
    label: 'Easy',
    hint: 'Quick, direct questions',
    bar: 'bg-emerald-500',
    dot: 'bg-emerald-500',
    accent: 'text-emerald-700',
    ring: 'accent-emerald-600',
  },
  {
    key: 'medium',
    label: 'Medium',
    hint: 'Multi-step reasoning',
    bar: 'bg-amber-500',
    dot: 'bg-amber-500',
    accent: 'text-amber-700',
    ring: 'accent-amber-500',
  },
  {
    key: 'hard',
    label: 'Hard',
    hint: 'Tricky, time-consuming',
    bar: 'bg-rose-500',
    dot: 'bg-rose-500',
    accent: 'text-rose-700',
    ring: 'accent-rose-600',
  },
];

/**
 * Rebalances the two untouched levels so the three always sum to exactly 100.
 * Guarantees no value can exceed 100 and the total is preserved.
 */
function rebalance(current: DifficultyValues, changed: Level, rawValue: number): DifficultyValues {
  const clamped = Math.max(0, Math.min(100, Math.round(rawValue)));
  const others = LEVELS.map((l) => l.key).filter((k) => k !== changed);
  const remaining = 100 - clamped;

  const otherSum = current[others[0]] + current[others[1]];
  let first: number;
  let second: number;
  if (otherSum <= 0) {
    first = Math.round(remaining / 2);
    second = remaining - first;
  } else {
    first = Math.round((current[others[0]] / otherSum) * remaining);
    second = remaining - first;
  }

  return {
    ...current,
    [changed]: clamped,
    [others[0]]: first,
    [others[1]]: second,
  };
}

export function DifficultyMixControl({ value, onChange }: DifficultyMixControlProps) {
  const total = value.easy + value.medium + value.hard || 100;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Gauge className="h-4 w-4 text-blue-600" />
          Difficulty Mix
        </span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
          Always totals 100%
        </span>
      </div>

      {/* Stacked preview bar */}
      <div className="mb-1 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
        {LEVELS.map((l) => (
          <div
            key={l.key}
            className={`${l.bar} h-full transition-all duration-200`}
            style={{ width: `${(value[l.key] / total) * 100}%` }}
            title={`${l.label}: ${value[l.key]}%`}
          />
        ))}
      </div>

      {/* Sliders */}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {LEVELS.map((l) => (
          <div key={l.key} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span className={`h-2.5 w-2.5 rounded-full ${l.dot}`} />
                {l.label}
              </span>
              <span className={`font-mono text-sm font-bold ${l.accent}`}>
                {value[l.key]}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={value[l.key]}
              onChange={(e) =>
                onChange(rebalance(value, l.key, Number(e.target.value)))
              }
              className={`w-full cursor-pointer ${l.ring}`}
            />
            <div className="mt-0.5 text-[10px] text-slate-400">{l.hint}</div>
          </div>
        ))}
      </div>
    </div>
  );
}