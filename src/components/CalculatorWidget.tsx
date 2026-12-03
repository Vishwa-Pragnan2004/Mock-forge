import { Delete, X } from 'lucide-react';
import { useState } from 'react';

interface CalculatorWidgetProps {
  onClose: () => void;
}

/** Safe recursive-descent math expression evaluator (no eval/Function). */
function evaluateSafeExpression(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '');
  let pos = 0;

  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const parseNumber = (): number => {
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (start === pos) throw new Error('Expected number');
    const val = Number(cleaned.slice(start, pos));
    if (Number.isNaN(val)) throw new Error('Invalid number');
    return val;
  };

  const parseFactor = (): number => {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      return -parseFactor();
    }
    if (peek() === '(') {
      consume();
      const val = parseExpr();
      if (consume() !== ')') throw new Error('Mismatched )');
      return val;
    }
    // Check named functions/constants
    if (/[a-zA-Z]/.test(peek() ?? '')) {
      const start = pos;
      while (pos < cleaned.length && /[a-zA-Z]/.test(cleaned[pos])) pos++;
      const name = cleaned.slice(start, pos).toLowerCase();
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (consume() !== '(') throw new Error('Expected (');
      const arg = parseExpr();
      if (consume() !== ')') throw new Error('Expected )');
      if (name === 'sqrt') return Math.sqrt(arg);
      if (name === 'log') return Math.log10(arg);
      if (name === 'ln') return Math.log(arg);
      if (name === 'sin') return Math.sin(arg);
      if (name === 'cos') return Math.cos(arg);
      if (name === 'tan') return Math.tan(arg);
      if (name === 'abs') return Math.abs(arg);
      throw new Error(`Unknown fn: ${name}`);
    }
    return parseNumber();
  };

  const parsePower = (): number => {
    const base = parseFactor();
    if (peek() === '^') {
      consume();
      return Math.pow(base, parsePower());
    }
    return base;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parsePower();
      val = op === '*' ? val * right : val / right;
    }
    return val;
  };

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  };

  const result = parseExpr();
  if (pos < cleaned.length || !Number.isFinite(result)) {
    throw new Error('Syntax error');
  }
  return Math.round(result * 1e10) / 1e10;
}

export function CalculatorWidget({ onClose }: CalculatorWidgetProps) {
  const [expr, setExpr] = useState('');
  const [result, setResult] = useState('0');

  const append = (token: string) => {
    setExpr((prev) => prev + token);
  };

  const compute = () => {
    if (!expr.trim()) return;
    try {
      const val = evaluateSafeExpression(expr);
      setResult(String(val));
      setExpr(String(val));
    } catch {
      setResult('Error');
    }
  };

  const buttons = [
    ['sqrt(', 'log(', 'ln(', '^'],
    ['(', ')', '%', '/'],
    ['7', '8', '9', '*'],
    ['4', '5', '6', '-'],
    ['1', '2', '3', '+'],
    ['0', '.', 'pi', '='],
  ];

  return (
    <div className="fixed right-4 bottom-4 z-40 w-72 overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl">
      <div className="flex items-center justify-between bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white">
        <span>Exam Calculator</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-0.5 text-slate-400 hover:text-white"
          aria-label="Close calculator"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-slate-200 bg-slate-50 p-3">
        <input
          type="text"
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') compute();
          }}
          placeholder="0"
          className="w-full bg-transparent text-right font-mono text-sm text-slate-600 focus:outline-none"
        />
        <div className="mt-1 truncate text-right font-mono text-xl font-bold text-slate-900">
          {result}
        </div>
      </div>

      <div className="p-2.5">
        <div className="mb-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              setExpr('');
              setResult('0');
            }}
            className="rounded-lg bg-rose-50 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
          >
            AC
          </button>
          <button
            type="button"
            onClick={() => setExpr((p) => p.slice(0, -1))}
            className="inline-flex items-center justify-center rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            <Delete className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {buttons.flat().map((btn) => (
            <button
              key={btn}
              type="button"
              onClick={() => {
                if (btn === '=') compute();
                else if (btn === '%') append('/100');
                else append(btn);
              }}
              className={`rounded-lg py-2 font-mono text-xs font-semibold transition ${
                btn === '='
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : ['+', '-', '*', '/', '^'].includes(btn)
                    ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {btn === 'sqrt('
                ? '√'
                : btn === 'pi'
                  ? 'π'
                  : btn.replace('(', '')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
