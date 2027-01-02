import type { TestQuestion } from '../../types/exam';
import { stripMarkdownFences, extractBalancedJson, repairLlmJson } from '../promptAndParser';
import type { ProviderCandidate } from './providerManager';

export async function verifyQuestionKeys(
  questions: TestQuestion[],
  available: () => ProviderCandidate[],
  request: (provider: ProviderCandidate, prompt: string) => Promise<string>,
  signal?: AbortSignal,
): Promise<TestQuestion[]> {
  if (questions.length === 0) return questions;

  // Verify in chunks of 15 so prompt/response stay accurate
  const updated = [...questions];
  for (let start = 0; start < questions.length; start += 15) {
    const slice = questions.slice(start, start + 15);
    const itemsForCheck = slice.map((q, idx) => ({
      index: idx,
      type: q.type,
      prompt: q.prompt,
      passage: q.passageText,
      options: q.options,
    }));

    const verifyPrompt = `Independently solve each question below WITHOUT guessing. Return ONLY JSON:
{"answers":[{"index":0,"correctOptions":["A"],"numericalAnswer":null}]}
Questions:
${JSON.stringify(itemsForCheck)}`;

    for (const c of available()) {
      try {
        const stripped = stripMarkdownFences(await request(c, verifyPrompt));
        const extracted = extractBalancedJson(stripped);
        const parsed = JSON.parse(repairLlmJson(extracted)) as {
          answers?: Array<{
            index: number;
            correctOptions?: string[];
            numericalAnswer?: number | null;
          }>;
        };
        const byIdx = new Map<
          number,
          { correctOptions?: string[]; numericalAnswer?: number | null }
        >();
        if (!parsed.answers?.length) continue;
        parsed.answers.forEach((a) => byIdx.set(a.index, a));

        slice.forEach((q, localIdx) => {
          const checked = byIdx.get(localIdx);
          if (!checked) return;
          if (q.type === 'numerical' && typeof checked.numericalAnswer === 'number') {
            const tol = Math.max(0.05, q.numericalTolerance ?? 0.05);
            const matches =
              q.numericalAnswer !== undefined &&
              Math.abs(checked.numericalAnswer - q.numericalAnswer) <= tol;
            updated[start + localIdx] = { ...q, verified: matches };
          } else if (
            q.type !== 'numerical' &&
            Array.isArray(checked.correctOptions)
          ) {
            const a = [...q.correctOptions].sort().join(',');
            const b = [...checked.correctOptions]
              .map((x) => x.toUpperCase())
              .sort()
              .join(',');
            updated[start + localIdx] = { ...q, verified: a === b };
          }
        });
        break;
      } catch (err) {
        // User cancellation is not a provider failure — don't trip the circuit.
        if (signal?.aborted) throw err;
      }
    }
    // Verification is best-effort; if all providers failed, keep questions intact
  }

  return updated;
}

