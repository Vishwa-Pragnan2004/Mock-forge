import type { BlueprintSection, QuestionTypeMix, TestQuestion, TestSectionData } from '../../types/exam';
import { buildSectionPrompt, parseAIQuestionsResponse } from '../promptAndParser';
import type { ExamBlueprint } from '../../types/exam';

export interface Task {
  section: BlueprintSection;
  output: TestSectionData;
  mix: QuestionTypeMix;
  focus: string;
  remaining: number;
  index: number;
  total: number;
  attempts: number;
}

export function createQueue(blueprint: ExamBlueprint, sections: TestSectionData[]) {
  const tasks: Task[] = [];
  for (const section of blueprint.sections) {
    const output = sections.find(s => s.blueprintSectionId === section.id);
    if (!output) continue;
    const topics = section.syllabus.split(/[;|\n]+/).map(s => s.trim()).filter(Boolean);
    const sectionTasks: Task[] = [];
    for (const mix of section.questionMix) {
      if (mix.count <= 0) continue;
      const groups = Math.min(Math.ceil(mix.count / 5), Math.max(1, topics.length));
      for (let i = 0; i < groups; i++) {
        const focus = topics.filter((_, n) => n % groups === i).join('; ');
        sectionTasks.push({ section, output, mix, focus, index: sectionTasks.length,
          total: 0, attempts: 0, remaining: Math.floor(mix.count / groups) + Number(i < mix.count % groups) });
      }
    }
    for (const t of sectionTasks) t.total = sectionTasks.length;
    // Match previously accepted work to the original focus before assigning
    // older questions without focus metadata.
    for (const q of output.questions) {
      const matches = sectionTasks.filter(t => t.remaining && t.mix.type === q.type);
      const task = matches.find(t => t.focus === q.generationFocus) ?? matches[0];
      if (task) task.remaining--;
    }
    tasks.push(...sectionTasks.filter(t => t.remaining));
  }
  return tasks;
}

export function promptFor(blueprint: ExamBlueprint, task: Task, count: number, compact = false) {
  return buildSectionPrompt(blueprint, task.section, {
    batchIndex: task.index, totalBatches: task.total, countOverride: count,
    mixOverride: [{ ...task.mix, count }], compact,
    syllabusOverride: task.focus || task.section.syllabus,
    avoidStems: task.output.questions.slice(compact ? -5 : -12).map(q => q.prompt.slice(0, compact ? 64 : 100)),
  });
}

function stem(q: TestQuestion) {
  return q.prompt.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function validateBatch(task: Task, count: number, text: string) {
  const parsed = parseAIQuestionsResponse(text, task.section, task.output.id);
  const seen = new Set(task.output.questions.map(stem));
  const valid: TestQuestion[] = [];
  let duplicates = 0;
  let invalid = parsed.warnings.filter(w => /skipped|fewer than/i.test(w)).length;
  const group = crypto.randomUUID();
  for (const q of parsed.questions) {
    if (q.type !== task.mix.type || (q.type === 'numerical' && !Number.isFinite(q.numericalAnswer)) ||
        (q.type === 'single_mcq' && q.correctOptions.length !== 1) ||
        (q.passageId && !q.passageText)) {
      invalid++;
      continue;
    }
    if (seen.has(stem(q))) {
      duplicates++;
      continue;
    }
    if (valid.length >= count) continue;
    seen.add(stem(q));
    valid.push({ ...q, generationFocus: task.focus, partialMarking: task.mix.partialMarking,
      positiveMarks: task.mix.positiveMarks, negativeMarks: task.mix.negativeMarks,
      passageId: q.passageId ? group + '-' + q.passageId : undefined });
  }
  return { valid, invalid, duplicates };
}
