import { z } from 'zod';
import { codingLanguage } from './languages';

const cases = z
  .array(
    z.strictObject({
      input: z.string().max(4096),
      output: z.string().max(4096),
    }),
  )
  .max(20);

export const questionDefinition = z.object({
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(8000),
  input_format: z.string().trim().min(1).max(2000),
  output_format: z.string().trim().min(1).max(2000),
  examples: cases.min(1),
  private_cases: cases,
  starter_code: z.string().max(65536).default(''),
  driver_code: z.string().max(32768).default(''),
  languages: z
    .partialRecord(
      codingLanguage,
      z.strictObject({
        starter_code: z.string().max(65536),
        driver_code: z.string().max(32768),
      }),
    )
    .refine((value) => Object.keys(value).length > 0)
    .optional(),
  comparison: z.enum(['text', 'json', 'unordered', 'nested_unordered']).default('text'),
});

export type CodingQuestion = z.infer<typeof questionDefinition>;
export type CodingPrompt = Pick<
  CodingQuestion,
  'title' | 'prompt' | 'input_format' | 'output_format' | 'examples'
>;
