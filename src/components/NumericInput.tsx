import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface NumericInputProps {
  value: number;
  onChange: (v: number) => void;
  label?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  className?: string;
}

/**
 * Styled numeric input with increment/decrement buttons.
 * Fully editable — users can type directly or use the +/- buttons.
 */
export function NumericInput({
  value,
  onChange,
  label,
  unit,
  min = 0,
  max = 1000,
  step = 1,
  placeholder,
  className,
}: NumericInputProps) {
  const [displayValue, setDisplayValue] = React.useState(
    value === 0 && placeholder ? '' : String(value),
  );
  const lastSyncedRef = React.useRef(value);

  React.useEffect(() => {
    if (value !== lastSyncedRef.current) {
      lastSyncedRef.current = value;
      setDisplayValue(value === 0 && placeholder ? '' : String(value));
    }
  }, [value, placeholder]);

  const commitValue = (raw: string) => {
    const num = Number(raw);
    if (Number.isNaN(num)) return;
    const v = Math.max(min, Math.min(max, num));
    onChange(v);
  };

  return (
    <div
      className={`flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-2 py-1.5 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500/40 transition-all ${className ?? ''}`}
    >
      {label && (
        <span className="text-[11px] font-semibold text-slate-500 select-none">
          {label}
        </span>
      )}
      <div className="relative flex-1 min-w-0">
        <input
          type="text"
          value={displayValue}
          onChange={(e) => setDisplayValue(e.target.value)}
          onBlur={(e) => commitValue(e.target.value)}
          onKeyDown={(e) => {
            const input = e.target as HTMLInputElement;
            if (e.key === 'Enter') {
              commitValue(input.value);
              input.blur();
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              onChange(Math.min(max, Number(value) + step));
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              onChange(Math.max(min, Number(value) - step));
            }
          }}
          onWheel={(e) => {
            e.preventDefault();
            const v = Math.max(
              min,
              Math.min(max, Number(value) + (e.deltaY < 0 ? step : -step)),
            );
            onChange(v);
          }}
          className="w-full py-1 text-center font-mono text-sm font-bold text-slate-900 bg-transparent border-0 outline-none focus:ring-0 caret-slate-500"
          placeholder={placeholder}
          inputMode="decimal"
        />
        <div
          className="absolute inset-y-0 right-0 flex flex-col px-1.5"
          style={{ userSelect: 'none' }}
        >
          <button
            type="button"
            onClick={() => onChange(Math.min(max, Number(value) + step))}
            disabled={value >= max}
            className="h-1.5 w-2.5 rounded-t-sm text-[10px] font-bold text-slate-300 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-slate-100"
            aria-label="Increase"
          >
            <ChevronUp className="h-1 w-1" />
          </button>
          <button
            type="button"
            onClick={() => onChange(Math.max(min, Number(value) - step))}
            disabled={value <= min}
            className="h-1.5 w-2.5 rounded-b-sm text-[10px] font-bold text-slate-300 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-slate-100"
            aria-label="Decrease"
          >
            <ChevronDown className="h-1 w-1" />
          </button>
        </div>
      </div>
      {unit && (
        <span className="text-[11px] font-semibold text-slate-400 select-none">
          {unit}
        </span>
      )}
    </div>
  );
}
