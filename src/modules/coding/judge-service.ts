import 'server-only';
import type { CodingLanguage } from './languages';
import type { database } from '@/lib/supabase/server';
import { codingRun, type CodingMode } from './judge-model';

type DB = Awaited<ReturnType<typeof database>>;

export async function readCodingRun(
  db: DB,
  filters: {
    p_id?: string;
    p_assignment_id?: string;
    p_question_id?: string;
    p_mode?: CodingMode;
    p_language?: CodingLanguage;
  },
) {
  const { data, error } = await db.rpc('read_coding_run', filters).maybeSingle();
  if (error) throw new Error('Coding results unavailable. Try again.');
  return data ? codingRun.parse(data) : null;
}

export function latestCodingRun(
  db: DB,
  assignmentId: string,
  questionId: string,
  language?: CodingLanguage,
) {
  return readCodingRun(db, {
    p_assignment_id: assignmentId,
    p_question_id: questionId,
    p_language: language,
  });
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
