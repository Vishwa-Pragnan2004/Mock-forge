import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

interface MathMarkdownProps {
  content: string;
  className?: string;
}

/**
 * Normalizes AI-authored math so KaTeX can render it reliably.
 *
 * LLMs frequently:
 *  - over-escape LaTeX commands (`\\frac` instead of `\frac`) because the
 *    prompt asks for JSON double-escaping, or
 *  - use `\( ... \)` / `\[ ... \]` delimiters that remark-math ignores.
 *
 * These fixes are applied at render time only, so stored data is untouched and
 * already-correct single-backslash LaTeX is preserved.
 */
function normalizeMathContent(input: string): string {
  if (!input) return input;
  let out = input;

  // 0. Convert literal escape sequences (model double-escaped newlines/tabs
  //    like "\n" or "\t") into real whitespace. Only preserved when followed
  //    by a lowercase letter, so LaTeX commands (\nu, \theta) survive while
  //    separators like "\nWhat" or "\n|" are converted.
  out = out.replace(/\\r(?![a-z])/g, '\n');
  out = out.replace(/\\n(?![a-z])/g, '\n');
  out = out.replace(/\\t(?![a-z])/g, ' ');

  // 1. Convert LaTeX \( \) \[ \] delimiters to dollar form.
  out = out.replace(/\\\(/g, '$').replace(/\\\)/g, '$');
  out = out.replace(/\\\[/g, '$$').replace(/\\\]/g, '$$');

  // 2. Collapse over-escaped backslashes before a LaTeX command letter.
  //    `\\frac` -> `\frac`; loops so 4+ backslashes also reduce to one.
  //    Leaves `\\` line breaks (followed by space/newline) untouched.
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/\\\\([a-zA-Z])/g, '\\$1');
  }

  // 3. Wrap BARE LaTeX commands in $...$ when the model forgot math delimiters
  //    (e.g. a lone "\frac{1}{2}" or "value is \theta"). Only outside existing
  //    $...$ / $$...$$ spans, so already-correct math is left intact.
  out = wrapBareLatex(out);

  return out;
}

const BARE_LATEX_CMD =
  /\\(frac|dfrac|tfrac|sqrt|binom|vec|hat|bar|dot|ddot|tilde|overline|underline|text|mathrm|mathbf|mathit|mathcal|mathbb|left|right|cdot|times|div|pm|mp|leq|geq|neq|approx|equiv|infty|partial|nabla|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|log|ln|exp|lim|sum|prod|int|oint|forall|exists|in|notin|subset|supset|cup|cap|emptyset|cdots|ldots|dots|angle|degree|circ|ast|star|oplus|otimes|perp|parallel)\b(?![a-zA-Z])/;

// A balanced-ish `{...}` group (single level of nesting).
const BRACE_GROUP = /\{[^{}]*\}/;

/**
 * Wraps bare (undelimited) LaTeX commands in inline `$...$`. Each match
 * includes the command plus any immediately-following `{...}` argument groups
 * (e.g. `\frac{1}{2}`), so the whole expression is wrapped as one unit.
 * Processes text segments only — existing `$...$` / `$$...$$` spans are kept.
 */
function wrapBareLatex(input: string): string {
  const parts = input.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part; // captured math span — leave as-is
      if (!BARE_LATEX_CMD.test(part)) return part;
      BARE_LATEX_CMD.lastIndex = 0;
      // Match a command + following brace groups.
      const re = new RegExp(
        `${BARE_LATEX_CMD.source}(?:${BRACE_GROUP.source})*`,
        'g',
      );
      return part.replace(re, (m) => `$${m}$`);
    })
    .join('');
}

export function MathMarkdown({ content, className = '' }: MathMarkdownProps) {
  return (
    <div className={`exam-prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
      >
        {normalizeMathContent(content)}
      </ReactMarkdown>
    </div>
  );
}