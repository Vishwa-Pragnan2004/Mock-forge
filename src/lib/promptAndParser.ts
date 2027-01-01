import type {
  BlueprintSection,
  Difficulty,
  ExamBlueprint,
  QuestionOption,
  QuestionType,
  QuestionTypeMix,
  TestAnalytics,
  TestQuestion,
} from '../types/exam';

/**
 * Builds a prompt that asks an AI to analyse a completed attempt's performance
 * from the already-computed analytics (scores, per-question time, topic and
 * section breakdowns). Returns plain text (the AI's coaching analysis).
 */
export function buildPerformanceAnalysisPrompt(a: TestAnalytics): string {
  const sectionLines = a.sections
    .map(
      (s) =>
        `- ${s.sectionName}: ${s.correct}/${s.totalQuestions} correct, ${s.wrong} wrong, ${s.unattempted} skipped; score ${s.score}/${s.maxScore}; accuracy ${s.accuracyPercent}%; avg ${s.avgTimePerQuestionSeconds}s/question`,
    )
    .join('\n');

  const topicLines = a.topics
    .slice(0, 20)
    .map(
      (t) =>
        `- [${t.sectionName}] ${t.topic}: ${t.correct}/${t.attempted} correct (${t.accuracyPercent}%), ${t.wrong} wrong, ${t.unattempted} skipped, avg ${t.avgTimeSeconds}s`,
    )
    .join('\n');

  const bucketLine = `Fast-correct: ${a.buckets.fast_correct}, Slow-correct: ${a.buckets.slow_correct}, Rushed-mistakes: ${a.buckets.rushed_mistake}, Time-sinks: ${a.buckets.time_sink}, Quick-skips: ${a.buckets.quick_skip}`;

  return `You are an expert exam coach analysing a student's mock test performance.
Here is the COMPUTED data (do not invent numbers):

TEST: ${a.testTitle}
Score: ${a.score}/${a.maxScore} (${a.percentageScore}%)
Accuracy: ${a.accuracyPercent}% | Attempted ${a.attempted}, Correct ${a.correct}, Wrong ${a.wrong}, Unattempted ${a.unattempted} of ${a.totalQuestions}
Total time: ${a.totalTimeSpentSeconds}s | Avg ${a.avgTimePerQuestionSeconds}s/question
Marks lost to negative marking: ${a.marksLostToNegative}

SECTION BREAKDOWN:
${sectionLines || '(none)'}

TOPIC BREAKDOWN (weakest first):
${topicLines || '(none)'}

TIME EFFICIENCY:
${bucketLine}

Write a clear, motivating analysis in Markdown with these sections:
1. **Overall Performance** — a short verdict on how they did.
2. **Strengths** — topics/sections they did well in.
3. **Weak Areas** — specific topics to improve, with why.
4. **Time Management** — based on the time-efficiency buckets (rushing vs time sinks).
5. **Action Plan** — 3-5 concrete next steps.
Be specific and reference the actual numbers above. Keep it concise.`;
}

export function getSectionTotalQuestions(section: BlueprintSection): number {
  return section.questionMix.reduce((sum, m) => sum + Math.max(0, m.count), 0);
}

export function getBlueprintTotalQuestions(blueprint: ExamBlueprint): number {
  return blueprint.sections.reduce((sum, s) => sum + getSectionTotalQuestions(s), 0);
}

export function getBlueprintMaxMarks(blueprint: ExamBlueprint): number {
  return blueprint.sections.reduce(
    (sum, s) =>
      sum +
      s.questionMix.reduce(
        (mSum, m) => mSum + Math.max(0, m.count) * m.positiveMarks,
        0,
      ),
    0,
  );
}

export interface PlannedBatch {
  batchIndex: number;
  totalBatches: number;
  totalCount: number;
  mix: QuestionTypeMix[];
}

