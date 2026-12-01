import { z } from 'zod';

export const DISCUSSION_COMMENT_LIMIT = 2000;

export type Question = {
  id: string;
  label: string;
  hint: string;
  type: 'short_text' | 'long_text' | 'single_select' | 'multi_select' | 'url';
  required: boolean;
  limit: number;
  options?: string[];
};
export type Subteam = { id: string; name: string; description: string };
export type Criterion = {
  id: string;
  name: string;
  description: string;
  levels: { value: string; label: string; description: string }[];
};
export const questionTypes: Record<Question['type'], string> = {
  short_text: 'Short text',
  long_text: 'Long text',
  single_select: 'Single select',
  multi_select: 'Multi select',
  url: 'URL',
};
export const assessmentLevels = ['1', '2', '3', '4'] as const;
export const maxQuestions = 20;
export const maxCriteria = 10;
const definitionId = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .refine((id) => !['constructor', 'prototype'].includes(id));
const nonblank = (max: number) =>
  z
    .string()
    .max(max)
    .refine((text) => text.trim().length > 0);
export const formDefinitionSchema = z
  .array(
    z
      .strictObject({
        id: definitionId,
        label: nonblank(200),
        hint: z.string().max(1000),
        type: z.enum(['short_text', 'long_text', 'single_select', 'multi_select', 'url']),
        required: z.boolean(),
        limit: z.number().int().min(1).max(4000),
        options: z.array(nonblank(120)).min(2).max(20).optional(),
      })
      .superRefine((q, ctx) => {
        if (q.type === 'single_select' || q.type === 'multi_select') {
          if (
            !q.options ||
            new Set(q.options).size !== q.options.length ||
            q.options.some((o) => o !== o.trim() || /[\r\n]/.test(o) || o.length > q.limit)
          )
            ctx.addIssue({
              code: 'custom',
              path: ['options'],
              message: 'Enter 2 to 20 distinct options within the character limit.',
            });
        } else if (q.options !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['options'],
            message: 'Only selects have options.',
          });
        }
      }),
  )
  .max(maxQuestions)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
    message: 'Choose different question identifiers.',
  });
export const rubricDefinitionSchema = z
  .array(
    z.strictObject({
      id: definitionId,
      name: nonblank(160),
      description: nonblank(1000),
      levels: z
        .array(
          z.strictObject({
            value: z.enum(assessmentLevels),
            label: nonblank(120),
            description: nonblank(1000),
          }),
        )
        .length(4)
        .refine((levels) => new Set(levels.map((level) => level.value)).size === 4, {
          message: 'Define each of the four assessment levels once.',
        }),
    }),
  )
  .max(maxCriteria)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, {
    message: 'Choose different criterion identifiers.',
  });
export const draftSchema = z
  .object({
    preferred_name: z.string().max(100),
    graduation_year: z.string().max(4),
    major: z.string().max(120),
    preferences: z.array(z.string()).max(3),
    answers: z.record(z.string(), z.union([z.string().max(4000), z.array(z.string())])),
  })
  .strict();
export type ApplicationDraft = z.infer<typeof draftSchema>;
export type Submission = ApplicationDraft & {
  email: string;
  form_definition: Question[];
  subteams: Subteam[];
  attachments: string[];
};
export const reviewSchema = z
  .object({
    criteria: z.record(
      z.string(),
      z
        .object({
          level: z.enum(['', '1', '2', '3', '4', 'not_enough_evidence']),
          note: z.string().max(2000),
        })
        .strict(),
    ),
    recommendation: z.enum(['', 'advance', 'discuss', 'do_not_advance']),
  })
  .strict();
export type ReviewContent = z.infer<typeof reviewSchema>;
export const emptyDraft: ApplicationDraft = {
  preferred_name: '',
  graduation_year: '',
  major: '',
  preferences: [],
  answers: {},
};
export const emptyReview: ReviewContent = { criteria: {}, recommendation: '' };
export const recommendations: Record<string, string> = {
  advance: 'Advance',
  discuss: 'Discuss',
  do_not_advance: 'Do not advance',
};

export function applicationSchema(questions: Question[], subteams: Subteam[]) {
  return draftSchema.superRefine((data, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (!data.preferred_name.trim()) issue(['preferred_name'], 'Enter your preferred name.');
    if (!/^20\d{2}$/.test(data.graduation_year))
      issue(['graduation_year'], 'Enter a four-digit graduation year.');
    if (!data.preferences.length) issue(['preferences'], 'Choose your first subteam preference.');
    if (
      new Set(data.preferences).size !== data.preferences.length ||
      data.preferences.some((p) => !subteams.some((s) => s.id === p))
    )
      issue(['preferences'], 'Choose different, available subteams.');
    for (const id of Object.keys(data.answers)) {
      if (!questions.some((q) => q.id === id)) issue(['answers'], 'Unknown question.');
    }
    for (const q of questions) {
      const value = data.answers[q.id];
      const path = ['answers', q.id];
      if (q.required && (!value || (typeof value === 'string' ? !value.trim() : !value.length)))
        issue(path, 'Answer this required question.');
      if (value === undefined) continue;
      if (q.type === 'multi_select') {
        if (
          !Array.isArray(value) ||
          new Set(value).size !== value.length ||
          value.some((v) => !q.options?.includes(v))
        )
          issue(path, 'Choose available options.');
        continue;
      }
      if (typeof value !== 'string') {
        issue(path, 'Enter a text answer.');
        continue;
      }
      if (value.length > q.limit) issue(path, `Use ${q.limit} characters or fewer.`);
      if (q.type === 'url' && value && !/^https?:\/\/[^/?#\\\s]+(?:[/?#][^\\\s]*)?$/.test(value))
        issue(path, 'Enter a complete http or https URL.');
      if (q.type === 'single_select' && value && !q.options?.includes(value))
        issue(path, 'Choose an available option.');
    }
  });
}
export function validateReview(content: ReviewContent, rubric: Criterion[]): string[] {
  const errors: string[] = [];
  for (const criterion of rubric) {
    const value = content.criteria[criterion.id];
    if (!value?.level) errors.push(`Choose an assessment for ${criterion.name.toLowerCase()}.`);
  }
  if (!content.recommendation) errors.push('Choose an overall recommendation.');
  return errors;
}
export function safeReturnPath(value: string | null | undefined, fallback = '/dashboard') {
  return value?.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('\\') &&
    !/[\r\n]/.test(value)
    ? value
    : fallback;
}
export function acceptingApplications(cycle: { state: string; deadline: string }) {
  return cycle.state === 'open' && Date.parse(cycle.deadline) > Date.now();
}

export function cycleDateTime(value: string, timezone: string, month: 'short' | 'long' = 'short') {
  const formatter = new Intl.DateTimeFormat('en-US', {
    month,
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: timezone,
    timeZoneName: 'short',
  });
  // ICU versions use different separators between the date and time during hydration.
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(value)).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.month} ${parts.day}, ${parts.year}`,
    time: `${parts.hour}:${parts.minute} ${parts.dayPeriod} ${parts.timeZoneName}`,
  };
}

export function formatDate(value: string, timezone: string) {
  const { date, time } = cycleDateTime(value, timezone);
  return `${date}, ${time}`;
}
