'use server';

import { z } from 'zod';
import { failure } from '@/lib/action-error';
import { identity } from '@/modules/identity/service';
import { codingMode, type CodingMode } from './judge-model';
import { readCodingRun, readSubmission } from './judge-service';

export async function startCodingRun(
  assignmentId: string,
  questionId: string,
  mode: CodingMode,
  source: string,
) {
  if (
    !z.uuid().safeParse(assignmentId).success ||
    !z.uuid().safeParse(questionId).success ||
    !codingMode.safeParse(mode).success ||
    typeof source !== 'string' ||
    !source.trim() ||
    source.includes('\0') ||
    Buffer.byteLength(source) > 65536
  ) {
    return failure({ message: 'Invalid coding run. Enter up to 64 KiB of C++ source.' });
  }
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to run your code.' });
  const { data, error } = await db.rpc('start_coding_run', {
    p_assignment_id: assignmentId,
    p_question_id: questionId,
    p_mode: mode,
    p_source: source,
  });
  if (error) return failure(error);
  return { ok: true as const, runId: data };
}

export async function getCodingRun(runId: string) {
  if (!z.uuid().safeParse(runId).success) return failure({ message: 'Coding run unavailable.' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to view the result.' });
  try {
    const run = await readCodingRun(db, { p_id: runId });
    if (run) return { ok: true as const, run };
  } catch {
    return failure({ message: 'Coding results unavailable. Try again.' });
  }
  return failure({ message: 'Coding run unavailable.' });
}

export async function getCodingSubmission(assignmentId: string, questionId: string, id?: string) {
  if (
    !z.uuid().safeParse(assignmentId).success ||
    !z.uuid().safeParse(questionId).success ||
    (id !== undefined && !z.uuid().safeParse(id).success)
  ) {
    return failure({ message: 'Coding submission unavailable.' });
  }
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to view the submission.' });
  try {
    return {
      ok: true as const,
      submission: await readSubmission(db, assignmentId, questionId, id),
    };
  } catch {
    return failure({ message: 'Coding results unavailable. Try again.' });
  }
}