export function planSectionBatches(
  section: BlueprintSection,
  batchSize = 15,
): PlannedBatch[] {
  const activeMix = section.questionMix.filter((m) => m.count > 0);
  const total = activeMix.reduce((s, m) => s + m.count, 0);
  if (total <= 0) return [];
  if (total <= batchSize) {
    return [{ batchIndex: 0, totalBatches: 1, totalCount: total, mix: activeMix }];
  }

  // Expand into unit slots and slice evenly into chunks of batchSize
  const remaining = activeMix.map((m) => ({ ...m }));
  const rawBatches: QuestionTypeMix[][] = [];

  while (remaining.some((m) => m.count > 0)) {
    let cap = batchSize;
    const chunk: QuestionTypeMix[] = [];
    for (const item of remaining) {
      if (item.count <= 0 || cap <= 0) continue;
      const take = Math.min(item.count, cap);
      chunk.push({ ...item, count: take });
      item.count -= take;
      cap -= take;
    }
    rawBatches.push(chunk);
  }

  return rawBatches.map((mix, idx) => ({
    batchIndex: idx,
    totalBatches: rawBatches.length,
    totalCount: mix.reduce((s, m) => s + m.count, 0),
    mix,
  }));
}

export function buildSectionPrompt(
  blueprint: ExamBlueprint,
  section: BlueprintSection,
  batchInfo?: {
    batchIndex: number;
    totalBatches: number;
    countOverride?: number;
    mixOverride?: QuestionTypeMix[];
    avoidStems?: string[];
    syllabusOverride?: string;
    focusNote?: string;
  },
): string {
  const activeMix =
    batchInfo?.mixOverride ?? section.questionMix.filter((m) => m.count > 0);
  const totalQuestions =
    batchInfo?.countOverride ??
    activeMix.reduce((sum, m) => sum + Math.max(0, m.count), 0);

  const mixLines = activeMix
    .filter((m) => m.count > 0)
    .map((m) => {
      const label =
        m.type === 'single_mcq'
          ? 'Single-Choice MCQ (4 options A-D, 1 correct)'
          : m.type === 'multi_mcq'
            ? 'Multi-Select MCQ (4 options A-D, 1 or more correct)'
            : 'Numerical / TITA (no options, exact number answer)';
      return `- "${m.type}" (${label}): ${m.count} questions | +${m.positiveMarks} / -${m.negativeMarks}`;
    })
    .join('\n');

  const passageLine =
    section.passageSetCount > 0
      ? `\nPASSAGE / CASELET GROUPING:\n- Organize questions around Reading Comprehension passages or Data Interpretation/LR caselet sets where appropriate.\n- Questions sharing a passage MUST share the exact same "passageId" (e.g. "p1"), "passageTitle", and full "passageText" (use Markdown tables if tabular data is needed).`
      : '';

  const pyqLine = section.pyqSamples?.trim()
    ? `\nREFERENCE / PYQ CALIBRATION SAMPLES (match this exact difficulty, depth, and style, without copying verbatim):\n${section.pyqSamples.trim()}`
    : '';

  const notesLine = section.notes?.trim()
    ? `\nADDITIONAL INSTRUCTIONS:\n${section.notes.trim()}`
    : '';

  const avoidLine =
    batchInfo?.avoidStems && batchInfo.avoidStems.length > 0
      ? `\nDO NOT REPEAT OR CLOSELY PARAPHRASE THESE ALREADY-GENERATED QUESTIONS:\n${batchInfo.avoidStems
          .map((s, idx) => `${idx + 1}. ${s}`)
          .join('\n')}`
      : '';

  const batchHeader = batchInfo
    ? `\n(Batch ${batchInfo.batchIndex + 1} of ${batchInfo.totalBatches} — generate fresh, non-overlapping questions covering distinct parts of the syllabus.)`
    : '';

  const syllabusLine =
    batchInfo?.syllabusOverride?.trim() || section.syllabus;

  const focusLine = batchInfo?.focusNote?.trim()
    ? `\nYOUR ASSIGNED FOCUS (cover ONLY this sub-area; other providers handle the rest, so do NOT stray outside it):\n${batchInfo.focusNote.trim()}`
    : '';

  const examGoalLine = blueprint.examGoal?.trim()
    ? `\nEXAM BEING PREPARED FOR: ${blueprint.examGoal.trim()}\nTailor the difficulty, style, and syllabus emphasis to match this exam's real pattern.`
    : '';

  const topicWeightageLine = `\nTOPIC WEIGHTAGE INSTRUCTION:\nFollow the typical question blueprint for this exam. Certain topics historically or by exam rules carry specific weightage (more/fewer questions per topic). Distribute questions across syllabus topics according to their standard weightage in this exam pattern. Do not over-concentrate questions in any single topic unless the syllabus and exam pattern explicitly dictate it.`;

  return `You are an expert competitive exam paper setter for "${blueprint.name}".
Generate ORIGINAL, exam-accurate questions for the section "${section.name}".${batchHeader}${examGoalLine}${topicWeightageLine}

SECTION REQUIREMENTS:
- Total Questions to Output: ${totalQuestions}
- Syllabus & Topics: ${syllabusLine}${focusLine}
- Difficulty Mix: Easy ${section.difficultyMix.easy}%, Medium ${section.difficultyMix.medium}%, Hard ${section.difficultyMix.hard}%
- Question Type & Marking Breakdown:
${mixLines}${passageLine}${pyqLine}${notesLine}${avoidLine}

QUALITY & FORMATTING RULES:
1. Double-check every calculation, chemical equation, factual statement, and option BEFORE writing the answer key. Ensure there is a single unambiguous correct answer (for single_mcq) and no duplicate options.
2. For math/science formulas use LaTeX wrapped in $...$ (inline) or $$...$$ (display).
3. CRITICAL JSON RULE: Output ONLY valid raw JSON (a JSON object with a "questions" array). Inside JSON strings, ALWAYS double-escape LaTeX backslashes (for example write "\\\\frac{1}{2}", "\\\\sqrt{x}", "\\\\text{m/s}").
4. Every question must include a concise "topic" tag from the syllabus and a clear step-by-step "explanation".

RETURN EXACTLY THIS JSON SHAPE:
{
  "sectionName": "${section.name}",
  "questions": [
    {
      "type": "single_mcq",
      "topic": "Topic Name",
      "difficulty": "medium",
      "positiveMarks": 4,
      "negativeMarks": 1,
      "passageId": null,
      "passageTitle": null,
      "passageText": null,
      "prompt": "Question statement here...",
      "options": [
        { "id": "A", "text": "Option A" },
        { "id": "B", "text": "Option B" },
        { "id": "C", "text": "Option C" },
        { "id": "D", "text": "Option D" }
      ],
      "correctOptions": ["B"],
      "numericalAnswer": null,
      "numericalTolerance": 0.01,
      "explanation": "Step-by-step solution..."
    }
  ]
}`;
}

