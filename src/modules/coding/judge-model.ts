import { z } from 'zod';

export const codingLanguage = z.enum(['cpp', 'python3', 'java']);
export type CodingLanguage = z.infer<typeof codingLanguage>;

export const codingMode = z.enum(['examples', 'submit']);
export type CodingMode = z.infer<typeof codingMode>;

const verdict = z.enum(['pass', 'wrong_answer', 'compile_error', 'runtime_error', 'timeout']);
const caseFields = z.object({ index: z.number().int().positive(), verdict });
const caseResult = z.discriminatedUnion('kind', [
  caseFields.extend({
    kind: z.literal('example'),
    expected: z.string(),
    actual: z.string(),
    diagnostic: z.string().optional(),
  }),
  caseFields.extend({ kind: z.literal('private') }),
]);

export const judgeResult = z.object({
  verdict,
  diagnostic: z.string().optional(),
  cases: z.array(caseResult),
});
export type JudgeResult = z.infer<typeof judgeResult>;

export const codingRun = z.object({
  id: z.uuid(),
  assignment_id: z.uuid(),
  question_id: z.uuid(),
  question_revision: z.number().int().positive(),
  source: z.string(),
  language: codingLanguage.default('cpp'),
  mode: codingMode,
  created_at: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'unavailable']),
  result: judgeResult.nullable(),
});
export type CodingRun = z.infer<typeof codingRun>;

export const codingRunStatus = codingRun.pick({ status: true, result: true });
export type CodingRunStatus = z.infer<typeof codingRunStatus>;
