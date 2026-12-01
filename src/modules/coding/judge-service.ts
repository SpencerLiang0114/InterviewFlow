import 'server-only';
import type { CodingLanguage, LanguageOptions } from './languages';
import type { database } from '@/lib/supabase/server';
import { codingRun, codingRunStatus, type CodingMode } from './judge-model';

type DB = Awaited<ReturnType<typeof database>>;

async function readCodingRun(
  db: DB,
  filters: {
    p_id?: string;
    p_assignment_id: string;
    p_question_id: string;
    p_mode?: CodingMode;
  },
) {
  const { data, error } = await db.rpc('read_coding_run', filters).maybeSingle();
  if (error) throw new Error('Coding results unavailable. Try again.');
  return data ? codingRun.parse(data) : null;
}

export async function readCodingRunStatus(db: DB, id: string) {
  const { data, error } = await db
    .rpc('read_coding_run', { p_id: id })
    .select('status,result')
    .maybeSingle();
  if (error) throw new Error('Coding results unavailable. Try again.');
  return data ? codingRunStatus.parse(data) : null;
}

export async function readEditorHistory(
  db: DB,
  assignmentId: string,
  questionId: string,
  languages: LanguageOptions,
) {
  const filters = { p_assignment_id: assignmentId, p_question_id: questionId };
  const latest = await readCodingRun(db, filters);
  if (!latest) return { latest, otherSources: {} };

  const others = (Object.keys(languages) as CodingLanguage[]).filter(
    (language) => language !== latest.language,
  );
  const sources = await Promise.all(
    others.map(async (language) => {
      const { data, error } = await db
        .rpc('read_coding_run', { ...filters, p_language: language })
        .select('source')
        .maybeSingle();
      if (error) throw new Error('Coding results unavailable. Try again.');
      return [language, data?.source] as const;
    }),
  );
  return { latest, otherSources: Object.fromEntries(sources) };
}

export async function readSubmission(
  db: DB,
  assignmentId: string,
  questionId: string,
  id?: string,
) {
  const run = await readCodingRun(db, {
    p_assignment_id: assignmentId,
    p_question_id: questionId,
    p_mode: 'submit',
    p_id: id,
  });
  if (!run) return null;
  const { data, error } = await db
    .rpc('coding_submission_neighbors', { p_id: run.id })
    .maybeSingle();
  if (error) throw new Error('Coding results unavailable. Try again.');
  if (!data) return null;
  return { run, older: data.older as string | null, newer: data.newer as string | null };
}