/**
 * Simplified prompt for slackers (NVIDIA/OpenRouter). Shorter syllabus,
 * fewer formatting rules, easier questions — matched to smaller models that
 * struggle with complex JSON + LaTeX + large context.
 */
export function buildSimplePrompt(
  blueprintName: string,
  sectionName: string,
  questionMix: { count: number; type: string; positiveMarks: number; negativeMarks: number }[],
  difficultyMix: { easy: number; medium: number; hard: number },
  batchInfo?: { countOverride?: number; syllabusOverride?: string; focusNote?: string },
): string {
  const totalQuestions = batchInfo?.countOverride ?? questionMix.reduce((s, m) => s + m.count, 0);
  const syllabusLine = batchInfo?.syllabusOverride?.trim() || '';
  const focusLine = batchInfo?.focusNote?.trim()
    ? '\nCOVER ONLY THIS SUB-AREA: ' + batchInfo.focusNote.trim()
    : '';

  const typeLines = questionMix
    .filter((m) => m.count > 0)
    .map((m) => {
      const label =
        m.type === 'single_mcq'
          ? 'Single-Choice MCQ (4 options A-D, 1 correct)'
          : m.type === 'multi_mcq'
            ? 'Multi-Select MCQ (4 options A-D, 1 or more correct)'
            : 'Numerical / TITA (no options, exact number answer)';
      return '- "' + m.type + '" (' + label + '): ' + m.count + ' questions | +' + m.positiveMarks + ' / -' + m.negativeMarks;
    })
    .join('\n');

  const jsonExample = JSON.stringify({
    questions: [{
      type: 'single_mcq',
      topic: 'Topic Name',
      difficulty: 'easy',
      prompt: 'Question here?',
      options: [
        { id: 'A', text: '...' },
        { id: 'B', text: '...' },
        { id: 'C', text: '...' },
        { id: 'D', text: '...' },
      ],
      correctOptions: ['A'],
      numericalAnswer: null,
      numericalTolerance: 0.01,
      positiveMarks: 4,
      negativeMarks: 1,
      explanation: 'Brief explanation',
    }],
  }, null, 2);

  return [
    'You are an exam question setter for "' + blueprintName + '".',
    'Generate ' + totalQuestions + ' simple, clear questions for the section "' + sectionName + '".' + focusLine,
    '',
    'SYLLABUS / TOPICS: ' + syllabusLine,
    'DIFFICULTY: Easy ' + difficultyMix.easy + '%, Medium ' + difficultyMix.medium + '%, Hard ' + difficultyMix.hard + '%',
    'QUESTION TYPES & MARKING:',
    typeLines || '- single_mcq: ' + totalQuestions + ' questions',
    '',
    'RULES:',
    '1. Each question must have: topic, difficulty, prompt, correct answer, and brief explanation.',
    '2. Use simple, clear language. Avoid overly complex or tricky questions.',
    '3. Output ONLY valid JSON with a "questions" array.',
    '4. For MCQs, provide exactly 4 options (A-D) and mark the correct one(s).',
    '5. For numerical questions, provide numericalAnswer and numericalTolerance.',
    '',
    'RETURN THIS JSON SHAPE:',
    jsonExample,
    '',
  ].join('\n');
}

