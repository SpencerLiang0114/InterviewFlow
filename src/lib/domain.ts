import { z } from 'zod';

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
    for (const q of questions) {
      const value = data.answers[q.id];
      if (q.required && (!value || (typeof value === 'string' ? !value.trim() : !value.length)))
        issue(['answers', q.id], 'Answer this required question.');
      if (typeof value === 'string' && value.length > q.limit)
        issue(['answers', q.id], `Use ${q.limit} characters or fewer.`);
      if (
        q.type === 'url' &&
        value &&
        (typeof value !== 'string' || !/^https?:\/\/\S+$/.test(value))
      )
        issue(['answers', q.id], 'Enter a complete http or https URL.');
      if (q.type === 'single_select' && value && !q.options?.includes(value as string))
        issue(['answers', q.id], 'Choose an available option.');
      if (
        q.type === 'multi_select' &&
        value &&
        (!Array.isArray(value) || value.some((v) => !q.options?.includes(v)))
      )
        issue(['answers', q.id], 'Choose available options.');
    }
  });
}
export function validateReview(content: ReviewContent, rubric: Criterion[]): string[] {
  const errors: string[] = [];
  for (const criterion of rubric) {
    const value = content.criteria[criterion.id];
    if (!value?.level) errors.push(`Choose an assessment for ${criterion.name.toLowerCase()}.`);
    if (!value?.note || value.note.trim().length < 10)
      errors.push(`Add at least 10 characters of evidence for ${criterion.name.toLowerCase()}.`);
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
export function formatDate(value: string, timezone = 'America/New_York') {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
    timeZoneName: 'short',
  }).format(new Date(value));
}
