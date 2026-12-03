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

  return out;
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