export interface ParsedSectionResult {
  questions: TestQuestion[];
  warnings: string[];
}

/**
 * Builds the prompt that asks a provider to split a (possibly huge) syllabus
 * into `parts` distinct, non-overlapping sub-areas so each provider can own one
 * part. Returns strict JSON: {"parts":["...","..."]}.
 */
export function buildSyllabusSplitPrompt(
  blueprintName: string,
  sectionName: string,
  syllabus: string,
  parts: number,
  examGoal?: string,
): string {
  const examGoalLine = examGoal?.trim()
    ? `\nEXAM BEING PREPARED FOR: ${examGoal.trim()}\nWeight the sub-areas to reflect this exam's real emphasis.`
    : '';
  return `You are an expert exam syllabus planner for "${blueprintName}".${examGoalLine}
Divide the following syllabus for the section "${sectionName}" into exactly ${parts} DISTINCT, non-overlapping sub-areas of roughly equal weight. Each sub-area will be assigned to a different question-setter, so the parts must NOT overlap and together MUST cover the whole syllabus.

SYLLABUS:
${syllabus}

Return ONLY valid JSON of this exact shape (no markdown, no commentary):
{"parts": ["Sub-area 1 name + brief scope", "Sub-area 2 name + brief scope", ...]}

Rules:
- Output EXACTLY ${parts} strings in the "parts" array.
- Keep each part concise (one line) but specific enough to guide question generation.
- Do not repeat or merge topics across parts.`;
}

