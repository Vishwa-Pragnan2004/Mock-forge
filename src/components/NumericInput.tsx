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
 * Replaces plain <input type="number"> across the custom test builder.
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
  return (
    <div className={`flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-2 py-1.5 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500/40 transition-all ${className ?? ''}`}>
      {label && (
        <span className="text-[11px] font-semibold text-slate-500 select-none">
          {label}
        </span>
      )}
      <div className="relative flex-1 min-w-0">
        <input
          type="text"
          value={value === 0 && !placeholder ? '' : value}
          onChange={(e) => {
            const v = Math.max(min, Math.min(max, Number(e.target.value) || 0));
            onChange(v);
          }}
          onBlur={(e) => {
            const v = Math.max(min, Math.min(max, Number(e.target.value) || 0));
            onChange(v);
          }}
          onWheel={(e) => {
            e.preventDefault();
            const v = Math.max(
              min,
              Math.min(max, Number(value) + (e.deltaY < 0 ? step : -step)),
            );
            onChange(v);
          }}
          onFocus={(e) => e.target.select()}
          readOnly
          className="w-full py-1 text-center font-mono text-sm font-bold text-slate-900 bg-transparent border-0 outline-none focus:ring-0 caret-transparent"
          placeholder={placeholder}
        />
        <div
          className="absolute inset-y-0 right-0 flex flex-col px-1.5"
          style={{ userSelect: 'none' }}
        >
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange(Math.min(max, Number(value) + step));
            }}
            disabled={value >= max}
            className="h-1.5 w-2.5 rounded-t-sm text-[10px] font-bold text-slate-300 bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
            aria-label="Increase"
          >
            <ChevronUp className="h-1 w-1" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange(Math.max(min, Number(value) - step));
            }}
            disabled={value <= min}
            className="h-1.5 w-2.5 rounded-b-sm text-[10px] font-bold text-slate-300 bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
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
