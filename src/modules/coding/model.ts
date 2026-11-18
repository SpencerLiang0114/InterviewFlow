import { z } from 'zod';

const cases = z
  .array(
    z.strictObject({
      input: z.string().max(4096),
      output: z.string().max(4096),
    }),
  )
  .min(1)
  .max(20);

export const questionDefinition = z.object({
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(8000),
  input_format: z.string().trim().min(1).max(2000),
  output_format: z.string().trim().min(1).max(2000),
  examples: cases,
  private_cases: cases,
});

export type CodingQuestion = z.infer<typeof questionDefinition>;
export type CodingPrompt = Omit<CodingQuestion, 'private_cases'>;