/**
 * Deterministic fallback splitter used when the AI planner is unavailable.
 * Splits on sentence/segment boundaries and distributes segments round-robin
 * into `parts` buckets, preserving original order within each bucket.
 */
export function splitSyllabusFallback(
  syllabus: string,
  parts: number,
): string[] {
  const clean = syllabus.replace(/\s+/g, ' ').trim();
  if (!clean) return Array.from({ length: parts }, () => '');
  if (parts <= 1) return [clean];

  // Prefer explicit delimiters (semicolons / periods / pipes / commas).
  const segments = clean
    .split(/[;|.\n]+|,\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);

  const source = segments.length >= parts ? segments : [clean];
  const buckets: string[][] = Array.from({ length: parts }, () => []);

  if (source.length === 1) {
    // Single blob: split by words into near-equal chunks.
    const words = source[0].split(' ');
    const per = Math.ceil(words.length / parts);
    for (let i = 0; i < parts; i++) {
      buckets[i] = [words.slice(i * per, (i + 1) * per).join(' ').trim()];
    }
    return buckets.map((b, i) => b[0] || `Part ${i + 1}`);
  }

  source.forEach((seg, idx) => {
    buckets[idx % parts].push(seg);
  });
  return buckets.map((b, i) => b.join('; ').trim() || `Part ${i + 1}`);
}

/** Parses the planner's JSON reply into a clean string[] of length `parts`. */
export function parseSyllabusSplit(
  rawText: string,
  parts: number,
): string[] {
  const stripped = stripMarkdownFences(rawText);
  const extracted = extractBalancedJson(stripped);
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch {
    try {
      parsed = JSON.parse(repairLlmJson(extracted));
    } catch {
      return [];
    }
  }
  const arr =
    Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>).parts
        : undefined;
  if (!Array.isArray(arr)) return [];
  const partsArr = arr
    .map((p) => String(p ?? '').trim())
    .filter(Boolean)
    .slice(0, parts);
  return partsArr;
}

export function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed;
}

export function extractBalancedJson(text: string): string {
  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';

  if (firstObj === -1 && firstArr === -1) return text;
  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    openChar = '{';
    closeChar = '}';
  } else {
    start = firstArr;
    openChar = '[';
    closeChar = ']';
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth += 1;
    if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  return text.slice(start);
}

/**
 * Repairs common LLM JSON issues:
 * - trailing commas before } or ]
 * - smart quotes outside/around tokens
 * - unescaped LaTeX backslashes inside JSON strings (e.g. \alpha, \sqrt, \frac, \vec)
 */
export function repairLlmJson(jsonText: string): string {
  // Replace smart quotes only when not escaped
  let out = jsonText
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2018|\u2019/g, "'");

  // Fix invalid backslash escapes (anything other than " \ / b f n r t uXXXX)
  // Also catch cases like \text or \frac or \right or \beta where LLM meant LaTeX inside a string:
  // Wait: carefully only double-escape backslashes that are NOT valid JSON escapes;
  // for \t, \r, \f, \b, \n only escape if followed by letters forming a LaTeX macro like \text, \theta, \frac, \right, \rho, \beta, \binom, \nu, \neq!
  out = out.replace(/\\(.)/g, (match, nextChar: string, offset: number, full: string) => {
    if (nextChar === '"' || nextChar === '\\' || nextChar === '/') {
      return match;
    }
    if (nextChar === 'u') {
      const hex = full.slice(offset + 2, offset + 6);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) return match;
      return '\\\\u';
    }
    if (nextChar === 'n' || nextChar === 't' || nextChar === 'r' || nextChar === 'f' || nextChar === 'b') {
      const rest = full.slice(offset + 1, offset + 12);
      // Common LaTeX commands starting with t, r, f, b, n
      if (/^(text|times|theta|tau|tan|to|triangle|frac|forall|right|rho|rangle|beta|binom|bar|bmod|neq|nu|nabla|nless|ngtr|not)\b/.test(rest)) {
        return '\\\\' + nextChar;
      }
      return match;
    }
    // Any other escape like \a, \s, \p, \c, \d, \l, \m, \v, \w, \, \; etc. is invalid in JSON
    return '\\\\' + nextChar;
  });

  // Remove trailing commas before } or ]
  out = out.replace(/,\s*([}\]])/g, '$1');
  return out;
}

