'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { identity } from '@/modules/identity/service';
import { spokenQuestionsSchema } from '@/lib/question-markdown';
import { failure } from '@/lib/action-error';
import { reviewSchema, rubricDefinitionSchema, type Criterion } from '@/lib/domain';

function refreshInterview(applicationId: string) {
  revalidatePath(`/review/${applicationId}`);
  revalidatePath('/workspace');
  revalidatePath('/workspace/decisions');
}

const assignment = z.object({
  applicationId: z.uuid(),
  interviewerId: z.uuid(),
  rubric: rubricDefinitionSchema.optional(),
});

export async function assignInterview(input: {
  applicationId: string;
  interviewerId: string;
  rubric?: Criterion[];
}) {
  const parsed = assignment.safeParse(input);
  if (!parsed.success)
    return failure({ message: 'Complete the interview rubric and choose an interviewer.' });
  const { applicationId, interviewerId, rubric } = parsed.data;
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to assign an interview.' });
  const { error } = await db.rpc('assign_interview', {
    p_application_id: applicationId,
    p_interviewer_id: interviewerId,
    p_rubric: rubric,
  });
  if (error) return failure(error);
  refreshInterview(applicationId);
  return { ok: true as const };
}

export async function closeInterview(assignmentId: string, state: 'recused' | 'revoked') {
  if (!z.uuid().safeParse(assignmentId).success || (state !== 'recused' && state !== 'revoked'))
    return failure({ message: 'Invalid interview assignment transition' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to change the interview assignment.' });
  const { data, error } = await db.rpc('close_interview', {
    p_assignment_id: assignmentId,
    p_state: state,
  });
  if (error) return failure(error);
  refreshInterview(data);
  return { ok: true as const };
}

export async function saveInterview(
  applicationId: string,
  assignmentId: string,
  revision: number,
  input: unknown,
  submit: boolean,
  notesRevision?: number,
) {
  const parsed = reviewSchema.safeParse(input);
  if (
    !parsed.success ||
    !z.uuid().safeParse(applicationId).success ||
    !z.uuid().safeParse(assignmentId).success ||
    !z.number().int().nonnegative().safeParse(revision).success ||
    typeof submit !== 'boolean' ||
    (notesRevision !== undefined &&
      !z.number().int().nonnegative().safeParse(notesRevision).success)
  )
    return failure({ message: 'Invalid interview evaluation' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save the interview evaluation.' });
  const { data, error } = await db.rpc(
    notesRevision === undefined ? 'save_interview' : 'save_interview_with_notes',
    {
      p_assignment_id: assignmentId,
      p_revision: revision,
      p_content: parsed.data,
      p_submit: submit,
      ...(notesRevision === undefined ? {} : { p_notes_revision: notesRevision }),
    },
  );
  if (error) return failure(error);
  if (submit) refreshInterview(applicationId);
  return { ok: true as const, revision: data.revision };
}

export async function completeInterview(applicationId: string) {
  if (!z.uuid().safeParse(applicationId).success)
    return failure({ message: 'Interview unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to mark this application decision-ready.' });
  const { error } = await db.rpc('complete_interview', { p_application_id: applicationId });
  if (error) return failure(error);
  refreshInterview(applicationId);
  return { ok: true as const };
}

export async function waiveInterview(applicationId: string) {
  if (!z.uuid().safeParse(applicationId).success)
    return failure({ message: 'Interview unavailable' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to mark this application decision-ready.' });
  const { error } = await db.rpc('waive_interview', { p_application_id: applicationId });
  if (error) return failure(error);
  refreshInterview(applicationId);
  return { ok: true as const };
}

export async function saveSpokenQuestions(
  applicationId: string,
  assignmentId: string,
  revision: number,
  input: unknown,
) {
  const parsed = spokenQuestionsSchema.safeParse(input);
  if (
    !parsed.success ||
    !z.uuid().safeParse(applicationId).success ||
    !z.uuid().safeParse(assignmentId).success ||
    !z.number().int().nonnegative().safeParse(revision).success
  )
    return failure({
      message:
        'Enter up to 20 spoken questions with titles up to 200 and prompts up to 1000 characters.',
    });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Sign in again to save spoken questions.' });
  const { data, error } = await db.rpc('save_spoken_questions', {
    p_assignment_id: assignmentId,
    p_revision: revision,
    p_questions: parsed.data,
  });
  if (error) return failure(error);
  refreshInterview(applicationId);
  return { ok: true as const, revision: data };
}

export async function saveInterviewNotes(
  assignmentId: string,
  revision: number,
  questionsRevision: number,
  notes: Record<string, string>,
) {
  const parsed = z
    .object({
      assignmentId: z.uuid(),
      revision: z.number().int().nonnegative(),
      questionsRevision: z.number().int().nonnegative(),
      notes: z.record(z.string(), z.string().max(10000)),
    })
    .safeParse({ assignmentId, revision, questionsRevision, notes });
  if (!parsed.success) return failure({ message: 'Invalid interview notes' });
  const { db, user } = await identity();
  if (!user) return failure({ message: 'Interview unavailable' });
  const { data, error } = await db.rpc('save_interview_notes', {
    p_assignment_id: assignmentId,
    p_revision: revision,
    p_questions_revision: questionsRevision,
    p_notes: notes,
  });
  if (error) return failure(error);
  return { ok: true as const, revision: data };
}