/**
 * Last-resort recovery for TRUNCATED JSON (e.g. a reasoning model that hit a
 * token cap mid-array). Scans for top-level `{...}` question objects with
 * balanced braces (respecting strings) and returns them as a valid array.
 * Returns null if nothing complete can be salvaged.
 */
function salvageQuestionsFromTruncated(text: string): unknown[] | null {
  const candidates: string[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  const starts: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') {
      starts.push(i);
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      const s = starts.pop();
      if (s !== undefined) {
        candidates.push(text.slice(s, i + 1));
      }
    }
  }

  if (candidates.length === 0) return null;

  // Keep only objects that look like questions (have a prompt/question field),
  // which filters out the outer wrapper object.
  const parsed: unknown[] = [];
  for (const raw of candidates) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      try {
        value = JSON.parse(repairLlmJson(raw));
      } catch {
        continue;
      }
    }
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      if (typeof obj.prompt === 'string' || typeof obj.question === 'string') {
        parsed.push(value);
      }
    }
  }
  return parsed.length > 0 ? parsed : null;
}

function normalizeOptions(rawOptions: unknown): QuestionOption[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  if (!rawOptions) return [];

  if (Array.isArray(rawOptions)) {
    return rawOptions
      .map((item, idx) => {
        const fallbackId = letters[idx] ?? String(idx + 1);
        if (typeof item === 'string') {
          // Strip leading "A) " or "A. " if present
          const cleaned = item.replace(/^[A-Fa-f][).:-]\s+/, '').trim();
          return { id: fallbackId, text: cleaned || item };
        }
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const id = String(obj.id ?? obj.label ?? obj.key ?? fallbackId)
            .trim()
            .toUpperCase()
            .slice(0, 2);
          const text = String(obj.text ?? obj.value ?? obj.labelText ?? obj.content ?? '').trim();
          return { id: id || fallbackId, text };
        }
        return { id: fallbackId, text: String(item) };
      })
      .filter((o) => o.text.length > 0);
  }

  if (typeof rawOptions === 'object') {
    const obj = rawOptions as Record<string, unknown>;
    return Object.entries(obj).map(([k, v]) => ({
      id: k.trim().toUpperCase(),
      text: String(v ?? '').trim(),
    }));
  }

  return [];
}

function normalizeCorrectOptions(
  rawCorrect: unknown,
  options: QuestionOption[],
): string[] {
  const validIds = new Set(options.map((o) => o.id));
  const mapSingleToken = (token: unknown): string | null => {
    if (typeof token === 'number' && Number.isInteger(token)) {
      // A bare integer is ambiguous: it could be a 1-based option number
      // ("1" -> first option) or a zero-based index. Treat it as an option
      // ID/text first, then fall back to a 1-based positional index so the
      // common "answer: 1" == first option convention still works, but never
      // silently alias a numeric answer to a positional index for MCQ keys.
      const asId = options.find(
        (o) => String(o.id) === String(token),
      );
      if (asId) return asId.id;
      const byText = options.find(
        (o) => String(o.text).trim() === String(token),
      );
      if (byText) return byText.id;
      // 1-based positional index (AI convention "1" == first option).
      if (token >= 1 && token <= options.length) return options[token - 1].id;
      return null;
    }
    const str = String(token ?? '').trim();
    if (!str) return null;
    const upper = str.toUpperCase();
    if (validIds.has(upper)) return upper;
    // Match "Option B" or "B)"
    const letterMatch = upper.match(/^(?:OPTION\s*)?([A-F])(?:[).:\s]|$)/);
    if (letterMatch && validIds.has(letterMatch[1])) return letterMatch[1];
    // Match exact option text (case-insensitive).
    const byText = options.find(
      (o) => o.text.trim().toLowerCase() === str.toLowerCase(),
    );
    if (byText) return byText.id;
    // Numeric string: resolve as an option ID or exact text first, then a
    // 1-based positional index (do NOT treat "0" as index 0).
    if (/^\d+$/.test(str)) {
      const num = Number(str);
      if (num >= 1 && num <= options.length) return options[num - 1].id;
    }
    return null;
  };

  if (Array.isArray(rawCorrect)) {
    return Array.from(
      new Set(rawCorrect.map(mapSingleToken).filter((x): x is string => Boolean(x))),
    );
  }
  if (typeof rawCorrect === 'string') {
    const parts = rawCorrect.includes(',')
      ? rawCorrect.split(',')
      : [rawCorrect];
    return Array.from(
      new Set(parts.map(mapSingleToken).filter((x): x is string => Boolean(x))),
    );
  }
  if (typeof rawCorrect === 'number') {
    const mapped = mapSingleToken(rawCorrect);
    return mapped ? [mapped] : [];
  }
  return [];
}

function normalizeDifficulty(raw: unknown): Difficulty {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'easy' || s === 'medium' || s === 'hard') return s;
  return 'medium';
}

function normalizeQuestionType(raw: unknown, hasOptions: boolean): QuestionType {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'numerical' || s === 'nat' || s === 'tita' || s === 'integer') {
    return 'numerical';
  }
  if (s === 'multi_mcq' || s === 'msq' || s === 'multiple' || s === 'multi') {
    return 'multi_mcq';
  }
  if (s === 'single_mcq' || s === 'mcq' || s === 'single') {
    return 'single_mcq';
  }
  return hasOptions ? 'single_mcq' : 'numerical';
}

export function parseAIQuestionsResponse(
  rawText: string,
  section: BlueprintSection,
  targetSectionId: string,
): ParsedSectionResult {
  const warnings: string[] = [];
  const stripped = stripMarkdownFences(rawText);
  const extracted = extractBalancedJson(stripped);

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted);
  } catch {
    try {
      const repaired = repairLlmJson(extracted);
      parsed = JSON.parse(repaired);
      warnings.push('Auto-repaired minor JSON formatting / LaTeX escape characters.');
    } catch {
      // Last resort: the response was likely truncated (reasoning model hit a
      // token cap). Salvage any complete question objects.
      const salvaged = salvageQuestionsFromTruncated(extracted);
      if (salvaged && salvaged.length > 0) {
        parsed = { questions: salvaged };
        warnings.push(
          'AI response was truncated; recovered ' +
            salvaged.length +
            ' complete question(s).',
        );
      } else {
        const message = 'Invalid or truncated JSON response';
        throw new Error(`Could not parse JSON from AI response: ${message}`);
      }
    }
  }

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.questions)) {
      rawList = obj.questions;
    } else if (Array.isArray(obj.items)) {
      rawList = obj.items;
    } else if (Array.isArray(obj.data)) {
      rawList = obj.data;
    } else if (typeof obj.prompt === 'string' || typeof obj.question === 'string') {
      rawList = [obj];
    }
  }

  if (rawList.length === 0) {
    throw new Error('JSON parsed successfully, but no "questions" array was found.');
  }

  const defaultMix = section.questionMix[0] ?? {
    type: 'single_mcq' as QuestionType,
    count: 10,
    positiveMarks: 4,
    negativeMarks: 1,
  };

  // Keep track of passages so consecutive questions with same passageId inherit passageText if omitted
  const passageCache = new Map<string, { title?: string; text: string }>();

  const questions: TestQuestion[] = [];

  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      warnings.push(`Skipped item #${idx + 1}: not a question object.`);
      return;
    }
    const obj = item as Record<string, unknown>;
    const prompt = String(obj.prompt ?? obj.question ?? obj.stem ?? '').trim();
    if (!prompt) {
      warnings.push(`Skipped item #${idx + 1}: missing question prompt.`);
      return;
    }

    const options = normalizeOptions(obj.options ?? obj.choices);
    const type = normalizeQuestionType(obj.type ?? obj.questionType, options.length > 0);
    const matchingMix =
      section.questionMix.find((m) => m.type === type) ?? defaultMix;

    const positiveMarks = matchingMix.positiveMarks;
    const negativeMarks = matchingMix.negativeMarks;

    let correctOptions: string[] = [];
    let numericalAnswer: number | undefined;
    let numericalTolerance: number | undefined;

    if (type === 'numerical') {
      const rawNum = obj.numericalAnswer ?? obj.answer ?? obj.correctAnswer;
      const num =
        typeof rawNum === 'number'
          ? rawNum
          : Number(String(rawNum ?? '').replace(/[^0-9.\-eE]/g, ''));
      if (!Number.isNaN(num) && String(rawNum ?? '').trim() !== '') {
        numericalAnswer = num;
      } else {
        warnings.push(`Q${idx + 1} (${type}): missing valid numericalAnswer.`);
      }
      numericalTolerance =
        typeof obj.numericalTolerance === 'number' && obj.numericalTolerance >= 0
          ? obj.numericalTolerance
          : Number.isInteger(numericalAnswer)
            ? 0
            : 0.05;
    } else {
      if (options.length < 2) {
        warnings.push(`Q${idx + 1}: fewer than 2 options provided.`);
        return;
      }
      correctOptions = normalizeCorrectOptions(
        obj.correctOptions ?? obj.correctOption ?? obj.correctAnswer ?? obj.answer,
        options,
      );
      if (correctOptions.length === 0) {
        // Do not invent a key: skip the question rather than silently grading
        // against option A, which would produce wrong analytics.
        warnings.push(
          `Q${idx + 1}: could not determine the correct option; skipped. Review the AI response.`,
        );
        return;
      }
    }

    const rawPassageId = obj.passageId ? String(obj.passageId).trim() : '';
    const rawPassageText = obj.passageText ? String(obj.passageText).trim() : '';
    const rawPassageTitle = obj.passageTitle ? String(obj.passageTitle).trim() : '';

    let passageText = rawPassageText || undefined;
    let passageTitle = rawPassageTitle || undefined;
    if (rawPassageId && rawPassageText) {
      passageCache.set(rawPassageId, { title: passageTitle, text: rawPassageText });
    } else if (rawPassageId && !rawPassageText && passageCache.has(rawPassageId)) {
      const cached = passageCache.get(rawPassageId)!;
      passageText = cached.text;
      passageTitle = passageTitle ?? cached.title;
    }

    questions.push({
      id: `q-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      sectionId: targetSectionId,
      type,
      topic: String(obj.topic ?? 'General').trim() || 'General',
      difficulty: normalizeDifficulty(obj.difficulty),
      positiveMarks,
      negativeMarks,
      partialMarking:
        typeof obj.partialMarking === 'boolean'
          ? obj.partialMarking
          : matchingMix.partialMarking,
      passageId: rawPassageId || undefined,
      passageTitle,
      passageText,
      prompt,
      options: type === 'numerical' ? [] : options,
      correctOptions,
      numericalAnswer,
      numericalTolerance,
      explanation:
        String(obj.explanation ?? obj.solution ?? '').trim() ||
        'No detailed explanation provided by the AI.',
    });
  });

  if (questions.length === 0) {
    throw new Error('No valid questions could be normalized from the JSON payload.');
  }

  return { questions, warnings };
}
